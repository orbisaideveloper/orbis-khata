#!/usr/bin/env bash
set -euo pipefail

playwright=(node node_modules/playwright/cli.js)
timed() {
  local label=$1 started=$SECONDS result=0
  shift
  "$@" || result=$?
  printf 'Chromium setup: %s %ss (exit %s)\n' "$label" "$((SECONDS - started))" "$result"
  return "$result"
}

dependency_log=$(mktemp)
trap 'rm -f "$dependency_log"' EXIT

# The locked Playwright CLI simulates its full apt dependency set. A successful
# no-op must be explicit: an unsupported OS may return 0 with only a warning.
if timed 'dependency simulation' "${playwright[@]}" install-deps --dry-run chromium >"$dependency_log" 2>&1 &&
    grep -Fxq 'All system dependencies are installed.' "$dependency_log"; then
  cat "$dependency_log"
else
  cat "$dependency_log"
  timed 'system dependency installation' "${playwright[@]}" install-deps chromium
fi
timed 'browser binary installation and host validation' "${playwright[@]}" install chromium
