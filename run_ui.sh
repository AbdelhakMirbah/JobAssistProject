#!/bin/bash
# ============================================================
#  CareerPilot AI — Web Control Center Launcher
# ============================================================

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$SCRIPT_DIR"

PORT="${PORT:-3333}"
URL="http://localhost:$PORT"

echo "======================================================"
echo " 🚀 CareerPilot AI Web UI"
echo " 🌐 Opening: $URL"
echo "======================================================"

# Automatically open browser on macOS after short delay
if [[ "$OSTYPE" == "darwin"* ]]; then
  (sleep 1.2 && open "$URL") &
fi

exec node server.js
