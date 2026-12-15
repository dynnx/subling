#!/bin/sh
# Builds and runs ears-tool (see main.swift) with the app's own recognition code.
set -e
HERE="$(cd "$(dirname "$0")" && pwd)"
EARS="$HERE/../../Subling/Ears"
OUT="$HERE/../../../dist/ears-tool"
mkdir -p "$(dirname "$OUT")"
if [ ! -x "$OUT" ] || [ -n "$(find "$HERE" "$EARS" -newer "$OUT" -name '*.swift')" ]; then
  swiftc -O -target "$(uname -m)-apple-macos26.0" "$EARS/EarsRecognizer.swift" "$EARS/EarsSession.swift" "$EARS/HLSSound.swift" "$HERE/main.swift" -o "$OUT"
fi
exec "$OUT" "$@"
