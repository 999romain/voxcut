import { execFile } from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { probeAudioDuration, trimAudioSegment } from "../src/lib/audio/ffmpeg";
import { transcribeAudioWords } from "../src/lib/audio/transcribeService";

const execFileAsync = promisify(execFile);

async function main() {
  const tmpDir = path.join(process.cwd(), "data", "test-audio");
  await fs.mkdir(tmpDir, { recursive: true });

  const samplePath = path.join(tmpDir, "sample.wav");
  const trimmedMp3 = path.join(tmpDir, "trimmed.mp3");
  const whisperWav = path.join(tmpDir, "whisper-16k.wav");

  console.log("[Audio Test] Génération d'un extrait vocal français de test...");
  await execFileAsync("say", [
    "-v",
    "Thomas",
    "--file-format=WAVE",
    "--data-format=LEI16@22050",
    "-o",
    samplePath,
    "L'intelligence artificielle transforme le monde de demain.",
  ]).catch(async () => {
    await execFileAsync("say", [
      "--file-format=WAVE",
      "--data-format=LEI16@22050",
      "-o",
      samplePath,
      "L'intelligence artificielle transforme le monde de demain.",
    ]);
  });

  const origDur = await probeAudioDuration(samplePath);
  console.log(`[Audio Test] Durée source détectée par FFprobe : ${origDur}s`);

  const trimmed = await trimAudioSegment({
    inputPath: samplePath,
    trimmedMp3Path: trimmedMp3,
    whisperWavPath: whisperWav,
    startSec: 0,
    endSec: origDur,
  });
  console.log(
    `[Audio Test] Découpe FFmpeg réussie : ${trimmed.durationSec}s (MP3 + WAV 16kHz)`
  );

  const startedAt = Date.now();
  const result = await transcribeAudioWords({
    whisperWavPath: trimmed.whisperWavPath,
    clipDurationSec: trimmed.durationSec,
    language: "fr",
  });
  const elapsed = ((Date.now() - startedAt) / 1000).toFixed(2);

  console.log(
    `\n[Audio Test] Transcription (${result.provider}) réussie en ${elapsed}s : ${result.words.length} mots`
  );
  for (const w of result.words) {
    console.log(
      `  ${w.start.toFixed(2)}s -> ${w.end.toFixed(2)}s : "${w.word}"`
    );
  }
}

main().catch((err) => {
  console.error("[Audio Test] Erreur :", err);
  process.exit(1);
});
