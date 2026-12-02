/**
 * scrapers/agent_reach_scraper.js
 * ─────────────────────────────────────────────────────────────────────────────
 * Job scraper powered by Agent Reach CLI (https://github.com/Panniantong/Agent-Reach)
 *
 * Strategy:
 *   1. Primary: `agent-reach linkedin jobs <query> --location <loc> --limit <n>`
 *      Works when user has authenticated via `agent-reach login linkedin`.
 *   2. Fast Failover: On `NEED_LOGIN` (or when AGENT_REACH_LINKEDIN_MODE=web),
 *      switches immediately to `agent-reach web search` (Exa backend, ~600ms,
 *      no login needed) filtered to `site:linkedin.com/jobs/view` and drops
 *      expired/closed postings ("No longer accepting applications", etc.).
 *   3. `fetchLinkedInJobDescription(url)`: calls `agent-reach web read` / `linkedin read`.
 */

import { execFile } from 'child_process';
import { promisify } from 'util';
import os from 'os';
import path from 'path';

const execFileAsync = promisify(execFile);

const AGENT_REACH_PATHS = [
  path.join(os.homedir(), '.local', 'bin', 'agent-reach'),
  '/opt/homebrew/bin/agent-reach',
  '/usr/local/bin/agent-reach',
  'agent-reach',
];

const CLOSED_JOB_PATTERNS = [
  /no longer accepting applications/i,
  /لم نعد نقبل طلبات التقدم/,
  /les candidatures ne sont plus accept[ée]es/i,
  /n['’]accepte plus de candidatures/i,
];

// ─── Helpers ────────────────────────────────────────────────────────────────

/** Find the first working agent-reach binary path */
export async function findBinary() {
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
      maxBuffer: 10 * 1024 * 1024,
    });
    stdout = result.stdout;
    stderr = result.stderr;
  } catch (err) {
    // execFile throws on non-zero exit code but still provides stdout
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

/** Remove directional marks & extra whitespace from titles/names */
function cleanText(str = '') {
  return str.replace(/[\u200e\u200f\u202a-\u202e]/g, '').replace(/\s+/g, ' ').trim();
}

/** Check if posting text clearly indicates applications are closed */
export function isExpiredPosting(text = '') {
  return CLOSED_JOB_PATTERNS.some((re) => re.test(text));
}

/**
 * Normalise an item from `agent-reach linkedin jobs` into the standard
 * ScrapedJob shape used by multi_job_scraper.js.
 */
function normaliseLinkedInItem(item) {
  const url = (item.url || item.job_url || '').split('?')[0];
  const rawId = item.job_id || item.id || url.split('/').filter(Boolean).pop() || Date.now();
  const id = `agentreach_li_${String(rawId).replace(/[^a-zA-Z0-9_-]/g, '_').slice(-40)}`;

  const description = cleanText(
    (item.description || item.snippet || item.text || '').replace(/<[^>]+>/g, ' ')
  );

  return {
    id,
    source: 'AgentReach:LinkedIn',
    job_title: cleanText(item.title || item.job_title || 'Software Role'),
    company_name: cleanText(item.company || item.company_name || 'Company'),
    company_location: cleanText(item.location || item.company_location || ''),
    job_url: url,
    job_description: description,
  };
}

/**
 * Normalise a LinkedIn job item returned by `agent-reach web search` (Exa backend).
 * Parses title, company, and location from markdown heading / page title / URL slug.
 */
export function normaliseExaLinkedInItem(item, defaultLocation = 'Morocco') {
  const url = (item.url || '').split('?')[0];
  const text = item.text || '';
  const pageTitle = cleanText(item.title || '');

  // Extract numeric job ID from /jobs/view/...-1234567890 or /jobs/view/1234567890/
  const idMatch = url.match(/(\d{6,})\/?$/);
  const rawId = idMatch ? idMatch[1] : url.split('/').filter(Boolean).pop() || Date.now();
  const id = `agentreach_web_${String(rawId).replace(/[^a-zA-Z0-9_-]/g, '_').slice(-40)}`;

  // 1. Job title: prefer H1 markdown `# Title` inside page text
  let jobTitle = '';
  const h1Match = text.match(/^#\s+(.+)$/m);
  if (h1Match) {
    jobTitle = cleanText(h1Match[1]);
  }
  if (!jobTitle) {
    jobTitle = pageTitle
      .replace(/\s*\|\s*(LinkedIn.*|وظائف LinkedIn)$/i, '')
      .replace(/\s+at\s+.+$/i, '')
      .trim() || 'Software Role';
  }

  // 2. Company name: check URL slug `...-at-<company>-<id>` or English/French/Arabic title patterns
  let companyName = '';
  const slugAtMatch = url.match(/-at-([a-z0-9-]+)-\d+\/?$/i);
  if (slugAtMatch) {
    companyName = slugAtMatch[1]
      .split('-')
      .map((w) => (w.length <= 3 ? w.toUpperCase() : w[0].toUpperCase() + w.slice(1)))
      .join(' ');
  }
  if (!companyName) {
    const enHiring = pageTitle.match(/^(.+?)\s+hiring\s+/i);
    const frHiring = pageTitle.match(/^(.+?)\s+recrute\s+/i);
    const arHiring = pageTitle.match(/تقوم شركة\s+(.+?)\s+بالتوظيف/);
    const atPattern = pageTitle.match(/\s+(?:at|chez|في)\s+([^—|\n]+?)(?:\s*[—|]|$)/i);
    if (enHiring) companyName = cleanText(enHiring[1]);
    else if (frHiring) companyName = cleanText(frHiring[1]);
    else if (arHiring) companyName = cleanText(arHiring[1]);
    else if (atPattern) companyName = cleanText(atPattern[1]);
  }
  if (!companyName) companyName = 'Entreprise Confidentielle';

  return {
    id,
    source: 'AgentReach:Web',
    job_title: jobTitle,
    company_name: companyName,
    company_location: defaultLocation,
    job_url: url,
    job_description: cleanText(text.replace(/<[^>]+>/g, ' ')),
  };
}

// ─── Public API ──────────────────────────────────────────────────────────────

/**
 * Check whether agent-reach is installed and LinkedIn channel status via `doctor`.
 * @returns {Promise<{ installed: boolean, linkedinAdded: boolean, linkedinStatus: string, version: string, error?: string }>}
 */
export async function checkAgentReachStatus() {
  try {
    const binary = await findBinary();
    const doctorEnvelope = await callAgentReach(binary, ['doctor'], 15_000);
    const version = doctorEnvelope?.result?.version || 'unknown';
    const channels = doctorEnvelope?.result?.channels || [];
    const li = channels.find((c) => c.channel === 'linkedin');
    const linkedinStatus = li?.status || 'not_added';

    return {
      installed: true,
      linkedinAdded: !!li && linkedinStatus !== 'not_added',
      linkedinStatus,
      version,
    };
  } catch (err) {
    return {
      installed: false,
      linkedinAdded: false,
      linkedinStatus: 'unavailable',
      version: 'N/A',
      error: err.message,
    };
  }
}

/**
 * Scrape LinkedIn job listings via `agent-reach linkedin jobs`.
 * Returns `{ jobs, needLogin }` so callers can fail-fast when not logged in.
 */
export async function scrapeLinkedInViaAgentReach({ query, location = 'Morocco', limit = 10 } = {}) {
  if (!query) throw new Error('scrapeLinkedInViaAgentReach: query is required');

  console.log(`🔍 [AgentReach:LinkedIn] Searching "${query}" in "${location}" (max: ${limit})...`);

  let binary;
  try {
    binary = await findBinary();
  } catch (err) {
    console.warn(`   ⚠️ Agent Reach not available: ${err.message}`);
    return { jobs: [], needLogin: false };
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
    return { jobs: [], needLogin: false };
  }

  if (!envelope.ok) {
    const code = envelope.error?.code;
    const hint = envelope.error?.hint || envelope.error?.message || JSON.stringify(envelope.error);

    if (code === 'NEED_LOGIN') {
      console.warn(
        `   ⚠️ [AgentReach:LinkedIn] Login required for native LinkedIn search.\n` +
        `      Run once: agent-reach login linkedin`
      );
      return { jobs: [], needLogin: true };
    }
    console.warn(`   ⚠️ [AgentReach:LinkedIn] Search returned ok=false: ${hint}`);
    return { jobs: [], needLogin: false };
  }

  const items = Array.isArray(envelope.items) ? envelope.items : [];
  if (items.length === 0) {
    console.log(`   ℹ️  [AgentReach:LinkedIn] No results for "${query}" in "${location}".`);
    return { jobs: [], needLogin: false };
  }

  const jobs = items
    .filter((item) => item.url || item.job_url)
    .map(normaliseLinkedInItem);

  console.log(`   ✅ [AgentReach:LinkedIn] ${jobs.length} job(s) found for "${query}".`);
  return { jobs, needLogin: false };
}

/**
 * Fallback: Search public LinkedIn job pages via `agent-reach web search` (Exa backend).
 * Works without login and skips closed/expired job offers.
 */
export async function scrapeLinkedInWebFallback({ query, location = 'Morocco', limit = 5 } = {}) {
  if (!query) throw new Error('scrapeLinkedInWebFallback: query is required');

  let binary;
  try {
    binary = await findBinary();
  } catch {
    return [];
  }

  const searchQuery = `${query} ${location} site:linkedin.com/jobs/view`;
  const args = ['web', 'search', searchQuery, '--limit', String(limit)];

  try {
    const envelope = await callAgentReach(binary, args, 20_000);
    if (!envelope.ok || !Array.isArray(envelope.items)) return [];

    const jobs = [];
    for (const item of envelope.items) {
      const url = item.url || '';
      if (!/linkedin\.com\/jobs\/view\//i.test(url)) continue;
      if (isExpiredPosting(item.text || '')) continue;
      jobs.push(normaliseExaLinkedInItem(item, location));
    }

    if (jobs.length > 0) {
      console.log(`   ✅ [AgentReach:Web] ${jobs.length} active LinkedIn offer(s) for "${query}".`);
    }
    return jobs;
  } catch (err) {
    console.warn(`   ⚠️ [AgentReach:Web] Search failed for "${query}": ${err.message}`);
    return [];
  }
}

/**
 * Fetch the full job description for a single LinkedIn job URL via agent-reach.
 * Tries `web read` first for public pages, then `linkedin read`.
 */
export async function fetchLinkedInJobDescription(jobUrl) {
  let binary;
  try {
    binary = await findBinary();
  } catch {
    return '';
  }

  for (const args of [['web', 'read', jobUrl], ['linkedin', 'read', jobUrl]]) {
    try {
      const envelope = await callAgentReach(binary, args, 30_000);
      if (!envelope.ok) continue;

      const item = envelope.items?.[0] || {};
      const desc = cleanText(
        (item.description || item.content || item.text || '').replace(/<[^>]+>/g, ' ')
      );
      if (desc) return desc;
    } catch {
      // try next reader
    }
  }
  return '';
}

/**
 * Scrape multiple search terms via Agent Reach.
 * Automatically fails over from `linkedin jobs` to `web search` on NEED_LOGIN
 * so unauthenticated runs never waste time repeating failing browser searches.
 */
export async function fetchLinkedInJobsForAllTerms(queries, location = 'Morocco', limitEach = 5) {
  const mode = (process.env.AGENT_REACH_LINKEDIN_MODE || 'auto').toLowerCase(); // 'auto' | 'web' | 'cli'
  const seenUrls = new Set();
  const allJobs = [];
  let useWebFallback = mode === 'web';

  for (const query of queries) {
    try {
      let jobs = [];

      if (!useWebFallback) {
        const res = await scrapeLinkedInViaAgentReach({ query, location, limit: limitEach });
        jobs = res.jobs;

        if (res.needLogin) {
          if (mode === 'cli') {
            console.warn('   ⏭️  Skipping remaining LinkedIn CLI queries (AGENT_REACH_LINKEDIN_MODE=cli requires login).');
            break;
          }
          console.log('   🔄 Switching remaining queries to Agent Reach Web Search (no login needed)...');
          useWebFallback = true;
          jobs = await scrapeLinkedInWebFallback({ query, location, limit: limitEach });
        }
      } else {
        jobs = await scrapeLinkedInWebFallback({ query, location, limit: limitEach });
      }

      for (const job of jobs) {
        if (job.job_url && !seenUrls.has(job.job_url)) {
          seenUrls.add(job.job_url);
          allJobs.push(job);
        }
      }

      await new Promise((r) => setTimeout(r, useWebFallback ? 400 : 1200));
    } catch (err) {
      console.warn(`   ⚠️ [AgentReach] Query "${query}" failed: ${err.message}`);
    }
  }

  return allJobs;
}
