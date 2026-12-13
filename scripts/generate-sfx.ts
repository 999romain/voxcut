import fs from "node:fs";
import path from "node:path";

/**
 * Generates crisp procedural documentary sound effects (16-bit PCM WAV, 44.1 kHz):
 *  - public/sfx/marker-stroke.wav : realistic felt-tip Stabilo highlighter swoosh on paper
 *  - public/sfx/shutter-click.wav : subtle mechanical match-cut paper/shutter transient
 */

const SAMPLE_RATE = 44100;

function writeWav(filePath: string, samples: Float32Array): void {
  const numChannels = 1;
  const bitsPerSample = 16;
  const byteRate = (SAMPLE_RATE * numChannels * bitsPerSample) / 8;
  const blockAlign = (numChannels * bitsPerSample) / 8;
  const dataSize = samples.length * 2;
  const buffer = Buffer.alloc(44 + dataSize);

  buffer.write("RIFF", 0);
  buffer.writeUInt32LE(36 + dataSize, 4);
  buffer.write("WAVE", 8);
  buffer.write("fmt ", 12);
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20); // PCM
  buffer.writeUInt16LE(numChannels, 22);
  buffer.writeUInt32LE(SAMPLE_RATE, 24);
  buffer.writeUInt32LE(byteRate, 28);
  buffer.writeUInt16LE(blockAlign, 32);
  buffer.writeUInt16LE(bitsPerSample, 34);
  buffer.write("data", 36);
  buffer.writeUInt32LE(dataSize, 40);

  for (let i = 0; i < samples.length; i++) {
    const clamped = Math.max(-1, Math.min(1, samples[i]));
    buffer.writeInt16LE(Math.round(clamped * 32767), 44 + i * 2);
  }

  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, buffer);
}

// Deterministic pseudo-random generator for reproducible audio
function mulberry32(seed: number) {
  let a = seed;
  return function () {
    let t = (a += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function generateMarkerStroke(): Float32Array {
  const durationSec = 0.24;
  const length = Math.floor(SAMPLE_RATE * durationSec);
  const out = new Float32Array(length);
  const rand = mulberry32(4207);

  // Band-pass filtered noise with sweeping center frequency to mimic felt marker on newsprint
  let y1 = 0;
  let y2 = 0;
  let prev = 0;

  for (let i = 0; i < length; i++) {
    const t = i / SAMPLE_RATE;
    const progress = t / durationSec;
    // Fast attack, smooth natural felt release
    const attack = Math.min(1, progress / 0.14);
    const decay = Math.pow(1 - progress, 1.35);
    const env = attack * decay;

    const white = rand() * 2 - 1;
    // High-pass diff + resonant sweeping low-pass around 1.4kHz -> 2.8kHz
    const hp = white - 0.85 * prev;
    prev = white;

    const freq = 1350 + 1500 * Math.sin(progress * Math.PI * 0.85);
    const omega = (2 * Math.PI * freq) / SAMPLE_RATE;
    const alpha = Math.sin(omega) / (2 * 1.6);
    const b0 = alpha;
    const a1 = -2 * Math.cos(omega);
    const a2 = 1 - alpha;
    const a0 = 1 + alpha;

    const filtered = (b0 * hp - a1 * y1 - a2 * y2) / a0;
    y2 = y1;
    y1 = filtered;

    // Subtle paper grain resonance
    const paperBody = Math.sin(2 * Math.PI * (340 + progress * 110) * t) * 0.04;
    out[i] = (filtered * 2.2 + paperBody) * env * 0.42;
  }

  return out;
}

function generateShutterClick(): Float32Array {
  const durationSec = 0.065;
  const length = Math.floor(SAMPLE_RATE * durationSec);
  const out = new Float32Array(length);
  const rand = mulberry32(1337);

  for (let i = 0; i < length; i++) {
    const t = i / SAMPLE_RATE;
    // Crisp 12ms transient click + tiny warm paper thump
    const clickEnv = Math.exp(-t * 210);
    const bodyEnv = Math.exp(-t * 95);
    const noise = (rand() * 2 - 1) * clickEnv * 0.55;
    const tone = Math.sin(2 * Math.PI * 220 * t) * bodyEnv * 0.3;
    const snap = Math.sin(2 * Math.PI * 1850 * t) * Math.exp(-t * 420) * 0.28;
    out[i] = (noise + tone + snap) * 0.45;
  }

  return out;
}

const outDir = path.join(process.cwd(), "public", "sfx");
writeWav(path.join(outDir, "marker-stroke.wav"), generateMarkerStroke());
writeWav(path.join(outDir, "shutter-click.wav"), generateShutterClick());
console.log("[VoxCut SFX] Generated marker-stroke.wav and shutter-click.wav in public/sfx/");
