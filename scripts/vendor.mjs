// The code the AI subtitle engine runs on (src/offscreen/ears-ai.js): transformers.js and ONNX Runtime
// Web, taken from npm at fixed versions, checked against npm's own checksums, and packaged with the
// extension (an extension may not load code from the web). Kept in node_modules/.cache, so only the
// first build downloads them. Too big for the repository: the WebAssembly file is 27 MB.
import { createHash } from 'node:crypto';
import { mkdirSync, existsSync, readFileSync, writeFileSync, cpSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const cache = join(dirname(fileURLToPath(import.meta.url)), '..', 'node_modules', '.cache', 'subling-vendor');
const PACKAGES = [
  {
    url: 'https://registry.npmjs.org/@huggingface/transformers/-/transformers-4.3.2.tgz',
    sha512: 'V3+dqf3iWlRYJ9I9GreM3zGQd0lAXnnoPeddmkOQYWAEE4l/+Fi6p7tx/qVUJlKQgLXGim2W76rTOzz+eC0i7g==',
    files: { 'package/dist/transformers.min.js': 'transformers.js', 'package/LICENSE': 'transformers-LICENSE.txt' },
  },
  {
    url: 'https://registry.npmjs.org/onnxruntime-web/-/onnxruntime-web-1.31.0-dev.20260914-8d85527a0.tgz',
    sha512: 'Iy7rtadoBgxS/LLvDr3QW38DB1PNXRnr0GJMcL0TAt7c9qjgVQl83UlGCVyeAnK2InpmW8Uc3PL8XIuqtDeF6g==',
    files: { 'package/dist/ort-wasm-simd-threaded.asyncify.mjs': 'ort/ort-asyncify.js', 'package/dist/ort-wasm-simd-threaded.asyncify.wasm': 'ort/ort-asyncify.wasm' },
  },
];

/** The files of an (unpacked) tar archive: name → bytes. */
function untar(buf, want) {
  const out = new Map();
  let long = '';
  for (let o = 0; o + 512 <= buf.length; ) {
    const str = (a, n) => buf.toString('utf8', o + a, o + a + n).replace(/\0.*$/s, '');
    const size = parseInt(str(124, 12).trim() || '0', 8);
    const type = str(156, 1);
    const name = long || [str(345, 155), str(0, 100)].filter(Boolean).join('/');
    const data = buf.subarray(o + 512, o + 512 + size);
    long = type === 'x' ? (data.toString('utf8').match(/\d+ path=([^\n]+)\n/) || [])[1] || '' : '';
    if (want.has(name)) out.set(name, Buffer.from(data));
    o += 512 + Math.ceil(size / 512) * 512;
  }
  return out;
}

const ORT_LICENSE = `ONNX Runtime Web (https://github.com/microsoft/onnxruntime)

MIT License

Copyright (c) Microsoft Corporation

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
`;

export async function vendor(dest) {
  for (const p of PACKAGES) {
    const dir = join(cache, p.sha512.slice(0, 12).replace(/\W/g, '_'));
    if (!Object.values(p.files).every((f) => existsSync(join(dir, f)))) {
      const r = await fetch(p.url);
      if (!r.ok) throw new Error(`${p.url}: HTTP ${r.status}`);
      const tgz = Buffer.from(await r.arrayBuffer());
      const sum = createHash('sha512').update(tgz).digest('base64');
      if (sum !== p.sha512) throw new Error(`${p.url}: the checksum doesn't match`);
      const got = untar(gunzipSync(tgz), new Set(Object.keys(p.files)));
      for (const [from, to] of Object.entries(p.files)) {
        if (!got.has(from)) {
          if (/LICENSE/.test(from)) continue;
          throw new Error(`${p.url}: no ${from}`);
        }
        let data = got.get(from);
        // No source maps in the build.
        if (/\.js$/.test(to)) data = Buffer.from(data.toString('utf8').replace(/\n?\/\/# sourceMappingURL=\S+\s*$/, '\n'));
        mkdirSync(dirname(join(dir, to)), { recursive: true });
        writeFileSync(join(dir, to), data);
      }
    }
    cpSync(dir, dest, { recursive: true });
  }
  writeFileSync(join(dest, 'ort', 'LICENSE.txt'), ORT_LICENSE);
}
