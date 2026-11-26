/**
 * moroccan_scrapers.js
 * ─────────────────────────────────────────────────────────────────────────────
 * Puppeteer-based scrapers for the top Moroccan job boards:
 *  1. Rekrute.com       — #1 Moroccan tech job board
 *  2. Emploi.ma         — Large general board with tech section
 *  3. Bayt.com/Morocco  — MENA-wide board, strong Morocco presence
 *
 * Each scraper returns normalized job objects:
 * { id, source, job_title, company_name, company_location, job_url, job_description }
 */

import puppeteer from 'puppeteer';

const BROWSER_ARGS = [
  '--no-sandbox',
  '--disable-setuid-sandbox',
  '--disable-gpu',
  '--disable-dev-shm-usage',
  '--window-size=1280,800'
];

const TECH_KEYWORDS = [
  'développeur', 'developpeur', 'developer', 'engineer', 'ingénieur',
  'data', 'python', 'javascript', 'react', 'node', 'java', 'mobile',
  'backend', 'frontend', 'fullstack', 'full stack', 'devops', 'cloud',
  'software', 'logiciel', 'web', 'informatique', 'it ', 'bi ', 'sql'
];

const EXCLUDE_KEYWORDS = [
  'lead', 'principal', 'head of', 'director', 'directeur', 'vp ',
  'cto', 'architect', 'sales', 'commercial', 'marketing', 'recruiter',
  'rh ', 'hr ', 'stage', 'internship', 'stagiaire', 'bac+2'
];

function isTechJob(title) {
  const t = title.toLowerCase();
  return TECH_KEYWORDS.some(k => t.includes(k)) &&
    !EXCLUDE_KEYWORDS.some(k => t.includes(k));
}

function slugToId(source, str) {
  return `${source}_${str.replace(/[^a-zA-Z0-9]/g, '_').slice(-40)}`;
}

// ─── 1. REKRUTE.COM ─────────────────────────────────────────────────────────

/**
 * Scrapes Rekrute.com IT/Dev job listings using Puppeteer.
 * Category s=3 = Informatique / Télécoms / Internet
 */
export async function fetchRekruteJobs(browser) {
  const jobs = [];
  const url = 'https://www.rekrute.com/offres.html?s=3&p=1&o=1';

  console.log('   🇲🇦 [Rekrute.com] Scraping IT jobs...');
  try {
    const page = await browser.newPage();
    await page.setUserAgent(
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
    );
    await page.setExtraHTTPHeaders({ 'Accept-Language': 'fr-FR,fr;q=0.9' });
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await page.waitForSelector('.post-id, .job-post, li[data-id]', { timeout: 10000 })
      .catch(() => {}); // don't crash if selector not found

    const rawJobs = await page.evaluate(() => {
      const results = [];

      // Rekrute uses <li> items with job data
      document.querySelectorAll('li.post-id, .job-list li, .offres-liste li').forEach(li => {
        const titleEl = li.querySelector('h2 a, h3 a, .title a, a.titreJob');
        const companyEl = li.querySelector('.company, .entreprise, .nom-entreprise');
        const locationEl = li.querySelector('.location, .ville, .localisation');
        const descEl = li.querySelector('.job-description, .description, p');

        if (!titleEl) return;
        results.push({
          title: titleEl.innerText.trim(),
          url: titleEl.href,
          company: companyEl?.innerText.trim() || 'Entreprise Confidentielle',
          location: locationEl?.innerText.trim() || 'Maroc',
          description: descEl?.innerText.trim() || ''
        });
      });

      return results;
    });

    await page.close();

    for (const j of rawJobs) {
      if (!j.title || !j.url) continue;
      if (!isTechJob(j.title)) continue;
      jobs.push({
        id: slugToId('rekrute', j.url),
        source: 'Rekrute.com',
        job_title: j.title,
        company_name: j.company,
        company_location: j.location,
        job_url: j.url,
        job_description: j.description.slice(0, 2000)
      });
    }
    console.log(`      ✅ Rekrute: ${jobs.length} tech jobs found`);
  } catch (err) {
    console.warn(`      ⚠️ Rekrute scraper error: ${err.message}`);
  }

  return jobs;
}

// ─── 2. EMPLOI.MA ───────────────────────────────────────────────────────────

/**
 * Scrapes Emploi.ma informatique/tech listings.
 */
export async function fetchEmploiMaJobs(browser) {
  const jobs = [];
  const baseUrl = 'https://www.emploi.ma/recherche-jobs-maroc/informatique-telecommunication';

  console.log('   🇲🇦 [Emploi.ma] Scraping IT jobs...');
  try {
    const page = await browser.newPage();
    await page.setUserAgent(
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
    );
    await page.setExtraHTTPHeaders({ 'Accept-Language': 'fr-FR,fr;q=0.9' });
    // Emploi.ma renders with JS — wait for network to idle
    await page.goto(baseUrl, { waitUntil: 'networkidle2', timeout: 40000 });
    // Extra wait for JS rendering
    await new Promise(r => setTimeout(r, 3000));

    const rawJobs = await page.evaluate(() => {
      const results = [];
      // Try multiple possible selectors
      const selectors = [
        '.views-row', '.job-item', 'article.node--type-job',
        '.node--job', '.job-listing', '[class*="job-"]'
      ];
      let items = [];
      for (const sel of selectors) {
        items = [...document.querySelectorAll(sel)];
        if (items.length > 0) break;
      }
      items.forEach(el => {
        const titleEl = el.querySelector('h2 a, h3 a, .field--name-title a, a[href*="/job/"]');
        const companyEl = el.querySelector('[class*="company"], [class*="employer"], [class*="entreprise"]');
        const locationEl = el.querySelector('[class*="location"], [class*="location"], [class*="city"]');
        const descEl = el.querySelector('[class*="description"], p, .field--name-body');

        if (!titleEl) return;
        const href = titleEl.getAttribute('href') || '';
        results.push({
          title: titleEl.innerText.trim(),
          url: href.startsWith('http') ? href : `https://www.emploi.ma${href}`,
          company: companyEl?.innerText.trim() || 'Entreprise Confidentielle',
          location: locationEl?.innerText.trim() || 'Maroc',
          description: descEl?.innerText.trim() || ''
        });
      });
      return results;
    });

    await page.close();

    for (const j of rawJobs) {
      if (!j.title || !j.url) continue;
      if (!isTechJob(j.title)) continue;
      jobs.push({
        id: slugToId('emploima', j.url),
        source: 'Emploi.ma',
        job_title: j.title,
        company_name: j.company,
        company_location: j.location,
        job_url: j.url,
        job_description: j.description.slice(0, 2000)
      });
    }
    console.log(`      ✅ Emploi.ma: ${jobs.length} tech jobs found`);
  } catch (err) {
    console.warn(`      ⚠️ Emploi.ma scraper error: ${err.message}`);
  }

  return jobs;
}

// ─── 3. BAYT.COM / MOROCCO ──────────────────────────────────────────────────

/**
 * Scrapes Bayt.com Morocco tech listings (JSON-LD structured data).
 * Bayt embeds job schema data in the page, making it reliable.
 */
export async function fetchBaytJobs(browser) {
  const jobs = [];
  const searches = [
    'https://www.bayt.com/en/morocco/jobs/software-developer-jobs/',
    'https://www.bayt.com/en/morocco/jobs/data-engineer-jobs/',
  ];

  console.log('   🇲🇦 [Bayt.com] Scraping Morocco tech jobs...');
  for (const url of searches) {
    try {
      const page = await browser.newPage();
      await page.setUserAgent(
        'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
      );
      await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 });
      await page.waitForSelector('[data-job-id], .has-pointer-d, li[data-job-id]', { timeout: 10000 })
        .catch(() => {});

      const rawJobs = await page.evaluate(() => {
        const results = [];
        // Bayt uses li elements with data-job-id
        document.querySelectorAll('li[data-job-id], .media.u-stretch-h').forEach(el => {
          const titleEl = el.querySelector('h2 a, h3 a, [class*="title"] a, a[data-click]');
          const companyEl = el.querySelector('[class*="company"], [class*="employer"]');
          const locationEl = el.querySelector('[class*="location"], [class*="city"]');
          const descEl = el.querySelector('[class*="description"], p.t-small');

          if (!titleEl) return;
          const href = titleEl.getAttribute('href') || '';
          results.push({
            title: titleEl.innerText.trim(),
            url: href.startsWith('http') ? href : `https://www.bayt.com${href}`,
            company: companyEl?.innerText.trim() || 'Entreprise Confidentielle',
            location: locationEl?.innerText.trim() || 'Maroc',
            description: descEl?.innerText.trim() || ''
          });
        });
        return results;
      });

      await page.close();

      for (const j of rawJobs) {
        if (!j.title || !j.url) continue;
        if (!isTechJob(j.title)) continue;
        jobs.push({
          id: slugToId('bayt', j.url),
          source: 'Bayt.com',
          job_title: j.title,
          company_name: j.company,
          company_location: j.location,
          job_url: j.url,
          job_description: j.description.slice(0, 2000)
        });
      }
    } catch (err) {
      console.warn(`      ⚠️ Bayt scraper notice (${url.split('/').at(-2)}): ${err.message}`);
    }
  }

  console.log(`      ✅ Bayt.com: ${jobs.length} tech jobs found`);
  return jobs;
}

// ─── Main export: run all Moroccan scrapers in parallel ──────────────────────

/**
 * Launches a shared Puppeteer browser, runs all 3 Moroccan scrapers in
 * parallel, deduplicates by URL, and returns combined results.
 */
export async function fetchAllMoroccanBoardJobs() {
  const browser = await puppeteer.launch({
    headless: true,
    args: BROWSER_ARGS
  });

  try {
    const [rekrute, emploiMa, bayt] = await Promise.allSettled([
      fetchRekruteJobs(browser),
      fetchEmploiMaJobs(browser),
      fetchBaytJobs(browser)
    ]);

    const all = [
      ...(rekrute.status === 'fulfilled' ? rekrute.value : []),
      ...(emploiMa.status === 'fulfilled' ? emploiMa.value : []),
      ...(bayt.status === 'fulfilled' ? bayt.value : [])
    ];

    // Deduplicate by URL
    const seen = new Set();
    return all.filter(j => {
      if (seen.has(j.job_url)) return false;
      seen.add(j.job_url);
      return true;
    });
  } finally {
    await browser.close();
  }
}
