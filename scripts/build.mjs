// Builds dist/chrome and dist/firefox from src/, and zips each one.
//   node scripts/build.mjs            -> both
//   node scripts/build.mjs chrome     -> one
import { cpSync, rmSync, mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const src = join(root, 'src');
const dist = join(root, 'dist');
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
const targets = process.argv.slice(2).length ? process.argv.slice(2) : ['chrome', 'firefox'];

const BG = ['shared/langs.js', 'shared/settings.js', 'bg/net.js', 'bg/translate.js', 'bg/dict.js', 'bg/anki.js', 'bg/sync.js', 'bg/background.js'];

function manifestFor(target) {
  const m = JSON.parse(readFileSync(join(src, 'manifest.json'), 'utf8'));
  m.version = pkg.version;
  if (target === 'firefox') {
    m.background = { scripts: BG };
    m.permissions = m.permissions.filter((p) => !['offscreen', 'tabCapture'].includes(p));
    delete m.minimum_chrome_version;
    m.browser_specific_settings = {
      gecko: {
        id: 'subling@dynnx.github.io',
        strict_min_version: '140.0',
        data_collection_permissions: { required: ['websiteContent'] },
      },
    };
  }
  return m;
}

mkdirSync(dist, { recursive: true });
for (const target of targets) {
  const out = join(dist, target);
  rmSync(out, { recursive: true, force: true });
  cpSync(src, out, {
    recursive: true,
    filter: (p) => !(target === 'firefox' && p.includes('offscreen')) && !/\.DS_Store$/.test(p),
  });
  writeFileSync(join(out, 'manifest.json'), JSON.stringify(manifestFor(target), null, 2) + '\n');
  const zip = join(dist, `subling-${target}-${pkg.version}.zip`);
  rmSync(zip, { force: true });
  try {
    execFileSync('zip', ['-qr', '-X', zip, '.'], { cwd: out });
    console.log(`built ${target} -> ${zip}`);
  } catch {
    console.log(`built ${target} -> ${out} (zip not available)`);
  }
}
