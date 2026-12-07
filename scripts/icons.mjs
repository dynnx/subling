// Draws the Subling icon (a dark rounded tile with two subtitle lines, one word highlighted)
// and writes PNGs. No dependencies: tiny PNG encoder on top of zlib.
import { deflateSync } from 'node:zlib';
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const out = join(dirname(fileURLToPath(import.meta.url)), '..', 'src', 'icons');
mkdirSync(out, { recursive: true });

const crcTable = new Int32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c;
});
const crc32 = (buf) => {
  let c = -1;
  for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ -1) >>> 0;
};
function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
function png(w, h, rgba) {
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) {
    raw[y * (w * 4 + 1)] = 0;
    rgba.copy(raw, y * (w * 4 + 1) + 1, y * w * 4, (y + 1) * w * 4);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}

// Signed distance to a rounded rectangle (in unit space 0..1).
function sdRound(px, py, x0, y0, x1, y1, r) {
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
  const hx = (x1 - x0) / 2 - r, hy = (y1 - y0) / 2 - r;
  const qx = Math.abs(px - cx) - hx, qy = Math.abs(py - cy) - hy;
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
}

const TILE = [28, 28, 32];
const WHITE = [255, 255, 255];
const BLUE = [78, 161, 255];
const AMBER = [255, 176, 46];

function shade(u, v, size) {
  // layers: tile, then bars on top. Returns [r,g,b,a] for a sample point.
  const pad = size <= 16 ? 0.0 : 0.04;
  const tile = sdRound(u, v, pad, pad, 1 - pad, 1 - pad, 0.22);
  if (tile > 0) return [0, 0, 0, 0];
  let col = TILE;
  const t = size <= 16 ? 0.14 : 0.115; // bar thickness
  const r = t / 2;
  // line 1: white – BLUE word – white
  const y1 = 0.42;
  const bars = [
    [0.18, y1 - r, 0.36, y1 + r, WHITE],
    [0.42, y1 - r, 0.66, y1 + r, BLUE],
    [0.72, y1 - r, 0.82, y1 + r, WHITE],
    // line 2
    [0.26, 0.64 - r, 0.50, 0.64 + r, WHITE],
    [0.56, 0.64 - r, 0.74, 0.64 + r, AMBER],
  ];
  for (const [x0, ya, x1, yb, c] of bars) if (sdRound(u, v, x0, ya, x1, yb, r) <= 0) col = c;
  return [...col, 255];
}

for (const size of [16, 32, 48, 96, 128]) {
  const buf = Buffer.alloc(size * size * 4);
  const SS = 4;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let r = 0, g = 0, b = 0, a = 0;
      for (let sy = 0; sy < SS; sy++) for (let sx = 0; sx < SS; sx++) {
        const [cr, cg, cb, ca] = shade((x + (sx + 0.5) / SS) / size, (y + (sy + 0.5) / SS) / size, size);
        r += cr * ca; g += cg * ca; b += cb * ca; a += ca;
      }
      const i = (y * size + x) * 4;
      buf[i] = a ? Math.round(r / a) : 0;
      buf[i + 1] = a ? Math.round(g / a) : 0;
      buf[i + 2] = a ? Math.round(b / a) : 0;
      buf[i + 3] = Math.round(a / (SS * SS));
    }
  }
  writeFileSync(join(out, `icon-${size}.png`), png(size, size, buf));
}
console.log('icons written to', out);
