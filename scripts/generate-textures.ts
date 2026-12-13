import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";

/**
 * Generates a seamless 256x256 tileable grayscale paper-grain PNG
 * at public/textures/paper-grain.png so PaperGrainOverlay runs at 60fps
 * purely on the GPU (replacing expensive per-frame SVG feTurbulence).
 */

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, "ascii");
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function createGrayscalePng(width: number, height: number, pixels: Uint8Array): Buffer {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 0; // color type: grayscale
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  // Each scanline starts with filter byte 0
  const raw = Buffer.alloc(height * (1 + width));
  for (let y = 0; y < height; y++) {
    raw[y * (1 + width)] = 0;
    for (let x = 0; x < width; x++) {
      raw[y * (1 + width) + 1 + x] = pixels[y * width + x];
    }
  }

  const compressed = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([
    signature,
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", compressed),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
}

function mulberry32(seed: number) {
  let a = seed;
  return function () {
    let t = (a += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const SIZE = 256;
const rand = mulberry32(90210);
const pixels = new Uint8Array(SIZE * SIZE);

// Generate organic fine newsprint fiber grain centered around mid-gray (128)
for (let i = 0; i < pixels.length; i++) {
  // Triangular distribution around 128 for natural film/paper look
  const n = (rand() + rand() - 1) * 95;
  pixels[i] = Math.max(0, Math.min(255, Math.round(128 + n)));
}

const outPath = path.join(process.cwd(), "public", "textures", "paper-grain.png");
fs.mkdirSync(path.dirname(outPath), { recursive: true });
fs.writeFileSync(outPath, createGrayscalePng(SIZE, SIZE, pixels));
console.log(`[VoxCut Texture] Generated ${outPath} (${fs.statSync(outPath).size} bytes)`);
