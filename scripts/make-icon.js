'use strict';
// Draws the OLLM mark (a ring on a dark rounded square) and writes build/icon.png and build/icon.ico.
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

function crc32(buf) { let c, crc = 0xffffffff; for (let n = 0; n < buf.length; n++) { c = (crc ^ buf[n]) & 0xff; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; crc = (crc >>> 8) ^ c; } return (crc ^ 0xffffffff) >>> 0; }
function chunk(type, data) { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const c = Buffer.alloc(4); c.writeUInt32BE(crc32(td)); return Buffer.concat([len, td, c]); }
function png(size) {
  const raw = Buffer.alloc((size * 4 + 1) * size);
  const r = size * 0.22, cx = size / 2, cy = size / 2, ro = size * 0.30, ri = size * 0.17;
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0;
    for (let x = 0; x < size; x++) {
      // anti-aliased rounded square
      const dx = Math.max(Math.abs(x + 0.5 - cx) - (size / 2 - r), 0), dy = Math.max(Math.abs(y + 0.5 - cy) - (size / 2 - r), 0);
      const inSq = Math.min(1, Math.max(0, r - Math.hypot(dx, dy) + 0.5));
      const d = Math.hypot(x + 0.5 - cx, y + 0.5 - cy);
      const ring = Math.min(1, Math.max(0, ro - d + 0.5)) * Math.min(1, Math.max(0, d - ri + 0.5));
      const v = Math.round(17 + (236 - 17) * ring);
      const o = y * (size * 4 + 1) + 1 + x * 4;
      raw[o] = v; raw[o + 1] = v; raw[o + 2] = Math.round(v * 1.0 + (ring ? 0 : 3)); raw[o + 3] = Math.round(255 * inSq);
    }
  }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4); ihdr[8] = 8; ihdr[9] = 6;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}
const dir = path.join(__dirname, '..', 'build');
fs.mkdirSync(dir, { recursive: true });
fs.writeFileSync(path.join(dir, 'icon.png'), png(512));
const sizes = [16, 24, 32, 48, 64, 128, 256];
const imgs = sizes.map(png);
const head = Buffer.alloc(6 + 16 * sizes.length);
head.writeUInt16LE(0, 0); head.writeUInt16LE(1, 2); head.writeUInt16LE(sizes.length, 4);
let off = head.length;
sizes.forEach((s, i) => { const e = 6 + i * 16; head[e] = s === 256 ? 0 : s; head[e + 1] = s === 256 ? 0 : s; head.writeUInt16LE(1, e + 4); head.writeUInt16LE(32, e + 6); head.writeUInt32LE(imgs[i].length, e + 8); head.writeUInt32LE(off, e + 12); off += imgs[i].length; });
fs.writeFileSync(path.join(dir, 'icon.ico'), Buffer.concat([head, ...imgs]));
console.log('wrote build/icon.png and build/icon.ico');
