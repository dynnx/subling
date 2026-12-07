// The extension's merge (src/bg/sync.js) must still give the results in
// ios/SublingTests/Fixtures/merge-cases.json, which the iPhone app's Swift merge is tested against
// (MergeParityTests). If the merge rules change on purpose, change both sides and regenerate:
//   node ios/scripts/merge-fixtures.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

test('extension merge matches the fixtures the Swift merge is tested with', () => {
  const ctx = { console, URL };
  ctx.globalThis = ctx;
  vm.createContext(ctx);
  for (const f of ['shared/langs.js', 'shared/settings.js', 'bg/sync.js']) {
    vm.runInContext(readFileSync(join(root, 'src', f), 'utf8'), ctx, { filename: f });
  }
  const { merge } = ctx.SL.sync;
  const cases = JSON.parse(readFileSync(join(root, 'ios/SublingTests/Fixtures/merge-cases.json'), 'utf8'));
  assert.ok(cases.length >= 100);
  cases.forEach((c, i) => {
    const got = JSON.parse(JSON.stringify(merge(c.local, c.remote, c.now)));
    assert.deepEqual(got, c.merged, `case ${i}`);
  });
});
