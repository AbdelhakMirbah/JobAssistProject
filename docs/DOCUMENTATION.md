# JobAssistant AI — Complete Project Documentation

An end-to-end, ATS-compliant job search and application automation suite running locally on macOS. It combines multi-board job scraping, local (**Ollama / Mistral**) and cloud (**Google Gemini**) AI scoring & tailoring, pixel-perfect 1-page PDF compilation (**Puppeteer** / **Gotenberg**), a zero-dependency **Web Control Center**, **n8n** workflows with a 1-click browser bookmarklet, **Telegram** interactive notifications, **Firebase** tracking, and a modular **Python** CLI pipeline.

---

## Table of Contents

1. [System Architecture Overview](#1-system-architecture-overview)
2. [Execution Modes](#2-execution-modes)
3. [Web Control Center UI & API Reference](#3-web-control-center-ui--api-reference)
4. [Automated Scraping & AI Pipeline (Node.js)](#4-automated-scraping--ai-pipeline-nodejs)
5. [Document Templates & PDF Engine](#5-document-templates--pdf-engine)
6. [n8n Workflows & Browser Bookmarklet](#6-n8n-workflows--browser-bookmarklet)
7. [Modular Python CLI Pipeline (`pipeline.py` & `src/`)](#7-modular-python-cli-pipeline-pipelinepy--src)
8. [Data Models & Persistence](#8-data-models--persistence)
9. [Configuration, Scheduling & Diagnostics](#9-configuration-scheduling--diagnostics)
10. [Complete File Map](#10-complete-file-map)

---

## 1. System Architecture Overview

JobAssistant is designed as a multi-interface automation ecosystem built around a shared candidate profile ([`data/master_profile.json`](../data/master_profile.json)) and HTML/PDF rendering templates ([`templates/`](../templates/)).

```mermaid
flowchart TD
    subgraph EntryPoints["User & Automation Entry Points"]
        UI["Web Control Center (server.js :3333)"]
        CLI["Shell Runner (run_job_assistant.sh)"]
        LA["macOS LaunchAgent (Every 3h)"]
        BM["1-Click Bookmarklet (tools/bookmarklet.js)"]
        PY["Python CLI (pipeline.py)"]
    end

    subgraph Scraping["Job Ingestion & Scraping"]
        JS["ts-jobspy (Indeed)"]
        AN["Arbeitnow Fallback API"]
        MA["Moroccan Boards (Rekrute, Emploi.ma, Bayt)"]
        LI["Guest LinkedIn Scraper (linkedin_scraper.js)"]
        PYS["Playwright Scrapers (IndeedScraper, LinkedInScraper)"]
    end

    subgraph AIEngine["AI Scoring & Tailoring"]
        OL["Ollama Local LLM (mistral @ :11434)"]
        GM["Google Gemini REST / SDK (gemini-3.5-flash)"]
        OM["OmniRoute Gateway (Optional @ :20128)"]
    end

    subgraph Rendering["Document Rendering"]
        RH["HTML Hydrator (scripts/render_html.js)"]
        PUP["Puppeteer Headless Chromium (1-Page A4 PDF)"]
        GOT["Gotenberg Container (:3000)"]
        DOCX["python-docx (.docx Generator)"]
    end

    subgraph Delivery["Persistence & Delivery"]
        PJ["Local Cache (data/processed_jobs.json)"]
        SQL["SQLite WAL DB (jobassist.db)"]
        FB["Firebase Realtime DB & Firestore"]
        TG["Telegram Bot API (PDFs + Inline Buttons)"]
        SMTP["SMTP Email Sender (Optional HR Auto-Send)"]
    end

    UI -->|SSE Spawn| CLI
    UI -->|On-Demand| AIEngine
    LA -->|Triggers| CLI
    CLI --> JS
    JS -->|0 results| AN
    CLI --> MA
    CLI --> AIEngine
    BM -->|POST /webhook/job-apply| N8N["n8n Engine (:5678)"]
    N8N --> GM
    N8N --> GOT
    N8N --> TG

    OL -->|Primary when AI_PROVIDER=ollama| RH
    GM -->|Fallback or Primary| RH
    RH --> PUP
    PUP --> TG
    PUP --> FB
    PUP --> PJ

    PY --> PYS
    PYS --> SQL
    PY --> AIEngine
    OM --> DOCX
    GM --> DOCX
    DOCX --> SMTP
```

---

## 2. Execution Modes

| Mode | Entry Point | AI Engine | PDF / Doc Format | Best Use Case |
| :--- | :--- | :--- | :--- | :--- |
| **Web Control Center** | `./run_ui.sh` or `npm run ui` | Ollama (`mistral`) or Gemini | 1-Page A4 PDF (Puppeteer) | Interactive control, live logs, reviewing applications, instant paste-and-tailor, editing profile |
| **CLI / Scheduled Batch** | `./run_job_assistant.sh [max] [score]` | Ollama (`mistral`) with Gemini support | 1-Page A4 PDF (Puppeteer) | Automated scraping & Telegram alerts (runs every 3h via macOS `launchd`) |
| **n8n + Bookmarklet** | `docker compose up -d` | Gemini via HTTP node | 1-Page A4 PDF (Gotenberg) | 1-click capture from LinkedIn / Indeed / WTTJ directly inside the browser |
| **Python Modular CLI** | `PYTHONPATH=. .venv/bin/python pipeline.py` | Gemini (`google-genai`) / OmniRoute | `.docx` (`python-docx`) | SQLite-backed scraping, HR email inference, optional SMTP application sending |

---

## 3. Web Control Center UI & API Reference

The Web Control Center is served by [`server.js`](../server.js) using Node's native `http` module (zero external server dependencies) on **`http://localhost:3333`**. Its frontend lives in [`public/index.html`](../public/index.html), [`public/style.css`](../public/style.css), and [`public/app.js`](../public/app.js).

### 3.1 Screenshots of the Control Center

#### Tab 1 — Automation Runner (Dark Theme & Live SSE Terminal)
Allows setting `Max Jobs` (1–10) and `Minimum Score Threshold` (40%–90%), launching or stopping [`run_job_assistant.sh`](../run_job_assistant.sh), and watching real-time output streamed via Server-Sent Events (`/api/run/stream`).

![Automation Runner Tab](screenshots/01_ui_automation_runner.png)

#### Tab 2 — Applications Tracker (Dark & Light Themes)
Displays all processed jobs from [`data/processed_jobs.json`](../data/processed_jobs.json) sorted chronologically, with color-coded fit scores, search/filter controls (`All`, `Matched ≥60%`, `Skipped`), and one-click in-browser PDF modal viewers for CVs and cover letters.

![Applications Tracker Dark Theme](screenshots/02_ui_applications_tracker.png)

![Applications Tracker Light Theme](screenshots/03_ui_light_theme_tracker.png)

#### Tab 3 — Tailor On-Demand
Allows pasting any individual job posting (Title, Company, Location, URL, Description) to score compatibility, inspect matching/missing skills, generate custom PDFs immediately, and optionally push the result to Telegram.

![Tailor On-Demand Tab](screenshots/04_ui_tailor_on_demand.png)

#### Tab 4 — Master Profile Editor
Provides structured inputs and raw JSON editing for [`data/master_profile.json`](../data/master_profile.json), plus a **Preview Current CV & Letter** action calling [`generatePreview()`](../scripts/generate_preview.js).

![Master Profile Tab](screenshots/05_ui_master_profile.png)

#### Tab 5 — Settings & Connection Diagnostics
Configures `.env` variables (`AI_PROVIDER`, `GEMINI_MODEL`, `JOB_SEARCH_TERMS`, `JOB_LOCATION`, `JOB_COUNTRY`) and provides live health checks for local Ollama, Google Gemini API, Telegram Bot alerts, and links to n8n (`:5678`).

![Settings & Diagnostics Tab](screenshots/06_ui_settings_diagnostics.png)

### 3.2 `server.js` REST & Streaming API Endpoints

| Method | Path | Description |
| :--- | :--- | :--- |
| `GET` | `/api/status` | Returns runtime state (`running`), active AI provider/model, Telegram/Firebase flags, search terms, and aggregate metrics (`total_processed`, `matched_jobs`, `skipped_jobs`, `pdf_count`). |
| `GET` | `/api/jobs` | Lists processed jobs sorted newest-first, resolving matching `CV_<Company>.pdf` and `Lettre_<Company>.pdf` URLs in `output/`. |
| `POST` | `/api/run` | Spawns `/bin/bash run_job_assistant.sh <maxJobs> <minScore>` (returns `409` if already running). |
| `GET` | `/api/run/stream` | Server-Sent Events (`text/event-stream`) streaming up to 2,000 buffered log lines and real-time `log` / `status` events. |
| `POST` | `/api/stop` | Sends `SIGTERM` (escalating to `SIGKILL` after 3s) to the active child process. |
| `POST` | `/api/tailor-single` | Calls `tailorJob()` + `renderPdfs()` directly for a custom job payload, updates `processed_jobs.json`, and optionally sends Telegram alert. |
| `GET` / `POST` | `/api/profile` | Reads or validates & saves [`data/master_profile.json`](../data/master_profile.json). |
| `POST` | `/api/generate-preview` | Runs `generatePreview()` to regenerate `output/preview_cv.*` and `output/preview_cover_letter.*`. |
| `GET` / `POST` | `/api/config` | Reads or persists `.env` keys (`AI_PROVIDER`, `GEMINI_MODEL`, `OLLAMA_HOST`, `OLLAMA_MODEL`, `JOB_SEARCH_TERMS`, `JOB_LOCATION`, `JOB_COUNTRY`, `TELEGRAM_CHAT_ID`). |
| `POST` | `/api/test/ollama` | Tests `OLLAMA_HOST/api/generate` with `OLLAMA_MODEL` and returns latency + response. |
| `POST` | `/api/test/gemini` | Tests Gemini `generateContent` endpoint with `GEMINI_MODEL` and returns latency + response. |
| `POST` | `/api/test/telegram` | Sends a Markdown test ping via Telegram `sendMessage`. |
| `GET` | `/output/:filename` | Serves generated `.pdf` or `.html` files from `output/` (`inline` by default, or `attachment` with `?download=1`). |

---

## 4. Automated Scraping & AI Pipeline (Node.js)

The automated batch pipeline lives in [`scrapers/multi_job_scraper.js`](../scrapers/multi_job_scraper.js) and [`scrapers/moroccan_scrapers.js`](../scrapers/moroccan_scrapers.js), orchestrated by [`run_job_assistant.sh`](../run_job_assistant.sh).

### 4.1 Pipeline Execution Sequence

```mermaid
sequenceDiagram
    autonumber
    actor User as Scheduler or Web UI
    participant SH as run_job_assistant.sh
    participant Scraper as multi_job_scraper.js
    participant Boards as JobSpy / Arbeitnow / Moroccan Boards
    participant AI as Ollama (mistral) or Gemini
    participant PDF as render_html.js + Puppeteer
    participant TG as Telegram Bot API
    participant DB as Firebase RTDB + processed_jobs.json

    User->>SH: Execute (maxJobs=3, minScore=60)
    SH->>Scraper: node scrapers/multi_job_scraper.js 3 60
    Scraper->>Boards: Query Indeed via ts-jobspy (6 search terms)
    alt 0 Indeed results
        Scraper->>Boards: Fallback to Arbeitnow public JSON API
    end
    Scraper->>Boards: Parallel Puppeteer scrape (Rekrute, Emploi.ma, Bayt)
    Boards-->>Scraper: Deduplicated job postings
    Scraper->>DB: Filter out jobs present in processed_jobs.json

    loop For each unprocessed job until successCount >= maxJobs
        Scraper->>AI: tailorJob(job, master_profile.json)
        Note over AI: Scores 0-100, picks top 3 experiences, top 2 projects, writes 3-paragraph cover letter
        AI-->>Scraper: Structured JSON response
        Scraper->>DB: Save processed status in processed_jobs.json

        alt fit_score >= minScore
            Scraper->>PDF: Hydrate HTML templates & convert to A4 PDF
            PDF-->>Scraper: CV_<Company>.pdf + Lettre_<Company>.pdf
            Scraper->>TG: sendMessage (Markdown + Inline Keyboard)
            Scraper->>TG: sendDocument (CV PDF + Cover Letter PDF)
            Scraper->>DB: PUT /applications/<id>.json (PENDING_REVIEW)
        else fit_score < minScore
            Scraper->>Scraper: Log skipped job
        end
    end

    Scraper-->>SH: Exit 0 + write timestamped log in logs/
```

### 4.2 Multi-Source Scraping Strategy

1. **Primary (`ts-jobspy`)**: Searches Indeed (`sites: ['indeed']`, `resultsWanted: 5` per term) across `JOB_SEARCH_TERMS`. Automatically excludes senior/non-target titles (`lead`, `principal`, `head of`, `director`, `vp `, `cto`, `architect`, `sales`, `marketing`, `recruiter`, `hr `, `stage`, `internship`, `stagiaire`).
2. **Public Fallback (Arbeitnow)**: Triggered automatically if JobSpy yields 0 offers; filters `https://www.arbeitnow.com/api/job-board-api` for tech keywords (`data`, `software`, `python`, `developer`, `engineer`, `web`, `mobile`).
3. **Moroccan Tech Boards ([`moroccan_scrapers.js`](../scrapers/moroccan_scrapers.js))**: Launches one shared headless Puppeteer browser and runs `Promise.allSettled` concurrently across:
   - **Rekrute.com** (`offres.html?s=3&p=1&o=1`)
   - **Emploi.ma** (`recherche-jobs-maroc/informatique-telecommunication`)
   - **Bayt.com Morocco** (`software-developer-jobs/` & `data-engineer-jobs/`)
4. **Standalone LinkedIn Guest Scraper ([`linkedin_scraper.js`](../scrapers/linkedin_scraper.js))**: Fetches unauthenticated LinkedIn guest job cards (`seeMoreJobPostings/search`) and individual job descriptions (`jobPosting/{id}`) with a 600ms rate-limit delay.

### 4.3 AI Provider Failover Logic

- When `AI_PROVIDER=ollama` (current active default): `callAi()` sends JSON-formatted prompts directly to `http://localhost:11434/api/generate` using `OLLAMA_MODEL` (`mistral`).
- When `AI_PROVIDER=gemini`: `callGemini()` requests `gemini-3.5-flash` with `responseMimeType: 'application/json'`, retrying up to 3 times on HTTP 429/503 (5s, 10s backoff) or transient errors (3s delay). Safety/empty blocks are treated as non-retryable, and any fatal Gemini failure falls back automatically to local Ollama.
- Language matching: `tailorJob()` checks the job description for French markers (`nous recherchons`, `rejoindre`, `votre profil`, `expérience`, `poste`) and instructs the LLM to write the 3-paragraph cover letter in **French** or **English** accordingly.

---

## 5. Document Templates & PDF Engine

[`scripts/render_html.js`](../scripts/render_html.js) exports `renderCvHtml(profile, tailoredData)` and `renderCoverLetterHtml(profile, tailoredData)`, escaping all dynamic text (`esc()`) before replacing `{{PLACEHOLDER}}` tokens in the HTML templates:

- **[`templates/cv_template.html`](../templates/cv_template.html)**: Strict 1-page A4 layout (`10mm 12mm` margins) featuring header contact bar, tailored summary, categorized technical skills, up to 3 tailored experiences (up to 3 bullets each, merged with `master_profile.json` if AI omits metadata), up to 2 projects, 2 education entries, top 5 certifications, and languages.
- **[`templates/cover_letter_template.html`](../templates/cover_letter_template.html)**: Matching A4 cover letter (`18mm 20mm` margins) with sender block, recipient company block, French-formatted date, subject line, salutation, 3 paragraphs, and formal complimentary close.

### Generated Document Previews

| 1-Page ATS CV Template | Matching Cover Letter Template |
| :---: | :---: |
| ![Generated CV Preview](screenshots/07_generated_cv_template.png) | ![Generated Cover Letter Preview](screenshots/08_generated_cover_letter.png) |

---

## 6. n8n Workflows & Browser Bookmarklet

For interactive browser-driven tailoring, [`docker-compose.yml`](../docker-compose.yml) provisions **n8n** (`:5678`) and **Gotenberg 8** (`:3000`) with shared read/write volume mounts (`./templates`, `./data`, `./credentials`, `./output`).

### 6.1 1-Click Bookmarklet Installer
Open [`tools/bookmarklet_installer.html`](../tools/bookmarklet_installer.html) and drag the button to your bookmarks bar. Clicking the bookmark on any LinkedIn, Welcome to the Jungle, or Indeed page injects [`tools/bookmarklet.js`](../tools/bookmarklet.js), auto-extracts the job title/company/description, and POSTs to `http://localhost:5678/webhook/job-apply`.

![Bookmarklet Installer](screenshots/09_bookmarklet_installer.png)

### 6.2 n8n Workflow Diagrams

```mermaid
flowchart LR
    subgraph MainWorkflow["workflows/job_assistant_main.json"]
        W["Webhook: /webhook/job-apply"] --> P["Load Profile & Prepare Input"]
        P --> G["Gemini AI: Tailor CV & Letter"]
        G --> B["Build HTML Documents"]
        B --> R1["Gotenberg: Render CV PDF"]
        B --> R2["Gotenberg: Render Letter PDF"]
        B --> T1["Telegram: Card + Inline Buttons"]
        R1 --> T2["Telegram: Send CV PDF"]
        R2 --> T3["Telegram: Send Letter PDF"]
        T1 --> RESP["Respond to Webhook JSON"]
    end

    subgraph CallbackWorkflow["workflows/telegram_callback.json"]
        CT["Telegram Trigger: callback_query"] --> PC["Parse APPLY / SKIP / EDIT"]
        PC --> AC["Acknowledge Callback Query"]
        PC --> EM["Edit Telegram Status Text"]
        PC --> FB["PATCH Firebase /applications/:id.json"]
    end

    subgraph CronWorkflow["workflows/job_scraper_cron.json"]
        ST["Schedule: Every 6 Hours"] --> EX["Execute: node scrapers/multi_job_scraper.js"]
    end
```

---

## 7. Modular Python CLI Pipeline (`pipeline.py` & `src/`)

Alongside the Node.js automation suite, the repository includes a structured Python implementation (configured via [`pyproject.toml`](../pyproject.toml) and [`requirements.txt`](../requirements.txt)) with Playwright scrapers, SQLAlchemy persistence, DOCX generation, and unit tests.

```mermaid
classDiagram
    class BaseScraper {
        <<abstract>>
        +source_name() str
        +scrape(query, location, max_results) list~ScrapedJob~
    }
    class IndeedScraper {
        +source_name = "indeed"
        +scrape()
    }
    class LinkedInScraper {
        +source_name = "linkedin"
        +scrape()
    }
    class ScraperEngine {
        -scrapers: list~BaseScraper~
        +run(query, location, max_per_source) list~Job~
    }
    class DocumentTailor {
        -omni: OmniRouteClient
        -client: genai.Client
        +tailor(jd, resume, ...) TailoredDocuments
        +generate_cover_letter(...) str
    }
    class OmniRouteClient {
        -endpoint = "localhost:20128/v1/chat/completions"
        +generate(prompt) str
    }
    class JobAnalyzer {
        -tailor: DocumentTailor
        +analyse(jd, resume, company) JobAnalysis
    }
    class DocumentGenerator {
        +generate_cover_letter(...) Path
        +generate_resume_summary(...) Path
    }
    class EmailSender {
        +send_application(to, subject, body, attachments) bool
    }

    BaseScraper <|-- IndeedScraper
    BaseScraper <|-- LinkedInScraper
    ScraperEngine o-- BaseScraper
    JobAnalyzer --> DocumentTailor
    DocumentTailor o-- OmniRouteClient
```

### Python 5-Step Execution (`pipeline.py`)

```bash
PYTHONPATH=. .venv/bin/python pipeline.py \
  --query "Développeur Python Senior" \
  --location "Paris, France" \
  --max 10 \
  --min-score 60 \
  --send-emails
```

1. **Scrape**: Runs `IndeedScraper` and `LinkedInScraper` concurrently via `ScraperEngine`, deduplicating by URL into SQLite.
2. **Analyse**: Uses `JobAnalyzer` to score 0–100, extract structured requirements (`JobRequirements`), infer HR email, and produce ranked `ApplicationTip` recommendations.
3. **Generate Documents**: Produces `.docx` cover letters and resume summaries in `output/<job_id>/` via `DocumentGenerator`.
4. **Email Application (Optional)**: Sends SMTP SSL emails with attachments via `EmailSender` when `--send-emails` is passed and an HR email was detected.
5. **Ranked Dashboard**: Prints colorized terminal score bars, top job tips, and file paths.

Unit tests in [`tests/test_ai.py`](../tests/test_ai.py) and [`tests/test_db.py`](../tests/test_db.py) run cleanly offline against mocked Gemini responses and an in-memory SQLite database.

---

## 8. Data Models & Persistence

The project tracks state across three complementary stores:

```mermaid
erDiagram
    MASTER_PROFILE_JSON {
        object personal "name, headline, email, phone, location, links, languages"
        object summary "fr and en summaries"
        object skills "categorized skill arrays"
        array experience "work history with bullets"
        array projects "tech_stack and descriptions"
        array education "degrees and dates"
        array certifications "issuer and name"
    }

    PROCESSED_JOBS_JSON {
        string job_id PK "e.g. job_in-6ddfe80a0a2a2515"
        string title
        string company
        int fit_score "0-100 or -1 on error"
        string error
        datetime processed_at
    }

    FIREBASE_APPLICATIONS {
        string id PK
        string job_title
        string company_name
        string location
        string job_url
        int fit_score
        string match_summary
        array matched_keywords
        array missing_keywords
        string status "PENDING_REVIEW, APPLIED, ARCHIVED, NEEDS_REVIEW"
        datetime created_at
    }

    SQLITE_JOBS {
        int id PK
        string title
        string company
        string location
        string url UK
        string source
        text description
        datetime scraped_at
    }

    SQLITE_APPLICATIONS {
        int id PK
        int job_id FK
        string status "pending, applied, interview, offer, rejected, withdrawn"
        text cover_letter
        text tailored_resume
        text notes
        datetime applied_at
        datetime created_at
        datetime updated_at
    }

    SQLITE_JOBS ||--o{ SQLITE_APPLICATIONS : "has"
    PROCESSED_JOBS_JSON ||--o| FIREBASE_APPLICATIONS : "syncs matches"
```

---

## 9. Configuration, Scheduling & Diagnostics

### Environment Variables ([`.env.example`](../.env.example))
- **AI Engine**: `AI_PROVIDER` (`ollama` or `gemini`), `OLLAMA_HOST` (`http://localhost:11434`), `OLLAMA_MODEL` (`mistral`), `GEMINI_API_KEY`, `GEMINI_MODEL` (`gemini-3.5-flash`). Python also supports `USE_OMNIROUTE=true`, `OMNIROUTE_URL`, `OMNIROUTE_MODEL`.
- **Telegram**: `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID` (discoverable automatically via `npm run get-chat-id`).
- **Firebase**: `FIREBASE_PROJECT_ID`, `FIREBASE_DATABASE_URL`, `FIREBASE_SERVICE_ACCOUNT_PATH` (`credentials/serviceAccountKey.json`).
- **Search Targets**: `JOB_SEARCH_TERMS`, `JOB_LOCATION`, `JOB_COUNTRY`.
- **n8n & Gotenberg**: `N8N_PORT` (`5678`), `WEBHOOK_URL`, `N8N_ENCRYPTION_KEY`, `GOTENBERG_PORT` (`3000`).

### macOS Background Scheduling (`launchd`)
[`com.jobassistant.plist`](../com.jobassistant.plist) runs `run_job_assistant.sh 3 60` every **10,800 seconds (3 hours)** in the background:

```bash
cp com.jobassistant.plist ~/Library/LaunchAgents/
launchctl load ~/Library/LaunchAgents/com.jobassistant.plist
launchctl list | grep jobassistant
```

### Diagnostic Commands (`package.json`)

```bash
npm run ui               # Start Web Control Center on http://localhost:3333
npm run test-ollama      # Verify local Ollama & mistral JSON generation
npm run test-gemini      # Verify Gemini API key & configured model
npm run test-firebase    # Test Firestore read/write via serviceAccountKey.json
npm run get-chat-id      # Auto-detect Telegram Chat ID and save to .env
npm run generate-preview # Render output/preview_cv.pdf and output/preview_cover_letter.pdf
```

---

## 10. Complete File Map

| Path | Role |
| :--- | :--- |
| [`server.js`](../server.js) | Native Node.js HTTP server for Web Control Center + SSE log streaming + PDF serving + REST API |
| [`public/index.html`](../public/index.html), [`style.css`](../public/style.css), [`app.js`](../public/app.js) | Single-page Control Center UI (Runner, Tracker, Tailor On-Demand, Profile, Settings) |
| [`run_ui.sh`](../run_ui.sh) | One-click macOS launcher for Web UI (`http://localhost:3333`) |
| [`run_job_assistant.sh`](../run_job_assistant.sh) | CLI wrapper running `multi_job_scraper.js` with `tee` logging & 30-day log cleanup |
| [`com.jobassistant.plist`](../com.jobassistant.plist) | macOS `launchd` agent running `run_job_assistant.sh` every 3 hours |
| [`scrapers/multi_job_scraper.js`](../scrapers/multi_job_scraper.js) | Core Node.js pipeline: JobSpy + Arbeitnow + Moroccan boards → AI → PDF → Telegram → Firebase |
| [`scrapers/moroccan_scrapers.js`](../scrapers/moroccan_scrapers.js) | Concurrent Puppeteer scrapers for Rekrute.com, Emploi.ma, Bayt.com |
| [`scrapers/linkedin_scraper.js`](../scrapers/linkedin_scraper.js) | Standalone LinkedIn public guest API scraper |
| [`scripts/render_html.js`](../scripts/render_html.js) | Hydrates CV and Cover Letter HTML templates |
| [`scripts/generate_preview.js`](../scripts/generate_preview.js) | Generates `preview_cv.*` and `preview_cover_letter.*` in `output/` |
| [`scripts/firebase_client.js`](../scripts/firebase_client.js) | Firebase Admin SDK Firestore initializer |
| [`scripts/test_*.js`](../scripts/) / [`get_chat_id.js`](../scripts/get_chat_id.js) | Diagnostics for Ollama, Gemini, Firebase, Telegram PDFs, and Chat ID discovery |
| [`templates/cv_template.html`](../templates/cv_template.html), [`cover_letter_template.html`](../templates/cover_letter_template.html) | ATS-friendly 1-page A4 HTML/CSS templates |
| [`data/master_profile.json`](../data/master_profile.json) | Candidate master CV JSON (bilingual FR/EN summaries, skills, experience, projects, education) |
| [`data/processed_jobs.json`](../data/processed_jobs.json) | Runtime deduplication & score history cache |
| [`docker-compose.yml`](../docker-compose.yml) | Container orchestration for `n8n` (`:5678`) and `gotenberg` (`:3000`) |
| [`workflows/*.json`](../workflows/) | Exported n8n workflows (`job_assistant_main.json`, `telegram_callback.json`, `job_scraper_cron.json`) |
| [`tools/bookmarklet.js`](../tools/bookmarklet.js), [`bookmarklet_installer.html`](../tools/bookmarklet_installer.html) | Browser 1-click job capture bookmarklet & installer page |
| [`main.py`](../main.py), [`pipeline.py`](../pipeline.py), [`src/`](../src/) | Modular Python pipeline (Playwright scrapers, Gemini/OmniRoute AI, SQLAlchemy SQLite, `python-docx`, SMTP) |
| [`tests/`](../tests/) | Pytest suite (`test_ai.py`, `test_db.py`, `conftest.py`) |
