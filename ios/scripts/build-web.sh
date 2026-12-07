#!/bin/sh
# Xcode build phase of the app target: builds the web code the app runs (dist/app/Web, from src/ and
# ios/web) when Node.js is found, so a plain "Run" in Xcode is always fresh. Without Node.js the
# last `npm run build:ios` is used.
set -e
ROOT="${SRCROOT}/.."
export PATH="/opt/homebrew/bin:/usr/local/bin:${HOME}/.volta/bin:${HOME}/.nvm/current/bin:${PATH}"
if command -v node >/dev/null 2>&1; then
  (cd "${ROOT}" && node scripts/build.mjs app)
fi
if [ ! -f "${ROOT}/dist/app/Web/ios/app.json" ]; then
  echo "error: dist/app/Web is missing. Run 'npm run build:ios' in the repository first." >&2
  exit 1
fi
