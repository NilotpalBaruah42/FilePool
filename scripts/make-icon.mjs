// Generates the FilePool icon set (PNG + ICO) without external tools.
import { deflateSync } from "node:zlib";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const outDir = join(root, "src-tauri", "icons");
mkdirSync(outDir, { recursive: true });

const crcTable = new Uint32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(buf) {
  let c = 0xffffffff;
  for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const td = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td), 0);
  return Buffer.concat([len, td, crc]);
}

// Draws the icon at a given size. Shapes are described in unit coordinates.
function render(size) {
  const px = Buffer.alloc(size * size * 4);
  const set = (x, y, r, g, b, a = 255) => {
    if (x < 0 || y < 0 || x >= size || y >= size) return;
    const i = (y * size + x) * 4;
    const na = a / 255;
    px[i] = Math.round(r * na + px[i] * (1 - na));
    px[i + 1] = Math.round(g * na + px[i + 1] * (1 - na));
    px[i + 2] = Math.round(b * na + px[i + 2] * (1 - na));
    px[i + 3] = Math.max(px[i + 3], Math.round(a));
  };
  const inRoundRect = (u, v, x, y, w, h, r) => {
    if (u < x || v < y || u > x + w || v > y + h) return false;
    const cx = Math.min(Math.max(u, x + r), x + w - r);
    const cy = Math.min(Math.max(v, y + r), y + h - r);
    return (u - cx) ** 2 + (v - cy) ** 2 <= r * r;
  };
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = (x + 0.5) / size;
      const v = (y + 0.5) / size;
      // Background tile
      if (inRoundRect(u, v, 0.03, 0.03, 0.94, 0.94, 0.2)) {
        const t = (u + v) / 2;
        set(x, y, 18 + t * 14, 26 + t * 22, 40 + t * 36, 255);
      }
      // Three "file pool" bars
      const bars = [
        { x: 0.2, y: 0.56, w: 0.6, h: 0.09, c: [96, 165, 250] },
        { x: 0.28, y: 0.42, w: 0.44, h: 0.09, c: [52, 211, 153] },
        { x: 0.36, y: 0.28, w: 0.28, h: 0.09, c: [250, 204, 21] },
      ];
      for (const b of bars) {
        if (inRoundRect(u, v, b.x, b.y, b.w, b.h, 0.045)) set(x, y, ...b.c, 255);
      }
      // Accent dot
      if ((u - 0.5) ** 2 + (v - 0.78) ** 2 <= 0.045 ** 2) set(x, y, 248, 250, 252, 255);
    }
  }
  // Encode PNG (filter 0 per row)
  const raw = Buffer.alloc(size * (size * 4 + 1));
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0;
    px.copy(raw, y * (size * 4 + 1) + 1, y * size * 4, (y + 1) * size * 4);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(raw, { level: 9 })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

const png = (s) => render(s);
writeFileSync(join(outDir, "32x32.png"), png(32));
writeFileSync(join(outDir, "128x128.png"), png(128));
writeFileSync(join(outDir, "128x128@2x.png"), png(256));
writeFileSync(join(outDir, "icon.png"), png(512));

// ICO container with PNG-compressed images
const sizes = [16, 24, 32, 48, 64, 128, 256];
const images = sizes.map((s) => ({ size: s, data: png(s) }));
const header = Buffer.alloc(6);
header.writeUInt16LE(0, 0);
header.writeUInt16LE(1, 2);
header.writeUInt16LE(images.length, 4);
const dir = Buffer.alloc(16 * images.length);
let offset = header.length + dir.length;
images.forEach((img, i) => {
  const o = i * 16;
  dir[o] = img.size === 256 ? 0 : img.size;
  dir[o + 1] = img.size === 256 ? 0 : img.size;
  dir[o + 2] = 0;
  dir[o + 3] = 0;
  dir.writeUInt16LE(1, o + 4);
  dir.writeUInt16LE(32, o + 6);
  dir.writeUInt32LE(img.data.length, o + 8);
  dir.writeUInt32LE(offset, o + 12);
  offset += img.data.length;
});
writeFileSync(join(outDir, "icon.ico"), Buffer.concat([header, dir, ...images.map((i) => i.data)]));
console.log("icons written to", outDir);
