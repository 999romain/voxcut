import type { SyncedWordItem } from "@/types/project";

export interface LrclibResult {
  id: number;
  trackName: string;
  artistName: string;
  albumName?: string;
  duration?: number;
  plainLyrics?: string;
  syncedLyrics?: string;
}

const FILLER_WORDS = new Set([
  // French rapid liaison / function words
  "le", "la", "les", "un", "une", "des", "de", "du", "d", "l",
  "au", "aux", "a", "à", "en", "et", "ou", "ni", "y", "ne", "n",
  "se", "s", "ce", "c", "je", "j", "tu", "t", "il", "on", "me", "m",
  "te", "que", "qu", "qui", "dans", "sur", "par", "pour", "pas", "est",
  "cest", "jai", "quil", "mais", "avec", "sans", "tout", "tous",
  // English rapid function words
  "the", "a", "an", "of", "to", "in", "on", "at", "by", "for",
  "and", "or", "is", "it", "be", "as", "my", "me", "i", "oh", "uh", "yeah",
  "that", "this", "with", "from", "are", "was", "were", "you", "your",
]);

function normalizeToken(str: string): string {
  return str
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
}

export function isRapidFillerWord(word: string): boolean {
  const norm = normalizeToken(word);
  if (!norm) return true;
  return FILLER_WORDS.has(norm);
}

/**
 * Extracts a clean "Title Artist" search query from a downloaded audio filename,
 * e.g. "SpotiDownloader.com - Cléopâtre - Tiakola.mp3" -> "Cléopâtre Tiakola".
 */
export function extractTrackQueryFromFilename(filename?: string): string {
  if (!filename) return "";
  return filename
    .replace(/\.[^.]+$/, "")
    .replace(
      /\b(spotidownloader\.com|spotifydown\.com|y2mate\.com|ytmp3|savemp3|soundcloud|mp3juices|www\.[a-z0-9.-]+)\b/gi,
      " "
    )
    .replace(/\((official|clip|audio|video|lyrics?|paroles?|visualizer|hd|hq)[^)]*\)/gi, " ")
    .replace(/\[(official|clip|audio|video|lyrics?|paroles?|visualizer|hd|hq)[^\]]*\]/gi, " ")
    .replace(/[_|–—-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Splits a music filename like "RnBoi - J'assume (Clip Officiel).mp3" or
 * "SpotiDownloader.com - Cléopâtre - Tiakola.mp3" into clean { artist, trackTitle }.
 */
export function parseArtistAndTitleFromFilename(filename?: string): {
  artist: string;
  trackTitle: string;
} {
  if (!filename) return { artist: "", trackTitle: "" };
  const cleaned = filename
    .replace(/\.[^.]+$/, "")
    .replace(
      /^(spotidownloader\.com|spotifydown\.com|y2mate\.com|ytmp3|savemp3|soundcloud|mp3juices)\s*[-–—|:]\s*/i,
      ""
    )
    .replace(/\((official|clip|audio|video|lyrics?|paroles?|visualizer|hd|hq|feat\.?[^)]*|ft\.?[^)]*)[^)]*\)/gi, "")
    .replace(/\[(official|clip|audio|video|lyrics?|paroles?|visualizer|hd|hq)[^\]]*\]/gi, "")
    .replace(/\s+/g, " ")
    .trim();

  const parts = cleaned
    .split(/\s+[-–—|]\s+/)
    .map((p) => p.trim())
    .filter(Boolean);

  if (parts.length >= 2) {
    return {
      artist: parts[0].slice(0, 80),
      trackTitle: parts.slice(1).join(" — ").slice(0, 120),
    };
  }
  return {
    artist: "",
    trackTitle: cleaned.slice(0, 120),
  };
}

interface ParsedLrcLine {
  startSec: number;
  text: string;
}

function parseLrcLines(syncedLrc: string): ParsedLrcLine[] {
  const lines: ParsedLrcLine[] = [];
  const regex = /\[(\d{1,2}):(\d{2})(?:[.:](\d{1,3}))?\]\s*(.*)/;

  for (const rawLine of syncedLrc.split(/\r?\n/)) {
    const match = regex.exec(rawLine.trim());
    if (!match) continue;
    const mins = parseInt(match[1], 10);
    const secs = parseInt(match[2], 10);
    const fracRaw = match[3] || "0";
    const frac =
      fracRaw.length === 3
        ? parseInt(fracRaw, 10) / 1000
        : fracRaw.length === 2
          ? parseInt(fracRaw, 10) / 100
          : parseInt(fracRaw, 10) / 10;

    const startSec = mins * 60 + secs + frac;
    const text = match[4]
      .replace(/\([^)]*\)/g, " ") // remove background ad-libs in parentheses
      .replace(/\s+/g, " ")
      .trim();

    if (text && /[a-zA-ZÀ-ÿ0-9]/.test(text)) {
      lines.push({ startSec, text });
    }
  }

  lines.sort((a, b) => a.startSec - b.startSec);
  return lines;
}

/**
 * Extracts only the plain lyrics falling within [trimStartSec, trimEndSec]
 * from an LRCLIB synced LRC string (great for seeding Whisper's --prompt!).
 */
export function extractLrcExcerptPlainText(
  syncedLrc: string,
  trimStartSec: number,
  trimEndSec: number
): string {
  const lines = parseLrcLines(syncedLrc);
  const windowLines = lines.filter(
    (l) => l.startSec >= trimStartSec - 2.0 && l.startSec <= trimEndSec + 0.5
  );
  return windowLines.map((l) => l.text).join("\n");
}

/**
 * Slices LRCLIB synced lyrics strictly to [trimStartSec, trimEndSec], shifts
 * timestamps relative to 0.0s, preserves real instrumental silences between lines,
 * and distributes word-level timestamps proportionally within each sung line.
 */
export function parseSyncedLrcToWords(
  syncedLrc: string,
  trimStartSec: number,
  trimEndSec: number
): SyncedWordItem[] {
  const lines = parseLrcLines(syncedLrc);
  if (lines.length === 0) return [];

  const clipDur = Math.max(0.5, trimEndSec - trimStartSec);
  // Crowd-sourced LRCLIB timestamps have ~120ms human reaction delay; compensate upfront
  const LRC_REACTION_LEAD_SEC = 0.12;
  const out: SyncedWordItem[] = [];

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const lineStartAbs = Math.max(0, line.startSec - LRC_REACTION_LEAD_SEC);
    const nextLineStartAbs = lines[i + 1]
      ? Math.max(lineStartAbs + 0.3, lines[i + 1].startSec - LRC_REACTION_LEAD_SEC)
      : trimEndSec;

    const availableWindow = Math.max(0.35, nextLineStartAbs - lineStartAbs);
    // Realistic singing/rap cadence (~0.052s/char + 0.18s) so words inside the line
    // don't drift late and natural breaths before the next line are preserved!
    const naturalSingingSpan = Math.max(
      0.65,
      Math.min(availableWindow * 0.88, line.text.length * 0.052 + 0.18)
    );
    // Keep at least a 0.36s breath separation before next line whenever availableWindow allows,
    // preventing the Mini IA from gluing the last word of line N to the first word of line N+1
    const lineEndAbs =
      availableWindow > naturalSingingSpan + 0.36
        ? lineStartAbs + naturalSingingSpan
        : Math.min(nextLineStartAbs - Math.min(0.12, availableWindow * 0.1), lineStartAbs + naturalSingingSpan);

    if (
      lineEndAbs <= trimStartSec + 0.1 ||
      lineStartAbs >= trimEndSec - 0.08 ||
      // Skip tiny clipped tails (< 0.4s) from a verse that ended right as the trim began
      (lineStartAbs < trimStartSec - 0.3 && lineEndAbs - trimStartSec < 0.4)
    ) {
      continue;
    }

    const words = line.text
      .split(/\s+/)
      .map((tok) =>
        tok
          .replace(/^[\s.,;:!?«»"“”()[\]{}—–-]+/, "")
          .replace(/[\s.,;:!?«»"“”()[\]{}—–-]+$/, "")
      )
      .filter((tok) => /[a-zA-ZÀ-ÿ0-9]/.test(tok));

    if (words.length === 0) continue;

    // If line started slightly before trimStartSec, skip proportional leading words
    const fullLineDur = Math.max(0.2, lineEndAbs - lineStartAbs);
    const clippedLeadRatio =
      lineStartAbs < trimStartSec
        ? Math.min(0.85, (trimStartSec - lineStartAbs) / fullLineDur)
        : 0;

    const totalChars = words.reduce((s, w) => s + Math.max(2, w.length), 0);
    let charCursor = 0;

    for (let wi = 0; wi < words.length; wi++) {
      const wChars = Math.max(2, words[wi].length);
      const fracStart = charCursor / totalChars;
      const fracEnd = (charCursor + wChars) / totalChars;
      charCursor += wChars;

      if (fracEnd <= clippedLeadRatio) continue;

      const adjStart =
        lineStartAbs + fracStart * fullLineDur - trimStartSec;
      const adjEnd = lineStartAbs + fracEnd * fullLineDur - trimStartSec;

      const s = Math.round(Math.max(0, Math.min(clipDur - 0.06, adjStart)) * 1000) / 1000;
      const e =
        Math.round(Math.max(s + 0.08, Math.min(clipDur, adjEnd)) * 1000) / 1000;

      out.push({
        id: `lrc_${out.length}_${i}_${wi}`,
        word: words[wi],
        start: s,
        end: e,
        selected: true,
        rawTranscript: words[wi],
      });
    }
  }

  return out;
}

/**
 * Extracts the strongest editorial keyword from a multi-word lyric phrase
 * (used as a smart fallback if the exact poetic phrase doesn't appear verbatim
 * in press articles).
 */
export function extractAnchorKeyword(phrase: string): string {
  const tokens = phrase
    .trim()
    .split(/\s+/)
    .map((t) =>
      t
        .replace(/^[\s.,;:!?«»"“”()[\]{}—–-]+/, "")
        .replace(/[\s.,;:!?«»"“”()[\]{}—–-]+$/, "")
    )
    .filter(Boolean);

  if (tokens.length <= 1) return phrase.trim();

  // Strip French leading elisions (l', d', qu', n', s', c', j') for scoring
  const scored = tokens.map((tok, idx) => {
    const bare = tok.replace(/^(l|d|qu|n|s|c|j)['’]/i, "").trim() || tok;
    const norm = normalizeToken(bare);
    const isFiller = FILLER_WORDS.has(norm) || norm.length <= 2;
    // Favor content words, longer words, and slightly favor words near the end of the phrase (nouns/verbs)
    const score = (isFiller ? 0 : 100) + bare.length * 4 + idx * 1.5;
    return { word: bare, score };
  });

  scored.sort((a, b) => b.score - a.score);
  return scored[0]?.word || phrase.trim();
}

/**
 * Queries LRCLIB (free, frictionless lyrics database, no API key required)
 * to fetch clean reference lyrics for optional spelling correction.
 */
export async function searchLrclibLyrics(query: string): Promise<LrclibResult[]> {
  const trimmed = query.trim();
  if (!trimmed) return [];

  const params = new URLSearchParams({ q: trimmed });
  const res = await fetch(`https://lrclib.net/api/search?${params.toString()}`, {
    headers: {
      "User-Agent": "VoxCutStudio/1.0 (https://localhost)",
      Accept: "application/json",
    },
    signal: AbortSignal.timeout(6000),
  });

  if (!res.ok) return [];
  const data = (await res.json()) as LrclibResult[];
  return (Array.isArray(data) ? data : [])
    .filter((item) => Boolean(item.plainLyrics?.trim()))
    .slice(0, 6);
}

function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;

  const prev = new Array<number>(b.length + 1);
  const curr = new Array<number>(b.length + 1);
  for (let j = 0; j <= b.length; j++) prev[j] = j;

  for (let i = 1; i <= a.length; i++) {
    curr[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
    }
    for (let j = 0; j <= b.length; j++) prev[j] = curr[j];
  }
  return prev[b.length];
}

function stripElisionPrefix(word: string): string {
  return word.replace(/^(?:qu|l|d|c|j|n|s|t|m)['’]/i, "");
}

function phoneticFoldFrench(norm: string): string {
  return norm
    .replace(/eau/g, "o")
    .replace(/au/g, "o")
    .replace(/ph/g, "f")
    .replace(/qu/g, "k")
    .replace(/ch/g, "x")
    .replace(/[ae]i/g, "e")
    .replace(/ou/g, "u")
    .replace(/[ae][nm](?![aeiouy])/g, "a")
    .replace(/c(?=[eiy])/g, "s")
    .replace(/z/g, "s")
    .replace(/([a-z])\1+/g, "$1")
    .replace(/(?<=.{3})[stxe]$/g, "");
}

function normalizedLevenshteinSim(a: string, b: string): number {
  if (!a || !b) return 0;
  if (a === b) return 1;
  const maxLen = Math.max(a.length, b.length);
  return Math.max(0, 1 - levenshtein(a, b) / maxLen);
}

function wordSimilarity(a: string, b: string): number {
  const na = normalizeToken(a);
  const nb = normalizeToken(b);
  if (!na || !nb) return 0;
  if (na === nb) return 1;

  let best = normalizedLevenshteinSim(na, nb);

  // Compare elision-stripped stems (e.g. "d'pression" <-> "pression", "l'essence" <-> "essence", "d'la" <-> "la")
  const ba = normalizeToken(stripElisionPrefix(a));
  const bb = normalizeToken(stripElisionPrefix(b));
  if (ba && bb && (ba !== na || bb !== nb)) {
    const stemSim = normalizedLevenshteinSim(ba, bb);
    if (stemSim >= 0.85) {
      best = Math.max(best, Math.min(0.96, stemSim * 0.96));
    }
  }

  // Handle dropped prefix syllables in fast rap (e.g. "Regarde" <-> "garde", "d'arabes" <-> "arabe")
  if (Math.min(na.length, nb.length) >= 4) {
    if (na.endsWith(nb) || nb.endsWith(na)) {
      const ratio = Math.min(na.length, nb.length) / Math.max(na.length, nb.length);
      if (ratio >= 0.65) {
        best = Math.max(best, 0.82);
      }
    }
  }

  // Phonetic French folding (e.g. "aisance" <-> "essence", "qu'on" <-> "con")
  if (na.length >= 3 && nb.length >= 3) {
    const pa = phoneticFoldFrench(ba || na);
    const pb = phoneticFoldFrench(bb || nb);
    if (pa && pb) {
      const phonSim = normalizedLevenshteinSim(pa, pb);
      if (phonSim >= 0.72) {
        best = Math.max(best, phonSim * 0.92);
      }
    }
  }

  return best;
}

interface RefTokenWithLine {
  text: string;
  lineIndex: number;
  endsClause: boolean;
}

function tokenizeLyricsWithLines(rawLyrics: string): RefTokenWithLine[] {
  const cleaned = rawLyrics
    .replace(/\[\d{1,2}:\d{2}(?:[.:]\d{1,3})?\]/g, "")
    .replace(/\[[^\]]+\]/g, "");

  const lines = cleaned.split(/\r?\n/);
  const result: RefTokenWithLine[] = [];
  let lineIdx = 0;

  for (const rawLine of lines) {
    const trimmedLine = rawLine.trim();
    if (!trimmedLine) continue;

    // Strip parenthetical backing ad-libs like " (rah)", " (c'est sale)", " (sale, sale, sale)"
    // keeping any trailing punctuation glued to the preceding word (e.g. "d'arabe (c'est sale), c'est" -> "d'arabe, c'est")
    const withoutParens = trimmedLine
      .replace(/\s*\([^)]*\)/g, "")
      .replace(/\s+([,;.!?…])/g, "$1")
      .replace(/\s+/g, " ")
      .trim();
    const effectiveLine = /[a-zA-ZÀ-ÿ0-9]/.test(withoutParens)
      ? withoutParens
      : trimmedLine;

    const rawParts = effectiveLine.split(/\s+/).filter(Boolean);
    const lineTokens: RefTokenWithLine[] = [];

    for (const rawTok of rawParts) {
      const endsClause = /[,;.!?…]$/.test(
        rawTok.replace(/[«»"“”)\]}]+$/, "")
      );
      const tok = rawTok
        .replace(/^[\s.,;:!?«»"“”()[\]{}—–-]+/, "")
        .replace(/[\s.,;:!?«»"“”()[\]{}—–-]+$/, "");
      if (/[a-zA-ZÀ-ÿ0-9]/.test(tok)) {
        lineTokens.push({ text: tok, lineIndex: lineIdx, endsClause });
      }
    }

    if (lineTokens.length > 0) {
      result.push(...lineTokens);
      lineIdx++;
    }
  }

  return result;
}

interface AlignmentAnchor {
  wIdx: number;
  rIdx: number;
  sim: number;
}

/**
 * Semi-global Needleman-Wunsch alignment: allows free leading/trailing gaps in
 * reference lyrics so pasting extra lines (or a full song) automatically locks
 * onto the exact spoken excerpt and extracts high-confidence monotonic anchors.
 */
function findMonotonicAnchors(
  whisperWords: SyncedWordItem[],
  refTokens: RefTokenWithLine[]
): AlignmentAnchor[] {
  const m = whisperWords.length;
  const n = refTokens.length;
  if (m === 0 || n === 0) return [];

  const WHISPER_GAP = -0.38;
  const REF_GAP = -0.32;

  const dp: Float64Array[] = Array.from(
    { length: m + 1 },
    () => new Float64Array(n + 1)
  );
  // 1 = diag, 2 = up (skip whisper word), 3 = left (skip ref word)
  const trace: Uint8Array[] = Array.from(
    { length: m + 1 },
    () => new Uint8Array(n + 1)
  );

  // Free start anywhere in reference lyrics (dp[0][j] = 0)
  for (let i = 1; i <= m; i++) {
    dp[i][0] = i * WHISPER_GAP;
    trace[i][0] = 2;
  }

  for (let i = 1; i <= m; i++) {
    const wWord = whisperWords[i - 1].word;
    const prevRow = dp[i - 1];
    const curRow = dp[i];
    const curTrace = trace[i];

    for (let j = 1; j <= n; j++) {
      const sim = wordSimilarity(wWord, refTokens[j - 1].text);
      const subScore =
        sim >= 0.72
          ? sim * 2.4
          : sim >= 0.45
            ? sim * 1.45
            : sim * 0.7 - 0.55;

      const diag = prevRow[j - 1] + subScore;
      const up = prevRow[j] + WHISPER_GAP;
      const left = curRow[j - 1] + REF_GAP;

      if (diag >= up && diag >= left) {
        curRow[j] = diag;
        curTrace[j] = 1;
      } else if (up >= left) {
        curRow[j] = up;
        curTrace[j] = 2;
      } else {
        curRow[j] = left;
        curTrace[j] = 3;
      }
    }
  }

  // Free end anywhere in reference lyrics: pick best j in bottom row
  let bestJ = 0;
  let bestScore = -Infinity;
  for (let j = 1; j <= n; j++) {
    if (dp[m][j] > bestScore) {
      bestScore = dp[m][j];
      bestJ = j;
    }
  }

  if (bestJ === 0 || bestScore <= 0) return [];

  const anchors: AlignmentAnchor[] = [];
  let i = m;
  let j = bestJ;

  while (i > 0 && j > 0) {
    const dir = trace[i][j];
    if (dir === 1) {
      const wWord = whisperWords[i - 1].word;
      const rWord = refTokens[j - 1].text;
      const sim = wordSimilarity(wWord, rWord);
      const minLen = Math.min(
        normalizeToken(wWord).length,
        normalizeToken(rWord).length
      );
      const isStrongAnchor =
        (minLen <= 2 && sim >= 0.9) ||
        (minLen === 3 && sim >= 0.65) ||
        (minLen >= 4 && sim >= 0.48);

      if (isStrongAnchor) {
        anchors.push({ wIdx: i - 1, rIdx: j - 1, sim });
      }
      i--;
      j--;
    } else if (dir === 2) {
      i--;
    } else {
      j--;
    }
  }

  anchors.reverse();
  return anchors;
}

interface AlignedRefWord extends SyncedWordItem {
  lineIndex: number;
  endsClause: boolean;
}

function distributeTokensInSpan(
  tokens: RefTokenWithLine[],
  startR: number,
  winStart: number,
  winEnd: number,
  idPrefix: string
): AlignedRefWord[] {
  if (tokens.length === 0) return [];
  const safeStart = Math.max(0, winStart);
  const safeEnd = Math.max(safeStart + tokens.length * 0.06, winEnd);
  const span = safeEnd - safeStart;

  const weights = tokens.map((t) => Math.max(2, normalizeToken(t.text).length));
  const totalWeight = weights.reduce((a, b) => a + b, 0) || tokens.length;

  let cursor = safeStart;
  return tokens.map((tok, idx) => {
    const share = (weights[idx] / totalWeight) * span;
    const s = Math.round(cursor * 1000) / 1000;
    cursor += share;
    const e =
      idx === tokens.length - 1
        ? Math.round(safeEnd * 1000) / 1000
        : Math.round(Math.max(s + 0.05, cursor) * 1000) / 1000;
    return {
      id: `${idPrefix}_r${startR + idx}`,
      word: tok.text,
      start: s,
      end: e,
      selected: true,
      rawTranscript: tok.text,
      lineIndex: tok.lineIndex,
      endsClause: tok.endsClause,
    };
  });
}

/**
 * Reconstructs EVERY reference lyric word within the spoken excerpt using
 * Whisper's exact anchor timestamps and character-weighted interpolation
 * across misheard/skipped gaps — zero lost words, zero Whisper hallucinations.
 */
function reconstructAlignedRefWords(
  whisperInput: SyncedWordItem[],
  refTokens: RefTokenWithLine[]
): AlignedRefWord[] | null {
  if (whisperInput.length === 0 || refTokens.length === 0) return null;

  // Always align word-to-word (flatten any previously grouped phrases)
  const whisperWords = whisperInput.flatMap((item) =>
    item.word.trim().includes(" ") ? splitGroupedWord(item) : [item]
  );

  const anchors = findMonotonicAnchors(whisperWords, refTokens);
  const minRequired = Math.max(2, Math.min(4, Math.floor(whisperWords.length * 0.15)));
  if (anchors.length < minRequired) {
    // Never silently ignore explicitly pasted excerpt lyrics when Whisper was too noisy or off-track:
    // map the pasted tokens cleanly across the active audio window!
    if (refTokens.length <= Math.max(whisperWords.length * 2.2, 140)) {
      const spanStart = whisperWords[0].start;
      const spanEnd = Math.max(
        spanStart + refTokens.length * 0.08,
        whisperWords[whisperWords.length - 1].end
      );
      return distributeTokensInSpan(
        refTokens,
        0,
        spanStart,
        spanEnd,
        "align_direct"
      );
    }
    return null;
  }

  const first = anchors[0];
  const last = anchors[anchors.length - 1];

  // Recover leading words before the first anchor (e.g. if Whisper misheard word 0)
  let startR = first.rIdx;
  if (first.wIdx > 0 && first.rIdx > 0) {
    const firstLine = refTokens[first.rIdx].lineIndex;
    let lineStartR = first.rIdx;
    while (lineStartR > 0 && refTokens[lineStartR - 1].lineIndex === firstLine) {
      lineStartR--;
    }
    const wordsToLineStart = first.rIdx - lineStartR;
    if (wordsToLineStart <= first.wIdx + 2) {
      startR = lineStartR;
    } else {
      startR = Math.max(0, first.rIdx - first.wIdx);
    }
  }

  // Recover trailing words after the last anchor (without pulling in unsung next lines)
  let endR = last.rIdx;
  const trailingWhisperCount = whisperWords.length - 1 - last.wIdx;
  if (trailingWhisperCount > 0 && last.rIdx < refTokens.length - 1) {
    const lastLine = refTokens[last.rIdx].lineIndex;
    let lineEndR = last.rIdx;
    while (
      lineEndR + 1 < refTokens.length &&
      refTokens[lineEndR + 1].lineIndex === lastLine
    ) {
      lineEndR++;
    }
    const wordsToLineEnd = lineEndR - last.rIdx;
    if (wordsToLineEnd <= trailingWhisperCount + 2) {
      endR = lineEndR;
    } else {
      endR = Math.min(lineEndR, last.rIdx + trailingWhisperCount);
    }
  }

  const out: AlignedRefWord[] = [];

  // 1. Leading reference tokens before first anchor
  if (startR < first.rIdx) {
    const leadTokens = refTokens.slice(startR, first.rIdx);
    const leadStart = whisperWords[0].start;
    const leadEnd = Math.max(leadStart + 0.08, whisperWords[first.wIdx].start);
    out.push(
      ...distributeTokensInSpan(leadTokens, startR, leadStart, leadEnd, "align_lead")
    );
  }

  // 2. Anchors + interpolated ground-truth gaps between consecutive anchors
  for (let a = 0; a < anchors.length; a++) {
    const cur = anchors[a];
    const curW = whisperWords[cur.wIdx];
    const curRef = refTokens[cur.rIdx];

    out.push({
      id: curW.id,
      word: curRef.text,
      start: curW.start,
      end: curW.end,
      selected: curW.selected,
      rawTranscript: curW.rawTranscript ?? curW.word,
      lineIndex: curRef.lineIndex,
      endsClause: curRef.endsClause,
    });

    if (a + 1 < anchors.length) {
      const next = anchors[a + 1];
      const gapRefs = refTokens.slice(cur.rIdx + 1, next.rIdx);
      if (gapRefs.length === 0) continue;

      const nextW = whisperWords[next.wIdx];
      const interW = whisperWords.slice(cur.wIdx + 1, next.wIdx);

      // Prefer the exact spoken span of intermediate Whisper words so real silences stay preserved
      let winStart =
        interW.length > 0 ? Math.max(curW.end, interW[0].start) : curW.end;
      let winEnd =
        interW.length > 0
          ? Math.min(nextW.start, interW[interW.length - 1].end)
          : nextW.start;

      // If Whisper completely missed a short word (e.g. "un") with ~0 gap between adjacent anchors,
      // gently carve a proportional slice out of the surrounding anchors so every word has clean timing
      const minNeeded = gapRefs.length * 0.08;
      if (winEnd - winStart < minNeeded) {
        const prevItem = out[out.length - 1];
        const prevDur = Math.max(0, prevItem.end - prevItem.start);
        const borrowPrev = Math.min(prevDur * 0.35, minNeeded * 0.6);
        prevItem.end = Math.round((prevItem.end - borrowPrev) * 1000) / 1000;
        winStart = prevItem.end;
        winEnd = Math.max(winStart + minNeeded, nextW.start);
      }

      out.push(
        ...distributeTokensInSpan(
          gapRefs,
          cur.rIdx + 1,
          winStart,
          winEnd,
          `align_g${a}`
        )
      );
    }
  }

  // 3. Trailing reference tokens after last anchor
  if (endR > last.rIdx) {
    const tailTokens = refTokens.slice(last.rIdx + 1, endR + 1);
    const lastW = whisperWords[last.wIdx];
    const finalW = whisperWords[whisperWords.length - 1];
    const tailStart = lastW.end;
    const tailEnd = Math.max(tailStart + tailTokens.length * 0.08, finalW.end);
    out.push(
      ...distributeTokensInSpan(
        tailTokens,
        last.rIdx + 1,
        tailStart,
        tailEnd,
        "align_tail"
      )
    );
  }

  // Final monotonicity cleanup so no two consecutive words ever overlap negatively
  for (let k = 0; k < out.length; k++) {
    if (k > 0 && out[k].start < out[k - 1].end) {
      out[k].start = out[k - 1].end;
    }
    if (out[k].end <= out[k].start + 0.04) {
      out[k].end = Math.round((out[k].start + 0.06) * 1000) / 1000;
    }
  }

  return out;
}

/**
 * Aligns Whisper's timestamped words against reference lyrics to fix spelling,
 * slang, rap lyrics, and proper nouns while keeping exact millisecond timestamps
 * and never dropping words that Whisper missed or misheard.
 */
export function alignLyricsToTimestamps(
  whisperWords: SyncedWordItem[],
  referenceLyrics: string
): SyncedWordItem[] {
  const refTokens = tokenizeLyricsWithLines(referenceLyrics);
  const aligned = reconstructAlignedRefWords(whisperWords, refTokens);
  if (!aligned || aligned.length === 0) return whisperWords;

  return aligned.map(({ lineIndex: _l, endsClause: _c, ...rest }) => rest);
}

/**
 * Aligns Whisper words to pasted/LRCLIB reference lyrics AND groups consecutive
 * words belonging to the same lyric line (breaking naturally on commas/pauses
 * and `maxWordsPerGroup` with zero lost words and balanced phrase lengths).
 */
export function alignAndGroupByLyricsLines(
  whisperWords: SyncedWordItem[],
  referenceLyrics: string,
  maxWordsPerGroup = 4
): SyncedWordItem[] {
  const refTokens = tokenizeLyricsWithLines(referenceLyrics);
  const aligned = reconstructAlignedRefWords(whisperWords, refTokens);
  if (!aligned || aligned.length === 0) {
    return groupWordsByCount(whisperWords, Math.min(3, maxWordsPerGroup));
  }

  const safeMax = Math.max(2, Math.min(8, maxWordsPerGroup));

  // First partition aligned words into contiguous lines & vocal-pause segments
  const segments: AlignedRefWord[][] = [];
  let curSeg: AlignedRefWord[] = [];

  for (const w of aligned) {
    const prev = curSeg[curSeg.length - 1];
    const pause = prev ? w.start - prev.end : 0;
    if (prev && (w.lineIndex !== prev.lineIndex || pause > 0.42)) {
      segments.push(curSeg);
      curSeg = [];
    }
    curSeg.push(w);
  }
  if (curSeg.length > 0) segments.push(curSeg);

  const grouped: SyncedWordItem[] = [];

  for (const seg of segments) {
    // Sub-split each line segment cleanly at clause punctuation (",", ";", "?", "!")
    const clauses: AlignedRefWord[][] = [];
    let curClause: AlignedRefWord[] = [];
    for (const w of seg) {
      curClause.push(w);
      if (w.endsClause) {
        if (curClause.length === 1 && clauses.length > 0) {
          // Attach a 1-word punctuated item (e.g. "l'essence," after "la javel,") to the preceding clause
          clauses[clauses.length - 1].push(...curClause);
        } else {
          clauses.push(curClause);
        }
        curClause = [];
      }
    }
    if (curClause.length > 0) {
      // Avoid a stray 1-word trailing clause if it fits naturally onto the previous clause
      if (
        curClause.length === 1 &&
        clauses.length > 0 &&
        clauses[clauses.length - 1].length < safeMax
      ) {
        clauses[clauses.length - 1].push(...curClause);
      } else {
        clauses.push(curClause);
      }
    }

    // Balance each clause into readable chunks of <= safeMax words (avoiding 4+1 orphans -> 3+2)
    for (const clause of clauses) {
      const total = clause.length;
      const numChunks = Math.ceil(total / safeMax);
      let offset = 0;

      for (let c = 0; c < numChunks; c++) {
        const remainingWords = total - offset;
        const remainingChunks = numChunks - c;
        const chunkLen = Math.ceil(remainingWords / remainingChunks);
        const bucket = clause.slice(offset, offset + chunkLen);
        offset += chunkLen;

        if (bucket.length === 0) continue;
        const first = bucket[0];
        const last = bucket[bucket.length - 1];
        grouped.push({
          id: first.id,
          word: bucket.map((w) => w.word).join(" "),
          start: first.start,
          end: Math.max(first.end, last.end),
          selected: bucket.some((w) => w.selected),
          rawTranscript: bucket
            .map((w) => w.rawTranscript ?? w.word)
            .join(" "),
        });
      }
    }
  }

  return grouped;
}

/**
 * Groups consecutive words into chunks of `groupSize` (e.g. 2 or 3 words),
 * automatically breaking on natural vocal pauses so cuts stay musical.
 */
export function groupWordsByCount(
  words: SyncedWordItem[],
  groupSize: number,
  pauseThresholdSec = 0.35
): SyncedWordItem[] {
  const safeSize = Math.max(1, groupSize);
  if (safeSize === 1 || words.length <= 1) return words;

  const result: SyncedWordItem[] = [];
  let bucket: SyncedWordItem[] = [];

  const flush = () => {
    if (bucket.length === 0) return;
    const first = bucket[0];
    const last = bucket[bucket.length - 1];
    result.push({
      id: first.id,
      word: bucket.map((w) => w.word).join(" "),
      start: first.start,
      end: Math.max(first.end, last.end),
      selected: bucket.some((w) => w.selected),
      rawTranscript: bucket.map((w) => w.rawTranscript ?? w.word).join(" "),
    });
    bucket = [];
  };

  for (const item of words) {
    if (!item.selected) {
      flush();
      result.push(item);
      continue;
    }

    const prev = bucket[bucket.length - 1];
    const pause = prev ? item.start - prev.end : 0;

    if (bucket.length >= safeSize || (prev && pause > pauseThresholdSec)) {
      flush();
    }
    bucket.push(item);
  }

  flush();
  return result;
}

/**
 * Dynamically groups rapid consecutive words until each cut reaches at least
 * `minDurationSec` (e.g. 0.6s or 0.9s), preventing rapid visual flickering
 * while respecting vocal pauses and a max phrase length.
 */
export function groupWordsByMinDuration(
  words: SyncedWordItem[],
  minDurationSec: number,
  maxWordsPerGroup = 4,
  pauseThresholdSec = 0.35
): SyncedWordItem[] {
  if (words.length <= 1) return words;

  const result: SyncedWordItem[] = [];
  let bucket: SyncedWordItem[] = [];

  const flush = () => {
    if (bucket.length === 0) return;
    const first = bucket[0];
    const last = bucket[bucket.length - 1];
    result.push({
      id: first.id,
      word: bucket.map((w) => w.word).join(" "),
      start: first.start,
      end: Math.max(first.end, last.end),
      selected: bucket.some((w) => w.selected),
      rawTranscript: bucket.map((w) => w.rawTranscript ?? w.word).join(" "),
    });
    bucket = [];
  };

  for (let i = 0; i < words.length; i++) {
    const item = words[i];
    if (!item.selected) {
      flush();
      result.push(item);
      continue;
    }

    if (bucket.length === 0) {
      bucket.push(item);
      continue;
    }

    const first = bucket[0];
    const prev = bucket[bucket.length - 1];
    const currentDur = item.start - first.start;
    const pause = item.start - prev.end;

    if (
      currentDur >= minDurationSec ||
      bucket.length >= maxWordsPerGroup ||
      pause > pauseThresholdSec
    ) {
      flush();
    }
    bucket.push(item);
  }

  flush();
  return result;
}

/**
 * Splits a grouped multi-word item back into individual words proportionally
 * across its [start, end] time window.
 */
export function splitGroupedWord(item: SyncedWordItem): SyncedWordItem[] {
  const parts = item.word.trim().split(/\s+/).filter(Boolean);
  if (parts.length <= 1) return [item];

  const totalChars = parts.reduce((sum, p) => sum + p.length, 0) || parts.length;
  const totalDur = Math.max(0.15, item.end - item.start);
  let cursor = item.start;

  return parts.map((part, idx) => {
    const share = (part.length / totalChars) * totalDur;
    const start = Math.round(cursor * 1000) / 1000;
    cursor += share;
    const end =
      idx === parts.length - 1
        ? item.end
        : Math.round(Math.max(start + 0.06, cursor) * 1000) / 1000;

    return {
      id: idx === 0 ? item.id : `${item.id}_s${idx}`,
      word: part,
      start,
      end,
      selected: item.selected,
      rawTranscript: part,
    };
  });
}
