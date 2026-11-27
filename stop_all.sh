#!/bin/bash
# ============================================================
#  Job Assistant — Stop All Project Services & Containers
#  Stops:
#    1. Docker Compose stack (job_assistant_n8n, job_assistant_gotenberg)
#    2. Web Control Center UI (server.js on port 3333)
#    3. Node.js scrapers, runners, and local n8n CLI (if running)
#    4. Python pipeline processes (pipeline.py / main.py)
#    5. Orphan Puppeteer / Playwright headless browser processes
#    6. macOS LaunchAgent (com.jobassistant), if loaded
#    7. Optional: Ollama daemon (pass --with-ollama)
#
#  Usage:
#    ./stop_all.sh                # stop all project tools & containers
#    ./stop_all.sh --with-ollama  # also stop the local Ollama service
# ============================================================

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
WITH_OLLAMA=false

for arg in "$@"; do
  case "$arg" in
    --with-ollama) WITH_OLLAMA=true ;;
    -h|--help)
      echo "Usage: ./stop_all.sh [--with-ollama]"
      exit 0
      ;;
    *)
      echo "Unknown option: $arg"
      echo "Usage: ./stop_all.sh [--with-ollama]"
      exit 1
      ;;
  esac
done

# Read PORT safely from .env if defined, defaulting to 3333
read_env_var() {
  local key="$1"
  local default="${2:-}"
  if [ -f "$SCRIPT_DIR/.env" ]; then
    local val
    val=$(grep -E "^[[:space:]]*${key}=" "$SCRIPT_DIR/.env" | tail -n 1 | cut -d'=' -f2- | sed -E 's/^[[:space:]]*["'\'']?(.*)["'\'']?[[:space:]]*$/\1/' | tr -d '\r' || true)
    echo "${val:-$default}"
  else
    echo "$default"
  fi
}

UI_PORT="$(read_env_var PORT 3333)"
N8N_PORT="$(read_env_var N8N_PORT 5678)"

# Gracefully terminate processes matching a regex (SIGTERM, then SIGKILL if needed)
stop_matching_processes() {
  local label="$1"
  local pattern="$2"
  local pids=""

  pids=$(pgrep -f "$pattern" 2>/dev/null | grep -v "^$$\$" || true)
  if [ -z "$pids" ]; then
    echo "   • $label: not running"
    return 0
  fi

  echo "   • Stopping $label (PIDs: $(echo "$pids" | tr '\n' ' ' | sed 's/ $//'))..."
  for pid in $pids; do
    kill -TERM "$pid" 2>/dev/null || true
  done

  sleep 1

  for pid in $pids; do
    if kill -0 "$pid" 2>/dev/null; then
      kill -KILL "$pid" 2>/dev/null || true
    fi
  done
  echo "     ✅ $label stopped"
}

# Free a TCP listener on a given port only if its command matches an expected process regex
stop_port_listener() {
  local label="$1"
  local port="$2"
  local cmd_filter="${3:-.*}"
  local raw_pids=""
  local pids=""

  raw_pids=$(lsof -tiTCP:"$port" -sTCP:LISTEN 2>/dev/null || true)
  for pid in $raw_pids; do
    local cmd
    cmd=$(ps -p "$pid" -o comm= 2>/dev/null || true)
    if echo "$cmd" | grep -qE "$cmd_filter"; then
      pids="$pids $pid"
    fi
  done
  pids="$(echo "$pids" | xargs 2>/dev/null || true)"

  if [ -z "$pids" ]; then
    return 0
  fi

  echo "   • Freeing $label port $port (PIDs: $pids)..."
  for pid in $pids; do
    kill -TERM "$pid" 2>/dev/null || true
  done
  sleep 1
  for pid in $pids; do
    if kill -0 "$pid" 2>/dev/null; then
      kill -KILL "$pid" 2>/dev/null || true
    fi
  done
  echo "     ✅ Port $port freed"
}

echo "======================================================"
echo " 🛑 Stopping Job Assistant AI & All Project Tools"
echo "======================================================"

# 1. Stop Docker Compose containers (n8n + Gotenberg)
echo ""
echo "1. Docker Containers (n8n & Gotenberg):"
if command -v docker >/dev/null 2>&1 && docker info >/dev/null 2>&1; then
  cd "$SCRIPT_DIR"
  if docker compose version >/dev/null 2>&1; then
    docker compose down --remove-orphans || true
  elif command -v docker-compose >/dev/null 2>&1; then
    docker-compose down --remove-orphans || true
  else
    docker stop job_assistant_n8n job_assistant_gotenberg 2>/dev/null || true
  fi
  echo "   ✅ Docker stack stopped"
else
  echo "   • Docker daemon not running (skipped)"
fi

# 2. Stop Web Control Center UI
echo ""
echo "2. Web Control Center UI (port $UI_PORT):"
stop_matching_processes "server.js" "(^|[[:space:]/])node[[:space:]].*server\.js"
stop_matching_processes "run_ui.sh" "run_ui\.sh"
stop_port_listener "Web UI" "$UI_PORT" "node"

# 3. Stop Node.js Pipeline, Scrapers & npx n8n
echo ""
echo "3. Node.js Scrapers & Runners:"
stop_matching_processes "run_job_assistant.sh" "run_job_assistant\.sh"
stop_matching_processes "multi_job_scraper.js" "scrapers/multi_job_scraper\.js"
stop_matching_processes "moroccan_scrapers.js" "scrapers/moroccan_scrapers\.js"
stop_matching_processes "linkedin_scraper.js" "scrapers/linkedin_scraper\.js"
stop_matching_processes "generate_preview.js" "scripts/generate_preview\.js"
stop_matching_processes "local n8n CLI" "(^|[[:space:]/])n8n([[:space:]]|$)"
stop_matching_processes "pipeline log tee" "tee .*jobAssistant N8n/logs/run_"
stop_port_listener "n8n" "$N8N_PORT" "(node|n8n)"

# 4. Stop Python Pipeline & Scrapers
echo ""
echo "4. Python Pipeline (experimental):"
stop_matching_processes "pipeline.py" "python.*pipeline\.py"
stop_matching_processes "main.py" "python.*jobAssistant.*main\.py"

# 5. Stop orphan headless Chromium spawned by Puppeteer/Playwright
echo ""
echo "5. Headless Automation Browsers:"
stop_matching_processes "Puppeteer headless shell" "chrome-headless-shell"
stop_matching_processes "Puppeteer dev Chrome" "puppeteer_dev_chrome_profile"
stop_matching_processes "Playwright Chromium" "ms-playwright/chromium"

# 6. Unload macOS LaunchAgent if active
echo ""
echo "6. macOS LaunchAgent (com.jobassistant):"
PLIST_DEST="$HOME/Library/LaunchAgents/com.jobassistant.plist"
if launchctl list 2>/dev/null | grep -q "com\.jobassistant"; then
  launchctl unload "$PLIST_DEST" 2>/dev/null || launchctl bootout "gui/$(id -u)/com.jobassistant" 2>/dev/null || true
  echo "   ✅ LaunchAgent unloaded"
else
  echo "   • LaunchAgent: not loaded"
fi

# 7. Optional: Stop Ollama if --with-ollama was passed
echo ""
echo "7. Ollama AI Service:"
if [ "$WITH_OLLAMA" = true ]; then
  stop_matching_processes "ollama" "(^|[[:space:]/])ollama([[:space:]]|$)"
  osascript -e 'quit app "Ollama"' 2>/dev/null || true
else
  echo "   ℹ️  Ollama left running (shared system service). Pass --with-ollama to stop it too."
fi

echo ""
echo "======================================================"
echo " ✅ All Job Assistant processes & containers stopped."
echo "======================================================"
