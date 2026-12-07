// Draws the 1024 px app icon (the same tile as src/icons, full bleed: iOS rounds the corners)
// into the asset catalog.   node ios/scripts/app-icon.mjs
import { deflateSync } from 'node:zlib';
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const assets = join(dirname(fileURLToPath(import.meta.url)), '..', 'Subling', 'Assets.xcassets');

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
function png(w, h, rgb) {
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) rgb.copy(raw, y * (w * 3 + 1) + 1, y * w * 3, (y + 1) * w * 3);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; ihdr[9] = 2; // 8-bit RGB, no alpha (App Store icons must be opaque)
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}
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
// Same bars as scripts/icons.mjs (the short third bar made wide enough to stay a capsule).
const S = 1.0;
const t = 0.115 * S, r = t / 2;
const map = (x) => 0.5 + (x - 0.5) * S;
const bars = [
  [0.18, 0.42, 0.36, WHITE], [0.42, 0.42, 0.66, BLUE], [0.72, 0.42, 0.85, WHITE],
  [0.26, 0.64, 0.50, WHITE], [0.56, 0.64, 0.74, AMBER],
].map(([x0, y, x1, c]) => [map(x0), map(y) - r, map(x1), map(y) + r, c]);

const size = 1024, SS = 4;
const buf = Buffer.alloc(size * size * 3);
for (let y = 0; y < size; y++) {
  for (let x = 0; x < size; x++) {
    let acc = [0, 0, 0];
    for (let sy = 0; sy < SS; sy++) for (let sx = 0; sx < SS; sx++) {
      const u = (x + (sx + 0.5) / SS) / size, v = (y + (sy + 0.5) / SS) / size;
      let col = TILE;
      for (const [x0, ya, x1, yb, c] of bars) if (sdRound(u, v, x0, ya, x1, yb, r) <= 0) col = c;
      acc = acc.map((a, i) => a + col[i]);
    }
    const o = (y * size + x) * 3;
    for (let i = 0; i < 3; i++) buf[o + i] = Math.round(acc[i] / (SS * SS));
  }
}
const file = png(size, size, buf);
writeFileSync(join(assets, 'AppIcon.appiconset', 'icon-1024.png'), file);
writeFileSync(join(assets, 'AppIconImage.imageset', 'icon-1024.png'), file);
console.log('wrote app icon');
