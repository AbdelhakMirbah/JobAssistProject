# 🚀 CareerPilot AI (Local Mac Setup)

An intelligent, ATS-compliant job automation pipeline running locally on macOS. It scrapes multiple job boards (**JobSpy/Indeed**, **Arbeitnow**, **Rekrute**, **Emploi.ma**, **Bayt**, and **LinkedIn via Agent Reach**), scores and tailors your CV bullet points and French/English cover letter (`lettre de motivation`) using **Ollama (`mistral`)** or **Google Gemini (`gemini-3.5-flash`)**, compiles 1-page A4 PDFs with **Puppeteer**, stores history in **SQLite + Firebase Realtime DB**, and sends push alerts with PDF attachments to **Telegram**.

> 📖 **Commands & daily usage:** See [**RUNBOOK.md**](RUNBOOK.md).

> 🏗️ **Architecture, sequence/ER diagrams, API specs & screenshots:** See [**docs/DOCUMENTATION.md**](docs/DOCUMENTATION.md).

> 📚 **Complete engineering guide, history, risks, setup, and roadmap:** See [**docs/PROJECT_COMPLETE_GUIDE.md**](docs/PROJECT_COMPLETE_GUIDE.md).

---

## 🖥️ Web Control Center

Launch the interactive local web dashboard (`http://localhost:3333`) with one command:

```bash
./run_ui.sh
# or
npm run ui
```

Features:
- **Automation Runner**: Job count & fit score sliders, live SSE streaming terminal logs.
- **Applications Tracker**: Search and filter SQLite-tracked applications and preview CV/Cover Letter PDFs in-browser.
- **Tailor On-Demand**: Paste any job posting for instant ATS scoring and PDF generation.
- **Master Profile & Diagnostics**: Edit `data/master_profile.json` and test Ollama, Gemini, and Telegram connectivity.

![CareerPilot AI Control Center](docs/screenshots/01_ui_automation_runner.png)

---

## 🏗️ Architecture Overview

```mermaid
flowchart TD
    A["Job Sources (JobSpy, Arbeitnow, Rekrute, Emploi.ma, Bayt, Agent Reach LinkedIn)"] --> B["Scraper Pipeline (scrapers/multi_job_scraper.js)"]
    UI["Web Control Center (server.js :3333)"] --> B
    LA["macOS LaunchAgent / run_job_assistant.sh"] --> B
    B --> C["Read Master Profile (data/master_profile.json)"]
    B --> SQL["SQLite Dedup Cache (data/job_cache.db)"]
    C --> D["AI Engine (Ollama mistral primary or Gemini 3.5 Flash)"]
    D --> V["JSON Safety Wrapper (src/aiUtils.js)"]
    V --> E["PDF Engine (scripts/render_html.js + Puppeteer)"]
    E --> F["Persistence (SQLite + Firebase Realtime DB)"]
    E --> G["Telegram Bot (PDFs + Inline Offer / Applied Buttons)"]
```

---

## 📁 Project Structure

```
career-pilot-ai/
├── server.js                      # Web Control Center HTTP + SSE server (:3333)
├── public/                        # Control Center frontend (index.html, style.css, app.js)
├── run_ui.sh                      # One-click Web UI launcher
├── run_job_assistant.sh           # Automated CLI runner with Ollama health check & logging
├── stop_all.sh                    # Stops Web UI, scrapers, headless browsers & LaunchAgent
├── com.careerpilot.plist          # macOS LaunchAgent (runs every 3 hours)
├── .env.example                   # Environment variables template
├── README.md                      # Project overview
├── RUNBOOK.md                     # Complete command reference
├── docs/
│   ├── DOCUMENTATION.md           # Architecture, diagrams, API specs & screenshots
│   └── screenshots/               # UI & rendered PDF screenshots
├── CVs/                           # Static reference PDFs (FR & EN)
├── data/
│   └── master_profile.json        # Candidate master CV data (experiences, skills, contact)
├── scrapers/
│   ├── multi_job_scraper.js       # Main pipeline: scrape -> AI score -> PDF -> Telegram -> Firebase
│   ├── moroccan_scrapers.js       # Parallel Puppeteer scrapers (Rekrute, Emploi.ma, Bayt)
│   └── agent_reach_scraper.js     # Agent Reach CLI LinkedIn scraper + login-free Web fallback
├── src/
│   ├── aiUtils.js                 # JSON extraction & AI response validation helpers
│   └── jobCache.js                # SQLite WAL dedup cache (90-day TTL)
├── templates/
│   ├── cv_template.html           # 1-page A4 ATS-parsable CV template
│   └── cover_letter_template.html # Matching Lettre de Motivation template
└── scripts/
    ├── render_html.js             # HTML template hydrator
    ├── generate_preview.js        # Local CV & Cover Letter PDF preview generator
    ├── test_ollama.js             # Verifies local Ollama service
    ├── test_gemini.js             # Verifies Gemini API key & model
    ├── test_cache.js              # SQLite cache unit tests
    ├── test_ai_utils.js           # AI JSON parser unit tests
    ├── test_agent_reach.js        # Agent Reach integration smoke tests
    ├── get_chat_id.js             # Auto-discovers Telegram Chat ID
    ├── pre-commit-hook.sh         # Git hook blocking .env/key commits
    └── install_hooks.sh           # Installs git pre-commit hook
```

---

## ⚡ Quickstart

### 1. Install Dependencies & Git Hooks
```bash
npm install
npm run install-hooks
cp .env.example .env
```

### 2. Configure `.env`
Set:
- **Ollama** (`AI_PROVIDER=ollama`, `OLLAMA_MODEL=mistral`) — default local AI
- **Google Gemini** (`GEMINI_API_KEY=...`) — optional cloud AI / fallback
- **Telegram** (`TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID` — or run `npm run get-chat-id`)
- **Firebase Realtime DB** (`FIREBASE_DATABASE_URL`, optional)

### 3. Customize Your Master Profile
Edit [`data/master_profile.json`](data/master_profile.json) and preview generated PDFs in `output/`:
```bash
npm run generate-preview
```

### 4. Optional: Agent Reach LinkedIn Integration
```bash
uv tool install "https://github.com/Panniantong/Agent-Reach/releases/download/v1.6.1/agent_reach-1.6.1-py3-none-any.whl"
agent-reach setup
agent-reach add linkedin
# Optional: `agent-reach login linkedin` (without login, it auto-falls back to Web Search)
```

---

## 🤖 Running & Testing

```bash
# Run full pipeline (up to 3 matching jobs, >=60% fit score)
./run_job_assistant.sh

# Custom limits: ./run_job_assistant.sh <max_jobs> <min_score>
./run_job_assistant.sh 5 65

# Launch Web Control Center UI (http://localhost:3333)
./run_ui.sh

# Stop all project tools
./stop_all.sh

# Run diagnostics & unit tests
npm run test-ollama
npm run test-cache
npm run test-ai-utils
npm run test-agent-reach
```

For full documentation, see [**docs/DOCUMENTATION.md**](docs/DOCUMENTATION.md) and [**RUNBOOK.md**](RUNBOOK.md).
