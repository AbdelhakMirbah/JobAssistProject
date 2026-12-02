# CareerPilot AI — Complete Project Documentation

An end-to-end, ATS-compliant job search and application automation suite running locally on macOS. It combines multi-board job scraping (**JobSpy**, **Arbeitnow**, **Rekrute**, **Emploi.ma**, **Bayt**, and **LinkedIn via Agent Reach**), local (**Ollama / Mistral**) and cloud (**Google Gemini**) AI scoring & tailoring, pixel-perfect 1-page A4 PDF compilation (**Puppeteer**), a zero-dependency **Web Control Center**, **SQLite WAL** deduplication cache, **Telegram** interactive notifications, and **Firebase Realtime Database** logging.

---

## Table of Contents

1. [System Architecture Overview](#1-system-architecture-overview)
2. [Execution Modes](#2-execution-modes)
3. [Web Control Center UI & API Reference](#3-web-control-center-ui--api-reference)
4. [Automated Scraping & AI Pipeline](#4-automated-scraping--ai-pipeline)
5. [Document Templates & PDF Engine](#5-document-templates--pdf-engine)
6. [Data Models & Persistence](#6-data-models--persistence)
7. [Configuration, Scheduling & Diagnostics](#7-configuration-scheduling--diagnostics)
8. [Complete File Map](#8-complete-file-map)

---

## 1. System Architecture Overview

CareerPilot AI is built around a shared candidate profile ([`data/master_profile.json`](../data/master_profile.json)), SQLite deduplication ([`src/jobCache.js`](../src/jobCache.js)), and HTML/PDF rendering templates ([`templates/`](../templates/)).

```mermaid
flowchart TD
    subgraph EntryPoints["User & Automation Entry Points"]
        UI["Web Control Center (server.js :3333)"]
        CLI["Shell Runner (run_job_assistant.sh)"]
        LA["macOS LaunchAgent (com.careerpilot.plist)"]
    end

    subgraph Scraping["Job Ingestion & Scraping"]
        JS["ts-jobspy (Indeed)"]
        AN["Arbeitnow Fallback API"]
        MA["Moroccan Boards (Rekrute, Emploi.ma, Bayt)"]
        AR["Agent Reach LinkedIn + Exa Fallback (agent_reach_scraper.js)"]
    end

    subgraph AIEngine["AI Scoring & Tailoring"]
        OL["Ollama Local LLM (mistral @ :11434)"]
        GM["Google Gemini REST (gemini-3.5-flash)"]
        VAL["JSON Extractor & Validator (src/aiUtils.js)"]
    end

    subgraph Rendering["Document Rendering"]
        RH["HTML Hydrator (scripts/render_html.js)"]
        PUP["Puppeteer Headless Chromium (1-Page A4 PDF)"]
    end

    subgraph Delivery["Persistence & Delivery"]
        SQL["SQLite WAL Cache (data/job_cache.db)"]
        FB["Firebase Realtime DB"]
        TG["Telegram Bot API (PDFs + Inline Buttons)"]
    end

    UI -->|SSE Spawn| CLI
    UI -->|On-Demand| AIEngine
    LA -->|Triggers every 3h| CLI
    CLI --> JS
    JS -->|0 results| AN
    CLI --> MA
    CLI --> AR
    Scraping --> SQL
    SQL --> AIEngine

    OL -->|Primary when AI_PROVIDER=ollama| VAL
    GM -->|Fallback or Primary| VAL
    VAL --> RH
    RH --> PUP
    PUP --> TG
    VAL --> FB
    VAL --> SQL
```

---

## 2. Execution Modes

| Mode | Entry Point | AI Engine | PDF Format | Best Use Case |
| :--- | :--- | :--- | :--- | :--- |
| **Web Control Center** | `./run_ui.sh` or `npm run ui` | Ollama (`mistral`) or Gemini | 1-Page A4 PDF (Puppeteer) | Interactive control, live SSE logs, reviewing tracked applications, paste-and-tailor, editing profile |
| **CLI / Scheduled Batch** | `./run_job_assistant.sh [max] [score]` | Ollama (`mistral`) with Gemini support | 1-Page A4 PDF (Puppeteer) | Automated multi-board scraping, SQLite dedup, Telegram push & Firebase sync |

---

## 3. Web Control Center UI & API Reference

The Web Control Center is served by [`server.js`](../server.js) using Node's native `http` module (zero external server dependencies) on **`http://localhost:3333`**. Its frontend lives in [`public/index.html`](../public/index.html), [`public/style.css`](../public/style.css), and [`public/app.js`](../public/app.js).

### 3.1 Screenshots of the Control Center

#### Tab 1 — Automation Runner (Dark Theme & Live SSE Terminal)
Allows setting `Max Jobs` (1–10) and `Minimum Score Threshold` (40%–90%), launching or stopping [`run_job_assistant.sh`](../run_job_assistant.sh), and watching real-time output streamed via Server-Sent Events (`/api/run/stream`).

![Automation Runner Tab](screenshots/01_ui_automation_runner.png)

#### Tab 2 — Applications Tracker (Dark & Light Themes)
Displays all processed jobs from SQLite (`data/job_cache.db` via [`src/jobCache.js`](../src/jobCache.js)) sorted chronologically, with color-coded fit scores, search/filter controls (`All`, `Matched ≥60%`, `Skipped`), and in-browser PDF modal viewers.

![Applications Tracker Dark Theme](screenshots/02_ui_applications_tracker.png)

![Applications Tracker Light Theme](screenshots/03_ui_light_theme_tracker.png)

#### Tab 3 — Tailor On-Demand
Allows pasting any individual job posting (Title, Company, Location, URL, Description) to score compatibility, inspect matching/missing skills, generate custom PDFs immediately, save to SQLite, and optionally push the result to Telegram.

![Tailor On-Demand Tab](screenshots/04_ui_tailor_on_demand.png)

#### Tab 4 — Master Profile Editor
Provides structured inputs and raw JSON editing for [`data/master_profile.json`](../data/master_profile.json), plus a **Preview Current CV & Letter** action calling [`generatePreview()`](../scripts/generate_preview.js).

![Master Profile Tab](screenshots/05_ui_master_profile.png)

#### Tab 5 — Settings & Connection Diagnostics
Configures `.env` variables (`AI_PROVIDER`, `GEMINI_MODEL`, `JOB_SEARCH_TERMS`, `JOB_LOCATION`, `JOB_COUNTRY`) and provides live health checks for local Ollama, Google Gemini API, and Telegram Bot alerts.

![Settings & Diagnostics Tab](screenshots/06_ui_settings_diagnostics.png)

### 3.2 `server.js` REST & Streaming API Endpoints

| Method | Path | Description |
| :--- | :--- | :--- |
| `GET` | `/api/status` | Returns runtime state (`running`), active AI provider/model, Telegram/Firebase flags, search terms, and aggregate metrics from SQLite (`total_processed`, `matched_jobs`, `skipped_jobs`, `pdf_count`). |
| `GET` | `/api/jobs` | Lists processed jobs from `data/job_cache.db` sorted newest-first, resolving matching `CV_<Company>.pdf` and `Lettre_<Company>.pdf` URLs in `output/`. |
| `POST` | `/api/run` | Spawns `/bin/bash run_job_assistant.sh <maxJobs> <minScore>` (returns `409` if already running). |
| `GET` | `/api/run/stream` | Server-Sent Events (`text/event-stream`) streaming up to 2,000 buffered log lines and real-time `log` / `status` events. |
| `POST` | `/api/stop` | Sends `SIGTERM` (escalating to `SIGKILL` after 3s) to the active child process. |
| `POST` | `/api/tailor-single` | Calls `tailorJob()` + `renderPdfs()` directly for a custom job payload, persists to SQLite, and optionally sends Telegram alert. |
| `GET` / `POST` | `/api/profile` | Reads or validates & saves [`data/master_profile.json`](../data/master_profile.json). |
| `POST` | `/api/generate-preview` | Runs `generatePreview()` to regenerate `output/preview_cv.*` and `output/preview_cover_letter.*`. |
| `GET` / `POST` | `/api/config` | Reads or persists `.env` keys (`AI_PROVIDER`, `GEMINI_MODEL`, `OLLAMA_HOST`, `OLLAMA_MODEL`, `JOB_SEARCH_TERMS`, `JOB_LOCATION`, `JOB_COUNTRY`, `TELEGRAM_CHAT_ID`). |
| `POST` | `/api/test/ollama` | Tests `OLLAMA_HOST/api/generate` with `OLLAMA_MODEL` and returns latency + response. |
| `POST` | `/api/test/gemini` | Tests Gemini `generateContent` endpoint with `GEMINI_MODEL` and returns latency + response. |
| `POST` | `/api/test/telegram` | Sends a Markdown test ping via Telegram `sendMessage`. |
| `GET` | `/output/:filename` | Serves generated `.pdf` or `.html` files from `output/` (`inline` by default, or `attachment` with `?download=1`). |

---

## 4. Automated Scraping & AI Pipeline

The automated batch pipeline lives in [`scrapers/multi_job_scraper.js`](../scrapers/multi_job_scraper.js), [`scrapers/moroccan_scrapers.js`](../scrapers/moroccan_scrapers.js), and [`scrapers/agent_reach_scraper.js`](../scrapers/agent_reach_scraper.js), orchestrated by [`run_job_assistant.sh`](../run_job_assistant.sh).

### 4.1 Pipeline Execution Sequence

```mermaid
sequenceDiagram
    autonumber
    actor User as Scheduler or Web UI
    participant SH as run_job_assistant.sh
    participant Scraper as multi_job_scraper.js
    participant Boards as JobSpy / Moroccan / Agent Reach
    participant Cache as SQLite (job_cache.db)
    participant AI as Ollama (mistral) or Gemini
    participant PDF as render_html.js + Puppeteer
    participant TG as Telegram Bot API
    participant FB as Firebase RTDB

    User->>SH: Execute (maxJobs=3, minScore=60)
    SH->>SH: Health check Ollama (/api/tags)
    SH->>Scraper: node scrapers/multi_job_scraper.js 3 60
    Scraper->>Cache: initDB() + 90-day TTL cleanup
    Scraper->>Boards: Query Indeed via ts-jobspy (+ Arbeitnow fallback)
    Scraper->>Boards: Parallel Puppeteer scrape (Rekrute, Emploi.ma, Bayt)
    Scraper->>Boards: Agent Reach LinkedIn search (auto Web fallback on NEED_LOGIN)
    Boards-->>Scraper: Deduplicated job postings
    Scraper->>Cache: Filter out jobs where isProcessed(id) == true

    loop For each unprocessed job until successCount >= maxJobs
        Scraper->>AI: tailorJob(job, master_profile.json)
        AI-->>Scraper: Extracted & validated JSON (extractJSON + validateAiResponse)
        Scraper->>Cache: markProcessed(id, score, status)

        alt fit_score >= minScore
            Scraper->>PDF: Hydrate HTML templates & convert to A4 PDF
            PDF-->>Scraper: CV_<Company>.pdf + Lettre_<Company>.pdf
            Scraper->>TG: sendMessage (Markdown + Inline Keyboard)
            Scraper->>TG: sendDocument (CV PDF + Cover Letter PDF)
            Scraper->>FB: PUT /applications/<id>.json (PENDING_REVIEW)
        else fit_score < minScore
            Scraper->>Scraper: Log skipped job
        end
    end

    Scraper-->>SH: Exit 0 + write timestamped log in logs/
```

### 4.2 Multi-Source Scraping Strategy

1. **Primary (`ts-jobspy`)**: Searches Indeed (`sites: ['indeed']`, `resultsWanted: 5` per term) across `JOB_SEARCH_TERMS`. Automatically excludes senior/non-target titles (`lead`, `principal`, `head of`, `director`, `vp `, `cto`, `architect`, `sales`, `marketing`, `recruiter`, `hr `, `stage`, `internship`, `stagiaire`).
2. **Public Fallback (Arbeitnow)**: Triggered automatically if JobSpy yields 0 offers; filters `https://www.arbeitnow.com/api/job-board-api` for tech keywords (`data`, `software`, `python`, `developer`, `engineer`, `web`, `mobile`).
3. **Moroccan Tech Boards ([`moroccan_scrapers.js`](../scrapers/moroccan_scrapers.js))**: Launches one shared headless Puppeteer browser and runs `Promise.allSettled` concurrently across **Rekrute.com**, **Emploi.ma**, and **Bayt.com Morocco**.
4. **Agent Reach LinkedIn ([`agent_reach_scraper.js`](../scrapers/agent_reach_scraper.js))**: Tries `agent-reach linkedin jobs` when authenticated; on `NEED_LOGIN` (or when `AGENT_REACH_LINKEDIN_MODE=web`), immediately fails over to `agent-reach web search` (`Exa`, login-free) filtered to active `linkedin.com/jobs/view/` listings.

### 4.3 AI Provider Failover & JSON Safety

- `callOllama()` parses output using [`extractJSON()`](../src/aiUtils.js), handling code fences, prose wrappers, and trailing commas.
- `validateAiResponse()` verifies required keys (`fit_score`, `match_summary`, `tailored_summary`, `tailored_experience`, `cover_letter`) and sends a Telegram alert if malformed instead of crashing the run.
- When `AI_PROVIDER=gemini`, `callGemini()` retries transient 429/503 errors with backoff and falls back to local Ollama on fatal failure.
- Language matching automatically writes the 3-paragraph cover letter in **French** or **English**.

---

## 5. Document Templates & PDF Engine

[`scripts/render_html.js`](../scripts/render_html.js) exports `renderCvHtml(profile, tailoredData)` and `renderCoverLetterHtml(profile, tailoredData)`, escaping all dynamic text (`esc()`) before replacing tokens in:

- **[`templates/cv_template.html`](../templates/cv_template.html)**: Strict 1-page A4 ATS-parsable layout (`10mm 12mm` margins).
- **[`templates/cover_letter_template.html`](../templates/cover_letter_template.html)**: Matching A4 cover letter (`18mm 20mm` margins).

| 1-Page ATS CV Template | Matching Cover Letter Template |
| :---: | :---: |
| ![Generated CV Preview](screenshots/07_generated_cv_template.png) | ![Generated Cover Letter Preview](screenshots/08_generated_cover_letter.png) |

---

## 6. Data Models & Persistence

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

    SQLITE_PROCESSED_JOBS {
        string job_id PK "e.g. job_in-6ddfe80a0a2a2515"
        string title
        string company
        int fit_score "0-100 or -1 on error"
        string status "PROCESSED, SKIPPED, ERROR"
        string error
        int processed_at "Unix timestamp (90-day TTL)"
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
        string status "PENDING_REVIEW, APPLIED"
        datetime created_at
    }

    SQLITE_PROCESSED_JOBS ||--o| FIREBASE_APPLICATIONS : "syncs matches"
```

---

## 7. Configuration, Scheduling & Diagnostics

### Environment Variables ([`.env.example`](../.env.example))
- **AI Engine**: `AI_PROVIDER` (`ollama` or `gemini`), `OLLAMA_HOST` (`http://localhost:11434`), `OLLAMA_MODEL` (`mistral`), `GEMINI_API_KEY`, `GEMINI_MODEL` (`gemini-3.5-flash`).
- **Agent Reach**: `AGENT_REACH_LINKEDIN_MODE` (`auto`, `web`, or `cli`).
- **Telegram**: `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID` (`npm run get-chat-id`).
- **Firebase**: `FIREBASE_PROJECT_ID`, `FIREBASE_DATABASE_URL`.
- **Search Targets**: `JOB_SEARCH_TERMS`, `JOB_LOCATION`, `JOB_COUNTRY`.

### Scheduling & Process Control
- [`com.careerpilot.plist`](../com.careerpilot.plist) — macOS `launchd` agent running `run_job_assistant.sh 3 60` every 3 hours (`10800s`).
- [`stop_all.sh`](../stop_all.sh) (`npm run stop`) — stops Web UI, Node scrapers, Puppeteer headless browsers, and LaunchAgent.

---

## 8. Complete File Map

| Path | Role |
| :--- | :--- |
| [`server.js`](../server.js) | Native Node.js HTTP server for Web Control Center + SSE log streaming + PDF serving + REST API |
| [`public/index.html`](../public/index.html), [`style.css`](../public/style.css), [`app.js`](../public/app.js) | Single-page Control Center UI (Runner, Tracker, Tailor On-Demand, Profile, Settings) |
| [`run_ui.sh`](../run_ui.sh) | One-click macOS launcher for Web UI (`http://localhost:3333`) |
| [`run_job_assistant.sh`](../run_job_assistant.sh) | CLI wrapper with `.env` parser, Ollama health check, Telegram alert & `tee` logging |
| [`stop_all.sh`](../stop_all.sh) | Graceful shutdown script for UI, scrapers, browsers, LaunchAgent & optional Ollama |
| [`com.careerpilot.plist`](../com.careerpilot.plist) | macOS `launchd` agent configuration (every 3 hours) |
| [`scrapers/multi_job_scraper.js`](../scrapers/multi_job_scraper.js) | Core Node.js pipeline: JobSpy + Moroccan boards + Agent Reach → AI → PDF → Telegram → Firebase |
| [`scrapers/moroccan_scrapers.js`](../scrapers/moroccan_scrapers.js) | Concurrent Puppeteer scrapers for Rekrute.com, Emploi.ma, Bayt.com |
| [`scrapers/agent_reach_scraper.js`](../scrapers/agent_reach_scraper.js) | Agent Reach CLI LinkedIn scraper with login-free Exa Web Search failover |
| [`src/aiUtils.js`](../src/aiUtils.js) | Tolerant JSON parser (`extractJSON`) & response schema validator (`validateAiResponse`) |
| [`src/jobCache.js`](../src/jobCache.js) | SQLite WAL deduplication cache (`data/job_cache.db`) with 90-day TTL cleanup |
| [`scripts/render_html.js`](../scripts/render_html.js), [`generate_preview.js`](../scripts/generate_preview.js) | HTML template hydration & local preview rendering |
| [`scripts/test_*.js`](../scripts/) / [`get_chat_id.js`](../scripts/get_chat_id.js) | Unit/integration checks (Ollama, Gemini, Cache, AI Utils, Agent Reach) & Chat ID setup |
| [`scripts/pre-commit-hook.sh`](../scripts/pre-commit-hook.sh), [`install_hooks.sh`](../scripts/install_hooks.sh) | Git security pre-commit hook blocking `.env` and key files |
| [`templates/cv_template.html`](../templates/cv_template.html), [`cover_letter_template.html`](../templates/cover_letter_template.html) | ATS-friendly 1-page A4 HTML/CSS templates |
| [`data/master_profile.json`](../data/master_profile.json) | Candidate master CV JSON (bilingual FR/EN summaries, skills, experience, projects, education) |
