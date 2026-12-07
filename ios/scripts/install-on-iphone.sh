#!/bin/sh
# Builds Subling for a real iPhone/iPad and installs it, in one command.
#
#   ios/scripts/install-on-iphone.sh [device-udid-or-name]
#
# Default device: the first connected iPhone that `xcrun devicectl list devices` shows as available.
# Signing is automatic with the project's team (DEVELOPMENT_TEAM in ios/project.yml). If
# ~/.secrets/asc.env exists (ASC_KEY_PATH, ASC_KEY_ID, ASC_ISSUER_ID) its App Store Connect key lets
# Xcode create or update provisioning profiles; otherwise the profiles already on this Mac are used.
# The app needs no special capabilities (no App Group), so a free Apple ID can sign it too.
set -eu

ROOT=$(cd "$(dirname "$0")/../.." && pwd)
DD="${TMPDIR:-/tmp}/subling-device-build"
APP="$DD/Build/Products/Debug-iphoneos/Subling.app"
DEVICE="${1:-}"

if [ -z "$DEVICE" ]; then
  DEVICE=$(xcrun devicectl list devices 2>/dev/null | awk '/physical/ && !/unavailable/ && /available|connected/ && /iPhone|iPad/ { for (i = 1; i <= NF; i++) if ($i ~ /^[0-9A-F]{8}-[0-9A-F]{16}$|^[0-9A-F-]{25,}$/) { print $i; exit } }')
fi
if [ -z "$DEVICE" ]; then
  echo "No iPhone or iPad is available. Unlock it, connect it by cable (or the same Wi-Fi as this Mac"
  echo "after the first time), turn on Settings → Privacy & Security → Developer Mode, then run this again."
  xcrun devicectl list devices
  exit 1
fi

echo "== Web parts (dist/app for the app, dist/safari for the optional Safari extension)"
(cd "$ROOT" && node scripts/build.mjs app safari)

AUTH=""
if [ -f "$HOME/.secrets/asc.env" ]; then
  set -a
  # shellcheck disable=SC1091
  . "$HOME/.secrets/asc.env"
  set +a
  AUTH="-authenticationKeyPath $ASC_KEY_PATH -authenticationKeyID $ASC_KEY_ID -authenticationKeyIssuerID $ASC_ISSUER_ID"
fi

mkdir -p "$DD"
echo "== Building for the device"
# shellcheck disable=SC2086
if ! xcodebuild -project "$ROOT/ios/Subling.xcodeproj" -scheme Subling -configuration Debug \
  -destination 'generic/platform=iOS' -derivedDataPath "$DD" -allowProvisioningUpdates $AUTH build \
  > "$DD.log" 2>&1; then
  grep -E "error:" "$DD.log" | sort -u | head -20
  echo "Build failed; full log: $DD.log"
  exit 1
fi

echo "== Installing on $DEVICE"
xcrun devicectl device install app --device "$DEVICE" "$APP"
echo "== Opening Subling"
if ! xcrun devicectl device process launch --device "$DEVICE" io.github.dynnx.subling > /dev/null 2>&1; then
  echo "   installed; unlock the phone and open Subling from the Home Screen"
fi
