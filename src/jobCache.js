/**
 * src/jobCache.js
 * ─────────────────────────────────────────────────────────────────────────────
 * SQLite-backed job deduplication cache.
 * Replaces the flat data/processed_jobs.json file.
 *
 * Features:
 *  - Atomic writes (SQLite WAL mode)
 *  - O(1) lookup by job_id
 *  - Automatic TTL cleanup (removes entries older than 90 days on init)
 *  - One-time migration from processed_jobs.json → job_cache.db
 *
 * See: docs/ADR-001-dual-pipeline.md
 */

import Database from 'better-sqlite3';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR   = path.resolve(__dirname, '..', 'data');
const DB_PATH    = path.join(DATA_DIR, 'job_cache.db');
const JSON_PATH  = path.join(DATA_DIR, 'processed_jobs.json');
const TTL_DAYS   = 90;

let _db = null;

// ─── Internal: get or create the singleton DB connection ────────────────────
function getDb() {
  if (_db) return _db;

  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });

  _db = new Database(DB_PATH);
  _db.pragma('journal_mode = WAL');   // crash-safe atomic writes
  _db.pragma('synchronous = NORMAL'); // performance vs safety balance

  _db.exec(`
    CREATE TABLE IF NOT EXISTS processed_jobs (
      job_id       TEXT    PRIMARY KEY,
      title        TEXT,
      company      TEXT,
      fit_score    INTEGER DEFAULT -1,
      status       TEXT    DEFAULT 'PENDING',
      error        TEXT,
      processed_at INTEGER NOT NULL  -- Unix timestamp (seconds)
    )
  `);

  return _db;
}

// ─── Public API ──────────────────────────────────────────────────────────────

/**
 * Opens the DB, runs TTL cleanup, and optionally migrates from JSON.
 * Call once at startup before any isProcessed / markProcessed calls.
 */
export function initDB() {
  const db = getDb();

  // TTL cleanup: remove jobs processed more than TTL_DAYS ago
  const cutoff = Math.floor(Date.now() / 1000) - TTL_DAYS * 86400;
  const { changes } = db.prepare('DELETE FROM processed_jobs WHERE processed_at < ?').run(cutoff);
  if (changes > 0) {
    console.log(`🗑️  Job cache: removed ${changes} expired entries (>${TTL_DAYS} days old).`);
  }

  // One-time migration from flat JSON file
  migrateFromJSON();
}

/**
 * Migrates existing processed_jobs.json entries into SQLite (run once).
 * Renames the JSON file to processed_jobs.json.bak after migration.
 */
export function migrateFromJSON() {
  if (!fs.existsSync(JSON_PATH)) return;

  let jsonData = {};
  try {
    jsonData = JSON.parse(fs.readFileSync(JSON_PATH, 'utf8'));
  } catch {
    console.warn('⚠️  Could not parse processed_jobs.json — skipping migration.');
    return;
  }

  const entries = Object.entries(jsonData);
  if (entries.length === 0) return;

  const db = getDb();
  const insert = db.prepare(`
    INSERT OR IGNORE INTO processed_jobs (job_id, title, company, fit_score, status, processed_at)
    VALUES (?, ?, ?, ?, ?, ?)
  `);

  const migrate = db.transaction((rows) => {
    let count = 0;
    for (const [jobId, meta] of rows) {
      const ts = meta.processed_at
        ? Math.floor(new Date(meta.processed_at).getTime() / 1000)
        : Math.floor(Date.now() / 1000);
      insert.run(
        jobId,
        meta.title   || null,
        meta.company || null,
        typeof meta.fit_score === 'number' ? meta.fit_score : -1,
        meta.error ? 'ERROR' : (meta.fit_score >= 0 ? 'PROCESSED' : 'SKIPPED'),
        ts
      );
      count++;
    }
    return count;
  });

  const count = migrate(entries);
  console.log(`✅ Job cache: migrated ${count} entries from processed_jobs.json → job_cache.db`);

  // Rename the old file so we don't re-migrate next time
  fs.renameSync(JSON_PATH, JSON_PATH + '.bak');
  console.log(`   Old file archived as: data/processed_jobs.json.bak`);
}

/**
 * Returns true if this job has already been processed (exists in the DB).
 * @param {string} jobId
 * @returns {boolean}
 */
export function isProcessed(jobId) {
  const db = getDb();
  const row = db.prepare('SELECT 1 FROM processed_jobs WHERE job_id = ?').get(jobId);
  return !!row;
}

/**
 * Records a job as processed.
 * @param {string} jobId
 * @param {Object} meta  — { title, company, fit_score, status, error }
 */
export function markProcessed(jobId, meta = {}) {
  const db = getDb();
  db.prepare(`
    INSERT OR REPLACE INTO processed_jobs (job_id, title, company, fit_score, status, error, processed_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(
    jobId,
    meta.title   || null,
    meta.company || null,
    typeof meta.fit_score === 'number' ? meta.fit_score : -1,
    meta.status  || 'PROCESSED',
    meta.error   || null,
    Math.floor(Date.now() / 1000)
  );
}

/**
 * Returns all processed job records (useful for the Web Control Center tracker).
 * @returns {Array}
 */
export function getAllProcessed() {
  const db = getDb();
  return db.prepare(`
    SELECT job_id, title, company, fit_score, status, error,
           datetime(processed_at, 'unixepoch') AS processed_at
    FROM processed_jobs
    ORDER BY processed_at DESC
  `).all();
}

/**
 * Deletes a job record by ID (primarily used for test cleanup).
 * @param {string} jobId
 */
export function removeProcessed(jobId) {
  const db = getDb();
  db.prepare('DELETE FROM processed_jobs WHERE job_id = ?').run(jobId);
}
