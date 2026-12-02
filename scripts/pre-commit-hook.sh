#!/bin/bash
# scripts/pre-commit-hook.sh
# ─────────────────────────────────────────────────────────────────────────────
# Git pre-commit security hook for CareerPilot AI.
# Blocks commits that accidentally include credential files (Firebase keys, etc.)
#
# Installation: npm run install-hooks
# ─────────────────────────────────────────────────────────────────────────────

# Only inspect Added, Copied, Modified, or Renamed files (allow clean deletions of credentials/.gitkeep)
BLOCKED=$(git diff --cached --name-only --diff-filter=ACMR | grep -E "^credentials/|serviceAccountKey|\.env$|\.env\.local$" || true)

if [ -n "$BLOCKED" ]; then
  echo ""
  echo "🚫 ─────────────────────────────────────────────────────"
  echo "   COMMIT BLOCKED — Security Violation"
  echo "   The following sensitive files were staged for commit:"
  echo ""
  echo "$BLOCKED" | sed 's/^/     /'
  echo ""
  echo "   These files must NEVER be committed to git."
  echo "   To unstage them: git reset HEAD credentials/ .env"
  echo "   They are already listed in .gitignore — do not force-add."
  echo "🚫 ─────────────────────────────────────────────────────"
  echo ""
  exit 1
fi

exit 0
