#!/bin/sh
# Builds "Subling.app" into dist/mac (docs/HARBOR.md):
#   1. node scripts/build.mjs mac  -> dist/mac/Web (Subling's web code, the overlay page, the mpv bridge)
#   2. swift build -c release      -> the app's binary (mac/Package.swift)
#   3. the bundle: Info.plist, the binary, Web in Contents/Resources, signed for this Mac (ad hoc)
# mac/scripts/build-app.sh --install also copies it to /Applications and opens it;
# --zip also writes dist/subling-mac-<version>.zip (what a release offers);
# --notarize is --zip signed with a Developer ID certificate and notarized by Apple, so the app opens
#   with no "Open Anyway" on anyone's Mac (docs/STORE.md). It uploads
#   the app to Apple and stops with an error if anything on the way fails.
# TEST_COPY=1 builds "Subling Test" instead: its own name, address (subling-test://), port (47822) and
#   saved words, so it can run next to the installed app. It can't be combined with --install, --zip or --notarize.
# Most people don't build it: mac/scripts/install.sh downloads the release's app.
set -eu
cd "$(dirname "$0")/../.."
ROOT=$(pwd)
VERSION=$(node -p "require('./package.json').version")

node scripts/build.mjs mac
# UNIVERSAL=1 builds for Apple silicon and Intel Macs in one app (the release does).
ARCH=""
[ "${UNIVERSAL:-}" = 1 ] && ARCH="--arch arm64 --arch x86_64"
# The binary says which macOS SDK it was built with, and macOS draws the app in that system's style.
# SwiftPM writes the oldest system it runs on there (14.0): say the real one.
SDK=$(xcrun --sdk macosx --show-sdk-version)
LOOK="-Xlinker -platform_version -Xlinker macos -Xlinker 14.0 -Xlinker $SDK"
# shellcheck disable=SC2086
(cd mac && swift build -c release --product SublingHarbor $ARCH $LOOK)
# shellcheck disable=SC2086
BIN=$(cd mac && swift build -c release --product SublingHarbor $ARCH --show-bin-path)/SublingHarbor

NAME=Subling
ID=io.github.dynnx.subling.harbor
SCHEME=subling
TEST=""
if [ "${TEST_COPY:-}" = 1 ]; then
  [ -z "${1:-}" ] || { echo "error: a test copy is only for trying things on this Mac"; exit 1; }
  NAME="Subling Test"
  ID=$ID.test
  SCHEME=subling-test
  TEST="<key>SublingTestPort</key><string>${TEST_PORT:-47822}</string>"
fi
APP="$ROOT/dist/mac/$NAME.app"
rm -rf "$APP"
mkdir -p "$APP/Contents/MacOS" "$APP/Contents/Resources"
cp "$BIN" "$APP/Contents/MacOS/Subling"
cp -R "$ROOT/dist/mac/Web" "$APP/Contents/Resources/Web"
cp "$ROOT/src/icons/icon-128.png" "$APP/Contents/Resources/icon.png"
# An .icns from mac/icon-1024.png (sips and iconutil come with macOS).
ICONSET=$(mktemp -d)/Subling.iconset
mkdir -p "$ICONSET"
for s in 16 32 128 256 512; do
  sips -z $s $s "$ROOT/mac/icon-1024.png" --out "$ICONSET/icon_${s}x${s}.png" >/dev/null 2>&1 || true
  sips -z $((s * 2)) $((s * 2)) "$ROOT/mac/icon-1024.png" --out "$ICONSET/icon_${s}x${s}@2x.png" >/dev/null 2>&1 || true
done
iconutil -c icns "$ICONSET" -o "$APP/Contents/Resources/Subling.icns" 2>/dev/null || true

cat > "$APP/Contents/Info.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleName</key><string>$NAME</string>
  <key>CFBundleDisplayName</key><string>$NAME</string>
  <key>CFBundleIdentifier</key><string>$ID</string>
  <key>CFBundleExecutable</key><string>Subling</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleShortVersionString</key><string>$VERSION</string>
  <key>CFBundleVersion</key><string>$VERSION</string>
  <key>CFBundleIconFile</key><string>Subling</string>
  <key>LSMinimumSystemVersion</key><string>14.0</string>
  <key>NSHighResolutionCapable</key><true/>
  <key>NSSupportsAutomaticTermination</key><false/>
  <key>NSSupportsSuddenTermination</key><false/>
  <key>CFBundleURLTypes</key>
  <array><dict>
    <key>CFBundleURLName</key><string>$ID.listen</string>
    <key>CFBundleTypeRole</key><string>Viewer</string>
    <key>CFBundleURLSchemes</key><array><string>$SCHEME</string></array>
  </dict></array>
  $TEST
  <key>NSMicrophoneUsageDescription</key><string>Shadowing records you saying a line, to play it back next to the original. The recording stays on this Mac.</string>
  <key>NSAppleEventsUsageDescription</key><string>Subling follows the song playing in Apple Music (what it is and where it is) to show its lyrics, and pauses or replays a line when you ask.</string>
  <key>NSHumanReadableCopyright</key><string>MIT License</string>
</dict>
</plist>
PLIST

if [ "${1:-}" = "--notarize" ]; then
  DEVID="${SIGN_IDENTITY:-$(security find-identity -v -p codesigning 2>/dev/null | awk '/Developer ID Application/ { print $2; exit }')}"
  [ -n "$DEVID" ] || { echo "error: no Developer ID Application certificate in this Mac's keychain"; exit 1; }
  # Notarization needs the hardened runtime and a secure timestamp. The entitlements are what that
  # runtime would otherwise block: controlling Music, and the microphone for shadowing.
  codesign --force --options runtime --timestamp --entitlements "$ROOT/mac/SublingHarbor.entitlements" --sign "$DEVID" "$APP"
  codesign --verify --strict "$APP"
  ZIP="$ROOT/dist/subling-mac-$VERSION.zip"
  rm -f "$ZIP"
  ditto -c -k --keepParent "$APP" "$ZIP"
  # The App Store Connect key: ASC_KEY_PATH, ASC_KEY_ID and ASC_ISSUER_ID, from the environment or
  # ~/.secrets/asc.env (the same file ios/scripts/install-on-iphone.sh uses).
  if [ -z "${ASC_KEY_ID:-}" ] && [ -f "$HOME/.secrets/asc.env" ]; then
    # shellcheck disable=SC1091
    . "$HOME/.secrets/asc.env"
  fi
  RESULT=$(mktemp)
  xcrun notarytool submit "$ZIP" --key "$ASC_KEY_PATH" --key-id "$ASC_KEY_ID" --issuer "$ASC_ISSUER_ID" \
    --wait --timeout 30m --output-format json > "$RESULT"
  STATUS=$(node -p "JSON.parse(require('fs').readFileSync('$RESULT', 'utf8')).status")
  SUBMISSION=$(node -p "JSON.parse(require('fs').readFileSync('$RESULT', 'utf8')).id")
  if [ "$STATUS" != "Accepted" ]; then
    echo "error: Apple answered $STATUS for submission $SUBMISSION:"
    xcrun notarytool log "$SUBMISSION" --key "$ASC_KEY_PATH" --key-id "$ASC_KEY_ID" --issuer "$ASC_ISSUER_ID" || true
    exit 1
  fi
  # The ticket goes into the app, so it opens offline too; then zip it again with the ticket in.
  xcrun stapler staple "$APP"
  rm -f "$ZIP"
  ditto -c -k --keepParent "$APP" "$ZIP"
  spctl --assess --type execute "$APP"
  echo "notarized $ZIP"
  exit 0
fi

# A stable signature (an Apple Development certificate on this Mac, or SIGN_IDENTITY) keeps what
# macOS remembers across updates, such as "may control Music"; ad hoc signing asks again each build.
IDENTITY="${SIGN_IDENTITY:-$(security find-identity -v -p codesigning 2>/dev/null | awk '/Apple Development/ { print $2; exit }')}"
if [ -n "$IDENTITY" ] && codesign --force --deep --sign "$IDENTITY" "$APP" >/dev/null 2>&1; then
  :
else
  codesign --force --deep --sign - "$APP" >/dev/null 2>&1 || echo "note: ad hoc signing failed; the app still runs from this Mac"
fi
echo "built $APP"

if [ "${1:-}" = "--install" ]; then
  # (It was called Subling for Harbor up to 2.81.0: that copy goes, so there is one Subling.)
  pkill -f "^/Applications/Subling" 2>/dev/null || true
  sleep 1
  rm -rf "/Applications/Subling for Harbor.app" "/Applications/Subling.app" "$ROOT/dist/mac/Subling for Harbor.app"
  # Moved, not copied: a second copy in dist would show up in Spotlight as a second Subling.
  mv "$APP" "/Applications/Subling.app"
  open "/Applications/Subling.app"
  echo "installed /Applications/Subling.app"
fi

if [ "${1:-}" = "--zip" ]; then
  ZIP="$ROOT/dist/subling-mac-$VERSION.zip"
  rm -f "$ZIP"
  (cd "$ROOT/dist/mac" && ditto -c -k --keepParent "Subling.app" "$ZIP")
  echo "zipped $ZIP"
fi
