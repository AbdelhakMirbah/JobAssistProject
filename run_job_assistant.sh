#!/bin/bash
# ============================================================
#  CareerPilot AI — Auto Runner
#  Runs the full pipeline: Fetch → Score → Tailor → PDF → Telegram
#
#  Usage:
#    ./run_job_assistant.sh           # process up to 3 matching jobs
#    ./run_job_assistant.sh 5         # process up to 5 jobs
#    ./run_job_assistant.sh 3 55      # up to 3 jobs, score threshold 55%
# ============================================================

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
LOG_DIR="$SCRIPT_DIR/logs"
LOG_FILE="$LOG_DIR/run_$(date +%Y%m%d_%H%M%S).log"

MAX_JOBS="${1:-3}"
MIN_SCORE="${2:-60}"

mkdir -p "$LOG_DIR"

# ── Read specific keys safely from .env (handles unquoted values with spaces) ─
read_env_var() {
  local key="$1"
  local default="${2:-}"
  if [ -f "$SCRIPT_DIR/.env" ]; then
    local val
    val=$(grep -E "^[[:space:]]*${key}=" "$SCRIPT_DIR/.env" | tail -n 1 | cut -d'=' -f2- | sed -E 's/^[[:space:]]*["'\'']?(.*)["'\'']?[[:space:]]*$/\1/' | tr -d '\r')
    echo "${val:-$default}"
  else
    echo "$default"
  fi
}

AI_PROVIDER="$(read_env_var AI_PROVIDER ollama)"
OLLAMA_HOST="$(read_env_var OLLAMA_HOST http://localhost:11434)"
TELEGRAM_BOT_TOKEN="$(read_env_var TELEGRAM_BOT_TOKEN)"
TELEGRAM_CHAT_ID="$(read_env_var TELEGRAM_CHAT_ID)"

# ── Ollama health check (skipped if using Gemini) ────────────────────────────
if [ "$AI_PROVIDER" = "ollama" ]; then
  if ! curl -sf "${OLLAMA_HOST}/api/tags" > /dev/null 2>&1; then
    TIMESTAMP="$(date '+%Y-%m-%d %H:%M:%S')"
    MSG="⚠️ CareerPilot AI skipped run at ${TIMESTAMP}: Ollama is not running on ${OLLAMA_HOST}. Start it with: ollama serve"
    echo "[$TIMESTAMP] ERROR: Ollama not running. Skipping run." | tee -a "$LOG_FILE"
    # Send Telegram alert if credentials are available
    if [ -n "${TELEGRAM_BOT_TOKEN:-}" ] && [ -n "${TELEGRAM_CHAT_ID:-}" ]; then
      curl -s "https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/sendMessage" \
        --data-urlencode "chat_id=${TELEGRAM_CHAT_ID}" \
        --data-urlencode "text=${MSG}" \
        > /dev/null 2>&1 || true
    fi
    exit 1
  fi
  echo "✅ Ollama is running."
fi

echo "=============================="
echo " CareerPilot AI — $(date)"
echo " AI Provider : $AI_PROVIDER"
echo " Max jobs  : $MAX_JOBS"
echo " Min score : $MIN_SCORE%"
echo "=============================="

cd "$SCRIPT_DIR"

# Run and tee output to both console and log file
node scrapers/multi_job_scraper.js "$MAX_JOBS" "$MIN_SCORE" 2>&1 | tee "$LOG_FILE"

echo ""
echo "✅ Run complete. Log saved: $LOG_FILE"

# Clean up logs older than 30 days to save disk space
find "$LOG_DIR" -name "run_*.log" -mtime +30 -delete 2>/dev/null || true
