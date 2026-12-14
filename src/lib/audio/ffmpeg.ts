import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

interface FfmpegEnv {
  ffmpegBin: string;
  ffprobeBin: string;
  env: NodeJS.ProcessEnv;
}

/**
 * Resolves FFmpeg and FFprobe binaries: prefers Remotion's bundled native
 * compositor binaries (zero external install required) with fallback to PATH.
 */
function resolveFfmpegTools(): FfmpegEnv {
  const isWin = process.platform === "win32";
  const exe = isWin ? ".exe" : "";
  const platformPackages = [
    `compositor-${process.platform}-${process.arch}`,
    ...(isWin ? ["compositor-win32-x64-msvc"] : []),
    "compositor-darwin-arm64",
    "compositor-darwin-x64",
    "compositor-linux-x64-gnu",
    "compositor-linux-arm64-gnu",
    "compositor-win32-x64-msvc",
  ];

  for (const pkg of platformPackages) {
    const dir = path.join(process.cwd(), "node_modules", "@remotion", pkg);
    const ffmpegPath = path.join(dir, `ffmpeg${exe}`);
    const ffprobePath = path.join(dir, `ffprobe${exe}`);
    if (existsSync(ffmpegPath) && existsSync(ffprobePath)) {
      return {
        ffmpegBin: ffmpegPath,
        ffprobeBin: ffprobePath,
        env: isWin
          ? {
              ...process.env,
              PATH: `${dir}${path.delimiter}${process.env.PATH ?? ""}`,
            }
          : {
              ...process.env,
              DYLD_LIBRARY_PATH: dir,
              LD_LIBRARY_PATH: dir,
            },
      };
    }
  }

  return {
    ffmpegBin: isWin ? "ffmpeg.exe" : "ffmpeg",
    ffprobeBin: isWin ? "ffprobe.exe" : "ffprobe",
    env: process.env,
  };
}

export async function probeAudioDuration(filePath: string): Promise<number> {
  const { ffprobeBin, env } = resolveFfmpegTools();
  const { stdout } = await execFileAsync(
    ffprobeBin,
    [
      "-v",
      "error",
      "-show_entries",
      "format=duration",
      "-of",
      "default=noprint_wrappers=1:nokey=1",
      filePath,
    ],
    { env, timeout: 15000 }
  );

  const parsed = parseFloat(stdout.trim());
  if (!Number.isFinite(parsed) || parsed <= 0) {
    throw new Error("Impossible de lire la durée du fichier audio.");
  }
  return Math.round(parsed * 1000) / 1000;
}

export interface TrimAudioResult {
  trimmedMp3Path: string;
  whisperWavPath: string;
  durationSec: number;
}

/**
 * Uses FFmpeg to cleanly cut [startSec, endSec] so the resulting segment starts
 * strictly at 0.0s, outputting:
 *  1. High-quality stereo MP3 (192k, 44.1kHz) for browser preview & Remotion <Audio>
 *  2. 16kHz mono 16-bit PCM WAV required for accurate Whisper word-level timestamps
 */
export async function trimAudioSegment(params: {
  inputPath: string;
  trimmedMp3Path: string;
  whisperWavPath: string;
  startSec: number;
  endSec: number;
}): Promise<TrimAudioResult> {
  const { inputPath, trimmedMp3Path, whisperWavPath, startSec, endSec } = params;
  const safeStart = Math.max(0, startSec);
  const clipDuration = Math.max(0.5, endSec - safeStart);

  const { ffmpegBin, env } = resolveFfmpegTools();

  // 1. Cut clean high-quality MP3 starting at 0.0s (accurate post-decode seek)
  await execFileAsync(
    ffmpegBin,
    [
      "-y",
      "-ss",
      safeStart.toFixed(3),
      "-t",
      clipDuration.toFixed(3),
      "-i",
      inputPath,
      "-vn",
      "-ac",
      "2",
      "-ar",
      "44100",
      "-c:a",
      "libmp3lame",
      "-b:a",
      "192k",
      "-write_xing",
      "0",
      trimmedMp3Path,
    ],
    { env, timeout: 45000 }
  );

  // 2. Convert trimmed segment to exact 16kHz mono PCM WAV for Whisper
  await execFileAsync(
    ffmpegBin,
    [
      "-y",
      "-i",
      trimmedMp3Path,
      "-vn",
      "-ac",
      "1",
      "-ar",
      "16000",
      "-c:a",
      "pcm_s16le",
      whisperWavPath,
    ],
    { env, timeout: 30000 }
  );

  const actualDuration = await probeAudioDuration(trimmedMp3Path).catch(
    () => clipDuration
  );

  return {
    trimmedMp3Path,
    whisperWavPath,
    durationSec: actualDuration,
  };
}
