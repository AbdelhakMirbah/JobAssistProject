import fs from 'fs';
import path from 'path';
import dotenv from 'dotenv';
import puppeteer from 'puppeteer';
import { scrapeJobs } from 'ts-jobspy';
import { renderCvHtml, renderCoverLetterHtml, fitCvPageToA4 } from '../scripts/render_html.js';
import { fetchAllMoroccanBoardJobs } from './moroccan_scrapers.js';
import { initDB, isProcessed, markProcessed } from '../src/jobCache.js';
import { extractJSON, validateAiResponse } from '../src/aiUtils.js';
import { fetchLinkedInJobsForAllTerms, checkAgentReachStatus } from './agent_reach_scraper.js';
import { documentPaths } from '../src/documentNames.js';
import { retryAsync, isTransientError } from '../src/retryUtils.js';

dotenv.config();

const GEMINI_API_KEY = process.env.GEMINI_API_KEY;
const TELEGRAM_BOT_TOKEN = process.env.TELEGRAM_BOT_TOKEN;
const TELEGRAM_CHAT_ID = process.env.TELEGRAM_CHAT_ID;
const FIREBASE_DB_URL = process.env.FIREBASE_DATABASE_URL;

const PROFILE_FILE = path.resolve(process.cwd(), 'data/master_profile.json');

// ─── AI Engine Configuration (Gemini Cloud or Local Ollama) ────────────────
const AI_PROVIDER = process.env.AI_PROVIDER || 'ollama'; // 'ollama' | 'gemini'
const GEMINI_MODEL = process.env.GEMINI_MODEL || 'gemini-3.5-flash';
const OLLAMA_HOST = process.env.OLLAMA_HOST || 'http://localhost:11434';
const OLLAMA_MODEL = process.env.OLLAMA_MODEL || 'mistral';


/**
 * Fetches targeted tech jobs using ts-jobspy (Indeed / LinkedIn scraper)
 * with automatic fallback to public APIs (Arbeitnow).
 */
export async function fetchTargetTechJobs() {
  const targetLocation = process.env.JOB_LOCATION || 'Morocco';
  const targetCountry = (process.env.JOB_COUNTRY || 'morocco').toLowerCase();
  const customTerms = process.env.JOB_SEARCH_TERMS
    ? process.env.JOB_SEARCH_TERMS.split(',').map(s => s.trim())
    : [
        'Junior Software Engineer',
        'Software Engineer',
        'Junior Data Engineer',
        'Data Engineer',
        'Développeur Full Stack',
        'Développeur Mobile'
      ];

  const excludeKeywords = [
    'lead', 'principal', 'head of', 'director', 'vp ', 'cto', 'architect',
    'sales', 'marketing', 'recruiter', 'hr ', 'stage', 'internship', 'stagiaire'
  ];

  const allJobs = [];
  const seenUrls = new Set();

  console.log(`🌐 Scraping targeted offers via JobSpy (Location: ${targetLocation}, Country: ${targetCountry})...`);

  for (const term of customTerms) {
    try {
      console.log(`   🔍 Searching: "${term}"...`);
      const res = await scrapeJobs({
        sites: ['indeed'],
        searchTerm: term,
        location: targetLocation,
        country: targetCountry,
        resultsWanted: 5,
        verbose: 0
      });

      for (const job of (res.jobs || [])) {
        if (!job.title || !job.jobUrl) continue;
        if (seenUrls.has(job.jobUrl)) continue;

        const titleLower = job.title.toLowerCase();
        // Skip explicitly senior / non-matching roles
        if (excludeKeywords.some(kw => titleLower.includes(kw))) continue;

        seenUrls.add(job.jobUrl);
        allJobs.push({
          id: `job_${(job.id || job.jobUrl).replace(/[^a-zA-Z0-9_-]/g, '_').slice(-40)}`,
          source: job.site ? `JobSpy:${job.site}` : 'JobSpy',
          job_title: job.title,
          company_name: job.company || 'Entreprise Confidentielle',
          company_location: job.location || targetLocation,
          job_url: job.jobUrl,
          job_description: (job.description || '')
            .replace(/<[^>]+>/g, ' ')
            .replace(/\s+/g, ' ')
            .trim()
        });
      }
    } catch (err) {
      console.warn(`   ⚠️ JobSpy query "${term}" notice:`, err.message);
    }
  }

  // Fallback to Arbeitnow API if JobSpy returned no jobs
  if (allJobs.length === 0) {
    console.log('   ⚠️ JobSpy returned 0 jobs, falling back to public board...');
    try {
      const res = await fetch('https://www.arbeitnow.com/api/job-board-api');
      if (res.ok) {
        const data = await res.json();
        const items = data.data || [];
        const fallbackTarget = ['data', 'software', 'python', 'developer', 'engineer', 'web', 'mobile'];
        for (const job of items) {
          const title = (job.title || '').toLowerCase();
          if (excludeKeywords.some(kw => title.includes(kw))) continue;
          if (!fallbackTarget.some(kw => title.includes(kw))) continue;
          allJobs.push({
            id: `job_${job.slug}`,
            source: 'TechBoard',
            job_title: job.title,
            company_name: job.company_name,
            company_location: job.remote ? `${job.location} (Remote)` : job.location,
            job_url: job.url,
            job_description: (job.description || '')
              .replace(/<[^>]+>/g, ' ')
              .replace(/\s+/g, ' ')
              .trim()
          });
        }
      }
    } catch (err) {
      console.error('❌ Fallback scraper error:', err.message);
    }
  }

  console.log(`📋 JobSpy/Arbeitnow: ${allJobs.length} matching job postings found.`);

  // ── Moroccan job boards (Rekrute, Emploi.ma, Bayt) ──────────────────────
  console.log('\n🌍 Scraping Moroccan job boards (Rekrute, Emploi.ma, Bayt)...');
  try {
    const moroccanJobs = await fetchAllMoroccanBoardJobs();
    for (const job of moroccanJobs) {
      if (seenUrls.has(job.job_url)) continue;
      seenUrls.add(job.job_url);
      allJobs.push(job);
    }
    console.log(`📋 Moroccan boards added ${moroccanJobs.length} additional offer(s).`);
  } catch (err) {
    console.warn('   ⚠️ Moroccan boards error:', err.message);
  }

  // ── Agent Reach: LinkedIn scraping ──────────────────────────────────────────
  console.log('\n🔗 Scraping LinkedIn via Agent Reach...');
  try {
    const arStatus = await checkAgentReachStatus();
    if (!arStatus.installed) {
      console.log(`   ⚠️ Agent Reach not installed (${arStatus.error || 'binary not found'}). Skipping LinkedIn.`);
    } else {
      const linkedinJobs = await fetchLinkedInJobsForAllTerms(customTerms, targetLocation, 5);
      let linkedinNew = 0;
      for (const job of linkedinJobs) {
        if (!job.job_url || seenUrls.has(job.job_url)) continue;
        const titleLower = job.job_title.toLowerCase();
        if (excludeKeywords.some(kw => titleLower.includes(kw))) continue;
        seenUrls.add(job.job_url);
        allJobs.push(job);
        linkedinNew++;
      }
      console.log(`📋 Agent Reach LinkedIn: ${linkedinNew} new offer(s) added.`);
    }
  } catch (err) {
    console.warn(`   ⚠️ Agent Reach LinkedIn error: ${err.message}`);
  }

  console.log(`\n📊 Total unique offers: ${allJobs.length} jobs across all sources.`);
  return allJobs;
}

/**
 * Calls Gemini API directly with the chosen efficient model.
 * Retries up to 3 times with exponential backoff on temporary rate limits (429/503).
 */
async function callGemini(prompt) {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent?key=${GEMINI_API_KEY}`;
  const maxAttempts = 3;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: {
            responseMimeType: 'application/json',
            temperature: 0.25
          }
        })
      });

      if (res.ok) {
        const data = await res.json();

        // Detect empty candidates array (model refused / safety block / recitation)
        if (!data.candidates || data.candidates.length === 0) {
          const blockReason = data.promptFeedback?.blockReason || 'UNKNOWN';
          throw new Error(`Gemini returned no candidates (blockReason: ${blockReason})`);
        }

        const candidate = data.candidates[0];
        const finishReason = candidate.finishReason || 'UNKNOWN';

        // Treat SAFETY / RECITATION / OTHER finish reasons as non-retryable failures
        if (finishReason !== 'STOP' && finishReason !== 'MAX_TOKENS') {
          throw new Error(`Gemini blocked output (finishReason: ${finishReason})`);
        }

        const text = candidate.content?.parts?.[0]?.text;
        if (!text || text.trim() === '') {
          throw new Error(`Gemini returned empty text (finishReason: ${finishReason})`);
        }

        // Strip markdown code fences if model ignored responseMimeType
        const cleaned = text.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
        return JSON.parse(cleaned);
      }

      if (res.status === 429 || res.status === 503) {
        if (attempt === maxAttempts) {
          throw new Error(`Gemini rate limit exceeded (HTTP ${res.status}) after ${maxAttempts} attempts`);
        }
        const waitMs = attempt * 5000;
        console.log(`   ⏳ Gemini busy (HTTP ${res.status}), waiting ${waitMs / 1000}s (attempt ${attempt}/${maxAttempts})...`);
        await new Promise(r => setTimeout(r, waitMs));
        continue;
      }

      const body = await res.text();
      throw new Error(`HTTP ${res.status}: ${body.slice(0, 200)}`);

    } catch (err) {
      // Non-retryable errors (blocked, empty, JSON parse fail) — re-throw immediately
      const isNonRetryable = err.message.includes('blockReason') ||
        err.message.includes('finishReason') ||
        err.message.includes('empty text') ||
        err.message.includes('SyntaxError');

      if (isNonRetryable || attempt >= maxAttempts) {
        throw new Error(`Gemini failed: ${err.message}`);
      }

      console.log(`   ⚠️ Gemini attempt ${attempt} failed (${err.message}), retrying in 3s...`);
      await new Promise(r => setTimeout(r, 3000));
    }
  }
  throw new Error('Gemini API returned no response');
}

/**
 * Calls local Ollama running Mistral 7B (or another local model).
 */
async function callOllama(prompt) {
  const res = await fetch(`${OLLAMA_HOST}/api/generate`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: OLLAMA_MODEL,
      prompt,
      format: 'json',
      stream: false
    })
  });
  if (!res.ok) throw new Error(`Ollama HTTP ${res.status}: ${await res.text()}`);
  const data = await res.json();
  const text = data.response;
  if (!text) throw new Error('Empty response body from Ollama');
  return extractJSON(text);
}

/**
 * Universal AI Caller: Uses Gemini or local Ollama depending on AI_PROVIDER.
 * Automatically falls back to local Ollama if Gemini encounters rate limits or errors.
 */
async function callAi(prompt) {
  if (AI_PROVIDER === 'ollama') {
    return await callOllama(prompt);
  }

  // Primary: Gemini
  try {
    return await callGemini(prompt);
  } catch (geminiErr) {
    console.warn(`   ⚠️ Gemini failed (${geminiErr.message}). Falling back to local Ollama (${OLLAMA_MODEL})...`);
    return await callOllama(prompt);
  }
}

/**
 * Normalizes model/profile text and prevents whitespace-based inconsistencies.
 */
function normaliseText(value = '') {
  return String(value).normalize('NFKC').replace(/\s+/g, ' ').trim();
}

function clampFitScore(value) {
  const score = Number(value);
  return Number.isFinite(score) ? Math.max(0, Math.min(100, Math.round(score))) : 0;
}

function findProfileEntry(aiEntry, entries = []) {
  const aiCompany = normaliseText(aiEntry?.company).toLowerCase();
  const aiTitle = normaliseText(aiEntry?.title).toLowerCase();
  return entries.find(entry => {
    const company = normaliseText(entry.company).toLowerCase();
    const title = normaliseText(entry.title).toLowerCase();
    return (aiCompany && company.includes(aiCompany.split(' ')[0])) ||
      (aiTitle && title.includes(aiTitle.split(' ')[0]));
  });
}

function findProfileProject(aiProject, projects = []) {
  const aiName = normaliseText(aiProject?.name).toLowerCase();
  return projects.find(project => {
    const name = normaliseText(project.name).toLowerCase();
    return aiName && (name.includes(aiName.split(' ')[0]) || aiName.includes(name.split(' ')[0]));
  });
}

function sanitizeTailoredResult(data, job, profile) {
  const aiData = data && typeof data === 'object' ? data : {};
  const isFrench = /\b(nous recherchons|rejoindre|votre profil|expérience|poste|missions|compétences)\b/i.test(job.job_description || '');

  const profileEvidence = [];
  for (const items of Object.values(profile.skills || {})) {
    if (Array.isArray(items)) profileEvidence.push(...items);
  }
  for (const experience of profile.experience || []) {
    profileEvidence.push(experience.title, experience.company);
    profileEvidence.push(...(experience.bullets || []));
  }
  for (const project of profile.projects || []) {
    profileEvidence.push(project.name);
    profileEvidence.push(...(project.tech_stack || []));
  }

  const evidenceText = normaliseText(profileEvidence.join(' ').toLowerCase());
  const matchedKeywords = [];
  const missingKeywords = [];
  const jobText = normaliseText(job.job_description).toLowerCase();
  const keywordCandidates = [
    'Python', 'SQL', 'Docker', 'Kubernetes', 'Apache Kafka', 'Spring Boot', 'Flask',
    'REST API', 'PostgreSQL', 'MySQL', 'Oracle', 'Power BI', 'Git', 'CI/CD', 'Agile',
    'Scrum', 'Java', 'JavaScript', 'TypeScript', 'React', 'ETL', 'Pentaho',
    'Data Warehouse', 'Cloud', 'Firebase', 'Docker', 'Linux', 'TensorFlow', 'ONNX'
  ];

  for (const keyword of keywordCandidates) {
    if (!jobText.includes(keyword.toLowerCase())) continue;
    if (evidenceText.includes(keyword.toLowerCase())) matchedKeywords.push(keyword);
    else missingKeywords.push(keyword);
  }

  const topMatched = matchedKeywords.slice(0, 8);
  const topMissing = missingKeywords.slice(0, 6);

  let summary = normaliseText(aiData.tailored_summary);
  summary = summary
    .replace(/\bI have\b/gi, 'The candidate has')
    .replace(/\bI am\b/gi, 'The candidate is')
    .replace(/\bI would\b/gi, 'The candidate would');

  if (summary.split(/[.!?]+/).filter(Boolean).length < 3) {
    if (isFrench) {
      summary = `${normaliseText(profile.personal?.full_name || 'Le candidat')} possède une formation en ingénierie informatique et des compétences pertinentes pour le poste de ${job.job_title}. ` +
        `L'expérience et les projets sont étayés par des technologies telles que ${topMatched.slice(0, 5).join(', ') || 'les outils mentionnés dans le profil'}. ` +
        `Cette candidature met en évidence les acquis vérifiés du candidat tout en identifiant clairement les compétences nécessitant un développement.`;
    } else {
      summary = `${normaliseText(profile.personal?.full_name || 'The candidate')} is an engineering professional aligned with the ${job.job_title} role. ` +
        `Verified experience and projects demonstrate strengths in ${topMatched.slice(0, 5).join(', ') || 'the profile technologies'}. ` +
        `The profile provides relevant, evidence-based value while remaining honest about skills that require further experience.`;
    }
  }

  const tailoredExperience = [];
  for (const aiEntry of Array.isArray(aiData.tailored_experience) ? aiData.tailored_experience.slice(0, 3) : []) {
    const profileEntry = findProfileEntry(aiEntry, profile.experience || []);
    if (!profileEntry) continue;
    tailoredExperience.push({
      title: profileEntry.title,
      company: profileEntry.company,
      location: profileEntry.location,
      start_date: profileEntry.start_date,
      end_date: profileEntry.end_date,
      bullets: (profileEntry.bullets || profileEntry.bullets_en || []).slice(0, 3)
    });
  }

  const selectedExperienceCompanies = new Set(tailoredExperience.map(entry => entry.company));
  for (const profileEntry of (profile.experience || [])) {
    if (tailoredExperience.length >= 3) break;
    if (selectedExperienceCompanies.has(profileEntry.company)) continue;
    tailoredExperience.push({
      title: profileEntry.title,
      company: profileEntry.company,
      location: profileEntry.location,
      start_date: profileEntry.start_date,
      end_date: profileEntry.end_date,
      bullets: (profileEntry.bullets || profileEntry.bullets_en || []).slice(0, 2)
    });
  }

  const tailoredProjects = [];
  for (const aiProject of Array.isArray(aiData.tailored_projects) ? aiData.tailored_projects.slice(0, 2) : []) {
    const profileProject = findProfileProject(aiProject, profile.projects || []);
    if (!profileProject) continue;
    tailoredProjects.push({
      name: profileProject.name,
      tech_stack: profileProject.tech_stack || [],
      date: profileProject.date,
      description: isFrench
        ? (profileProject.description || profileProject.description_en || '')
        : (profileProject.description_en || profileProject.description || '')
    });
  }

  const selectedProjectNames = new Set(tailoredProjects.map(project => project.name));
  for (const profileProject of (profile.projects || [])) {
    if (tailoredProjects.length >= 2) break;
    if (selectedProjectNames.has(profileProject.name)) continue;
    tailoredProjects.push({
      name: profileProject.name,
      tech_stack: profileProject.tech_stack || [],
      date: profileProject.date,
      description: isFrench
        ? (profileProject.description || profileProject.description_en || '')
        : (profileProject.description_en || profileProject.description || '')
    });
  }

  const coverLetter = aiData.cover_letter && typeof aiData.cover_letter === 'object'
    ? aiData.cover_letter
    : {};
  const paragraphs = Array.isArray(coverLetter.paragraphs)
    ? coverLetter.paragraphs.filter(Boolean).slice(0, 3)
    : [];

  return {
    ...aiData,
    fit_score: clampFitScore(aiData.fit_score),
    matched_keywords: topMatched,
    missing_keywords: topMissing,
    target_headline: normaliseText(job.job_title).slice(0, 80),
    tailored_summary: summary,
    tailored_experience: tailoredExperience,
    tailored_projects: tailoredProjects,
    cover_letter: {
      salutation: coverLetter.salutation || (isFrench ? 'Madame, Monsieur,' : 'Dear Hiring Manager,'),
      paragraphs: paragraphs.length === 3 ? paragraphs : (isFrench
        ? [`Je souhaite proposer ma candidature au poste de ${job.job_title} au sein de ${job.company_name}.`,
           'Mon parcours confirme une bonne maîtrise des compétences techniques pertinentes pour ce poste.',
           'Je reste disponible pour échanger sur ma contribution à vos projets.']
        : [`I am interested in the ${job.job_title} position at ${job.company_name}.`,
           'My profile demonstrates relevant technical skills and project experience for this role.',
           'I would welcome the opportunity to discuss how I can contribute to your team.']),
      complimentary_close: coverLetter.complimentary_close || (isFrench
        ? "Je vous prie d'agréer, Madame, Monsieur, l'expression de mes salutations distinguées."
        : 'Sincerely,')
    }
  };
}

export async function tailorJob(job, profile) {
  console.log(`\n🤖 [AI:${AI_PROVIDER}] Analyzing "${job.job_title}" @ "${job.company_name}"...`);

  // Detect language from job description to write the letter in the right language
  const descLower = job.job_description.toLowerCase();
  const isFrench = descLower.includes('nous recherchons') ||
    descLower.includes('rejoindre') ||
    descLower.includes('votre profil') ||
    descLower.includes('expérience') ||
    descLower.includes('poste');

  const prompt = `ROLE: You are a senior Talent Acquisition Specialist and executive CV strategist specializing in ATS optimization for Software Engineering and Data Engineering roles.

MISSION:
Create the strongest truthful application package for this exact vacancy. Treat the job description as the primary specification and the candidate profile as the only source of facts.

STRICT TRUTH RULES:
1. NEVER invent employers, degrees, dates, certifications, responsibilities, products, metrics, team sizes, percentages, rankings, promotions, or achievements.
2. ONLY use information explicitly present in the candidate profile. You may rephrase and combine facts, but not add unsupported claims.
3. When a requirement is missing or weak, state it honestly in missing_keywords. Do not disguise it as experience.
4. Do not repeat identical bullets or generic buzzwords. Prefer specific technologies, actions, and verified outcomes.
5. Never include first-person phrases such as "I have" in CV fields; keep the CV concise and professional.

JOB-ANALYSIS RULES:
1. Extract and prioritize exact hard-skill keywords, tools, qualifications, certifications, methodologies, seniority signals, and domain terminology from the job description.
2. Analyze the posting for explicit requirements versus preferred or nice-to-have requirements.
3. Use exact job wording in the target headline and summary when it is supported by the profile.
4. Matched skills must be real and evidenced by the profile. Missing skills must be accurate.
5. Fit-score rubric: 90-100 exceptional direct match, 75-89 strong match, 60-74 partial match, 40-59 limited match, 0-39 weak match. Base the score only on real evidence.

ATS CV RULES:
1. target_headline: one compact professional headline containing the role title or closest truthful specialization, ideally 4-8 words.
2. tailored_summary: exactly 3 concise, achievement-oriented sentences. Sentence 1 identifies the candidate and role fit, sentence 2 connects the strongest evidence to the vacancy, and sentence 3 states the most relevant value or direction.
3. tailored_experience: maximum 3 entries. Select only experiences most relevant to the posting. Each entry contains title, company, location, start_date, end_date, and 2-3 crisp bullets.
4. Bullets must start with strong action verbs, emphasize candidate evidence and technologies, and include measurable impact only if it exists in the profile.
5. tailored_projects: maximum 2 entries. Select projects that directly prove required skills. Include name, tech_stack, date, and one concrete result-oriented description.
6. Match the posting language: ${isFrench ? 'write French CV and cover-letter content' : 'write English CV and cover-letter content'} unless the profile contains a clearly better equivalent.

COVER LETTER RULES:
1. Write exactly 3 natural paragraphs in ${isFrench ? 'FRENCH' : 'ENGLISH'}, no clichés, no generic template language, and no unsupported motivation claims.
2. Paragraph 1: specific connection between the vacancy and the candidate's strongest relevant experience.
3. Paragraph 2: 2-3 verified skills or achievements that address the employer's needs.
4. Paragraph 3: concise, confident interest in discussing the role and contribution to the team.
5. Provide a natural salutation and complementary close.

QUALITY CHECK BEFORE RETURNING:
- The headline, summary, experience, projects, and letter align with the job description.
- No unsupported claim or fabricated technology appears.
- Matched keywords are evidenced in the profile.
- Missing keywords are genuinely absent or not clearly evidenced.
- Output contains valid JSON only, with no markdown, comments, code fences, or extra text.

JOB POSTING:
Title: ${job.job_title}
Company: ${job.company_name}
Location: ${job.company_location}
Description:
${job.job_description.substring(0, 3500)}

CANDIDATE PROFILE:
${JSON.stringify(profile, null, 2)}

REQUIRED JSON SCHEMA:
{
  "fit_score": 75,
  "match_summary": "Two honest sentences explaining the strongest evidence and the main gaps.",
  "matched_keywords": ["Exact evidenced keyword 1", "Exact evidenced keyword 2"],
  "missing_keywords": ["Verified missing requirement 1", "Verified missing requirement 2"],
  "target_headline": "Truthful role-specific headline",
  "tailored_summary": "Three concise sentences aligned to the vacancy and grounded in the profile.",
  "tailored_experience": [
    {
      "title": "Exact profile role title",
      "company": "Exact profile company",
      "location": "Exact or equivalent profile location",
      "start_date": "Exact profile date",
      "end_date": "Exact profile date",
      "bullets": ["ATS-aligned action bullet backed by profile evidence."]
    }
  ],
  "tailored_projects": [
    {
      "name": "Exact profile project name",
      "tech_stack": ["Profile technology 1", "Profile technology 2"],
      "date": "Exact profile date",
      "description": "One concise result-oriented description grounded in the profile."
    }
  ],
  "cover_letter": {
    "salutation": "Madame, Monsieur,",
    "paragraphs": ["Paragraph 1", "Paragraph 2", "Paragraph 3"],
    "complimentary_close": "Appropriate professional closing"
  }
}`;

  const rawData = await retryAsync(() => callAi(prompt), { attempts: 3, baseDelayMs: 1000 });
  return sanitizeTailoredResult(rawData, job, profile);
}

/**
 * Renders strict 1-page PDF for CV and 1-page PDF for cover letter using Puppeteer.
 */
export async function renderPdfs(profile, aiData, job, browser) {
  const outputDir = path.resolve(process.cwd(), 'output');
  if (!fs.existsSync(outputDir)) fs.mkdirSync(outputDir, { recursive: true });

  const { cvPdfPath, letterPdfPath } = documentPaths(outputDir, job.company_name, job.id);

  const cvHtml = renderCvHtml(profile, {
    tailored_summary: aiData.tailored_summary,
    target_headline: aiData.target_headline,
    experience: aiData.tailored_experience,
    projects: aiData.tailored_projects
  });

  const letterHtml = renderCoverLetterHtml(profile, {
    company_name: job.company_name,
    job_title: job.job_title,
    company_location: job.company_location,
    target_headline: aiData.target_headline,
    salutation: aiData.cover_letter?.salutation,
    cover_letter_paragraphs: aiData.cover_letter?.paragraphs,
    complimentary_close: aiData.cover_letter?.complimentary_close
  });

  let pageCv;
  let pageLetter;
  try {
    pageCv = await browser.newPage();
    await pageCv.setContent(cvHtml, { waitUntil: 'domcontentloaded' });
    await fitCvPageToA4(pageCv);
    await pageCv.pdf({
      path: cvPdfPath,
      format: 'A4',
      printBackground: true,
      margin: { top: '0mm', right: '0mm', bottom: '0mm', left: '0mm' }
    });

    pageLetter = await browser.newPage();
    await pageLetter.setContent(letterHtml, { waitUntil: 'domcontentloaded' });
    await pageLetter.pdf({
      path: letterPdfPath,
      format: 'A4',
      printBackground: true,
      margin: { top: '0mm', right: '0mm', bottom: '0mm', left: '0mm' }
    });
  } finally {
    if (pageCv) await pageCv.close().catch(() => {});
    if (pageLetter) await pageLetter.close().catch(() => {});
  }

  return { cvPdfPath, letterPdfPath };
}

/**
 * Sends a Telegram notification with inline keyboard + both PDF attachments.
 */
export async function sendTelegramAlert(job, aiData, cvPdfPath, letterPdfPath) {
  if (!TELEGRAM_BOT_TOKEN || !TELEGRAM_CHAT_ID) {
    console.warn('   ⚠️ Telegram not configured, skipping notification.');
    return;
  }

  const scoreEmoji = aiData.fit_score >= 80 ? '🔥' : aiData.fit_score >= 65 ? '✅' : '🟡';
  const missingStr = (aiData.missing_keywords || []).slice(0, 3).join(', ') || 'None';

  const caption =
    `🎯 *Nouvelle Offre Détectée !*\n\n` +
    `🏢 *Entreprise :* ${job.company_name}\n` +
    `💼 *Poste :* ${job.job_title}\n` +
    `📍 *Lieu :* ${job.company_location}\n` +
    `📊 *Score d'Adéquation :* *${aiData.fit_score}%* ${scoreEmoji}\n\n` +
    `💡 *Synthèse :* ${aiData.match_summary}\n\n` +
    `✅ *Points Forts :* ${(aiData.matched_keywords || []).slice(0, 5).join(', ')}\n` +
    `⚠️ *Manquants :* ${missingStr}`;

  const inlineKeyboard = {
    inline_keyboard: [[
      { text: '🔗 Voir l\'Offre', url: job.job_url },
      { text: '✅ Postulé', callback_data: `APPLY:${job.id}` }
    ]]
  };

  // 1. Send summary message
  try {
    const resMsg = await fetch(`https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: TELEGRAM_CHAT_ID,
        text: caption,
        parse_mode: 'Markdown',
        reply_markup: inlineKeyboard
      })
    });
    const jsonMsg = await resMsg.json();
    if (!jsonMsg.ok) {
      console.warn('   ⚠️ Telegram Markdown parse notice, retrying as plain text...');
      await fetch(`https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/sendMessage`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chat_id: TELEGRAM_CHAT_ID,
          text: caption.replace(/[*_`\[\]]/g, ''),
          reply_markup: inlineKeyboard
        })
      });
    }
  } catch (msgErr) {
    console.warn('   ⚠️ Telegram sendMessage error:', msgErr.message);
  }

  // 2. Send CV PDF
  try {
    const cvBuffer = fs.readFileSync(cvPdfPath);
    const formDataCv = new FormData();
    formDataCv.append('chat_id', TELEGRAM_CHAT_ID);
    formDataCv.append('caption', `📄 CV Adapté — ${job.job_title} @ ${job.company_name}`);
    formDataCv.append('document', new Blob([cvBuffer], { type: 'application/pdf' }), path.basename(cvPdfPath));
    await fetch(`https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/sendDocument`, {
      method: 'POST',
      body: formDataCv
    });
  } catch (cvErr) {
    console.warn('   ⚠️ Telegram send CV PDF error:', cvErr.message);
  }

  // 3. Send Cover Letter PDF
  try {
    const letterBuffer = fs.readFileSync(letterPdfPath);
    const formDataLetter = new FormData();
    formDataLetter.append('chat_id', TELEGRAM_CHAT_ID);
    formDataLetter.append('caption', `✉️ Lettre de Motivation — ${job.job_title} @ ${job.company_name}`);
    formDataLetter.append('document', new Blob([letterBuffer], { type: 'application/pdf' }), path.basename(letterPdfPath));
    await fetch(`https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/sendDocument`, {
      method: 'POST',
      body: formDataLetter
    });
  } catch (letterErr) {
    console.warn('   ⚠️ Telegram send Cover Letter PDF error:', letterErr.message);
  }
}

/**
 * Saves the processed application record to Firebase Realtime DB.
 */
export async function saveToFirebase(job, aiData) {
  if (!FIREBASE_DB_URL) return;
  try {
    const cleanId = job.id.replace(/[^a-zA-Z0-9_-]/g, '_');
    await fetch(`${FIREBASE_DB_URL}/applications/${cleanId}.json`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        id: job.id,
        job_title: job.job_title,
        company_name: job.company_name,
        location: job.company_location,
        job_url: job.job_url,
        fit_score: aiData.fit_score,
        match_summary: aiData.match_summary,
        matched_keywords: aiData.matched_keywords || [],
        missing_keywords: aiData.missing_keywords || [],
        status: 'PENDING_REVIEW',
        created_at: new Date().toISOString()
      })
    });
    console.log(`   💾 Saved to Firebase!`);
  } catch (err) {
    console.warn(`   ⚠️ Firebase save failed:`, err.message);
  }
}

/**
 * Main pipeline: Fetch → Score → Tailor → PDF → Telegram → Firebase
 *
 * @param {Object} options
 * @param {number} options.maxJobs    Max jobs to fully process per run (default: 3)
 * @param {number} options.minScore   Minimum fit score to generate PDFs (default: 60)
 */
export async function scrapeAndProcessJobs(options = {}) {
  const maxJobs = options.maxJobs ?? 3;
  const minScore = options.minScore ?? 60;

  const activeModel = AI_PROVIDER === 'ollama' ? OLLAMA_MODEL : GEMINI_MODEL;
  console.log(`🚀 Starting CareerPilot AI (target: ${maxJobs} jobs, threshold: ${minScore}%)`);
  console.log(`   AI Engine : ${AI_PROVIDER.toUpperCase()} (${activeModel})\n`);

  if (AI_PROVIDER === 'gemini' && !GEMINI_API_KEY) {
    console.error('❌ GEMINI_API_KEY not set in .env. Aborting.');
    process.exit(1);
  }

  // ── Initialise SQLite job cache (migrates from JSON on first run) ──────────
  initDB();

  const profile = JSON.parse(fs.readFileSync(PROFILE_FILE, 'utf8'));

  const jobs = await fetchTargetTechJobs();
  const newJobs = jobs.filter(j => !isProcessed(j.id));
  console.log(`✨ ${newJobs.length} unprocessed jobs available.\n`);

  if (newJobs.length === 0) {
    console.log('✅ All jobs already processed. Nothing new today.');
    return;
  }

  // Launch Puppeteer once and reuse across all jobs for efficiency
  const browser = await puppeteer.launch({
    headless: true,
    args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-gpu']
  });

  let successCount = 0;

  try {
    for (const job of newJobs) {
      if (successCount >= maxJobs) break;

      try {
        // Step 1 — AI scoring & tailoring
        let aiData = await tailorJob(job, profile);

        // Safety: validate AI response has required fields
        const { valid, missing } = validateAiResponse(aiData || {});
        if (!aiData || !valid) {
          const msg = `AI response missing required fields: ${missing.join(', ')}`;
          console.warn(`   ⚠️ ${msg}`);
          // Alert via Telegram and skip this job
          if (TELEGRAM_BOT_TOKEN && TELEGRAM_CHAT_ID) {
            await fetch(`https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/sendMessage`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                chat_id: TELEGRAM_CHAT_ID,
                text: `⚠️ AI parse failed for: ${job.job_title} @ ${job.company_name}\n${msg}`
              })
            }).catch(() => {});
          }
          markProcessed(job.id, { title: job.job_title, company: job.company_name, fit_score: -1, status: 'ERROR', error: msg });
          continue;
        }

        const score = Number(aiData.fit_score) || 0;
        console.log(`   📊 Fit Score: ${score}%`);

        // Always record the job as processed (even if below threshold)
        markProcessed(job.id, {
          title: job.job_title,
          company: job.company_name,
          fit_score: score,
          status: score >= minScore ? 'PROCESSED' : 'SKIPPED'
        });

        if (score < minScore) {
          console.log(`   ⚠️ Score (${score}%) < ${minScore}%. Skipped.\n`);
          continue;
        }

        // Step 2 — Render 1-page PDFs
        const { cvPdfPath, letterPdfPath } = await renderPdfs(profile, aiData, job, browser);
        console.log(`   📄 CV: ${path.basename(cvPdfPath)}`);
        console.log(`   ✉️  Letter: ${path.basename(letterPdfPath)}`);

        // Step 3 — Push to Telegram
        await sendTelegramAlert(job, aiData, cvPdfPath, letterPdfPath);
        console.log(`   📱 Sent to Telegram!\n`);

        // Step 4 — Save to Firebase
        await saveToFirebase(job, aiData);

        successCount++;

      } catch (err) {
        const status = isTransientError(err) ? 'RETRYABLE' : 'ERROR';
        console.error(`   ❌ Failed on "${job.job_title}" @ ${job.company_name}: ${err.message} [${status}]\n`);
        markProcessed(job.id, {
          title: job.job_title,
          company: job.company_name,
          fit_score: -1,
          status,
          error: err.message
        });
      }

      // Polite delay between jobs to avoid Gemini rate limits
      await new Promise(r => setTimeout(r, 4000));
    }
  } finally {
    await browser.close();
  }

  console.log(`\n🎉 Done! Processed ${successCount} matching job offer(s).`);
}

// ─── Direct execution ─────────────────────────────────────────────────────────
if (process.argv[1] && process.argv[1].endsWith('multi_job_scraper.js')) {
  const maxJobs = parseInt(process.argv[2] || '3', 10);
  const minScore = parseInt(process.argv[3] || '60', 10);
  scrapeAndProcessJobs({ maxJobs, minScore });
}
