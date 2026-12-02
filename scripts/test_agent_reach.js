/**
 * scripts/test_agent_reach.js
 * Unit + live CLI smoke tests for scrapers/agent_reach_scraper.js
 * Run: node scripts/test_agent_reach.js
 */
import {
  checkAgentReachStatus,
  isExpiredPosting,
  normaliseExaLinkedInItem,
  scrapeLinkedInWebFallback,
} from '../scrapers/agent_reach_scraper.js';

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

console.log('\n🧪 Testing Agent Reach Integration (scrapers/agent_reach_scraper.js)...\n');

// 1. Expired posting filter unit checks
assert('Detects English closed job banner', isExpiredPosting('Some text\nNo longer accepting applications\nmore'));
assert('Detects Arabic closed job banner', isExpiredPosting('لم نعد نقبل طلبات التقدم'));
assert('Detects French closed job banner', isExpiredPosting('Les candidatures ne sont plus acceptées'));
assert('Does not flag active job text', !isExpiredPosting('# Software Engineer\nApply now on LinkedIn'));

// 2. Exa item normalisation
const sampleItem = {
  url: 'https://ma.linkedin.com/jobs/view/software-engineer-at-acme-corp-1234567890?trk=public',
  title: 'Software Engineer at Acme Corp | LinkedIn',
  text: '# Software Engineer\n\nBuild distributed Python & Node pipelines in Casablanca.',
};
const normalised = normaliseExaLinkedInItem(sampleItem, 'Morocco');
assert('Normalised ID uses LinkedIn numeric ID', normalised.id === 'agentreach_web_1234567890');
assert('Normalised URL strips query params', normalised.job_url === 'https://ma.linkedin.com/jobs/view/software-engineer-at-acme-corp-1234567890');
assert('Normalised title extracted from H1', normalised.job_title === 'Software Engineer');
assert('Normalised company extracted from slug', normalised.company_name === 'Acme Corp');
assert('Normalised source tagged AgentReach:Web', normalised.source === 'AgentReach:Web');

// 3. Live CLI status via `agent-reach doctor`
const status = await checkAgentReachStatus();
console.log('  ℹ️  Status:', JSON.stringify(status));
assert('agent-reach binary detected', status.installed === true);
assert('agent-reach version reported', status.version !== 'N/A' && status.version !== 'unknown');
assert('linkedin channel is added', status.linkedinAdded === true);

// 4. Live non-login Web Search fallback smoke test
const webJobs = await scrapeLinkedInWebFallback({ query: 'Software Engineer', location: 'Morocco', limit: 3 });
assert('scrapeLinkedInWebFallback returns an array', Array.isArray(webJobs));
assert('No expired jobs slipped through filter', webJobs.every((j) => !isExpiredPosting(j.job_description)));
console.log(`  ℹ️  Live active Exa LinkedIn jobs found: ${webJobs.length}`);

console.log(`\n📊 Results: ${passed} passed, ${failed} failed\n`);
if (failed > 0) process.exit(1);
