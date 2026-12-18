// The content scripts content/boot.js adds to a frame once it needs them (content/load.json).
// Chrome and Firefox load them that way; the iPhone app, the Mac app and Safari list them in the
// manifest in boot.js's place (expandBoot), as every build did before boot.js.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

export const BOOT = 'content/boot.js';
export const LIST = 'content/load.json';

/** The files in content/load.json under `dir` (a src/ or built folder), in order. */
export function contentFiles(dir) {
  return JSON.parse(readFileSync(join(dir, LIST), 'utf8')).files;
}

/** The manifest with content/boot.js replaced by every file it would load. Changes `m` in place. */
export function expandBoot(m, dir) {
  for (const c of m.content_scripts || []) {
    const i = (c.js || []).indexOf(BOOT);
    if (i >= 0) c.js.splice(i, 1, ...contentFiles(dir));
  }
  return m;
}
