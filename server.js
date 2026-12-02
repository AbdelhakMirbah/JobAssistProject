import http from 'http';
import fs from 'fs';
import path from 'path';
import url from 'url';
import { spawn } from 'child_process';
import dotenv from 'dotenv';
import puppeteer from 'puppeteer';
import { tailorJob, renderPdfs, sendTelegramAlert, saveToFirebase } from './scrapers/multi_job_scraper.js';
import { generatePreview } from './scripts/generate_preview.js';
import { initDB, getAllProcessed, markProcessed } from './src/jobCache.js';

dotenv.config();
initDB();

const __dirname = path.resolve();
const PORT = process.env.PORT || 3333;
const PUBLIC_DIR = path.join(__dirname, 'public');
const OUTPUT_DIR = path.join(__dirname, 'output');
const DATA_DIR = path.join(__dirname, 'data');
const PROFILE_FILE = path.join(DATA_DIR, 'master_profile.json');
const ENV_FILE = path.join(__dirname, '.env');

// Active background pipeline process state
let activeProcess = null;
const sseClients = new Set();
let logBuffer = [];
const MAX_LOG_BUFFER = 2000;

function broadcastLog(data) {
  const line = typeof data === 'string' ? data : JSON.stringify(data);
  logBuffer.push(line);
  if (logBuffer.length > MAX_LOG_BUFFER) logBuffer.shift();

  const msg = `data: ${JSON.stringify({ type: 'log', line })}\n\n`;
  for (const client of sseClients) {
    try {
      client.write(msg);
    } catch {
      sseClients.delete(client);
    }
  }
}

function broadcastStatus(status, details = {}) {
  const msg = `data: ${JSON.stringify({ type: 'status', status, details })}\n\n`;
  for (const client of sseClients) {
    try {
      client.write(msg);
    } catch {
      sseClients.delete(client);
    }
  }
}

function getMimeType(filePath) {
  const ext = path.extname(filePath).toLowerCase();
  const map = {
    '.html': 'text/html; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.js': 'application/javascript; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.pdf': 'application/pdf',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.svg': 'image/svg+xml',
    '.ico': 'image/x-icon',
    '.txt': 'text/plain; charset=utf-8'
  };
  return map[ext] || 'application/octet-stream';
}

function readJsonFile(filePath, defaultVal = {}) {
  if (!fs.existsSync(filePath)) return defaultVal;
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch {
    return defaultVal;
  }
}

function writeJsonFile(filePath, data) {
  fs.writeFileSync(filePath, JSON.stringify(data, null, 2), 'utf8');
}

// Read body helper
function parseBody(req) {
  return new Promise((resolve, reject) => {
    let body = '';
    req.on('data', chunk => {
      body += chunk;
      if (body.length > 5 * 1024 * 1024) {
        req.destroy();
        reject(new Error('Payload too large'));
      }
    });
    req.on('end', () => {
      try {
        resolve(body ? JSON.parse(body) : {});
      } catch (err) {
        reject(err);
      }
    });
    req.on('error', reject);
  });
}

function sendJson(res, statusCode, data) {
  res.writeHead(statusCode, {
    'Content-Type': 'application/json',
    'Access-Control-Allow-Origin': '*',
    'Cache-Control': 'no-cache'
  });
  res.end(JSON.stringify(data));
}

const server = http.createServer(async (req, res) => {
  const parsedUrl = url.parse(req.url, true);
  const pathname = parsedUrl.pathname;
  const method = req.method;

  // Handle CORS preflight
  if (method === 'OPTIONS') {
    res.writeHead(204, {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type'
    });
    return res.end();
  }

  try {
    // ─── SSE Stream for Live Runner Logs ──────────────────────────────────────
    if (pathname === '/api/run/stream' && method === 'GET') {
      res.writeHead(200, {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache',
        'Connection': 'keep-alive',
        'Access-Control-Allow-Origin': '*'
      });
      res.write(': keepalive\n\n');

      // Send recent history buffer
      for (const line of logBuffer) {
        res.write(`data: ${JSON.stringify({ type: 'log', line })}\n\n`);
      }

      // Send initial status
      res.write(`data: ${JSON.stringify({
        type: 'status',
        status: activeProcess ? 'running' : 'idle'
      })}\n\n`);

      sseClients.add(res);
      req.on('close', () => sseClients.delete(res));
      return;
    }

    // ─── API: Run Pipeline ────────────────────────────────────────────────────
    if (pathname === '/api/run' && method === 'POST') {
      if (activeProcess) {
        return sendJson(res, 409, { error: 'CareerPilot AI is already running' });
      }

      const body = await parseBody(req);
      const maxJobs = parseInt(body.maxJobs || '3', 10);
      const minScore = parseInt(body.minScore || '60', 10);

      logBuffer = []; // Reset log buffer for new run
      broadcastStatus('running', { maxJobs, minScore });
      broadcastLog(`\n========================================\n🚀 Starting CareerPilot AI via Web UI\n   Max Jobs: ${maxJobs} | Min Score: ${minScore}%\n========================================\n`);

      const scriptPath = path.join(__dirname, 'run_job_assistant.sh');
      activeProcess = spawn('/bin/bash', [scriptPath, String(maxJobs), String(minScore)], {
        cwd: __dirname,
        env: { ...process.env }
      });

      activeProcess.stdout.on('data', chunk => {
        const text = chunk.toString();
        process.stdout.write(text);
        broadcastLog(text);
      });

      activeProcess.stderr.on('data', chunk => {
        const text = chunk.toString();
        process.stderr.write(text);
        broadcastLog(text);
      });

      activeProcess.on('close', code => {
        const exitMsg = code === 0
          ? `\n✅ Execution finished successfully (code 0).\n`
          : `\n⚠️ Process exited with code ${code}.\n`;
        broadcastLog(exitMsg);
        broadcastStatus('idle', { exitCode: code });
        activeProcess = null;
      });

      activeProcess.on('error', err => {
        broadcastLog(`\n❌ Process execution error: ${err.message}\n`);
        broadcastStatus('idle', { error: err.message });
        activeProcess = null;
      });

      return sendJson(res, 200, { success: true, message: 'Pipeline launched', maxJobs, minScore });
    }

    // ─── API: Stop Pipeline ───────────────────────────────────────────────────
    if (pathname === '/api/stop' && method === 'POST') {
      if (!activeProcess) {
        return sendJson(res, 400, { error: 'No active process to stop' });
      }
      try {
        activeProcess.kill('SIGTERM');
        broadcastLog('\n🛑 Received stop signal from user. Terminating process...\n');
        setTimeout(() => {
          if (activeProcess) activeProcess.kill('SIGKILL');
        }, 3000);
        return sendJson(res, 200, { success: true, message: 'Process terminating' });
      } catch (err) {
        return sendJson(res, 500, { error: err.message });
      }
    }

    // ─── API: System Status & Metrics ─────────────────────────────────────────
    if (pathname === '/api/status' && method === 'GET') {
      dotenv.config(); // Reload env vars
      const rows = getAllProcessed();
      const totalJobs = rows.length;
      let matchedJobs = 0;
      let skippedJobs = 0;

      for (const row of rows) {
        const score = row.fit_score ?? 0;
        if (score >= 60) matchedJobs++;
        else if (score >= 0) skippedJobs++;
      }

      let pdfCount = 0;
      if (fs.existsSync(OUTPUT_DIR)) {
        pdfCount = fs.readdirSync(OUTPUT_DIR).filter(f => f.endsWith('.pdf')).length;
      }

      return sendJson(res, 200, {
        running: !!activeProcess,
        ai_provider: process.env.AI_PROVIDER || 'ollama',
        gemini_model: process.env.GEMINI_MODEL || 'gemini-3.5-flash',
        ollama_model: process.env.OLLAMA_MODEL || 'mistral',
        ollama_host: process.env.OLLAMA_HOST || 'http://localhost:11434',
        telegram_configured: !!(process.env.TELEGRAM_BOT_TOKEN && process.env.TELEGRAM_CHAT_ID),
        firebase_configured: !!process.env.FIREBASE_DATABASE_URL,
        job_search_terms: (process.env.JOB_SEARCH_TERMS || '').split(',').map(s => s.trim()).filter(Boolean),
        job_location: process.env.JOB_LOCATION || 'Morocco',
        job_country: process.env.JOB_COUNTRY || 'morocco',
        agent_reach_linkedin_mode: process.env.AGENT_REACH_LINKEDIN_MODE || 'auto',
        metrics: {
          total_processed: totalJobs,
          matched_jobs: matchedJobs,
          skipped_jobs: skippedJobs,
          pdf_count: pdfCount
        }
      });
    }

    // ─── API: Jobs List ───────────────────────────────────────────────────────
    if (pathname === '/api/jobs' && method === 'GET') {
      const rows = getAllProcessed();
      const outputFiles = fs.existsSync(OUTPUT_DIR) ? fs.readdirSync(OUTPUT_DIR) : [];

      const list = rows.map((info) => {
        const safeCompany = (info.company || '').replace(/[^a-zA-Z0-9]/g, '_').replace(/__+/g, '_');
        const cvName = `CV_${safeCompany}.pdf`;
        const letterName = `Lettre_${safeCompany}.pdf`;

        const hasCv = outputFiles.includes(cvName);
        const hasLetter = outputFiles.includes(letterName);
        const isoDate = info.processed_at ? info.processed_at.replace(' ', 'T') + 'Z' : null;

        return {
          id: info.job_id,
          title: info.title || 'Untitled',
          company: info.company || 'Unknown',
          fit_score: typeof info.fit_score === 'number' ? info.fit_score : 0,
          processed_at: isoDate,
          error: info.error || null,
          has_cv: hasCv,
          has_letter: hasLetter,
          cv_url: hasCv ? `/output/${encodeURIComponent(cvName)}` : null,
          letter_url: hasLetter ? `/output/${encodeURIComponent(letterName)}` : null
        };
      });

      // Sort by newest processed_at first
      list.sort((a, b) => new Date(b.processed_at || 0) - new Date(a.processed_at || 0));

      return sendJson(res, 200, { jobs: list });
    }

    // ─── API: On-Demand Custom Job Tailoring ───────────────────────────────────
    if (pathname === '/api/tailor-single' && method === 'POST') {
      const body = await parseBody(req);
      const { title, company, location, description, sendTelegram } = body;

      if (!title || !description) {
        return sendJson(res, 400, { error: 'Job title and description are required.' });
      }

      const profile = readJsonFile(PROFILE_FILE, {});
      const job = {
        id: `custom_${Date.now()}`,
        job_title: title.trim(),
        company_name: company?.trim() || 'Entreprise Confidentielle',
        company_location: location?.trim() || 'Morocco',
        job_description: description.trim(),
        job_url: body.url?.trim() || '#'
      };

      broadcastLog(`\n🤖 Custom Tailoring: "${job.job_title}" @ "${job.company_name}"...`);
      const aiData = await tailorJob(job, profile);

      const browser = await puppeteer.launch({
        headless: true,
        args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-gpu']
      });

      const { cvPdfPath, letterPdfPath } = await renderPdfs(profile, aiData, job, browser);
      await browser.close();

      const safeCompany = job.company_name.replace(/[^a-zA-Z0-9]/g, '_').replace(/__+/g, '_');
      const cvPdfName = `CV_${safeCompany}.pdf`;
      const letterPdfName = `Lettre_${safeCompany}.pdf`;

      if (sendTelegram) {
        try {
          await sendTelegramAlert(job, aiData, cvPdfPath, letterPdfPath);
        } catch (e) {
          console.warn('Telegram send failed:', e.message);
        }
      }

      // Record in SQLite job cache
      const fitScore = aiData.fit_score || 0;
      markProcessed(job.id, {
        title: job.job_title,
        company: job.company_name,
        fit_score: fitScore,
        status: fitScore >= 60 ? 'PROCESSED' : 'SKIPPED'
      });

      return sendJson(res, 200, {
        success: true,
        fit_score: aiData.fit_score,
        match_summary: aiData.match_summary,
        matched_keywords: aiData.matched_keywords || [],
        missing_keywords: aiData.missing_keywords || [],
        cv_url: `/output/${encodeURIComponent(cvPdfName)}`,
        letter_url: `/output/${encodeURIComponent(letterPdfName)}`,
        cv_name: cvPdfName,
        letter_name: letterPdfName
      });
    }

    // ─── API: Master Profile ──────────────────────────────────────────────────
    if (pathname === '/api/profile' && method === 'GET') {
      const profile = readJsonFile(PROFILE_FILE, {});
      return sendJson(res, 200, profile);
    }

    if (pathname === '/api/profile' && method === 'POST') {
      const body = await parseBody(req);
      if (!body.personal || !body.personal.name) {
        return sendJson(res, 400, { error: 'Invalid profile data (name is required)' });
      }
      writeJsonFile(PROFILE_FILE, body);
      return sendJson(res, 200, { success: true, message: 'Profile updated successfully' });
    }

    // ─── API: Generate Document Previews ──────────────────────────────────────
    if (pathname === '/api/generate-preview' && method === 'POST') {
      try {
        await generatePreview();
        return sendJson(res, 200, {
          success: true,
          cv_pdf_url: '/output/preview_cv.pdf',
          letter_pdf_url: '/output/preview_cover_letter.pdf',
          cv_html_url: '/output/preview_cv.html',
          letter_html_url: '/output/preview_cover_letter.html'
        });
      } catch (err) {
        return sendJson(res, 500, { error: err.message });
      }
    }

    // ─── API: Settings / Config ───────────────────────────────────────────────
    if (pathname === '/api/config' && method === 'GET') {
      dotenv.config();
      return sendJson(res, 200, {
        AI_PROVIDER: process.env.AI_PROVIDER || 'gemini',
        GEMINI_MODEL: process.env.GEMINI_MODEL || 'gemini-3.5-flash',
        OLLAMA_HOST: process.env.OLLAMA_HOST || 'http://localhost:11434',
        OLLAMA_MODEL: process.env.OLLAMA_MODEL || 'mistral',
        JOB_SEARCH_TERMS: process.env.JOB_SEARCH_TERMS || '',
        JOB_LOCATION: process.env.JOB_LOCATION || 'Morocco',
        JOB_COUNTRY: process.env.JOB_COUNTRY || 'morocco',
        AGENT_REACH_LINKEDIN_MODE: process.env.AGENT_REACH_LINKEDIN_MODE || 'auto',
        has_gemini_key: !!process.env.GEMINI_API_KEY,
        has_telegram_token: !!process.env.TELEGRAM_BOT_TOKEN,
        telegram_chat_id: process.env.TELEGRAM_CHAT_ID || ''
      });
    }

    if (pathname === '/api/config' && method === 'POST') {
      const body = await parseBody(req);
      if (!fs.existsSync(ENV_FILE)) {
        return sendJson(res, 404, { error: '.env file not found' });
      }

      let envContent = fs.readFileSync(ENV_FILE, 'utf8');

      if (body.AGENT_REACH_LINKEDIN_MODE !== undefined &&
          !['auto', 'web', 'cli'].includes(body.AGENT_REACH_LINKEDIN_MODE)) {
        return sendJson(res, 400, { error: 'LinkedIn mode must be auto, web, or cli' });
      }

      const allowedKeys = [
        'AI_PROVIDER', 'GEMINI_MODEL', 'OLLAMA_HOST', 'OLLAMA_MODEL',
        'JOB_SEARCH_TERMS', 'JOB_LOCATION', 'JOB_COUNTRY', 'TELEGRAM_CHAT_ID',
        'AGENT_REACH_LINKEDIN_MODE'
      ];

      for (const key of allowedKeys) {
        if (body[key] !== undefined) {
          const val = String(body[key]);
          const regex = new RegExp(`^${key}=.*$`, 'm');
          if (regex.test(envContent)) {
            envContent = envContent.replace(regex, `${key}=${val}`);
          } else {
            envContent += `\n${key}=${val}`;
          }
          process.env[key] = val;
        }
      }

      fs.writeFileSync(ENV_FILE, envContent, 'utf8');
      return sendJson(res, 200, { success: true, message: 'Configuration saved' });
    }

    // ─── API: Test Gemini Connectivity ────────────────────────────────────────
    if (pathname === '/api/test/gemini' && method === 'POST') {
      dotenv.config();
      const apiKey = process.env.GEMINI_API_KEY;
      const model = process.env.GEMINI_MODEL || 'gemini-3.5-flash';

      if (!apiKey) {
        return sendJson(res, 400, { ok: false, error: 'GEMINI_API_KEY is not set in .env' });
      }

      const t0 = Date.now();
      const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`;

      try {
        const geminiRes = await fetch(endpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [{ parts: [{ text: 'Respond with JSON: {"status": "ok"}' }] }],
            generationConfig: { responseMimeType: 'application/json' }
          })
        });

        const latency = Date.now() - t0;
        if (!geminiRes.ok) {
          const text = await geminiRes.text();
          return sendJson(res, geminiRes.status, { ok: false, latency, error: text });
        }

        const data = await geminiRes.json();
        return sendJson(res, 200, { ok: true, latency, model, data });
      } catch (err) {
        return sendJson(res, 500, { ok: false, error: err.message });
      }
    }

    // ─── API: Test Ollama Connectivity ────────────────────────────────────────
    if (pathname === '/api/test/ollama' && method === 'POST') {
      dotenv.config();
      const host = process.env.OLLAMA_HOST || 'http://localhost:11434';
      const model = process.env.OLLAMA_MODEL || 'mistral';

      const t0 = Date.now();
      try {
        const resOllama = await fetch(`${host}/api/generate`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            model,
            prompt: 'Return JSON: {"status": "ok"}',
            format: 'json',
            stream: false
          })
        });

        const latency = Date.now() - t0;
        if (!resOllama.ok) {
          const text = await resOllama.text();
          return sendJson(res, resOllama.status, { ok: false, latency, error: text });
        }

        const data = await resOllama.json();
        return sendJson(res, 200, { ok: true, latency, host, model, data });
      } catch (err) {
        return sendJson(res, 500, { ok: false, error: err.message });
      }
    }

    // ─── API: Test Telegram Alert ─────────────────────────────────────────────
    if (pathname === '/api/test/telegram' && method === 'POST') {
      dotenv.config();
      const token = process.env.TELEGRAM_BOT_TOKEN;
      const chatId = process.env.TELEGRAM_CHAT_ID;

      if (!token || !chatId) {
        return sendJson(res, 400, { ok: false, error: 'Telegram credentials missing in .env' });
      }

      try {
        const tgRes = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            chat_id: chatId,
            text: `🔔 *Test Message from CareerPilot AI UI*\n\n✅ Your Telegram notification channel is working perfectly!`,
            parse_mode: 'Markdown'
          })
        });

        const tgData = await tgRes.json();
        if (!tgData.ok) {
          return sendJson(res, 400, { ok: false, error: tgData.description });
        }
        return sendJson(res, 200, { ok: true, message: 'Test message sent to Telegram' });
      } catch (err) {
        return sendJson(res, 500, { ok: false, error: err.message });
      }
    }

    // ─── Static File Serving for Generated PDFs / Previews ────────────────────
    if (pathname.startsWith('/output/')) {
      const filename = path.basename(decodeURIComponent(pathname));
      const filePath = path.join(OUTPUT_DIR, filename);

      if (!fs.existsSync(filePath)) {
        res.writeHead(404, { 'Content-Type': 'text/plain' });
        return res.end('File not found');
      }

      const mimeType = getMimeType(filePath);
      const isDownload = parsedUrl.query.download === '1';

      res.writeHead(200, {
        'Content-Type': mimeType,
        'Content-Disposition': isDownload ? `attachment; filename="${filename}"` : `inline; filename="${filename}"`,
        'Cache-Control': 'no-cache'
      });
      return fs.createReadStream(filePath).pipe(res);
    }

    // ─── Static File Serving for UI (public/) ─────────────────────────────────
    let staticPath = path.join(PUBLIC_DIR, pathname === '/' ? 'index.html' : pathname);

    // Security check: ensure path stays within public dir
    if (!staticPath.startsWith(PUBLIC_DIR)) {
      res.writeHead(403, { 'Content-Type': 'text/plain' });
      return res.end('Forbidden');
    }

    if (fs.existsSync(staticPath) && fs.statSync(staticPath).isFile()) {
      const mimeType = getMimeType(staticPath);
      res.writeHead(200, {
        'Content-Type': mimeType,
        'Cache-Control': 'no-cache'
      });
      return fs.createReadStream(staticPath).pipe(res);
    }

    // Fallback to index.html for SPA routes
    const indexPath = path.join(PUBLIC_DIR, 'index.html');
    if (fs.existsSync(indexPath)) {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      return fs.createReadStream(indexPath).pipe(res);
    }

    res.writeHead(404, { 'Content-Type': 'text/plain' });
    res.end('Not Found');

  } catch (error) {
    console.error('Server error:', error);
    sendJson(res, 500, { error: error.message });
  }
});

server.listen(PORT, () => {
  console.log(`\n======================================================`);
  console.log(`🚀 CareerPilot AI Web UI is live!`);
  console.log(`🌐 Dashboard URL: http://localhost:${PORT}`);
  console.log(`======================================================\n`);
});
