# CareerPilot AI — Complete Project Guide

**Repository:** JobAssistProject

**Owner:** AbdelhakMirbah

**Project name:** CareerPilot AI

**Version:** 3.0.0

**Primary platform:** macOS

**Technology style:** Local-first Node.js automation

**Last major release update:** December 2026

---

## 1. Executive summary

CareerPilot AI is a local job-search and application-automation system. It discovers relevant vacancies from multiple sources, evaluates them against a master candidate profile, generates job-tailored ATS CV and cover-letter PDFs, records applications in SQLite, optionally stores summaries in Firebase, and optionally sends PDFs and application controls through Telegram.

The project is designed for one candidate at a time. The primary candidate is Abdelhak Mirbah, and the profile is stored in `data/master_profile.json`.

The system has two primary user interfaces:

1. A local web dashboard at `http://127.0.0.1:3333`.
2. A macOS shell pipeline that can run manually or through LaunchAgent scheduling.

It is not a hosted SaaS application. Its default security model assumes a single user running it on a personal Mac.

---

## 2. Project goals

The project aims to:

- Find relevant junior-to-mid-level software, data, full-stack, and engineering roles.
- Deduplicate jobs across multiple sources.
- Avoid repeatedly processing the same vacancy.
- Match candidate skills against job descriptions using Ollama or Gemini.
- Produce truthful, ATS-friendly CV and cover-letter documents.
- Keep a persistent local application history.
- Send useful alerts and PDFs through Telegram.
- Provide a browser interface for running, reviewing, and tailoring applications.
- Run automatically in the background every three hours on macOS.

---

## 3. Main capabilities

### Job discovery

CareerPilot AI discovers offers from:

- JobSpy / Indeed through `ts-jobspy`.
- Arbeitnow public API as a fallback.
- Rekrute.com.
- Emploi.ma.
- Bayt.com Morocco.
- LinkedIn through Agent Reach.

### AI evaluation and tailoring

The system:

- Reads the job title, location, URL, description, and company.
- Reads `data/master_profile.json`.
- Sends a structured prompt to Ollama or Gemini.
- Calculates a fit score.
- Extracts matched and missing keywords.
- Creates a role-specific headline.
- Creates a professional summary.
- Chooses relevant experience and projects.
- Creates a French or English cover letter.
- Sanitizes generated details against the master profile to reduce hallucinations.

### Document generation

The system generates:

- A4 CV PDF.
- A4 cover-letter PDF.
- HTML preview files.
- Job-ID-aware PDF names to reduce collisions between employers or vacancies.

### Storage and delivery

The system can:

- Store application results in SQLite WAL mode.
- Migrate a legacy JSON cache.
- Save matching applications to Firebase Realtime Database.
- Send a summary and PDF documents to Telegram.
- Expose preview and downloaded PDFs in the web UI.

### Browser control

The web UI provides:

- Live runner controls.
- Pipeline status and Server-Sent Events.
- Applications search and filtering.
- PDF preview modal.
- On-demand job tailoring.
- Master profile editing.
- Ollama, Gemini, and Telegram diagnostics.
- AI provider and job search configuration.
- LinkedIn scraping mode selection.

---

## 4. Technology stack

### Runtime

- Node.js ES modules.
- Native Node HTTP server.
- Node child-process APIs.
- Bash shell automation.
- macOS LaunchAgent scheduling.

### Dependencies

- `better-sqlite3` — local SQLite persistence.
- `dotenv` — environment-variable loading.
- `puppeteer` — Chromium automation and PDF rendering.
- `ts-jobspy` — Indeed job scraping abstraction.

### AI integrations

- Ollama, commonly with `mistral`.
- Google Gemini REST API.
- Optional Gemini fallback to local Ollama.

### External integrations

- Telegram Bot API.
- Firebase Realtime Database REST API.
- Agent Reach CLI for LinkedIn and web search.
- Arbeitnow public job API.

### Generated formats

- HTML templates.
- A4 PDF documents.
- SQLite database.
- Timestamped log files.
- JSON master profile.

---

## 5. Repository structure

```text
career-pilot-ai/
├── server.js                         # Web server, REST API, SSE, child process control
├── public/
│   ├── index.html                    # Web dashboard markup
│   ├── app.js                        # Browser application behavior
│   └── style.css                     # Dashboard styling
├── run_ui.sh                         # Start UI and open browser
├── run_job_assistant.sh              # Production batch-run wrapper
├── stop_all.sh                       # Stop project processes
├── com.careerpilot.plist             # macOS LaunchAgent schedule
├── package.json                      # Scripts and dependencies
├── package-lock.json                 # Exact dependency lock
├── .env.example                      # Configuration template
├── .gitignore                        # Secrets, dependencies, logs, and generated data exclusions
├── README.md                         # Project overview
├── RUNBOOK.md                        # Operational command reference
├── docs/
│   ├── DOCUMENTATION.md              # Architecture and API documentation
│   ├── PROJECT_COMPLETE_GUIDE.md     # This complete project guide
│   └── screenshots/                  # UI and document screenshots
├── data/
│   └── master_profile.json           # Candidate profile used for tailoring
├── scrapers/
│   ├── multi_job_scraper.js          # Main pipeline orchestration
│   ├── moroccan_scrapers.js          # Rekrute, Emploi.ma, Bayt scrapers
│   └── agent_reach_scraper.js        # LinkedIn CLI and web fallback
├── src/
│   ├── aiUtils.js                    # JSON extraction and response validation
│   ├── jobCache.js                   # SQLite cache implementation
│   ├── documentNames.js              # Job-aware PDF filename generation
│   └── retryUtils.js                 # Retry and transient-error helpers
├── templates/
│   ├── cv_template.html              # CV HTML and CSS
│   └── cover_letter_template.html    # Cover-letter HTML and CSS
├── scripts/
│   ├── render_html.js                # HTML template renderer
│   ├── generate_preview.js           # Preview PDF generator
│   ├── get_chat_id.js                # Telegram chat discovery
│   ├── test_ai_utils.js              # AI utility tests
│   ├── test_cache.js                 # SQLite cache tests
│   ├── test_agent_reach.js           # Agent Reach tests
│   ├── test_server.js                # Web API smoke tests
│   ├── test_ollama.js                # Local Ollama test
│   ├── test_gemini.js                # Gemini test
│   ├── install_hooks.sh              # Git hook installer
│   └── pre-commit-hook.sh            # Secret commit guard
├── CVs/                              # Static reference CV PDFs
├── output/                           # Generated HTML/PDF files
├── logs/                             # Pipeline and launchd logs
└── com.careerpilot.plist             # macOS scheduled runner definition
```

Generated and sensitive items are intentionally excluded by `.gitignore`:

- `.env`
- `node_modules/`
- `data/job_cache.db*`
- `logs/`
- `output/`
- credential directories
- JSON migration/runtime files

---

## 6. Master profile

The main data source is `data/master_profile.json`.

### Top-level sections

- `personal`: name, headline, email, phone, location, links, languages.
- `summary`: French and English default summaries.
- `skills`: categorized technology and method arrays.
- `experience`: work experience and internship entries.
- `projects`: project names, dates, technologies, and descriptions.
- `education`: degrees, institutions, and dates.
- `certifications`: certification details.

### Intended behavior

The master profile is the truth source. AI is instructed not to invent employers, dates, certifications, metrics, degrees, responsibilities, or achievements. V3 includes additional profile-grounding code that replaces or filters AI-selected experience and project facts with master-profile entries.

The profile can be edited:

- Directly in `data/master_profile.json`.
- Through the web dashboard profile editor.
- Through raw JSON editing in the profile tab.

---

## 7. Job discovery pipeline

## 7.1 Entry points

The pipeline can start from:

- `./run_job_assistant.sh`.
- `npm run scrape-jobs`.
- `npm run scrape-jobs:5`.
- `server.js` through `/api/run`.
- macOS LaunchAgent through `com.careerpilot.plist`.

## 7.2 JobSpy and Indeed

`fetchTargetTechJobs()` iterates over `JOB_SEARCH_TERMS`.

For each term it:

1. Calls `ts-jobspy` using Indeed.
2. Requests up to five results.
3. Excludes roles containing senior, management, sales, marketing, recruiting, HR, internship, or architectural keywords.
4. Deduplicates by job URL.
5. Normalizes the result into the internal job shape.

If JobSpy returns no jobs, it queries the Arbeitnow public job-board API and filters the results by basic technology keywords.

## 7.3 Moroccan boards

`fetchAllMoroccanBoardJobs()` launches one shared Puppeteer browser and runs three scraper functions concurrently:

- Rekrute.
- Emploi.ma.
- Bayt.

Each scraper extracts title, URL, company, location, and description. Titles are filtered using technology and exclusion keyword lists.

## 7.4 LinkedIn via Agent Reach

LinkedIn supports three modes:

- `auto`: try native LinkedIn first, fall back to public web search on login requirement.
- `web`: use public LinkedIn web search only.
- `cli`: use native Agent Reach LinkedIn search only.

The web fallback searches with `site:linkedin.com/jobs/view`, filters closed postings, normalizes title/company/location, and removes duplicate URLs.

## 7.5 Internal job shape

A normalized job contains:

```json
{
  "id": "unique-job-id",
  "source": "source-name",
  "job_title": "Role title",
  "company_name": "Company name",
  "company_location": "Location",
  "job_url": "https://...",
  "job_description": "Description text"
}
```

## 7.6 Deduplication

The pipeline initializes SQLite and calls `isProcessed(job.id)` for every discovered vacancy.

This means a job is not reprocessed until:

- The 90-day cache TTL expires.
- The job record is manually removed.
- The database is cleared or rebuilt.

---

## 8. AI tailoring pipeline

## 8.1 Prompt role

The latest prompt requests a senior Talent Acquisition and ATS specialist perspective. It requires:

- Analysis of the exact job posting.
- Extraction of hard-skill and requirement keywords.
- A truthful 0–100 fit score.
- A role-specific headline.
- Exactly three summary sentences.
- Maximum three relevant experience entries.
- Maximum two relevant project entries.
- Exactly three cover-letter paragraphs.
- JSON-only output.
- No invented employers, degrees, dates, certifications, metrics, or achievements.

## 8.2 Score interpretation

The prompt uses a relative rubric:

- 90–100: exceptional direct match.
- 75–89: strong match.
- 60–74: partial match.
- 40–59: limited match.
- 0–39: weak match.

The score is currently derived by the AI and normalized to 0–100.

## 8.3 Provider behavior

### Ollama

- Sends `/api/generate` to `OLLAMA_HOST`.
- Uses `OLLAMA_MODEL`, default `mistral`.
- Requests JSON format.
- Disables streaming.

### Gemini

- Calls the Gemini `generateContent` REST endpoint.
- Requests JSON MIME response.
- Retries 429 and 503 responses.
- Falls back to Ollama if Gemini fails.

## 8.4 JSON extraction

`src/aiUtils.js`:

- Removes markdown code fences.
- Locates the first `{` and last `}`.
- Removes common trailing commas.
- Calls `JSON.parse()`.
- Throws descriptive errors for malformed AI output.

## 8.5 Required response fields

- `fit_score`
- `match_summary`
- `tailored_summary`
- `tailored_experience`
- `cover_letter`

Optional fields include:

- `matched_keywords`
- `missing_keywords`
- `target_headline`
- `tailored_projects`

## 8.6 Profile grounding

Profile-grounding code reduces hallucinations by:

- Matching AI experience entries to profile companies or titles.
- Copying exact profile company, title, location, and dates.
- Copying verified profile bullets.
- Matching AI projects to profile project names.
- Copying profile technologies and descriptions.
- Deriving matched and missing ATS keywords from profile evidence and job text.
- Replacing the target headline with the actual job title as a final fallback.

---

## 9. PDF and document generation

## 9.1 HTML templates

### CV template

Located at `templates/cv_template.html`.

Sections include:

- Candidate name.
- Target headline.
- Contact information.
- Professional profile.
- Technical skills.
- Professional experience.
- Projects.
- Education.
- Certifications.
- Languages.

Dynamic HTML is escaped before replacement to reduce HTML injection in generated documents.

### Cover-letter template

Located at `templates/cover_letter_template.html`.

The template receives:

- Candidate information.
- Company name.
- Job title.
- Location.
- Target headline.
- Salutation.
- Three paragraphs.
- Complimentary close.
- Date.

## 9.2 PDF rendering

Puppeteer:

- Launches headless Chromium.
- Loads hydrated HTML using `setContent()`.
- Produces A4 PDFs.
- Disables page margins for template-controlled document layout.
- Prints backgrounds.

## 9.3 PDF filenames

V3 job-aware naming uses company and job ID segments:

- `CV_<Company>_<JobID>.pdf`
- `Lettre_<Company>_<JobID>.pdf`

This prevents multiple positions at the same company from overwriting the same files.

## 9.4 A4 layout work

The project has iterated on CV height, page count, and bottom whitespace.

Important implementation rules:

- Always verify actual PDF page count with a PDF parser.
- Never judge page count only from a browser or screenshot side-by-side view.
- Avoid `margin-top: auto` when continuous document flow is desired.
- Fit scaling should be conservative and consistent.
- Do not fill page space by adding unsupported or unrelated profile content.
- The template and fitter must be tested against both short and long tailored CV content.

The current repository should be treated as a stable source checkpoint. A future layout change should use a single measured iterative-fit method and a page-count test.

---

## 10. SQLite persistence

Database location:

```text
data/job_cache.db
```

## 10.1 Table

```sql
processed_jobs (
  job_id TEXT PRIMARY KEY,
  title TEXT,
  company TEXT,
  fit_score INTEGER DEFAULT -1,
  status TEXT DEFAULT 'PENDING',
  error TEXT,
  processed_at INTEGER NOT NULL
)
```

## 10.2 SQLite behavior

- WAL journaling is enabled.
- Synchronous mode is `NORMAL`.
- Records expire after 90 days.
- `INSERT OR REPLACE` refreshes job state.
- `INSERT OR IGNORE` is used during JSON migration.

## 10.3 Cache statuses

Common statuses:

- `PROCESSED`: fit score meets threshold or documents were generated.
- `SKIPPED`: fit score is below threshold.
- `ERROR`: a permanent or unclassified failure occurred.
- `RETRYABLE`: a transient infrastructure or provider failure occurred.

V3 tracking distinguishes generated documents from skipped jobs in the API.

## 10.4 Legacy migration

If `data/processed_jobs.json` exists:

1. Entries are parsed.
2. Values are inserted into SQLite.
3. The original file is renamed to `processed_jobs.json.bak`.

---

## 11. Firebase persistence

Firebase is optional.

When configured, each successful match can be written to:

```text
< FIREBASE_DATABASE_URL >/applications/<job-id>.json
```

Application fields include:

- Job title.
- Company.
- Location.
- Job URL.
- Fit score.
- Match summary.
- Matched and missing keywords.
- Status `PENDING_REVIEW`.
- ISO creation timestamp.

Firebase failures are warnings and do not stop the rest of the pipeline.

---

## 12. Telegram integration

Telegram is optional and configured through:

- `TELEGRAM_BOT_TOKEN`
- `TELEGRAM_CHAT_ID`

The pipeline can send:

1. A formatted job summary.
2. A link to the original offer.
3. An inline `Postulé` callback button.
4. The tailored CV PDF.
5. The tailored cover-letter PDF.

Telegram failures are generally nonfatal. The pipeline attempts a Markdown-to-plain-text fallback if Telegram cannot parse the formatted message.

---

## 13. Web server

`server.js` uses Node's native HTTP module and no external web framework.

## 13.1 Binding

Default binding:

```text
HOST=127.0.0.1
PORT=3333
```

This keeps the dashboard local by default.

## 13.2 Authentication

Optional bearer authentication uses:

```text
UI_AUTH_TOKEN
```

If it is set:

- Mutating and sensitive API endpoints require `Authorization: Bearer <token>`.
- The browser stores the token in `sessionStorage`.
- SSE uses a token query parameter because EventSource cannot set arbitrary authorization headers.
- `/api/status` remains unauthenticated to support health checks.

## 13.3 API endpoints

| Method | Endpoint | Purpose |
| --- | --- | --- |
| GET | `/api/status` | Runtime state and metrics |
| GET | `/api/jobs` | Application tracker records |
| POST | `/api/run` | Start pipeline child process |
| GET | `/api/run/stream` | SSE logs and status |
| POST | `/api/stop` | Stop active pipeline |
| POST | `/api/tailor-single` | Tailor one pasted job |
| GET/POST | `/api/profile` | Read or update master profile |
| POST | `/api/generate-preview` | Generate preview CV and letter |
| GET/POST | `/api/config` | Read or update configuration |
| POST | `/api/test/ollama` | Ollama diagnostic |
| POST | `/api/test/gemini` | Gemini diagnostic |
| POST | `/api/test/telegram` | Telegram diagnostic |
| POST | `/api/auth` | Validate UI authentication token |
| GET | `/output/<filename>` | Serve generated documents |

## 13.4 Validation

Current API validation includes:

- Maximum payload size of 5 MB.
- Maximum run: 20 jobs.
- Minimum fit score: 0–100.
- Custom job title length: 2–200 characters.
- Custom description length: 20–20,000 characters.
- LinkedIn mode limited to `auto`, `web`, or `cli`.

## 13.5 Static file serving

The server serves files from `public/` and `output/`.

PDF downloads are supported through:

```text
/output/<filename>?download=1
```

---

## 14. Web frontend

The frontend is plain HTML, CSS, and JavaScript without a framework.

## 14.1 Main tabs

- Runner.
- Applications tracker.
- Tailor on-demand.
- Master profile.
- Settings and diagnostics.

## 14.2 Runner

- Configures maximum jobs.
- Configures minimum fit score.
- Starts the pipeline.
- Stops the pipeline.
- Displays SSE output.

## 14.3 Tracker

- Loads SQLite records from `/api/jobs`.
- Supports all, matched, and skipped filtering.
- Supports title/company search.
- Opens generated PDFs in a modal.
- Displays fit-score badges.

## 14.4 Security hardening

V3 introduced HTML escaping helpers and bearer authentication support.

Remaining frontend hardening should include replacing all remaining `innerHTML` constructions with DOM APIs or a template sanitizer.

---

## 15. macOS scheduling

The LaunchAgent is `com.careerpilot.plist`.

It is configured to:

- Run every 10,800 seconds.
- Execute `run_job_assistant.sh 3 60`.
- Use fixed absolute paths.
- Keep launchd stdout and stderr logs in `logs/`.

Because the project may live under `~/Desktop`, macOS privacy controls can require moving it outside a TCC-protected directory or granting access.

---

## 16. Shell operations

## 16.1 `run_job_assistant.sh`

Responsibilities:

- Reads `.env` values safely.
- Creates timestamped log files.
- Checks Ollama availability.
- Sends Telegram failure notice if Ollama is unavailable.
- Runs the Node pipeline.
- Taps output through `tee`.
- Deletes logs older than 30 days.

## 16.2 `run_ui.sh`

Responsibilities:

- Changes to the project directory.
- Reads `PORT`.
- Opens a browser on macOS.
- Starts `server.js` with `exec`.

## 16.3 `stop_all.sh`

Responsibilities:

- Stops UI processes.
- Stops pipeline scripts.
- Stops orphan Puppeteer processes.
- Optionally stops Ollama.
- Unloads CareerPilot LaunchAgents.

## 16.4 Secret hooks

The pre-commit hook blocks staged:

- `.env`
- `.env.local`
- `credentials/`
- `serviceAccountKey` files

---

## 17. Testing

### Available npm scripts

```text
npm run test-ai-utils
npm run test-cache
npm run test-agent-reach
npm run test-ollama
npm run test-gemini
npm run test-server
npm run generate-preview
```

### Test categories

- AI JSON extraction and validation.
- SQLite cache behavior.
- Agent Reach normalization and fallback.
- Ollama connectivity.
- Gemini connectivity.
- Web API authentication and validation.
- JavaScript syntax.
- Dependency audit.
- PDF page-count verification.

### Expected current validation

- AI utility tests: passing.
- SQLite cache tests: passing.
- Agent Reach tests: passing.
- Ollama test: passing.
- Gemini test: passing.
- Server smoke tests: passing.
- Production dependency audit: previously at zero vulnerabilities after Puppeteer upgrade.

---

## 18. Installation

## 18.1 Requirements

- macOS.
- Node.js and npm.
- Ollama for local AI, optionally.
- Google Gemini API key for cloud AI, optionally.
- Chrome/Chromium managed by Puppeteer.
- Telegram bot credentials, optionally.
- Firebase URL, optionally.
- Agent Reach and `uv`, optionally.

## 18.2 Install

```bash
cd /Users/abdelhakmirbah/Desktop/CVs/career-pilot-ai
npm install
npm run install-hooks
cp .env.example .env
ollama pull mistral
```

## 18.3 Configure

Edit `.env` and set only the integrations you intend to use.

For local-only operation:

```dotenv
AI_PROVIDER=ollama
OLLAMA_HOST=http://localhost:11434
OLLAMA_MODEL=mistral
HOST=127.0.0.1
PORT=3333
AGENT_REACH_LINKEDIN_MODE=web
```

For optional dashboard authentication:

```dotenv
UI_AUTH_TOKEN=replace-with-a-long-random-secret
```

---

## 19. Daily operations

### Start UI

```bash
./run_ui.sh
```

### Run pipeline

```bash
./run_job_assistant.sh 3 60
```

### Generate preview

```bash
npm run generate-preview
```

### Stop project

```bash
./stop_all.sh
```

### Stop project and Ollama

```bash
./stop_all.sh --with-ollama
```

### Test services

```bash
npm run test-ollama
npm run test-gemini
npm run test-agent-reach
npm run test-cache
npm run test-ai-utils
npm run test-server
```

---

## 20. Document layout notes

## 20.1 CV layout rules

- Keep content ATS-readable and text-based.
- Do not replace the CV with an image-only document.
- Use A4 dimensions.
- Use clear section headings.
- Keep experience and project facts grounded in the profile.
- Verify page count with a PDF parser.
- Verify text extraction with a PDF library.
- Avoid unexplained page-overflow scaling.

## 20.2 Cover-letter layout rules

- Keep a three-paragraph natural structure.
- Match job language.
- Avoid unsupported claims.
- Keep company and role references accurate.

## 20.3 Page-gap mistakes to avoid

The project previously experimented with:

- `margin-top: auto` on the final CV section.
- A minimum-height flex container.
- Different zoom targets.
- Repeated scaling loops.
- Adding more profile content to fill a page.

These approaches could create a large blank gap or push Certifications and Languages away from the preceding section.

Future layout work should use:

1. A known baseline body height.
2. One target printable height.
3. A maximum bounded scale range.
4. One PDF generation path.
5. Automated one-page verification.
6. Visual preview verification in addition to page count.

---

## 21. Known risks and limitations

### AI quality

- Local models can hallucinate even with profile grounding.
- AI scores are not objective recruiter decisions.
- Summary quality varies by model and prompt complexity.

### Scraper reliability

- Third-party HTML structures can change.
- Web scrapers can encounter bot protection.
- LinkedIn native access may require login.
- Descriptions may be partial or missing.

### Processed-job behavior

- Permanent and transient errors may both require clearer retry semantics.
- A failed PDF job should not be indistinguishable from a threshold skip.
- TTL cleanup is 90 days.

### Security

- The dashboard is local-first but API authentication is optional.
- Secrets must remain in `.env` and never be committed.
- The frontend still contains some HTML-rendering constructions that should be reduced or sanitized.

### Deployment

- Hard-coded macOS paths in the LaunchAgent require adjustment for a moved repository.
- Puppeteer and Chromium downloads can require sufficient disk and network access.
- Better-SQLite native bindings must match the Node ABI.

### PDF reliability

- Fit scaling can vary across long and short profile content.
- Puppeteer 26 or later has breaking-version considerations.
- Browser cleanup should be verified for every exception path.

---

## 22. Recommended future roadmap

### Priority 1

- Add repeatable PDF page-count tests.
- Add PDF text-extraction tests.
- Simplify and test one CV fitting algorithm.
- Strengthen server API tests.
- Add retry and delete controls for tracker records.

### Priority 2

- Replace terminal-style logs with source-specific pipeline progress cards.
- Separate discovery, AI scoring, PDF generation, notification, and persistence stages.
- Add concurrent scraping while preventing excessive system load.
- Add application statuses from discovered through interviewed/rejected.

### Priority 3

- Add local authentication prompt on dashboard startup.
- Escape or DOM-render every dynamic frontend value.
- Add semantic ATS validation for nested AI JSON fields.
- Improve source-specific role filtering.
- Add PDF cleanup for old or overwritten documents.

### Priority 4

- Add CI workflows for syntax, tests, and audit.
- Add Docker support only if cross-platform hosting is desired.
- Add a formal configuration schema.
- Add database migrations and schema versioning.
- Add structured logs and run metrics.

---

## 23. Release milestones

### V2

- Removed unused Python, N8N, Docker, and legacy pipelines.
- Established CareerPilot AI as a Node/macOS project.
- Added SQLite cache and documentation cleanup.

### V3

- Added LinkedIn mode selection.
- Bound the server to loopback by default.
- Added optional bearer authentication.
- Added API validation.
- Added profile-grounded PDF naming.
- Added transient retry utilities and retryable status.
- Added browser cleanup improvements.
- Upgraded Puppeteer.
- Added server smoke tests.
- Strengthened ATS prompt and profile grounding.
- Updated CV layout and A4 fitting behavior.

### Commit checkpoint

The clean source checkpoint referenced in this guide is:

```text
21ae680 fix(cv): remove page gap and guarantee one A4 page
```

Later layout experiments should be based on this checkpoint only after first checking the actual repository state.

---

## 24. Commands reference

```bash
# Dependencies
npm install
npm run install-hooks

# UI
npm run ui
./run_ui.sh

# Pipeline
npm run scrape-jobs
npm run scrape-jobs:5
./run_job_assistant.sh
./run_job_assistant.sh 5 65

# Preview
npm run generate-preview

# Tests
npm run test-ai-utils
npm run test-cache
npm run test-agent-reach
npm run test-ollama
npm run test-gemini
npm run test-server

# Stop
npm run stop
./stop_all.sh
./stop_all.sh --with-ollama

# Dependency audit
npm audit --omit=dev

# Syntax
for f in server.js scrapers/*.js src/*.js scripts/*.js; do node --check "$f" || exit 1; done
```

---

## 25. Final operating principles

1. Treat `data/master_profile.json` as the source of truth.
2. Do not accept AI output as a verified recruiter assessment.
3. Keep generated PDFs separate from source code and secrets.
4. Preserve one-job, one-deduplication record behavior.
5. Test PDFs by page count and extracted text.
6. Keep the server local unless a deliberate hosted deployment is implemented.
7. Make layout changes incrementally and verify each change before adding the next.
8. Commit only validated source changes; keep generated files ignored.
9. Document every external integration, environment variable, and scheduled process.
10. Prioritize correctness and truthfulness over maximizing PDF visual density.
