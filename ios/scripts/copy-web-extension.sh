#!/bin/sh
# Xcode build phase of the Safari extension target: puts the web extension (dist/safari) into
# the .appex. Builds it first when Node.js is found, so a plain "Run" in Xcode is always fresh.
set -e
ROOT="${SRCROOT}/.."
WEB="${ROOT}/dist/safari"
export PATH="/opt/homebrew/bin:/usr/local/bin:${HOME}/.volta/bin:${HOME}/.nvm/current/bin:${PATH}"

if command -v node >/dev/null 2>&1; then
  (cd "${ROOT}" && node scripts/build.mjs safari)
fi
if [ ! -f "${WEB}/manifest.json" ]; then
  echo "error: ${WEB} is missing. Run 'npm run build:safari' in the repository first." >&2
  exit 1
fi
DEST="${TARGET_BUILD_DIR}/${UNLOCALIZED_RESOURCES_FOLDER_PATH}"
mkdir -p "${DEST}"
# Replace each top-level web folder/file next to the extension binary (never touch the binary,
# its debug dylibs, Info.plist or the signature).
for item in "${WEB}"/*; do
  name=$(basename "${item}")
  rm -rf "${DEST:?}/${name}"
  cp -R "${item}" "${DEST}/${name}"
done
echo "Copied ${WEB} -> ${DEST}"
