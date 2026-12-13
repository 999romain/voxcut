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

function wordSimilarity(a: string, b: string): number {
  const na = normalizeToken(a);
  const nb = normalizeToken(b);
  if (!na || !nb) return 0;
  if (na === nb) return 1;
  const maxLen = Math.max(na.length, nb.length);
  const dist = levenshtein(na, nb);
  return Math.max(0, 1 - dist / maxLen);
}

interface RefTokenWithLine {
  text: string;
  lineIndex: number;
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

    const words = trimmedLine
      .split(/\s+/)
      .map((tok) =>
        tok
          .replace(/^[\s.,;:!?«»"“”()[\]{}—–-]+/, "")
          .replace(/[\s.,;:!?«»"“”()[\]{}—–-]+$/, "")
      )
      .filter((tok) => /[a-zA-ZÀ-ÿ0-9]/.test(tok));

    for (const w of words) {
      result.push({ text: w, lineIndex: lineIdx });
    }
    if (words.length > 0) lineIdx++;
  }

  return result;
}

function alignWhisperToRefTokens(
  whisperWords: SyncedWordItem[],
  refTokens: RefTokenWithLine[]
): Map<number, RefTokenWithLine> {
  if (refTokens.length === 0 || whisperWords.length === 0) {
    return new Map();
  }

  let targetRef = refTokens;
  if (refTokens.length > whisperWords.length * 1.6) {
    const windowSize = Math.min(
      refTokens.length,
      Math.max(whisperWords.length + 6, Math.round(whisperWords.length * 1.35))
    );
    const whisperNorms = whisperWords.map((w) => normalizeToken(w.word));
    const refNorms = refTokens.map((r) => normalizeToken(r.text));

    let bestScore = -1;
    let bestStart = 0;

    for (let start = 0; start <= refNorms.length - windowSize; start++) {
      let score = 0;
      const sliceSet = new Set(refNorms.slice(start, start + windowSize));
      for (const wn of whisperNorms) {
        if (wn.length >= 2 && sliceSet.has(wn)) score += 2;
      }
      for (let k = 0; k < Math.min(5, whisperNorms.length); k++) {
        score += wordSimilarity(whisperNorms[k], refNorms[start + k] ?? "") * 1.5;
      }
      if (score > bestScore) {
        bestScore = score;
        bestStart = start;
      }
    }

    targetRef = refTokens.slice(bestStart, bestStart + windowSize);
  }

  const m = whisperWords.length;
  const n = targetRef.length;
  const GAP = -0.35;

  const dp: number[][] = Array.from({ length: m + 1 }, () =>
    new Array<number>(n + 1).fill(0)
  );
  const trace: number[][] = Array.from({ length: m + 1 }, () =>
    new Array<number>(n + 1).fill(0)
  );

  for (let i = 1; i <= m; i++) {
    dp[i][0] = i * GAP;
    trace[i][0] = 2;
  }
  for (let j = 1; j <= n; j++) {
    dp[0][j] = j * GAP;
    trace[0][j] = 3;
  }

  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const sim = wordSimilarity(whisperWords[i - 1].word, targetRef[j - 1].text);
      const subScore = sim >= 0.45 ? sim * 2.0 : sim * 1.2 - 0.15;
      const diag = dp[i - 1][j - 1] + subScore;
      const up = dp[i - 1][j] + GAP;
      const left = dp[i][j - 1] + GAP;

      if (diag >= up && diag >= left) {
        dp[i][j] = diag;
        trace[i][j] = 1;
      } else if (up >= left) {
        dp[i][j] = up;
        trace[i][j] = 2;
      } else {
        dp[i][j] = left;
        trace[i][j] = 3;
      }
    }
  }

  const matches = new Map<number, RefTokenWithLine>();
  let i = m;
  let j = n;
  while (i > 0 || j > 0) {
    const dir = trace[i][j];
    if (dir === 1 && i > 0 && j > 0) {
      const sim = wordSimilarity(whisperWords[i - 1].word, targetRef[j - 1].text);
      if (sim >= 0.34) {
        matches.set(i - 1, targetRef[j - 1]);
      }
      i--;
      j--;
    } else if (dir === 2 && i > 0) {
      i--;
    } else if (j > 0) {
      j--;
    } else {
      break;
    }
  }

  return matches;
}

/**
 * Aligns Whisper's timestamped words against reference lyrics to fix spelling,
 * slang, rap lyrics, and proper nouns while keeping exact millisecond timestamps.
 */
export function alignLyricsToTimestamps(
  whisperWords: SyncedWordItem[],
  referenceLyrics: string
): SyncedWordItem[] {
  const refTokens = tokenizeLyricsWithLines(referenceLyrics);
  const matches = alignWhisperToRefTokens(whisperWords, refTokens);
  if (matches.size === 0) return whisperWords;

  return whisperWords.map((item, idx) => {
    const matched = matches.get(idx);
    if (!matched) return item;
    return {
      ...item,
      rawTranscript: item.rawTranscript ?? item.word,
      word: matched.text,
    };
  });
}

/**
 * Aligns Whisper words to pasted/LRCLIB reference lyrics AND groups consecutive
 * words belonging to the same lyric line (splitting very long lines cleanly at
 * `maxWordsPerGroup` so cuts stay readable and punchy).
 */
export function alignAndGroupByLyricsLines(
  whisperWords: SyncedWordItem[],
  referenceLyrics: string,
  maxWordsPerGroup = 4
): SyncedWordItem[] {
  const refTokens = tokenizeLyricsWithLines(referenceLyrics);
  const matches = alignWhisperToRefTokens(whisperWords, refTokens);
  if (matches.size === 0) {
    return groupWordsByCount(whisperWords, Math.min(3, maxWordsPerGroup));
  }

  const grouped: SyncedWordItem[] = [];
  let currentGroup: SyncedWordItem[] = [];
  let currentLineIdx: number | null = null;

  const flush = () => {
    if (currentGroup.length === 0) return;
    const first = currentGroup[0];
    const last = currentGroup[currentGroup.length - 1];
    grouped.push({
      id: first.id,
      word: currentGroup.map((w) => w.word).join(" "),
      start: first.start,
      end: Math.max(first.end, last.end),
      selected: currentGroup.some((w) => w.selected),
      rawTranscript: currentGroup
        .map((w) => w.rawTranscript ?? w.word)
        .join(" "),
    });
    currentGroup = [];
  };

  for (let idx = 0; idx < whisperWords.length; idx++) {
    const raw = whisperWords[idx];
    const match = matches.get(idx);
    const corrected: SyncedWordItem = match
      ? { ...raw, rawTranscript: raw.rawTranscript ?? raw.word, word: match.text }
      : raw;

    const lineIdx: number | null = match ? match.lineIndex : currentLineIdx;
    const prev = currentGroup[currentGroup.length - 1];
    const vocalPause = prev ? corrected.start - prev.end : 0;

    const shouldBreak =
      currentGroup.length > 0 &&
      (currentGroup.length >= maxWordsPerGroup ||
        (lineIdx !== null && currentLineIdx !== null && lineIdx !== currentLineIdx) ||
        vocalPause > 0.45);

    if (shouldBreak) {
      flush();
    }

    currentGroup.push(corrected);
    if (lineIdx !== null) currentLineIdx = lineIdx;
  }

  flush();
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
