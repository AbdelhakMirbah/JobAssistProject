# 🤖 Job Assistant AI & n8n (Local Mac Setup)

An intelligent, ATS-compliant automation pipeline running locally on your Mac. It scrapes job boards, scores and tailors your CV bullet points and French/English cover letter (lettre de motivation) using **Ollama (`mistral`)** or **Google Gemini (`gemini-3.5-flash`)**, compiles them into 1-page A4 PDFs, logs everything to **Firebase**, and sends instant push notifications to **Telegram** with interactive buttons.

> 📖 **Looking for full technical documentation, sequence/ER diagrams, API reference, and all screenshots?** Read [**docs/DOCUMENTATION.md**](docs/DOCUMENTATION.md).

---

## 🖥️ Web Control Center (Easiest Way to Use)

Launch the interactive local web dashboard with one command:

```bash
./run_ui.sh
# or
npm run ui
```

Opens **http://localhost:3333** directly in your browser with:
- **Pipeline Runner**: Sliders for job limits and score thresholds, plus live streaming terminal logs.
- **Applications Tracker**: Search and filter past applications, view match scores, and open CV/Cover Letter PDFs directly in the browser.
- **On-Demand Tailoring**: Paste any job offer link or description for instant ATS-tailored PDFs.
- **Profile & Settings**: Edit your master profile and configure AI models (`Ollama` / `Gemini`) with live diagnostic testing.

![JobAssistant AI Control Center](docs/screenshots/01_ui_automation_runner.png)

---

## 🗺️ Pipeline Architecture Decision

This project has **two independent pipelines**. Here is which one to use:

| | Node.js Path ✅ **Production** | Python Path 🔬 **Experimental** |
|---|---|---|
| **Entry point** | `./run_job_assistant.sh` or Web UI | `python pipeline.py` |
| **AI engine** | Ollama (mistral) or Gemini REST | Gemini REST or OmniRoute |
| **Output** | 1-page A4 PDFs via Puppeteer | DOCX via python-docx |
| **Delivery** | Telegram Bot + inline buttons | SMTP email |
| **Cache** | SQLite (`data/job_cache.db`) | SQLite (`src/db/`) |
| **Status** | **Use this for everything** | Research / fallback only |

> 📄 For the full Architecture Decision Record see [**docs/ADR-001-dual-pipeline.md**](docs/ADR-001-dual-pipeline.md)

---

## 🏗️ Architecture Overview

```mermaid
flowchart TD
    A["Job Sources (JobSpy, Arbeitnow, Rekrute, Emploi.ma, Bayt)"] --> B["Scraper Pipeline (multi_job_scraper.js)"]
    BM["1-Click Browser Bookmarklet"] --> W["n8n Webhook (:5678)"]
    UI["Web Control Center (server.js :3333)"] --> B
    LA["macOS LaunchAgent / run_job_assistant.sh"] --> B
    B --> C["Read Master Profile (data/master_profile.json)"]
    W --> C
    C --> D["AI Engine (Ollama mistral or Gemini 3.5 Flash)"]
    D --> E["PDF Engine (Puppeteer / Gotenberg :3000)"]
    E --> F["Persistence (Firebase + data/processed_jobs.json)"]
    E --> G["Telegram Bot (PDFs + Inline Apply / Skip Buttons)"]
    G --> H["Callback Workflow (Update Status to APPLIED)"]
```

---

## 📁 Project Structure

```
jobAssistant N8n/
├── server.js                   # Web Control Center HTTP + SSE server (:3333)
├── public/                     # Control Center frontend (index.html, style.css, app.js)
├── run_ui.sh                   # One-click Web UI launcher
├── run_job_assistant.sh        # Automated CLI pipeline runner with logging
├── com.jobassistant.plist      # macOS LaunchAgent (runs every 3 hours)
├── docker-compose.yml          # Local n8n (:5678) + Gotenberg (:3000) PDF engine
├── .env.example                # Configuration template (Ollama, Gemini, Telegram, Firebase)
├── docs/
│   ├── DOCUMENTATION.md        # Full architecture, diagrams, API reference & guide
│   └── screenshots/            # UI & rendered document screenshots
├── data/
│   ├── master_profile.json     # Your master CV data (experiences, skills, contact)
│   └── processed_jobs.json     # Runtime cache of processed job offers & scores
├── scrapers/
│   ├── multi_job_scraper.js    # Main Node.js scraping -> AI -> PDF -> Telegram pipeline
│   ├── moroccan_scrapers.js    # Parallel Puppeteer scrapers (Rekrute, Emploi.ma, Bayt)
│   └── linkedin_scraper.js     # LinkedIn guest API job scraper
├── templates/
│   ├── cv_template.html        # 1-page A4 ATS-parsable CV template
│   └── cover_letter_template.html # Matching Lettre de Motivation template
├── workflows/
│   ├── job_assistant_main.json # Main n8n workflow (Webhook -> Gemini -> PDF -> Telegram)
│   ├── job_scraper_cron.json   # n8n 6-hour scheduled scraper workflow
│   └── telegram_callback.json  # Telegram button callback workflow
├── tools/
│   ├── bookmarklet.js          # 1-click job scraper code
│   └── bookmarklet_installer.html # Drag-and-drop installer for browser bookmarks bar
├── scripts/
│   ├── render_html.js          # HTML template hydrator
│   ├── generate_preview.js     # Generates preview CV & Letter locally
│   ├── test_ollama.js          # Verifies local Ollama service
│   ├── test_gemini.js          # Verifies Gemini API key & model
│   └── test_firebase.js        # Verifies Firebase Firestore connection
├── main.py & pipeline.py       # Modular Python CLI pipeline (SQLite + DOCX + SMTP)
├── src/                        # Python scrapers (Playwright), AI (Gemini/OmniRoute), DB
└── tests/                      # Python pytest unit tests
```

---

## ⚡ 5-Minute Quickstart

### Step 1: Copy `.env.example` to `.env`
```bash
cp .env.example .env
```

### Step 2: Fill your 3 credentials in `.env`

1. **Google Gemini API Key (Free):**
   * Go to [Google AI Studio](https://aistudio.google.com/app/apikey).
   * Create an API key and set `GEMINI_API_KEY=AIzaSy...`

2. **Telegram Bot Token & Chat ID (Free):**
   * Open Telegram and message `@BotFather`. Send `/newbot`, choose a name and username. Copy the token to `TELEGRAM_BOT_TOKEN`.
   * Message `@userinfobot` on Telegram to get your numeric Chat ID. Copy it to `TELEGRAM_CHAT_ID`.
   * Send a first message (e.g. "hi") to your new bot so it has permission to message you.

3. **Firebase Firestore Admin Key (Free):**
   * Go to [Firebase Console](https://console.firebase.google.com/).
   * Create a project (or use an existing one) and enable **Cloud Firestore** (Test mode or production rules).
   * Go to **Project Settings** (gear icon) → **Service Accounts** → Click **Generate new private key**.
   * Save the downloaded `.json` file as `credentials/serviceAccountKey.json`.
   * Set `FIREBASE_PROJECT_ID=your-project-id` in `.env`.

---

### Step 3: Customize Your Master Profile

Open [`data/master_profile.json`](file:///Users/abdelhakmirbah/Desktop/CVs/jobAssistant%20N8n/data/master_profile.json) and replace the placeholder text with your:
* Contact details (Name, Email, Phone, LinkedIn, GitHub).
* Real work experience and bullet points.
* Real technical skills and education.

You can preview the rendered documents anytime by running:
```bash
npm run generate-preview
```
This generates HTML and PDF previews in the [`output/`](file:///Users/abdelhakmirbah/Desktop/CVs/jobAssistant%20N8n/output/) directory.

---

### Step 4: Start n8n & PDF Engine

Make sure **Docker Desktop** is open on your Mac, then run:
```bash
docker compose up -d
```
Your local services are now running:
* **n8n Web UI:** [http://localhost:5678](http://localhost:5678)
* **Gotenberg PDF Engine:** [http://localhost:3000](http://localhost:3000)

*(Alternative: If you prefer not to use Docker, you can run `npx n8n` directly in your terminal).*

---

### Step 5: Import Workflows into n8n

1. Open [http://localhost:5678](http://localhost:5678) in your browser.
2. Complete the initial 1-minute local account setup.
3. In n8n, click **Workflows** → **Add Workflow** → Click the **`...`** (top right) → **Import from File**.
4. Select [`workflows/job_assistant_main.json`](file:///Users/abdelhakmirbah/Desktop/CVs/jobAssistant%20N8n/workflows/job_assistant_main.json).
5. Add your Telegram credential in n8n (enter your Bot Token).
6. Click **Save** and toggle the workflow to **Active**.
7. *(Optional)* Repeat the import for [`workflows/telegram_callback.json`](file:///Users/abdelhakmirbah/Desktop/CVs/jobAssistant%20N8n/workflows/telegram_callback.json) for inline button actions.

---

### Step 6: Install the 1-Click Browser Bookmarklet

1. Open [`tools/bookmarklet_installer.html`](file:///Users/abdelhakmirbah/Desktop/CVs/jobAssistant%20N8n/tools/bookmarklet_installer.html) in your browser (Chrome, Brave, Safari).
2. Drag the blue **"⚡ Tailor with Job Assistant"** button onto your browser's Bookmarks bar.
3. When viewing any job on LinkedIn, Welcome to the Jungle, or Indeed:
   * Click the bookmark.
   * A popup appears with extracted title, company, and description.
   * Click **"🚀 Tailor & Send to Telegram"**.
   * Within seconds, your phone buzzes with your customized CV & Cover Letter PDFs ready for approval!

---

## 🧪 Testing Your Components

```bash
# 1. Test your local Ollama service (mistral)
npm run test-ollama

# 2. Test your Google Gemini API key
npm run test-gemini

# 3. Test your Firebase connection
npm run test-firebase

# 4. Generate a local preview of CV and Cover Letter
npm run generate-preview
```

---

## 🤖 Automated Job Scraping Pipeline (JobSpy + Moroccan Boards + Ollama / Gemini)

The assistant combines **JobSpy** (`ts-jobspy`), **Arbeitnow** fallback, and **Moroccan tech boards** (`Rekrute.com`, `Emploi.ma`, `Bayt.com`) with local **Ollama (`mistral`)** or **Google Gemini**:

```bash
# Process up to 3 matching jobs (minimum 60% fit score)
./run_job_assistant.sh

# Or pass custom limits: ./run_job_assistant.sh <max_jobs> <min_score>
./run_job_assistant.sh 5 65
```

### Search Configuration in `.env`:
```ini
AI_PROVIDER=ollama
OLLAMA_MODEL=mistral
JOB_SEARCH_TERMS=Junior Software Engineer,Software Engineer,Junior Data Engineer,Data Engineer,Développeur Full Stack,Développeur Mobile
JOB_LOCATION=Morocco
JOB_COUNTRY=morocco
```

For full documentation including sequence diagrams, ER data models, Python CLI (`pipeline.py`), n8n workflows, and REST API specs, see [**docs/DOCUMENTATION.md**](docs/DOCUMENTATION.md).
