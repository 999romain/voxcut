import { execFile } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import {
  downloadWhisperModel,
  installWhisperCpp,
  toCaptions,
  transcribe,
  type Language,
  type WhisperModel,
} from "@remotion/install-whisper-cpp";
import type { SyncedWordItem } from "@/types/project";
import {
  alignLyricsToTimestamps,
  extractLrcExcerptPlainText,
  extractTrackQueryFromFilename,
  parseSyncedLrcToWords,
  searchLrclibLyrics,
} from "./lyricsMatcher";

const execFileAsync = promisify(execFile);

const WHISPER_CPP_VERSION = "1.5.5";
const WHISPER_DIR = path.join(process.cwd(), "data", "whisper.cpp");

const globalForWhisper = globalThis as typeof globalThis & {
  __voxcutWhisperReadyPromise?: Promise<void>;
};

export interface TranscribeResult {
  words: SyncedWordItem[];
  provider: "groq" | "openai" | "whisper-cpp" | "lrclib-sync";
  language: string;
  detectedLyrics?: string;
}

const HALLUCINATION_PHRASES = [
  "musique",
  "générique",
  "generique",
  "sous-titres",
  "sous-titrage",
  "merci d'avoir regardé",
  "abonnez-vous",
  "amara.org",
  "outro",
  "instrumental",
  "applaudissements",
  "music",
  "subtitles",
  "thank you for watching",
];

function cleanSpokenWord(raw: string): string {
  return raw
    .replace(/\[[^\]]*\]/g, "")
    .replace(/\([^)]*\)/g, "")
    .replace(/\*[^*]*\*/g, "")
    .replace(/[♪♫★•*]+/g, "")
    .replace(/^[\s.,;:!?«»"“”()[\]{}—–-]+/, "")
    .replace(/[\s.,;:!?«»"“”()[\]{}—–-]+$/, "")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Detects classic Whisper music hallucinations ("*Musique d'outro*",
 * "de fin de vidéo de fin de vidéo", "Sous-titres...", or near-empty output).
 */
function looksLikeWhisperHallucination(
  words: SyncedWordItem[],
  clipDurationSec: number
): boolean {
  if (words.length === 0) return true;
  if (clipDurationSec >= 3.5 && words.length <= 2) return true;

  const joined = words
    .map((w) => w.word.toLowerCase())
    .join(" ");

  if (
    HALLUCINATION_PHRASES.some((phrase) => joined.includes(phrase)) &&
    words.length <= 14
  ) {
    return true;
  }

  // Detect repetition loops like "de fin de vidéo de fin de vidéo..."
  if (words.length >= 6) {
    const unique = new Set(words.map((w) => w.word.toLowerCase()));
    if (unique.size / words.length < 0.35) {
      return true;
    }
  }

  return false;
}

function finalizeWordList(
  rawItems: Array<{ word: string; start: number; end: number }>,
  clipDurationSec: number,
  referenceLyrics?: string
): SyncedWordItem[] {
  const cleaned: SyncedWordItem[] = [];

  for (const item of rawItems) {
    const word = cleanSpokenWord(item.word);
    if (!word || !/[a-zA-ZÀ-ÿ0-9]/.test(word)) continue;

    const start = Math.max(0, Math.min(clipDurationSec - 0.05, item.start));
    const end = Math.max(
      start + 0.08,
      Math.min(clipDurationSec, item.end || start + 0.25)
    );

    cleaned.push({
      id: `sw_${cleaned.length}_${crypto.randomBytes(3).toString("hex")}`,
      word,
      start: Math.round(start * 1000) / 1000,
      end: Math.round(end * 1000) / 1000,
      selected: true,
      rawTranscript: word,
    });
  }

  cleaned.sort((a, b) => a.start - b.start);
  for (let i = 0; i < cleaned.length; i++) {
    if (i > 0 && cleaned[i].start < cleaned[i - 1].start + 0.04) {
      cleaned[i].start =
        Math.round((cleaned[i - 1].start + 0.04) * 1000) / 1000;
    }
    const maxNaturalDur = Math.max(
      0.55,
      Math.min(1.15, cleaned[i].word.length * 0.11 + 0.25)
    );
    const nextStart = cleaned[i + 1]?.start ?? clipDurationSec;
    if (
      cleaned[i].end - cleaned[i].start > maxNaturalDur &&
      nextStart - cleaned[i].start > maxNaturalDur + 0.35
    ) {
      cleaned[i].end =
        Math.round((cleaned[i].start + maxNaturalDur) * 1000) / 1000;
    }
    if (i < cleaned.length - 1 && cleaned[i].end > cleaned[i + 1].start) {
      cleaned[i].end = Math.max(
        cleaned[i].start + 0.06,
        Math.round(cleaned[i + 1].start * 1000) / 1000
      );
    }
    if (cleaned[i].end <= cleaned[i].start) {
      cleaned[i].end =
        Math.round((cleaned[i].start + 0.12) * 1000) / 1000;
    }
  }

  if (referenceLyrics?.trim()) {
    return alignLyricsToTimestamps(cleaned, referenceLyrics);
  }
  return cleaned;
}

async function transcribeViaCloudApi(params: {
  provider: "groq" | "openai";
  apiKey: string;
  audioPath: string;
  language?: string;
  referenceLyrics?: string;
  clipDurationSec: number;
}): Promise<TranscribeResult> {
  const { provider, apiKey, audioPath, language, referenceLyrics, clipDurationSec } =
    params;

  const fileBuf = await fs.readFile(audioPath);
  const form = new FormData();
  form.append(
    "file",
    new Blob([new Uint8Array(fileBuf)], { type: "audio/wav" }),
    "clip.wav"
  );
  form.append(
    "model",
    provider === "groq" ? "whisper-large-v3-turbo" : "whisper-1"
  );
  form.append("response_format", "verbose_json");
  form.append("timestamp_granularities[]", "word");
  if (language && language !== "auto") {
    form.append("language", language);
  }
  if (referenceLyrics?.trim()) {
    form.append("prompt", referenceLyrics.trim().slice(0, 450));
  }

  const endpoint =
    provider === "groq"
      ? "https://api.groq.com/openai/v1/audio/transcriptions"
      : "https://api.openai.com/v1/audio/transcriptions";

  const res = await fetch(endpoint, {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}` },
    body: form,
    signal: AbortSignal.timeout(45000),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    throw new Error(
      `Erreur API ${provider.toUpperCase()} (${res.status}): ${errText.slice(0, 180)}`
    );
  }

  const data = (await res.json()) as {
    language?: string;
    words?: Array<{ word: string; start: number; end: number }>;
    segments?: Array<{ text: string; start: number; end: number }>;
  };

  let rawWords = data.words ?? [];
  if (rawWords.length === 0 && data.segments?.length) {
    rawWords = [];
    for (const seg of data.segments) {
      const tokens = seg.text.trim().split(/\s+/).filter(Boolean);
      const segDur = Math.max(0.1, seg.end - seg.start);
      tokens.forEach((tok, idx) => {
        const s = seg.start + (idx / tokens.length) * segDur;
        const e = seg.start + ((idx + 1) / tokens.length) * segDur;
        rawWords.push({ word: tok, start: s, end: e });
      });
    }
  }

  return {
    words: finalizeWordList(rawWords, clipDurationSec, referenceLyrics),
    provider,
    language: data.language || language || "fr",
  };
}

function getConfiguredWhisperModel(): WhisperModel {
  const envModel = (process.env.VOXCUT_WHISPER_MODEL || "small").trim();
  const allowed: WhisperModel[] = [
    "tiny",
    "base",
    "small",
    "medium",
    "large-v3",
    "large-v3-turbo",
  ];
  return allowed.includes(envModel as WhisperModel)
    ? (envModel as WhisperModel)
    : "small";
}

async function ensureLocalWhisperReady(model: WhisperModel): Promise<void> {
  if (!globalForWhisper.__voxcutWhisperReadyPromise) {
    globalForWhisper.__voxcutWhisperReadyPromise = (async () => {
      console.log(
        `[VoxCut Audio] Préparation de whisper.cpp v${WHISPER_CPP_VERSION} (modèle "${model}")...`
      );
      await installWhisperCpp({
        to: WHISPER_DIR,
        version: WHISPER_CPP_VERSION,
        printOutput: false,
      });
      await downloadWhisperModel({
        model,
        folder: WHISPER_DIR,
        printOutput: false,
      });
      console.log(`[VoxCut Audio] whisper.cpp + modèle "${model}" prêts.`);
    })().catch((err) => {
      globalForWhisper.__voxcutWhisperReadyPromise = undefined;
      throw err;
    });
  }
  await globalForWhisper.__voxcutWhisperReadyPromise;
}

/**
 * Fallback pass without `-ml 1` / timestamps when whisper.cpp DTW loops on heavy beats.
 */
async function fallbackPlainWhisperText(
  audioPath: string,
  model: WhisperModel,
  language: string,
  promptText: string,
  clipDurationSec: number
): Promise<SyncedWordItem[]> {
  try {
    const mainBin = path.join(WHISPER_DIR, "main");
    const modelPath = path.join(WHISPER_DIR, `ggml-${model}.bin`);
    const args = [
      "-m",
      modelPath,
      "-f",
      path.resolve(audioPath),
      "-nt",
      "-nf",
      "--suppress-regex",
      "[\\*\\[\\]\\(\\)♪♫]",
      "--prompt",
      promptText.slice(0, 380),
    ];
    if (language && language !== "auto") {
      args.push("-l", language);
    }

    const { stdout } = await execFileAsync(mainBin, args, {
      cwd: WHISPER_DIR,
      timeout: 15000,
    });

    const tokens = stdout
      .replace(/\r?\n/g, " ")
      .split(/\s+/)
      .map(cleanSpokenWord)
      .filter((t) => /[a-zA-ZÀ-ÿ0-9]/.test(t));

    if (tokens.length < 3) return [];

    const totalChars = tokens.reduce((s, t) => s + Math.max(2, t.length), 0);
    let cursor = 0.08;
    const usableDur = Math.max(0.5, clipDurationSec - 0.16);

    const distributed = tokens.map((tok) => {
      const dur = (Math.max(2, tok.length) / totalChars) * usableDur;
      const start = cursor;
      cursor += dur;
      return { word: tok, start, end: cursor };
    });

    return finalizeWordList(distributed, clipDurationSec);
  } catch {
    return [];
  }
}

async function transcribeViaLocalWhisperCpp(params: {
  audioPath: string;
  language?: string;
  referenceLyrics?: string;
  promptHint?: string;
  clipDurationSec: number;
}): Promise<TranscribeResult> {
  const { audioPath, language, referenceLyrics, promptHint, clipDurationSec } =
    params;
  const model = getConfiguredWhisperModel();

  await ensureLocalWhisperReady(model);

  const effectivePrompt =
    referenceLyrics?.trim() ||
    promptHint?.trim() ||
    (language === "en"
      ? "Sung song lyrics without music tags:"
      : "Paroles chantées en français sans balises :");

  const additionalArgs: [string, string][] = [
    ["--prompt", effectivePrompt.slice(0, 380)],
    ["--suppress-regex", "[\\*\\[\\]\\(\\)♪♫]"],
  ];

  const whisperLang: Language | null =
    language && language !== "auto" ? (language as Language) : null;

  console.log(
    `[VoxCut Audio] Transcription locale whisper.cpp (${model}, lang=${whisperLang ?? "auto"})...`
  );

  const whisperCppOutput = await transcribe({
    inputPath: path.resolve(audioPath),
    whisperPath: WHISPER_DIR,
    whisperCppVersion: WHISPER_CPP_VERSION,
    model,
    tokenLevelTimestamps: true,
    splitOnWord: true,
    language: whisperLang,
    additionalArgs,
    printOutput: false,
  });

  const { captions } = toCaptions({ whisperCppOutput });
  const rawWords = captions.map((cap) => ({
    word: cap.text,
    start: cap.startMs / 1000,
    end: cap.endMs / 1000,
  }));

  const detectedLang = whisperCppOutput.result?.language || language || "fr";
  let finalized = finalizeWordList(rawWords, clipDurationSec, referenceLyrics);

  // If DTW pass hallucinated (*Musique*, repetition loop...), try clean non-loop fallback
  if (looksLikeWhisperHallucination(finalized, clipDurationSec)) {
    console.warn(
      "[VoxCut Audio] Hallucination musicale détectée sur Whisper DTW — tentative de secours sans boucle..."
    );
    const rescued = await fallbackPlainWhisperText(
      audioPath,
      model,
      detectedLang,
      effectivePrompt,
      clipDurationSec
    );
    if (!looksLikeWhisperHallucination(rescued, clipDurationSec)) {
      finalized = referenceLyrics?.trim()
        ? alignLyricsToTimestamps(rescued, referenceLyrics)
        : rescued;
    }
  }

  return {
    words: finalized,
    provider: "whisper-cpp",
    language: detectedLang,
  };
}

/**
 * Hybrid Word-Level Transcription Engine:
 *  1. Auto-checks LRCLIB by cleaned track filename (fast ~150ms) to get official
 *     synced/plain lyrics for seeding Whisper's prompt & rescuing heavy-autotune tracks.
 *  2. Runs Groq / OpenAI / local Apple Silicon Metal whisper.cpp.
 *  3. If Whisper hallucinates on loud beats/autotune ("*Musique d'outro*"),
 *     automatically falls back to exact LRCLIB synced timestamps sliced to [trimStartSec, trimEndSec]!
 */
export async function transcribeAudioWords(params: {
  whisperWavPath: string;
  clipDurationSec: number;
  language?: string;
  referenceLyrics?: string;
  originalFilename?: string;
  trimStartSec?: number;
  trimEndSec?: number;
}): Promise<TranscribeResult> {
  const {
    whisperWavPath,
    clipDurationSec,
    language,
    referenceLyrics,
    originalFilename,
    trimStartSec = 0,
    trimEndSec = trimStartSec + clipDurationSec,
  } = params;

  // Step 1: Fast background LRCLIB lookup using the uploaded filename (e.g. "Cléopâtre - Tiakola")
  let lrclibSyncedLrc: string | undefined;
  let lrclibExcerptText: string | undefined;

  const trackQuery = extractTrackQueryFromFilename(originalFilename);
  if (trackQuery && trackQuery.length >= 3) {
    try {
      const hits = await Promise.race([
        searchLrclibLyrics(trackQuery),
        new Promise<never[]>((resolve) => setTimeout(() => resolve([]), 2800)),
      ]);
      const withSynced = hits.find((h) => Boolean(h.syncedLyrics?.trim()));
      const best = withSynced ?? hits[0];
      if (best?.syncedLyrics) {
        lrclibSyncedLrc = best.syncedLyrics;
        lrclibExcerptText = extractLrcExcerptPlainText(
          best.syncedLyrics,
          trimStartSec,
          trimEndSec
        );
      } else if (best?.plainLyrics && !referenceLyrics?.trim()) {
        lrclibExcerptText = best.plainLyrics.slice(0, 400);
      }
    } catch {
      // Ignore LRCLIB network errors cleanly
    }
  }

  const effectiveLyrics = referenceLyrics?.trim() || lrclibExcerptText || undefined;

  // Step 2: Try Cloud Whisper (Groq / OpenAI) if configured, otherwise Local Whisper.cpp Metal
  let result: TranscribeResult | null = null;

  const groqKey = process.env.GROQ_API_KEY?.trim();
  if (groqKey) {
    try {
      result = await transcribeViaCloudApi({
        provider: "groq",
        apiKey: groqKey,
        audioPath: whisperWavPath,
        language,
        referenceLyrics: effectiveLyrics,
        clipDurationSec,
      });
    } catch (err) {
      console.warn("[VoxCut Audio] Fallback depuis Groq API :", err);
    }
  }

  const openaiKey = process.env.OPENAI_API_KEY?.trim();
  if (!result && openaiKey) {
    try {
      result = await transcribeViaCloudApi({
        provider: "openai",
        apiKey: openaiKey,
        audioPath: whisperWavPath,
        language,
        referenceLyrics: effectiveLyrics,
        clipDurationSec,
      });
    } catch (err) {
      console.warn("[VoxCut Audio] Fallback depuis OpenAI API :", err);
    }
  }

  if (!result) {
    result = await transcribeViaLocalWhisperCpp({
      audioPath: whisperWavPath,
      language,
      referenceLyrics: effectiveLyrics,
      promptHint: lrclibExcerptText,
      clipDurationSec,
    });
  }

  // Step 3: If Whisper hallucinated on heavy autotune/instrumentals, rescue with exact LRCLIB synced lyrics!
  if (
    lrclibSyncedLrc &&
    looksLikeWhisperHallucination(result.words, clipDurationSec)
  ) {
    const lrcWords = parseSyncedLrcToWords(
      lrclibSyncedLrc,
      trimStartSec,
      trimEndSec
    );
    if (lrcWords.length >= 2) {
      console.log(
        `[VoxCut Audio] Secours automatique LRCLIB Sync activé (${lrcWords.length} mots exacts pour ${trimStartSec.toFixed(1)}s->${trimEndSec.toFixed(1)}s).`
      );
      return {
        words: lrcWords,
        provider: "lrclib-sync",
        language: language || "fr",
        detectedLyrics: lrclibExcerptText,
      };
    }
  }

  return {
    ...result,
    detectedLyrics: lrclibExcerptText,
  };
}
