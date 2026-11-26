#!/bin/bash
# scripts/install_hooks.sh
# ─────────────────────────────────────────────────────────────────────────────
# Installs git pre-commit hooks for the JobAssistant AI project.
# Run once after cloning: npm run install-hooks
# ─────────────────────────────────────────────────────────────────────────────

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
HOOKS_DIR="$REPO_ROOT/.git/hooks"

if [ ! -d "$HOOKS_DIR" ]; then
  echo "❌ No .git/hooks directory found. Are you in a git repo?"
  exit 1
fi

cp "$SCRIPT_DIR/pre-commit-hook.sh" "$HOOKS_DIR/pre-commit"
chmod +x "$HOOKS_DIR/pre-commit"

echo "✅ Git pre-commit hook installed successfully."
echo "   It will block any accidental commit of credentials/ files."
