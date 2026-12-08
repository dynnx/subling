#!/bin/sh
# Builds Subling and puts it in a folder for Chrome's "Load unpacked" (default ~/Documents/Projects/Subling).
# Load Subling-Chrome from there once (chrome://extensions → Developer mode → Load unpacked); after
# that, running this again is enough: the installed copy sees the new build.json within ~30 s and
# reloads itself. Usage: sh scripts/install-local.sh [folder]
set -eu
cd "$(dirname "$0")/.."
DEST="${1:-$HOME/Documents/Projects/Subling}"
node scripts/build.mjs chrome firefox
mkdir -p "$DEST/Subling-Chrome" "$DEST/Subling-Firefox"
# build.json last, so a reload never starts on a half-copied folder.
rsync -a --delete --exclude build.json dist/chrome/ "$DEST/Subling-Chrome/"
rsync -a --delete --exclude build.json dist/firefox/ "$DEST/Subling-Firefox/"
cp dist/chrome/build.json "$DEST/Subling-Chrome/build.json"
cp dist/firefox/build.json "$DEST/Subling-Firefox/build.json"
find "$DEST" -maxdepth 1 -name 'subling-*.zip' -delete
V=$(node -p "require('./package.json').version")
cp "dist/subling-chrome-$V.zip" "dist/subling-firefox-$V.zip" "$DEST/"
echo "Subling $(node -p "require('./package.json').version") -> $DEST"
