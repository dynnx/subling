// Puts a version at the top of altstore.json, the list AltStore and SideStore read for updates.
//
//   node ios/scripts/altstore.mjs "What's new, in a sentence or two"
//
// Run it when the release has its Subling-iOS.ipa, then commit and push altstore.json. The version
// comes from package.json; the size is asked from GitHub, so it's the file people really download.
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';

const root = new URL('../../', import.meta.url);
const file = new URL('altstore.json', root);
const notes = process.argv[2];
if (!notes) {
  console.error('Say what is new: node ios/scripts/altstore.mjs "…"');
  process.exit(1);
}
const { version } = JSON.parse(readFileSync(new URL('package.json', root), 'utf8'));
const release = JSON.parse(execFileSync('gh', ['release', 'view', `v${version}`, '-R', 'dynnx/subling', '--json', 'assets'], { encoding: 'utf8' }));
const ipa = release.assets.find((a) => a.name === 'Subling-iOS.ipa');
if (!ipa) {
  console.error(`The release v${version} has no Subling-iOS.ipa yet`);
  process.exit(1);
}
const source = JSON.parse(readFileSync(file, 'utf8'));
const app = source.apps[0];
app.versions = [
  {
    version,
    buildVersion: '1',
    date: new Date().toISOString().slice(0, 10),
    localizedDescription: notes,
    downloadURL: `https://github.com/dynnx/subling/releases/download/v${version}/Subling-iOS.ipa`,
    size: ipa.size,
    minOSVersion: '17.0',
  },
  ...app.versions.filter((v) => v.version !== version),
];
writeFileSync(file, `${JSON.stringify(source, null, 2)}\n`);
console.log(`altstore.json: Subling ${version}, ${ipa.size} bytes`);
