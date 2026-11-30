/**
 * scrapers/agent_reach_scraper.js
 * ─────────────────────────────────────────────────────────────────────────────
 * Job scraper powered by Agent Reach CLI (https://github.com/Panniantong/Agent-Reach)
 *
 * Agent Reach is a free, local CLI tool that gives AI agents access to job
 * boards (LinkedIn, Boss Zhipin) without paid API keys. It outputs strict
 * JSON envelopes so this module just calls the CLI and parses the response.
 *
 * Supports:
 *   - LinkedIn job search (public listings + authenticated if cookies set up)
 *
 * Prerequisites:
 *   1. Install: uv tool install <whl from GitHub releases>
 *   2. Setup:   agent-reach setup
 *   3. Add LinkedIn channel: agent-reach add linkedin   (optional — public works without login)
 *
 * CLI contract (agent-reach v1.6+):
 *   stdout → exactly one JSON object:
 *     { schema_version, ok, channel, action, items: [...], error, meta }
 *   exit 0 = ok, exit 1 = error (still JSON)
 */

import { execFile } from 'child_process';
import { promisify } from 'util';
import path from 'path';

const execFileAsync = promisify(execFile);

// agent-reach binary location (uv installs to ~/.local/bin on macOS)
const AGENT_REACH_PATHS = [
  '/Users/abdelhakmirbah/.local/bin/agent-reach',
  '/opt/homebrew/bin/agent-reach',
  '/usr/local/bin/agent-reach',
  'agent-reach', // fallback: rely on PATH
];

// ─── Helpers ────────────────────────────────────────────────────────────────

/** Find the first working agent-reach binary path */
async function findBinary() {
  for (const p of AGENT_REACH_PATHS) {
    try {
      await execFileAsync(p, ['version'], { timeout: 5000 });
      return p;
    } catch {
      // not found or not executable — try next
    }
  }
  throw new Error(
    'agent-reach binary not found. Install it with:\n' +
    '  uv tool install https://github.com/Panniantong/Agent-Reach/releases/download/v1.6.1/agent_reach-1.6.1-py3-none-any.whl\n' +
    '  agent-reach setup'
  );
}

/** Call the agent-reach CLI and return the parsed JSON envelope */
async function callAgentReach(binary, args, timeoutMs = 60_000) {
  let stdout = '';
  let stderr = '';

  try {
    const result = await execFileAsync(binary, args, {
      timeout: timeoutMs,
      maxBuffer: 10 * 1024 * 1024, // 10 MB
    });
    stdout = result.stdout;
    stderr = result.stderr;
  } catch (err) {
    // execFile throws on non-zero exit code but still gives us stdout
    stdout = err.stdout || '';
    stderr = err.stderr || '';
  }

  if (!stdout.trim()) {
    throw new Error(`agent-reach returned empty output. stderr: ${stderr.slice(0, 300)}`);
  }

  try {
    return JSON.parse(stdout.trim());
  } catch {
    throw new Error(
      `agent-reach output is not valid JSON.\n` +
      `stdout (first 300): ${stdout.slice(0, 300)}\n` +
      `stderr (first 200): ${stderr.slice(0, 200)}`
    );
  }
}

/**
 * Normalise an item from agent-reach LinkedIn response into the standard
 * ScrapedJob shape used by multi_job_scraper.js:
 * { id, source, job_title, company_name, company_location, job_url, job_description }
 */
function normaliseLinkedInItem(item) {
  // agent-reach LinkedIn item shape (v1.6):
  // { title, company, location, url, snippet?, description?, job_id? }
  const url = item.url || item.job_url || '';
  const rawId = item.job_id || item.id || url.split('/').filter(Boolean).pop() || Date.now();
  const id = `agentreach_li_${String(rawId).replace(/[^a-zA-Z0-9_-]/g, '_').slice(-40)}`;

  const description = (item.description || item.snippet || '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  return {
    id,
    source: 'AgentReach:LinkedIn',
    job_title: (item.title || item.job_title || 'Software Role').trim(),
    company_name: (item.company || item.company_name || 'Company').trim(),
    company_location: (item.location || item.company_location || '').trim(),
    job_url: url,
    job_description: description,
  };
}

// ─── Public API ──────────────────────────────────────────────────────────────

/**
 * Check whether agent-reach is installed and LinkedIn channel is available.
 * @returns {{ installed: boolean, linkedinAvailable: boolean, version: string, error?: string }}
 */
export async function checkAgentReachStatus() {
  try {
    const binary = await findBinary();
    const versionEnvelope = await callAgentReach(binary, ['version'], 5000);
    const version = versionEnvelope?.result?.version || versionEnvelope?.version || 'unknown';

    // Check channels
    const channelsEnvelope = await callAgentReach(binary, ['channels', '--json'], 5000);
    const channels = channelsEnvelope?.result?.channels || [];
    const linkedinAvailable = channels.some(
      (c) => c.name === 'linkedin' && c.enabled
    );

    return { installed: true, linkedinAvailable, version };
  } catch (err) {
    return { installed: false, linkedinAvailable: false, version: 'N/A', error: err.message };
  }
}

/**
 * Scrape LinkedIn job listings via agent-reach CLI.
 *
 * @param {Object} options
 * @param {string} options.query     - Search keywords e.g. "Data Engineer"
 * @param {string} options.location  - Location e.g. "Morocco", "Remote"
 * @param {number} options.limit     - Max results (default 10)
 * @returns {Promise<Array>}         - Array of normalised job objects
 */
export async function scrapeLinkedInViaAgentReach({ query, location = 'Morocco', limit = 10 } = {}) {
  if (!query) throw new Error('scrapeLinkedInViaAgentReach: query is required');

  console.log(`🔍 [AgentReach:LinkedIn] Searching "${query}" in "${location}" (max: ${limit})...`);

  let binary;
  try {
    binary = await findBinary();
  } catch (err) {
    console.warn(`   ⚠️ Agent Reach not available: ${err.message}`);
    return [];
  }

  const args = [
    'linkedin', 'jobs',
    query,
    '--location', location,
    '--limit', String(limit),
  ];

  let envelope;
  try {
    envelope = await callAgentReach(binary, args, 60_000);
  } catch (err) {
    console.warn(`   ⚠️ [AgentReach:LinkedIn] CLI call failed: ${err.message}`);
    return [];
  }

  if (!envelope.ok) {
    const code = envelope.error?.code;
    const hint = envelope.error?.hint || envelope.error?.message || JSON.stringify(envelope.error);

    if (code === 'NEED_LOGIN') {
      console.warn(
        `   ⚠️ [AgentReach:LinkedIn] Login required.\n` +
        `      Run once in your terminal: agent-reach login linkedin\n` +
        `      Then log in to LinkedIn in the browser window that opens.`
      );
    } else {
      console.warn(`   ⚠️ [AgentReach:LinkedIn] Search returned ok=false: ${hint}`);
    }
    return [];
  }

  const items = Array.isArray(envelope.items) ? envelope.items : [];
  if (items.length === 0) {
    console.log(`   ℹ️  [AgentReach:LinkedIn] No results for "${query}" in "${location}".`);
    return [];
  }

  const jobs = items
    .filter((item) => item.url || item.job_url)
    .map(normaliseLinkedInItem);

  console.log(`   ✅ [AgentReach:LinkedIn] ${jobs.length} job(s) found for "${query}".`);
  return jobs;
}

/**
 * Fetch the full job description for a single LinkedIn job URL via agent-reach.
 * Falls back gracefully if the channel or login is not available.
 *
 * @param {string} jobUrl - Full LinkedIn job URL
 * @returns {Promise<string>} - Clean plain-text job description (may be empty)
 */
export async function fetchLinkedInJobDescription(jobUrl) {
  let binary;
  try {
    binary = await findBinary();
  } catch {
    return '';
  }

  // Also fix the read action to use proper positional arg
  // Also fix the read action to use proper positional arg
  const args = ['linkedin', 'read', jobUrl];

  try {
    const envelope = await callAgentReach(binary, args, 30_000);
    if (!envelope.ok) return '';

    const item = envelope.items?.[0] || {};
    const desc = (item.description || item.content || item.text || '')
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    return desc;
  } catch {
    return '';
  }
}

/**
 * Convenience: scrape multiple search terms concurrently via agent-reach.
 * Returns de-duplicated results (by job_url).
 *
 * @param {string[]} queries   - Array of search terms
 * @param {string}   location  - Location
 * @param {number}   limitEach - Max per query (default 5)
 * @returns {Promise<Array>}
 */
export async function fetchLinkedInJobsForAllTerms(queries, location = 'Morocco', limitEach = 5) {
  const seenUrls = new Set();
  const allJobs = [];

  // Sequential to be polite (agent-reach is local but LinkedIn rate-limits)
  for (const query of queries) {
    try {
      const jobs = await scrapeLinkedInViaAgentReach({ query, location, limit: limitEach });
      for (const job of jobs) {
        if (!seenUrls.has(job.job_url)) {
          seenUrls.add(job.job_url);
          allJobs.push(job);
        }
      }
      // Polite delay between queries
      await new Promise((r) => setTimeout(r, 1200));
    } catch (err) {
      console.warn(`   ⚠️ [AgentReach] Query "${query}" failed: ${err.message}`);
    }
  }

  return allJobs;
}
