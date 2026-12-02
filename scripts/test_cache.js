/**
 * scripts/test_cache.js
 * Quick smoke test for the SQLite job cache (src/jobCache.js).
 * Run: node scripts/test_cache.js
 */
import { initDB, isProcessed, markProcessed, getAllProcessed, removeProcessed } from '../src/jobCache.js';

let passed = 0;
let failed = 0;

function assert(label, condition) {
  if (condition) {
    console.log(`  ✅ ${label}`);
    passed++;
  } else {
    console.error(`  ❌ ${label}`);
    failed++;
  }
}

console.log('\n🧪 Testing SQLite Job Cache (src/jobCache.js)...\n');

// 1. Init
initDB();
assert('initDB() runs without throwing', true);

// 2. Fresh job is not processed
const testId = `test_job_${Date.now()}`;
assert('New job ID is not in cache', !isProcessed(testId));

// 3. Mark it and check again
markProcessed(testId, { title: 'Test Engineer', company: 'ACME', fit_score: 75, status: 'PROCESSED' });
assert('After markProcessed, job is found in cache', isProcessed(testId));

// 4. Idempotent: marking again doesn't throw
try {
  markProcessed(testId, { title: 'Test Engineer', company: 'ACME', fit_score: 75 });
  assert('Double markProcessed is idempotent (no crash)', true);
} catch (e) {
  assert(`Double markProcessed threw: ${e.message}`, false);
}

// 5. getAllProcessed includes our test entry
const all = getAllProcessed();
assert('getAllProcessed returns array', Array.isArray(all));
assert('getAllProcessed includes our test job', all.some(r => r.job_id === testId));

// 6. Error-status job
const errId = `test_error_${Date.now()}`;
markProcessed(errId, { title: 'Bad Job', company: 'Corp', fit_score: -1, status: 'ERROR', error: 'AI parse failed' });
assert('Error-status job is marked processed', isProcessed(errId));

// 7. Cleanup test records so production DB stays clean
removeProcessed(testId);
removeProcessed(errId);
assert('Test records cleaned up from cache', !isProcessed(testId) && !isProcessed(errId));

console.log(`\n📊 Results: ${passed} passed, ${failed} failed\n`);
if (failed > 0) process.exit(1);
