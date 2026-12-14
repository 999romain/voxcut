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
import { getDataRoot } from "../storage/projectStore";
import {
  alignLyricsToTimestamps,
  extractLrcExcerptPlainText,
  extractTrackQueryFromFilename,
  parseSyncedLrcToWords,
  searchLrclibLyrics,
} from "./lyricsMatcher";

const execFileAsync = promisify(execFile);

const WHISPER_CPP_VERSION = "1.5.5";

function getWhisperDir(): string {
  return path.join(getDataRoot(), "whisper.cpp");
}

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
  "musique de fin",
  "musique d'outro",
  "de fin de vidéo",
  "de fin de video",
  "fin de la vidéo",
  "générique de fin",
  "generique de fin",
  "je vous fais à la prochaine",
  "à la prochaine",
  "sous-titres",
  "sous-titrage",
  "merci d'avoir regardé",
  "abonnez-vous",
  "amara.org",
  "applaudissements",
  "subtitles by",
  "thank you for watching",
];

const SHORT_HALLUCINATION_WORDS = new Set([
  "musique",
  "générique",
  "generique",
  "outro",
  "instrumental",
  "music",
]);

function normalizeAlpha(str: string): string {
  return str
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
}

function cleanSpokenWord(raw: string): string {
  return raw
    .replace(/\[[^\]]*\]/g, "")
    .replace(/\([^)]*\)/g, "")
    .replace(/\*[^*]*\*/g, "")
    .replace(/[\u0400-\u06FF\u0590-\u05FF\u4E00-\u9FFF]+/g, "")
    .replace(/[♪♫★•*]+/g, "")
    .replace(/^[\s.,;:!?«»"“”()[\]{}—–-]+/, "")
    .replace(/[\s.,;:!?«»"“”()[\]{}—–-]+$/, "")
    .replace(/\s+/g, " ")
    .trim();
}

export function computeLyricsOverlap(
  words: SyncedWordItem[],
  referenceLyrics?: string
): number | null {
  if (!referenceLyrics?.trim() || words.length === 0) return null;

  const refSet = new Set(
    referenceLyrics
      .split(/\s+/)
      .map(normalizeAlpha)
      .filter((t) => t.length >= 3)
  );
  if (refSet.size < 3) return null;

  const spokenTokens = words
    .map((w) => normalizeAlpha(w.word))
    .filter((t) => t.length >= 3);
  if (spokenTokens.length === 0) return 0;

  let hits = 0;
  for (const tok of spokenTokens) {
    if (refSet.has(tok)) hits++;
  }
  return hits / spokenTokens.length;
}

/**
 * Detects Whisper music hallucinations ("Musique de fin de vidéo...",
 * "je vous fais à la prochaine", repetition loops, near-empty output, OR
 * near-zero lexical overlap when official reference lyrics are known!).
 */
function looksLikeWhisperHallucination(
  words: SyncedWordItem[],
  clipDurationSec: number,
  referenceLyrics?: string
): boolean {
  if (words.length === 0) return true;
  if (clipDurationSec >= 3.5 && words.length <= 2) return true;

  const joined = words
    .map((w) => w.word.toLowerCase())
    .join(" ");

  // Explicit YouTube/subtitle hallucination phrases ALWAYS fail regardless of word count
  if (HALLUCINATION_PHRASES.some((phrase) => joined.includes(phrase))) {
    return true;
  }

  // Short-clip single hallucination keywords
  if (
    words.length <= 5 &&
    words.some((w) => SHORT_HALLUCINATION_WORDS.has(w.word.toLowerCase()))
  ) {
    return true;
  }

  // Detect repetition loops like "de fin de vidéo de fin de vidéo..."
  if (words.length >= 6) {
    const unique = new Set(words.map((w) => w.word.toLowerCase()));
    if (unique.size / words.length < 0.42) {
      return true;
    }
  }

  // Cross-validate against known LRCLIB/reference lyrics: if Whisper didn't hear at least
  // 22% of the actual reference words, it hallucinated over the beat!
  const overlap = computeLyricsOverlap(words, referenceLyrics);
  if (overlap !== null && overlap < 0.22) {
    return true;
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
  // Use a short neutral style prompt (never feed full target lyrics, which can cause
  // Whisper to skip opening lines or anchor to the wrong verse of a full song)
  form.append("prompt", buildSafeWhisperPrompt(language));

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

async function seedPrebuiltWhisperBinary(whisperDir: string): Promise<boolean> {
  const prebuiltDir = process.env.VOXCUT_WHISPER_BUNDLE_DIR?.trim();
  if (!prebuiltDir) return false;
  try {
    const entries = await fs.readdir(prebuiltDir, { withFileTypes: true });
    const binName = process.platform === "win32" ? "main.exe" : "main";
    const hasBinary = entries.some((e) => e.isFile() && e.name === binName);
    if (!hasBinary) return false;

    await fs.mkdir(whisperDir, { recursive: true });
    for (const entry of entries) {
      if (!entry.isFile()) continue;
      const src = path.join(prebuiltDir, entry.name);
      const dst = path.join(whisperDir, entry.name);
      await fs.copyFile(src, dst);
      if (process.platform !== "win32" && entry.name === "main") {
        await fs.chmod(dst, 0o755);
      }
    }
    return true;
  } catch {
    return false;
  }
}

async function ensureLocalWhisperReady(model: WhisperModel): Promise<void> {
  if (!globalForWhisper.__voxcutWhisperReadyPromise) {
    globalForWhisper.__voxcutWhisperReadyPromise = (async () => {
      const whisperDir = getWhisperDir();
      await fs.mkdir(whisperDir, { recursive: true });
      console.log(
        `[VoxCut Audio] Préparation de whisper.cpp v${WHISPER_CPP_VERSION} (modèle "${model}")...`
      );
      const binPath = path.join(
        whisperDir,
        process.platform === "win32" ? "main.exe" : "main"
      );
      let hasBin: boolean;
      try {
        await fs.access(binPath);
        hasBin = true;
      } catch {
        hasBin = await seedPrebuiltWhisperBinary(whisperDir);
      }
      if (!hasBin) {
        await installWhisperCpp({
          to: whisperDir,
          version: WHISPER_CPP_VERSION,
          printOutput: false,
        });
      }
      await downloadWhisperModel({
        model,
        folder: whisperDir,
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
    const whisperDir = getWhisperDir();
    const mainBin = path.join(
      whisperDir,
      process.platform === "win32" ? "main.exe" : "main"
    );
    const modelPath = path.join(whisperDir, `ggml-${model}.bin`);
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
      cwd: whisperDir,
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
  } catch (err) {
    console.warn("[VoxCut Audio] Échec du fallback whisper.cpp sans timestamps :", err);
    return [];
  }
}

function buildSafeWhisperPrompt(language?: string): string {
  // IMPORTANT: In whisper.cpp, `--prompt` represents text ALREADY spoken BEFORE the clip.
  // - Passing the clip's own lyrics into `--prompt` makes Whisper skip the opening lines or loop on ad-libs.
  // - Omitting `--prompt` triggers YouTube "*Musique de fin de vidéo*" hallucination loops on loud beats.
  // - Ending `--prompt` with a period "." can prematurely terminate decoding.
  // A short neutral prompt with NO trailing punctuation produces fast (~2s), accurate word-level DTW timestamps!
  return language === "en"
    ? "Sung song lyrics without music tags"
    : "Paroles chantées en français sans balises";
}

async function transcribeViaLocalWhisperCpp(params: {
  audioPath: string;
  language?: string;
  referenceLyrics?: string;
  clipDurationSec: number;
  skipNoTimestampFallback?: boolean;
}): Promise<TranscribeResult> {
  const {
    audioPath,
    language,
    referenceLyrics,
    clipDurationSec,
    skipNoTimestampFallback = false,
  } = params;
  const model = getConfiguredWhisperModel();

  await ensureLocalWhisperReady(model);

  const effectivePrompt = buildSafeWhisperPrompt(language);

  const additionalArgs: [string, string][] = [
    ["--prompt", effectivePrompt],
    ["--suppress-regex", "[\\*\\[\\]\\(\\)♪♫]"],
  ];

  const whisperLang: Language | null =
    language && language !== "auto" ? (language as Language) : null;

  console.log(
    `[VoxCut Audio] Transcription locale whisper.cpp (${model}, lang=${whisperLang ?? "auto"})...`
  );

  const WHISPER_TIMEOUT_MS = 45000;
  let whisperTimer: ReturnType<typeof setTimeout> | undefined;
  const whisperCppOutput = await Promise.race([
    transcribe({
      inputPath: path.resolve(audioPath),
      whisperPath: getWhisperDir(),
      whisperCppVersion: WHISPER_CPP_VERSION,
      model,
      tokenLevelTimestamps: true,
      splitOnWord: true,
      language: whisperLang,
      additionalArgs,
      printOutput: false,
    }),
    new Promise<never>((_, reject) => {
      whisperTimer = setTimeout(
        () =>
          reject(
            new Error(
              "Délai dépassé (45s) lors de la transcription locale whisper.cpp."
            )
          ),
        WHISPER_TIMEOUT_MS
      );
    }),
  ]).finally(() => {
    if (whisperTimer) clearTimeout(whisperTimer);
  });

  const { captions } = toCaptions({ whisperCppOutput });

  // Use Whisper's acoustic DTW alignment (`cap.timestampMs = t_dtw * 10`) instead of
  // coarse segment-interpolated `offsets.from`. Subtract 90ms consonant-onset lead
  // because DTW locks to the vowel energy peak slightly after the word begins.
  const DTW_ONSET_LEAD_SEC = 0.09;
  const dtwStartsSec: number[] = captions.map((cap) => {
    if (
      typeof cap.timestampMs === "number" &&
      Number.isFinite(cap.timestampMs) &&
      cap.timestampMs >= 0 &&
      cap.timestampMs <= clipDurationSec * 1000 + 200
    ) {
      return Math.max(0, cap.timestampMs / 1000 - DTW_ONSET_LEAD_SEC);
    }
    return cap.startMs / 1000;
  });

  for (let i = 1; i < dtwStartsSec.length; i++) {
    if (dtwStartsSec[i] < dtwStartsSec[i - 1] + 0.03) {
      dtwStartsSec[i] = Math.min(
        clipDurationSec - 0.05,
        dtwStartsSec[i - 1] + 0.05
      );
    }
  }

  const rawWords = captions.map((cap, idx) => {
    const start = dtwStartsSec[idx];
    const cleanWord = cleanSpokenWord(cap.text);
    const nextStart =
      idx < dtwStartsSec.length - 1
        ? dtwStartsSec[idx + 1]
        : Math.min(clipDurationSec, Math.max(start + 0.35, cap.endMs / 1000));
    const maxNaturalDur = Math.max(
      0.24,
      Math.min(0.95, cleanWord.length * 0.085 + 0.22)
    );
    const gapToNext = nextStart - start;
    const end =
      gapToNext > maxNaturalDur + 0.3
        ? start + maxNaturalDur
        : Math.max(start + 0.08, Math.min(clipDurationSec, nextStart));

    return {
      word: cap.text,
      start,
      end,
    };
  });

  const detectedLang = whisperCppOutput.result?.language || language || "fr";
  let finalized = finalizeWordList(rawWords, clipDurationSec, referenceLyrics);

  // If DTW pass hallucinated (*Musique*, repetition loop, or wrong lyrics), try clean non-loop fallback
  // ONLY when we don't have exact LRCLIB synced timestamps waiting to rescue cleanly!
  if (
    !skipNoTimestampFallback &&
    looksLikeWhisperHallucination(finalized, clipDurationSec, referenceLyrics)
  ) {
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
    if (!looksLikeWhisperHallucination(rescued, clipDurationSec, referenceLyrics)) {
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
  originalDurationSec?: number;
  trimStartSec?: number;
  trimEndSec?: number;
  disableLrclibSyncRescue?: boolean;
}): Promise<TranscribeResult> {
  const {
    whisperWavPath,
    clipDurationSec,
    language,
    referenceLyrics,
    originalFilename,
    originalDurationSec,
    trimStartSec = 0,
    trimEndSec = trimStartSec + clipDurationSec,
    disableLrclibSyncRescue = false,
  } = params;

  // Step 1: Fast background LRCLIB lookup using the uploaded filename (e.g. "Cléopâtre - Tiakola")
  // CRITICAL: Only trust LRCLIB synced timestamps if the track duration matches the uploaded audio
  // within ±6s — otherwise it's a different YouTube edit/clip with shifted verses!
  let lrclibSyncedLrc: string | undefined;
  let lrclibExcerptText: string | undefined;
  let lrclibDurationMatched = false;

  const trackQuery = extractTrackQueryFromFilename(originalFilename);
  if (!disableLrclibSyncRescue && trackQuery && trackQuery.length >= 3) {
    try {
      const hits = await Promise.race([
        searchLrclibLyrics(trackQuery),
        new Promise<never[]>((resolve) => setTimeout(() => resolve([]), 2800)),
      ]);

      const queryTokens = trackQuery
        .split(/\s+/)
        .map(normalizeAlpha)
        .filter((t) => t.length >= 2);

      // Filter hits that actually match the track/artist query
      const matchingHits = hits.filter((h) => {
        if (queryTokens.length === 0) return true;
        const hay = normalizeAlpha(`${h.artistName ?? ""} ${h.trackName ?? ""}`);
        const matched = queryTokens.filter((qt) => hay.includes(qt)).length;
        return matched >= Math.max(1, Math.ceil(queryTokens.length * 0.5));
      });

      const candidates = matchingHits.length > 0 ? matchingHits : [];

      // Prefer a synced hit whose duration matches originalDurationSec closely (±6s)
      const syncedHits = candidates.filter((h) => Boolean(h.syncedLyrics?.trim()));
      const bestSynced =
        originalDurationSec && originalDurationSec > 10
          ? syncedHits
              .filter(
                (h) =>
                  typeof h.duration === "number" &&
                  Math.abs(h.duration - originalDurationSec) <= 6
              )
              .sort(
                (a, b) =>
                  Math.abs((a.duration ?? 0) - originalDurationSec) -
                  Math.abs((b.duration ?? 0) - originalDurationSec)
              )[0]
          : syncedHits[0];

      if (bestSynced?.syncedLyrics) {
        lrclibDurationMatched = true;
        lrclibSyncedLrc = bestSynced.syncedLyrics;
        lrclibExcerptText = extractLrcExcerptPlainText(
          bestSynced.syncedLyrics,
          trimStartSec,
          trimEndSec
        );
      } else if (syncedHits.length > 0 && originalDurationSec) {
        // Duration didn't match (e.g. YouTube clip/extended rip): NEVER slice timestamps from wrong version!
        console.log(
          `[VoxCut Audio] LRCLIB ignoré pour synchro (durée audio ${originalDurationSec.toFixed(0)}s vs LRCLIB ${syncedHits[0].duration}s — version différente).`
        );
      }
    } catch {
      // Ignore LRCLIB network errors cleanly
    }
  }

  const userRefLyrics = referenceLyrics?.trim() || undefined;
  const effectiveLyrics =
    userRefLyrics || (lrclibDurationMatched ? lrclibExcerptText : undefined);

  // If the user explicitly supplied reference lyrics, make sure any LRCLIB excerpt actually agrees with them!
  const allowLrclibRescue =
    !disableLrclibSyncRescue &&
    Boolean(lrclibSyncedLrc) &&
    lrclibDurationMatched &&
    (!userRefLyrics ||
      !lrclibExcerptText ||
      (computeLyricsOverlap(
        lrclibExcerptText.split(/\s+/).map((w, i) => ({
          id: `chk_${i}`,
          word: w,
          start: i,
          end: i + 1,
          selected: true,
        })),
        userRefLyrics
      ) ?? 0) >= 0.25);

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
      clipDurationSec,
      skipNoTimestampFallback: allowLrclibRescue,
    });
  }

  // Step 3: If Whisper hallucinated on heavy autotune/instrumentals (or missed the verified lyrics),
  // rescue cleanly with exact duration-matched LRCLIB synced lyrics for [trimStartSec, trimEndSec]!
  if (
    allowLrclibRescue &&
    lrclibSyncedLrc &&
    looksLikeWhisperHallucination(result.words, clipDurationSec, effectiveLyrics)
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
    detectedLyrics: lrclibDurationMatched ? lrclibExcerptText : undefined,
  };
}
