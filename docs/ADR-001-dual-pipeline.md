# ADR-001 — Dual Pipeline Architecture

**Date:** 2026-11-26
**Status:** Accepted
**Author:** Abdelhak Mirbah

---

## Context

The JobAssistant AI project evolved organically from two independent prototyping efforts:

1. A **Python CLI** (`pipeline.py` + `src/`) built first using Playwright, SQLite, `python-docx`, and SMTP.
2. A **Node.js automation core** (`scrapers/multi_job_scraper.js`) built later, integrating Ollama/Gemini, Puppeteer PDF rendering, Firebase, and Telegram.

Both paths solve the same high-level problem: *find relevant jobs → tailor CV → deliver to the user*. As of v1.1.0 the Node.js path is significantly more complete and battle-tested in production.

---

## Decision

**The Node.js path is the canonical production pipeline.**
**The Python path is demoted to Experimental / Research status.**

| Dimension | Node.js Path ✅ PRODUCTION | Python Path 🔬 EXPERIMENTAL |
|---|---|---|
| Entry point | `run_job_assistant.sh` / Web UI | `python pipeline.py` |
| AI engine | Ollama (mistral) or Gemini REST | Gemini REST or OmniRoute gateway |
| PDF output | Puppeteer headless Chromium | `python-docx` → DOCX (no PDF) |
| Notifications | Telegram Bot (PDFs + inline buttons) | SMTP email |
| Persistence | Firebase Realtime DB + `data/job_cache.db` (SQLite) | SQLite (`src/db/`) |
| Scheduling | macOS LaunchAgent (every 3h) | Manual or cron |
| Test coverage | Validation scripts (`scripts/test_*.js`) | `pytest` suite (`tests/`) |
| Status | **Production-ready** | Experimental — may diverge |

---

## Consequences

### Positive
- Clear ownership: contributors know which path to extend for new features.
- Avoids double-implementing new job boards, AI models, or notification channels.
- Python path remains available for SMTP-only environments or docx research.

### Negative
- Python path will fall behind over time unless a contributor takes ownership.
- Users who set up the Python path before v1.1.0 must migrate to Node.js to get new features.

### Mitigation
- `pipeline.py` has an `# EXPERIMENTAL PATH` comment at the top pointing here.
- README has a `## Pipeline Architecture` section labelling both paths.
- Python path is kept in the repo and not deleted — it has working `pytest` tests that have value.

---

## Revisit When

- A contributor proposes merging the two paths into a shared AI + template service.
- The Python path adds capabilities the Node.js path cannot replicate (e.g., advanced NLP, ML scoring).
