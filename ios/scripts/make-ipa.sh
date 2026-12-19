#!/bin/sh
# Builds dist/Subling-iOS.ipa, the iPhone and iPad app as one file, without a signature.
# AltStore, SideStore and Sideloadly sign it with the Apple account of whoever installs it.
#
#   ios/scripts/make-ipa.sh
#
# The release workflow runs this for every v* tag and adds the file to the release.
set -eu

ROOT=$(cd "$(dirname "$0")/../.." && pwd)
OUT=$(mktemp -d "${TMPDIR:-/tmp}/subling-ipa.XXXXXX")
IPA="$ROOT/dist/Subling-iOS.ipa"

echo "== Web parts"
(cd "$ROOT" && node scripts/build.mjs app safari)

echo "== Building the app"
if ! xcodebuild -project "$ROOT/ios/Subling.xcodeproj" -scheme Subling -configuration Release \
  -destination 'generic/platform=iOS' -derivedDataPath "$OUT/build" \
  CODE_SIGNING_ALLOWED=NO CODE_SIGNING_REQUIRED=NO CODE_SIGN_IDENTITY= DEVELOPMENT_TEAM= build > "$OUT/build.log" 2>&1; then
  grep -E "error:" "$OUT/build.log" | sort -u | head -20
  echo "Build failed; full log: $OUT/build.log"
  exit 1
fi

mkdir -p "$OUT/Payload" "$ROOT/dist"
cp -R "$OUT/build/Build/Products/Release-iphoneos/Subling.app" "$OUT/Payload/"
APP="$OUT/Payload/Subling.app"

# Debug info names the folders of the Mac that built it.
strip -S "$APP/Subling"
for ext in "$APP"/PlugIns/*.appex; do
  strip -S "$ext/$(basename "$ext" .appex)"
done

# The signing tools need these; stop here instead of publishing a file nobody can install.
[ -f "$APP/Web/ios/app.json" ] || { echo "The app has no web parts (Web/ios/app.json)"; exit 1; }
[ -f "$APP/PlugIns/SublingExtension.appex/manifest.json" ] || { echo "The Safari extension is empty"; exit 1; }
[ ! -e "$APP/embedded.mobileprovision" ] || { echo "The app holds a signing profile; it must be unsigned"; exit 1; }

rm -f "$IPA"
(cd "$OUT" && zip -qry "$IPA" Payload)
VERSION=$(/usr/libexec/PlistBuddy -c 'Print :CFBundleShortVersionString' "$APP/Info.plist")
rm -rf "$OUT"
echo "Subling $VERSION: $IPA ($(wc -c < "$IPA" | tr -d ' ') bytes)"
