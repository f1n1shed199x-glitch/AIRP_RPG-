import fs from 'fs';
import path from 'path';
import zlib from 'zlib';

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) {
      c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0);
    }
  }
  return (c ^ 0xffffffff) >>> 0;
}

function makeChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

function createIconPng(size, maskable = false) {
  const raw = Buffer.alloc((size * 4 + 1) * size);
  const pad = maskable ? Math.floor(size * 0.16) : Math.floor(size * 0.08);
  const inner = size - pad * 2;

  for (let y = 0; y < size; y++) {
    const rowStart = y * (size * 4 + 1);
    raw[rowStart] = 0; // filter type 0
    for (let x = 0; x < size; x++) {
      let r = 15, g = 23, b = 42, a = 255; // #0f172a slate-900 bg
      const rx = (x - pad) / inner;
      const ry = (y - pad) / inner;

      if (rx >= 0 && rx <= 1 && ry >= 0 && ry <= 1) {
        // Card surface #1e293b
        r = 30; g = 41; b = 59;
        // Top-left amber pixel crest
        if (rx >= 0.14 && rx <= 0.42 && ry >= 0.14 && ry <= 0.42) {
          r = 245; g = 158; b = 11; // amber-500
        } else if (rx >= 0.48 && rx <= 0.86 && ry >= 0.16 && ry <= 0.27) {
          r = 226; g = 232; b = 240; // slate-200
        } else if (rx >= 0.48 && rx <= 0.76 && ry >= 0.31 && ry <= 0.41) {
          r = 148; g = 163; b = 184; // slate-400
        } else if (rx >= 0.14 && rx <= 0.86 && ry >= 0.50 && ry <= 0.86) {
          // Dark viewport box
          r = 15; g = 23; b = 42;
          if (rx >= 0.20 && rx <= 0.36 && ry >= 0.58 && ry <= 0.78) {
            r = 34; g = 197; b = 94; // emerald
          } else if (rx >= 0.42 && rx <= 0.58 && ry >= 0.58 && ry <= 0.78) {
            r = 56; g = 189; b = 248; // sky
          } else if (rx >= 0.64 && rx <= 0.80 && ry >= 0.58 && ry <= 0.78) {
            r = 251; g = 191; b = 36; // amber
          }
        }
      }

      const px = rowStart + 1 + x * 4;
      raw[px] = r;
      raw[px + 1] = g;
      raw[px + 2] = b;
      raw[px + 3] = a;
    }
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const idat = zlib.deflateSync(raw, { level: 6 });
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  return Buffer.concat([
    sig,
    makeChunk('IHDR', ihdr),
    makeChunk('IDAT', idat),
    makeChunk('IEND', Buffer.alloc(0)),
  ]);
}

const publicDir = path.resolve(process.cwd(), 'public');
fs.mkdirSync(publicDir, { recursive: true });
fs.writeFileSync(path.join(publicDir, 'pwa-192x192.png'), createIconPng(192, false));
fs.writeFileSync(path.join(publicDir, 'pwa-512x512.png'), createIconPng(512, false));
fs.writeFileSync(path.join(publicDir, 'pwa-maskable-512x512.png'), createIconPng(512, true));
fs.writeFileSync(path.join(publicDir, 'apple-touch-icon.png'), createIconPng(180, false));
console.log('Generated PWA PNG icons in /public');
