/**
 * Pure Node.js PNG asset generator for TickArea Manager.
 * Zero external dependencies: uses built-in zlib.deflateSync + CRC32.
 */
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");

const CRC_TABLE = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
  let c = i;
  for (let k = 0; k < 8; k++) {
    c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
  }
  CRC_TABLE[i] = c >>> 0;
}

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const typeBuf = Buffer.from(type, "ascii");
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcInput = Buffer.concat([typeBuf, data]);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(crcInput), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

function encodePng(width, height, rgba) {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    const rowStart = y * (stride + 1);
    raw[rowStart] = 0; // filter: None
    rgba.copy(raw, rowStart + 1, y * stride, (y + 1) * stride);
  }

  const idat = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([
    signature,
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", idat),
    pngChunk("IEND", Buffer.alloc(0))
  ]);
}

function createCanvas(width, height) {
  const buf = Buffer.alloc(width * height * 4);
  function set(x, y, hex, a = 255) {
    if (x < 0 || y < 0 || x >= width || y >= height) return;
    const idx = (y * width + x) * 4;
    buf[idx] = (hex >> 16) & 0xff;
    buf[idx + 1] = (hex >> 8) & 0xff;
    buf[idx + 2] = hex & 0xff;
    buf[idx + 3] = a;
  }
  function rect(x, y, w, h, hex, a = 255) {
    for (let dy = 0; dy < h; dy++) {
      for (let dx = 0; dx < w; dx++) {
        set(x + dx, y + dy, hex, a);
      }
    }
  }
  function border(x, y, w, h, hex, a = 255) {
    rect(x, y, w, 1, hex, a);
    rect(x, y + h - 1, w, 1, hex, a);
    rect(x, y, 1, h, hex, a);
    rect(x + w - 1, y, 1, h, hex, a);
  }
  return { width, height, buf, set, rect, border };
}

function drawFromSprite(sprite, palette) {
  const h = sprite.length;
  const w = sprite[0].length;
  const c = createCanvas(w, h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const ch = sprite[y][x];
      const entry = palette[ch];
      if (!entry) continue;
      c.set(x, y, entry[0], entry[1] ?? 255);
    }
  }
  return c;
}

function generateControllerIcon(isAdmin) {
  const sprite = [
    "......CCCC......",
    "....CCDDDDCC....",
    "...CDGGGGGGDC...",
    "..CDGggggggGDC..",
    "..CDGgRRRRgGDC..",
    ".CDGgRWWWWrgGDC.",
    ".CDGgRWBBWrGGDC.",
    ".CDGgRWWWWrgGDC.",
    ".CDGgRRRRggGGDC.",
    ".CDGggGGGGggGDC.",
    "..CDGggggggGDC..",
    "..CDGGGGGGGGDC..",
    "...CDDDDDDDDC...",
    "....CCSSSSCC....",
    "......SSSS......",
    "................"
  ];
  const palette = isAdmin
    ? {
        C: [0x6e4200, 255],
        D: [0xb87600, 255],
        G: [0xffc83d, 255],
        g: [0x2f1d00, 255],
        R: [0xff5555, 255],
        r: [0xaa1122, 255],
        W: [0xfff4c2, 255],
        B: [0xffaa00, 255],
        S: [0x8b5a00, 255]
      }
    : {
        C: [0x3b2a1a, 255],
        D: [0x9e5f36, 255],
        G: [0xc77d4e, 255],
        g: [0x1b2e26, 255],
        R: [0x2ecc71, 255],
        r: [0x1b9e56, 255],
        W: [0xd4ffe6, 255],
        B: [0x00bcd4, 255],
        S: [0x694228, 255]
      };
  return drawFromSprite(sprite, palette);
}

function generateParticleTexture() {
  const c = createCanvas(8, 8);
  const pattern = [
    "..WWWW..",
    ".WWWWWW.",
    "WWwwwwWW",
    "WWwWWwWW",
    "WWwWWwWW",
    "WWwwwwWW",
    ".WWWWWW.",
    "..WWWW.."
  ];
  for (let y = 0; y < 8; y++) {
    for (let x = 0; x < 8; x++) {
      const ch = pattern[y][x];
      if (ch === "W") c.set(x, y, 0xffffff, 245);
      else if (ch === "w") c.set(x, y, 0xd8f8ff, 210);
    }
  }
  return c;
}

function generatePackIcon(accentHex, accentDarkHex) {
  const size = 64;
  const c = createCanvas(size, size);
  // Background dark slate gradient
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const t = y / (size - 1);
      const r = Math.round(0x10 + t * 0x0a);
      const g = Math.round(0x18 + t * 0x0f);
      const b = Math.round(0x20 + t * 0x14);
      c.set(x, y, (r << 16) | (g << 8) | b, 255);
    }
  }
  // Outer bevel frame
  c.border(2, 2, 60, 60, accentDarkHex, 255);
  c.border(3, 3, 58, 58, accentHex, 255);
  // 5x5 chunk grid inside
  const gridX = 12;
  const gridY = 12;
  const cell = 8;
  for (let gy = 0; gy < 5; gy++) {
    for (let gx = 0; gx < 5; gx++) {
      const px = gridX + gx * cell;
      const py = gridY + gy * cell;
      const isActive = gx >= 1 && gx <= 3 && gy >= 1 && gy <= 3;
      const isCenter = gx === 2 && gy === 2;
      if (isCenter) {
        c.rect(px + 1, py + 1, cell - 2, cell - 2, 0xffffff, 255);
        c.border(px + 1, py + 1, cell - 2, cell - 2, accentHex, 255);
      } else if (isActive) {
        c.rect(px + 1, py + 1, cell - 2, cell - 2, accentHex, 255);
      } else {
        c.rect(px + 1, py + 1, cell - 2, cell - 2, 0x263544, 255);
      }
    }
  }
  // Corner beacons
  const corners = [
    [12, 12],
    [48, 12],
    [12, 48],
    [48, 48]
  ];
  for (const [cx, cy] of corners) {
    c.rect(cx, cy, 4, 4, 0xffc83d, 255);
  }
  // Subtle radar crosshair along bottom
  c.rect(20, 55, 24, 2, accentHex, 220);
  return c;
}

function writeAsset(relPath, canvas) {
  const fullPath = path.join(ROOT, relPath);
  fs.mkdirSync(path.dirname(fullPath), { recursive: true });
  const png = encodePng(canvas.width, canvas.height, canvas.buf);
  fs.writeFileSync(fullPath, png);
  console.log(`Generated ${relPath} (${canvas.width}x${canvas.height}, ${png.length} bytes)`);
}

writeAsset("resource_pack/textures/items/tickmap_controller.png", generateControllerIcon(false));
writeAsset("resource_pack/textures/items/tickmap_admin_controller.png", generateControllerIcon(true));
writeAsset("resource_pack/textures/particle/tickmap_marker.png", generateParticleTexture());
writeAsset("behavior_pack/pack_icon.png", generatePackIcon(0x2ecc71, 0x197a42));
writeAsset("resource_pack/pack_icon.png", generatePackIcon(0x2ecc71, 0x197a42));
