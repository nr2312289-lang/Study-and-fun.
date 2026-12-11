import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const outDir = path.resolve(__dirname, '../public');
fs.mkdirSync(outDir, { recursive: true });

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
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function encodePNG(width, height, rgba) {
  const raw = Buffer.alloc(height * (1 + width * 4));
  for (let y = 0; y < height; y++) {
    const rowStart = y * (1 + width * 4);
    raw[rowStart] = 0;
    rgba.copy(raw, rowStart + 1, y * width * 4, (y + 1) * width * 4);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  return Buffer.concat([
    sig,
    makeChunk('IHDR', ihdr),
    makeChunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    makeChunk('IEND', Buffer.alloc(0))
  ]);
}

function distSegment(px, py, ax, ay, bx, by) {
  const abx = bx - ax;
  const aby = by - ay;
  const apx = px - ax;
  const apy = py - ay;
  const lenSq = abx * abx + aby * aby || 1;
  const t = Math.max(0, Math.min(1, (apx * abx + apy * aby) / lenSq));
  const dx = px - (ax + abx * t);
  const dy = py - (ay + aby * t);
  return Math.hypot(dx, dy);
}

function blend(buf, idx, r, g, b, a) {
  if (a <= 0) return;
  const inv = 1 - a;
  buf[idx] = Math.round(r * a + buf[idx] * inv);
  buf[idx + 1] = Math.round(g * a + buf[idx + 1] * inv);
  buf[idx + 2] = Math.round(b * a + buf[idx + 2] * inv);
  buf[idx + 3] = 255;
}

function drawDisc(buf, size, cx, cy, radius, color) {
  const minX = Math.max(0, Math.floor(cx - radius - 1.5));
  const maxX = Math.min(size - 1, Math.ceil(cx + radius + 1.5));
  const minY = Math.max(0, Math.floor(cy - radius - 1.5));
  const maxY = Math.min(size - 1, Math.ceil(cy + radius + 1.5));
  for (let y = minY; y <= maxY; y++) {
    for (let x = minX; x <= maxX; x++) {
      const d = Math.hypot(x + 0.5 - cx, y + 0.5 - cy) - radius;
      if (d < 1) {
        const cov = Math.max(0, Math.min(1, 0.5 - d));
        blend(buf, (y * size + x) * 4, color[0], color[1], color[2], cov);
      }
    }
  }
}

function drawCapsule(buf, size, ax, ay, bx, by, radius, color) {
  const minX = Math.max(0, Math.floor(Math.min(ax, bx) - radius - 1.5));
  const maxX = Math.min(size - 1, Math.ceil(Math.max(ax, bx) + radius + 1.5));
  const minY = Math.max(0, Math.floor(Math.min(ay, by) - radius - 1.5));
  const maxY = Math.min(size - 1, Math.ceil(Math.max(ay, by) + radius + 1.5));
  for (let y = minY; y <= maxY; y++) {
    for (let x = minX; x <= maxX; x++) {
      const d = distSegment(x + 0.5, y + 0.5, ax, ay, bx, by) - radius;
      if (d < 1) {
        const cov = Math.max(0, Math.min(1, 0.5 - d));
        blend(buf, (y * size + x) * 4, color[0], color[1], color[2], cov);
      }
    }
  }
}

function drawStar(buf, size, cx, cy, outerR, innerR, points, color) {
  const minX = Math.max(0, Math.floor(cx - outerR - 2));
  const maxX = Math.min(size - 1, Math.ceil(cx + outerR + 2));
  const minY = Math.max(0, Math.floor(cy - outerR - 2));
  const maxY = Math.min(size - 1, Math.ceil(cy + outerR + 2));
  const step = Math.PI / points;
  for (let y = minY; y <= maxY; y++) {
    for (let x = minX; x <= maxX; x++) {
      const dx = x + 0.5 - cx;
      const dy = y + 0.5 - cy;
      const r = Math.hypot(dx, dy);
      let angle = Math.atan2(dy, dx) + Math.PI / 2;
      if (angle < 0) angle += Math.PI * 2;
      const sector = angle % (step * 2);
      const frac = Math.abs(sector - step) / step;
      const edgeR = innerR + (outerR - innerR) * frac;
      const d = r - edgeR;
      if (d < 1.2) {
        const cov = Math.max(0, Math.min(1, (0.6 - d) / 1.2));
        blend(buf, (y * size + x) * 4, color[0], color[1], color[2], cov);
      }
    }
  }
}

function renderIcon(size, maskable) {
  const buf = Buffer.alloc(size * size * 4);
  const scale = maskable ? 0.68 : 0.94;
  const tx = (v) => size * 0.5 + (v - 256) * (size / 512) * scale;
  const ty = (v) => size * 0.5 + (v - 266) * (size / 512) * scale;
  const ts = (v) => v * (size / 512) * scale;

  const floorY = ty(362);
  const lipTop = ty(352);

  for (let y = 0; y < size; y++) {
    const t = y / (size - 1);
    let r, g, b;
    if (y >= floorY) {
      r = 36; g = 50; b = 68;
    } else if (y >= lipTop) {
      r = 30; g = 41; b = 59;
    } else {
      const skyT = Math.min(1, t / (lipTop / size));
      r = Math.round(221 + (252 - 221) * skyT);
      g = Math.round(240 + (228 - 240) * skyT);
      b = Math.round(251 + (204 - 251) * skyT);
    }
    for (let x = 0; x < size; x++) {
      const idx = (y * size + x) * 4;
      buf[idx] = r;
      buf[idx + 1] = g;
      buf[idx + 2] = b;
      buf[idx + 3] = 255;
    }
  }

  // Soft sun highlight behind clash center
  drawDisc(buf, size, tx(256), ty(224), ts(92), [255, 249, 236]);

  const blue = [29, 99, 237];
  const blueDark = [18, 65, 168];
  const red = [229, 46, 56];
  const redDark = [159, 27, 36];
  const limb = ts(11);

  // Left blue fighter
  drawCapsule(buf, size, tx(126), ty(190), tx(82), ty(176), ts(5.5), blueDark);
  drawCapsule(buf, size, tx(124), ty(198), tx(92), ty(208), ts(5), blueDark);
  drawDisc(buf, size, tx(150), ty(196), ts(31), blue);
  drawCapsule(buf, size, tx(152), ty(226), tx(140), ty(288), limb, blue);
  drawCapsule(buf, size, tx(148), ty(244), tx(222), ty(232), limb, blue);
  drawDisc(buf, size, tx(229), ty(231), ts(15), blue);
  drawCapsule(buf, size, tx(148), ty(246), tx(112), ty(269), ts(9.5), blue);
  drawCapsule(buf, size, tx(112), ty(269), tx(130), ty(290), ts(9.5), blue);
  drawCapsule(buf, size, tx(140), ty(288), tx(102), ty(349), limb, blue);
  drawCapsule(buf, size, tx(140), ty(288), tx(178), ty(349), limb, blue);

  // Right red fighter
  drawCapsule(buf, size, tx(386), ty(190), tx(430), ty(176), ts(5.5), redDark);
  drawCapsule(buf, size, tx(388), ty(198), tx(420), ty(208), ts(5), redDark);
  drawDisc(buf, size, tx(362), ty(196), ts(31), red);
  drawCapsule(buf, size, tx(360), ty(226), tx(372), ty(288), limb, red);
  drawCapsule(buf, size, tx(364), ty(244), tx(290), ty(232), limb, red);
  drawDisc(buf, size, tx(283), ty(231), ts(15), red);
  drawCapsule(buf, size, tx(364), ty(246), tx(400), ty(269), ts(9.5), red);
  drawCapsule(buf, size, tx(400), ty(269), tx(382), ty(290), ts(9.5), red);
  drawCapsule(buf, size, tx(372), ty(288), tx(410), ty(349), limb, red);
  drawCapsule(buf, size, tx(372), ty(288), tx(334), ty(349), limb, red);

  // Impact spark burst
  drawStar(buf, size, tx(256), ty(232), ts(62), ts(24), 6, [245, 158, 11]);
  drawStar(buf, size, tx(256), ty(232), ts(36), ts(14), 6, [255, 251, 235]);

  return encodePNG(size, size, buf);
}

const specs = [
  { file: 'apple-touch-icon.png', size: 180, maskable: false },
  { file: 'pwa-192x192.png', size: 192, maskable: false },
  { file: 'pwa-512x512.png', size: 512, maskable: false },
  { file: 'pwa-maskable-512x512.png', size: 512, maskable: true }
];

for (const spec of specs) {
  const png = renderIcon(spec.size, spec.maskable);
  fs.writeFileSync(path.join(outDir, spec.file), png);
  console.log(`Generated public/${spec.file} (${spec.size}x${spec.size}, ${png.length} bytes)`);
}
