#!/bin/sh
# Builds "Subling for Harbor.app" into dist/mac (docs/HARBOR.md):
#   1. node scripts/build.mjs mac  -> dist/mac/Web (Subling's web code, the overlay page, the mpv bridge)
#   2. swift build -c release      -> the app's binary (mac/Package.swift)
#   3. the bundle: Info.plist, the binary, Web in Contents/Resources, signed for this Mac (ad hoc)
# mac/scripts/build-app.sh --install also copies it to /Applications and opens it;
# --zip also writes dist/subling-for-harbor-<version>.zip (what a release offers).
# Most people don't build it: mac/scripts/install.sh downloads the release's app.
set -eu
cd "$(dirname "$0")/../.."
ROOT=$(pwd)
VERSION=$(node -p "require('./package.json').version")

node scripts/build.mjs mac
# UNIVERSAL=1 builds for Apple silicon and Intel Macs in one app (the release does).
ARCH=""
[ "${UNIVERSAL:-}" = 1 ] && ARCH="--arch arm64 --arch x86_64"
# shellcheck disable=SC2086
(cd mac && swift build -c release --product SublingHarbor $ARCH)
# shellcheck disable=SC2086
BIN=$(cd mac && swift build -c release --product SublingHarbor $ARCH --show-bin-path)/SublingHarbor

APP="$ROOT/dist/mac/Subling for Harbor.app"
rm -rf "$APP"
mkdir -p "$APP/Contents/MacOS" "$APP/Contents/Resources"
cp "$BIN" "$APP/Contents/MacOS/Subling for Harbor"
cp -R "$ROOT/dist/mac/Web" "$APP/Contents/Resources/Web"
cp "$ROOT/src/icons/icon-128.png" "$APP/Contents/Resources/icon.png"
# An .icns from the extension's icon (sips and iconutil come with macOS).
ICONSET=$(mktemp -d)/Subling.iconset
mkdir -p "$ICONSET"
for s in 16 32 128 256 512; do
  sips -z $s $s "$ROOT/src/icons/icon-128.png" --out "$ICONSET/icon_${s}x${s}.png" >/dev/null 2>&1 || true
done
iconutil -c icns "$ICONSET" -o "$APP/Contents/Resources/Subling.icns" 2>/dev/null || true

cat > "$APP/Contents/Info.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleName</key><string>Subling for Harbor</string>
  <key>CFBundleDisplayName</key><string>Subling for Harbor</string>
  <key>CFBundleIdentifier</key><string>io.github.dynnx.subling.harbor</string>
  <key>CFBundleExecutable</key><string>Subling for Harbor</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleShortVersionString</key><string>$VERSION</string>
  <key>CFBundleVersion</key><string>$VERSION</string>
  <key>CFBundleIconFile</key><string>Subling</string>
  <key>LSMinimumSystemVersion</key><string>14.0</string>
  <key>LSUIElement</key><true/>
  <key>NSHighResolutionCapable</key><true/>
  <key>NSMicrophoneUsageDescription</key><string>Shadowing records you saying a line, to play it back next to the original. The recording stays on this Mac.</string>
  <key>NSAppleEventsUsageDescription</key><string>Subling follows the song playing in Apple Music (what it is and where it is) to show its lyrics, and pauses or replays a line when you ask.</string>
  <key>NSHumanReadableCopyright</key><string>MIT License</string>
</dict>
</plist>
PLIST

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
  pkill -x "Subling for Harbor" 2>/dev/null || true
  rm -rf "/Applications/Subling for Harbor.app"
  cp -R "$APP" "/Applications/Subling for Harbor.app"
  open "/Applications/Subling for Harbor.app"
  echo "installed /Applications/Subling for Harbor.app"
fi

if [ "${1:-}" = "--zip" ]; then
  ZIP="$ROOT/dist/subling-for-harbor-$VERSION.zip"
  rm -f "$ZIP"
  (cd "$ROOT/dist/mac" && ditto -c -k --keepParent "Subling for Harbor.app" "$ZIP")
  echo "zipped $ZIP"
fi
