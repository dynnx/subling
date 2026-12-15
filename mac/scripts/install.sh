#!/bin/sh
# Installs (or updates) Subling for the Mac (songs in Apple Music and Cider, films in Harbor) from
# the latest release, in one line:
#
#   curl -fsSL https://raw.githubusercontent.com/dynnx/subling/main/mac/scripts/install.sh | sh
#
# It downloads subling-mac-<version>.zip from github.com/dynnx/subling/releases/latest,
# puts "Subling for Harbor.app" in /Applications (replacing an older copy; your words, cards and
# settings are kept elsewhere and stay) and opens it. Nothing else on the Mac is changed.
set -eu

REPO="dynnx/subling"
APP_NAME="Subling.app"
OLD_NAME="Subling for Harbor.app" # what it was called up to 2.81.0
DEST="/Applications"

if [ "$(uname -s)" != "Darwin" ]; then
  echo "This installs the Mac app. For Chrome, Firefox or the iPhone see https://github.com/$REPO#install"
  exit 1
fi
MAJOR=$(sw_vers -productVersion | cut -d. -f1)
if [ "$MAJOR" -lt 14 ]; then
  echo "Subling needs macOS 14 (Sonoma) or newer; this Mac has $(sw_vers -productVersion)."
  exit 1
fi

echo "Looking for the latest Subling…"
URL=${SUBLING_ZIP_URL:-}  # (for testing a build before it is released)
[ -n "$URL" ] || URL=$(curl -fsSL "https://api.github.com/repos/$REPO/releases/latest" \
  | grep -oE '"browser_download_url": *"[^"]*subling-(mac|for-harbor)-[^"]*\.zip"' \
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
# A release from before the new name still has the old one inside.
if [ ! -d "$TMP/$APP_NAME" ] && [ -d "$TMP/$OLD_NAME" ]; then APP_NAME="$OLD_NAME"; fi
[ -d "$TMP/$APP_NAME" ] || { echo "The download didn't contain $APP_NAME."; exit 1; }

# Quit the running copy, then swap in the new one.
pkill -f "^/Applications/Subling" 2>/dev/null || true
sleep 1
if [ -w "$DEST" ]; then
  rm -rf "$DEST/Subling.app" "$DEST/$OLD_NAME"
  ditto "$TMP/$APP_NAME" "$DEST/$APP_NAME"
else
  echo "Your password is needed to put the app in $DEST."
  sudo rm -rf "$DEST/Subling.app" "$DEST/$OLD_NAME"
  sudo ditto "$TMP/$APP_NAME" "$DEST/$APP_NAME"
fi
xattr -dr com.apple.quarantine "$DEST/$APP_NAME" 2>/dev/null || true

open "$DEST/$APP_NAME"
echo
echo "Installed $DEST/$APP_NAME. Open it from the Dock or Applications; its menu is the speech bubble in the menu bar."
echo "Apple Music: play a song and choose OK when macOS asks whether Subling may control Music."
echo "Harbor: Subling asks once to connect to it; choose \"Add It for Me\" (or \"Quit Harbor and Add It\")."
echo "Cider: menu bar icon → Connect to Cider…"
echo "Subling opens quietly when you log in, so your browser can make subtitles from a video's sound."
echo "To turn that off: its menu → Open Subling at Login."
echo "Run the same line again any time to update."
