// Loads the extension's classic scripts into this Node process (they attach to globalThis.SL).
import { readFileSync } from 'node:fs';
import { runInThisContext } from 'node:vm';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const root = join(dirname(fileURLToPath(import.meta.url)), '..', 'src');
export function load(...files) {
  for (const f of files) runInThisContext(readFileSync(join(root, f), 'utf8'), { filename: f });
  return globalThis.SL;
}
