#!/bin/sh
# Installs (or updates) Subling for Harbor (films in Harbor, songs in Apple Music and Cider) from
# the latest release, in one line:
#
#   curl -fsSL https://raw.githubusercontent.com/dynnx/subling/main/mac/scripts/install.sh | sh
#
# It downloads subling-for-harbor-<version>.zip from github.com/dynnx/subling/releases/latest,
# puts "Subling for Harbor.app" in /Applications (replacing an older copy; your words, cards and
# settings are kept elsewhere and stay) and opens it. Nothing else on the Mac is changed.
set -eu

REPO="dynnx/subling"
APP_NAME="Subling for Harbor.app"
DEST="/Applications"

if [ "$(uname -s)" != "Darwin" ]; then
  echo "Subling for Harbor is a Mac app. For Chrome, Firefox or the iPhone see https://github.com/$REPO#install"
  exit 1
fi
MAJOR=$(sw_vers -productVersion | cut -d. -f1)
if [ "$MAJOR" -lt 14 ]; then
  echo "Subling for Harbor needs macOS 14 (Sonoma) or newer; this Mac has $(sw_vers -productVersion)."
  exit 1
fi

echo "Looking for the latest Subling for Harbor…"
URL=${SUBLING_ZIP_URL:-}  # (for testing a build before it is released)
[ -n "$URL" ] || URL=$(curl -fsSL "https://api.github.com/repos/$REPO/releases/latest" \
  | grep -o '"browser_download_url": *"[^"]*subling-for-harbor-[^"]*\.zip"' \
  | head -1 | sed 's/.*"\(https[^"]*\)"$/\1/')
if [ -z "$URL" ]; then
  echo "The latest release has no Mac app yet. Build it from the source instead:"
  echo "  git clone https://github.com/$REPO.git && cd subling && sh mac/scripts/build-app.sh --install"
  exit 1
fi

TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT
echo "Downloading $(basename "$URL")…"
curl -fL --progress-bar -o "$TMP/app.zip" "$URL"
ditto -x -k "$TMP/app.zip" "$TMP"
[ -d "$TMP/$APP_NAME" ] || { echo "The download didn't contain $APP_NAME."; exit 1; }

# Quit the running copy, then swap in the new one.
osascript -e 'quit app "Subling for Harbor"' >/dev/null 2>&1 || true
pkill -x "Subling for Harbor" 2>/dev/null || true
sleep 1
if [ -w "$DEST" ]; then
  rm -rf "$DEST/$APP_NAME"
  ditto "$TMP/$APP_NAME" "$DEST/$APP_NAME"
else
  echo "Your password is needed to put the app in $DEST."
  sudo rm -rf "$DEST/$APP_NAME"
  sudo ditto "$TMP/$APP_NAME" "$DEST/$APP_NAME"
fi
xattr -dr com.apple.quarantine "$DEST/$APP_NAME" 2>/dev/null || true

open "$DEST/$APP_NAME"
echo
echo "Installed $DEST/$APP_NAME. Look for the speech-bubble icon in the menu bar."
echo "Apple Music: play a song and choose OK when macOS asks whether Subling may control Music."
echo "Harbor: Subling asks once to connect to it; choose \"Add It for Me\" (or \"Quit Harbor and Add It\")."
echo "Cider: menu bar icon → Connect to Cider…"
echo "Run the same line again any time to update."
