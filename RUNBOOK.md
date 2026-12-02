# 🚀 CareerPilot AI — Component Runbook

Complete command reference to set up, run, test, schedule, and stop **every component** of CareerPilot AI.

> Overview: [README.md](README.md) · Architecture & API docs: [docs/DOCUMENTATION.md](docs/DOCUMENTATION.md)

---

## 0. First-Time Setup & Prerequisites

Run from the project root directory:

```bash
cd "/Users/abdelhakmirbah/Desktop/CVs/career-pilot-ai"
```

### 1) Environment & Dependencies

```bash
# Install Node.js dependencies
npm install

# Install git pre-commit security hook (blocks accidental .env or key commits)
npm run install-hooks

# Create your .env config from template (fill in Ollama/Gemini, Telegram, Firebase URL)
cp .env.example .env

# Optional: initialize SQLite cache (migrates processed_jobs.json if present)
npm run migrate-cache
```

### 2) Local AI Engine (Ollama)

Required when `AI_PROVIDER=ollama` in `.env` (default):

```bash
# Start Ollama server (if not already running via macOS menu bar app)
ollama serve

# Pull the default model
ollama pull mistral
```

### 3) Agent Reach CLI (LinkedIn Job Search)

Used by [`scrapers/agent_reach_scraper.js`](scrapers/agent_reach_scraper.js):

```bash
# Install via uv (do NOT install agent-reach from PyPI)
uv tool install "https://github.com/Panniantong/Agent-Reach/releases/download/v1.6.1/agent_reach-1.6.1-py3-none-any.whl"

# Set up default channels + add LinkedIn
export PATH="$HOME/.local/bin:$PATH"
agent-reach setup
agent-reach add linkedin

# Optional: log in once for native LinkedIn in-site search
# (If omitted, the scraper automatically fails over to login-free Web Search)
agent-reach login linkedin
```

---

## 1. Web Control Center UI

Starts the local dashboard HTTP + SSE server ([`server.js`](server.js)) on port `3333` (`PORT` in `.env`):

```bash
# Launcher script (starts server and opens http://localhost:3333 in your browser)
./run_ui.sh

# Or start server directly via npm
npm run ui
# (same as: npm start / node server.js)
```

Open **http://localhost:3333** to access:
- Live pipeline runner + streaming terminal logs
- SQLite-backed Applications Tracker & PDF viewer ([`src/jobCache.js`](src/jobCache.js))
- On-demand single-job tailoring
- Profile editor & service diagnostics (Ollama / Gemini / Telegram)

---

## 2. Automated Job Scraping Pipeline

Scrapes **JobSpy / Indeed**, **Arbeitnow** (fallback), **Moroccan boards** (Rekrute, Emploi.ma, Bayt), and **LinkedIn via Agent Reach**, scores offers with AI, validates JSON safely via [`src/aiUtils.js`](src/aiUtils.js), compiles 1-page A4 CV + Cover Letter PDFs in `output/`, pushes to Telegram, and logs to Firebase Realtime DB + SQLite (`data/job_cache.db`).

```bash
# Default run (up to 3 matching jobs, minimum 60% fit score) with Ollama health check & logging
./run_job_assistant.sh

# Custom limits: ./run_job_assistant.sh <max_jobs> <min_score>
./run_job_assistant.sh 5 65

# Run Node pipeline directly without shell health check wrapper
npm run scrape-jobs
npm run scrape-jobs:5
node scrapers/multi_job_scraper.js 3 60
```

### Agent Reach LinkedIn Mode Override

Controlled via `AGENT_REACH_LINKEDIN_MODE` in `.env` or per command:

```bash
# auto (default): tries `linkedin jobs` first, falls back immediately to Exa `web search` on NEED_LOGIN
AGENT_REACH_LINKEDIN_MODE=auto ./run_job_assistant.sh

# web: skips native LinkedIn login check and uses fast login-free Web Search directly
AGENT_REACH_LINKEDIN_MODE=web ./run_job_assistant.sh

# cli: uses `agent-reach linkedin jobs` only (requires `agent-reach login linkedin`)
AGENT_REACH_LINKEDIN_MODE=cli ./run_job_assistant.sh
```

---

## 3. Standalone Modules & Preview Generator

### Generate Local CV & Cover Letter Previews

Renders [`templates/cv_template.html`](templates/cv_template.html) and [`templates/cover_letter_template.html`](templates/cover_letter_template.html) from [`data/master_profile.json`](data/master_profile.json) into `output/`:

```bash
npm run generate-preview
# (same as: node scripts/generate_preview.js)
```

### Test Individual Scrapers via Node

```bash
# Agent Reach LinkedIn status + Web Search fallback check
npm run test-agent-reach

# Moroccan boards scraper (Rekrute, Emploi.ma, Bayt)
node -e "import('./scrapers/moroccan_scrapers.js').then(m => m.fetchAllMoroccanBoardJobs().then(console.log))"
```

---

## 4. macOS Scheduled Background Runs (LaunchAgent)

Runs `./run_job_assistant.sh 3 60` automatically every **3 hours** via [`com.careerpilot.plist`](com.careerpilot.plist):

```bash
# Install & enable scheduled runs
chmod +x run_job_assistant.sh
cp com.careerpilot.plist ~/Library/LaunchAgents/
launchctl load ~/Library/LaunchAgents/com.careerpilot.plist

# Verify it is loaded (status 0 = last run succeeded)
launchctl list | grep careerpilot

# Trigger an immediate launchd run
launchctl start com.careerpilot

# View launchd logs
tail -f logs/launchd_stdout.log logs/launchd_stderr.log

# Disable & uninstall
launchctl unload ~/Library/LaunchAgents/com.careerpilot.plist
rm ~/Library/LaunchAgents/com.careerpilot.plist
```

> **macOS privacy note:** Because `~/Desktop` is TCC-protected, background `launchd` jobs on `~/Desktop` require granting Full Disk Access to `/bin/bash` (or moving `career-pilot-ai` outside `~/Desktop`, e.g. to `~/Projects/career-pilot-ai`, and updating [`com.careerpilot.plist`](com.careerpilot.plist)).

---

## 5. Stop All Project Processes

Stops Web UI (`server.js` / port `3333`), running Node scrapers, orphan Puppeteer headless browsers, and the LaunchAgent:

```bash
# Stop all project tools (leaves shared Ollama running)
./stop_all.sh
# or
npm run stop

# Stop everything INCLUDING local Ollama
./stop_all.sh --with-ollama
```

---

## 6. Diagnostics & Tests

### Service Checks

```bash
# Test local Ollama connection and model
npm run test-ollama

# Test Google Gemini API key and model
npm run test-gemini

# Discover your numeric Telegram Chat ID and save to .env
npm run get-chat-id

# Check Agent Reach channel health
agent-reach doctor
```

### Unit & Smoke Tests

```bash
# SQLite dedup cache tests (src/jobCache.js)
npm run test-cache

# AI JSON extraction & validation tests (src/aiUtils.js)
npm run test-ai-utils

# Agent Reach LinkedIn wrapper + Exa fallback tests (scrapers/agent_reach_scraper.js)
npm run test-agent-reach
```

### Syntax Verification (All JS Modules)

```bash
for f in server.js scrapers/*.js src/*.js scripts/*.js; do node --check "$f" || exit 1; done && echo "ALL_JS_SYNTAX_OK"
```
