import type { SyncedWordItem } from "@/types/project";
import { alignLyricsToTimestamps } from "../audio/lyricsMatcher";

export interface EditorialPlanResult {
  theme: string;
  cuts: SyncedWordItem[];
  engine: "gemini" | "groq" | "openai" | "local-ai";
}

interface ThemeBucket {
  theme: string;
  keywords: string[];
}

const FRENCH_THEME_BUCKETS: ThemeBucket[] = [
  {
    theme: "société jeunesse urbain",
    keywords: [
      "gosse", "rue", "quartier", "jeune", "jeunesse", "ville", "banlieue",
      "monde", "génération", "vivre", "mort", "vingt", "vie", "gens", "nique",
      "système", "école", "famille", "père", "mère", "enfant",
    ],
  },
  {
    theme: "économie argent société",
    keywords: [
      "gain", "appât", "argent", "euro", "dollar", "billet", "riche", "pauvre",
      "travail", "salaire", "banque", "crise", "marché", "entreprise", "prix",
      "économie", "capital", "profit", "payer", "dette",
    ],
  },
  {
    theme: "technologie intelligence artificielle futur",
    keywords: [
      "intelligence", "artificielle", "algorithme", "numérique", "données",
      "robot", "futur", "demain", "écran", "réseau", "internet", "code",
      "machine", "ia", "tech", "innovation",
    ],
  },
  {
    theme: "écologie climat planète",
    keywords: [
      "climat", "planète", "terre", "eau", "océan", "forêt", "énergie",
      "carbone", "chaleur", "nature", "pollution", "écologie", "vert",
    ],
  },
  {
    theme: "politique géopolitique société",
    keywords: [
      "état", "gouvernement", "loi", "pouvoir", "guerre", "paix", "peuple",
      "élection", "europe", "france", "nation", "frontière", "liberté", "droit",
    ],
  },
  {
    theme: "culture musique cinéma",
    keywords: [
      "musique", "rap", "film", "scène", "art", "artiste", "chanson", "voix",
      "son", "album", "concert", "image", "rêve", "histoire",
    ],
  },
  {
    theme: "science santé recherche",
    keywords: [
      "science", "cerveau", "santé", "corps", "médecine", "recherche", "espace",
      "univers", "étoile", "temps", "humain", "psychologie",
    ],
  },
];

const ENGLISH_THEME_BUCKETS: ThemeBucket[] = [
  {
    theme: "society economy culture",
    keywords: ["money", "world", "people", "street", "life", "young", "city", "work", "power"],
  },
  {
    theme: "technology artificial intelligence future",
    keywords: ["ai", "tech", "future", "tomorrow", "data", "digital", "machine", "code"],
  },
  {
    theme: "climate environment planet",
    keywords: ["climate", "earth", "energy", "planet", "ocean", "green", "carbon"],
  },
  {
    theme: "politics geopolitics news",
    keywords: ["war", "peace", "state", "government", "law", "freedom", "nation"],
  },
];

const SPLIT_BOUNDARY_WORDS = new Set([
  // French conjunctions, prepositions, relative pronouns & interjections where splitting makes sense
  "par", "pour", "avec", "sans", "dans", "sur", "sous", "vers", "chez",
  "entre", "contre", "mais", "ou", "et", "donc", "car", "ni", "que", "qui",
  "où", "quand", "comme", "si", "bah", "eh", "ouais", "ben",
  // English
  "by", "for", "with", "without", "in", "on", "at", "from", "into",
  "and", "or", "but", "that", "which", "where", "when", "because",
]);

const LEADING_INTERJECTIONS = new Set([
  "bah", "ben", "eh", "oh", "ah", "ouais", "euh", "hum", "yeah", "uh", "yo",
]);

const DANGLING_EDGE_WORDS = new Set([
  "de", "du", "des", "le", "la", "les", "un", "une", "au", "aux", "à", "en",
  "et", "ou", "par", "pour", "dans", "sur", "avec", "que", "qui", "il", "elle",
  "on", "je", "tu", "se", "ce", "est", "sont", "a", "bah", "eh",
  "the", "a", "an", "of", "to", "in", "on", "at", "by", "for", "and", "or",
]);

// High-value editorial idioms that should stay grouped together as one cut
const KNOWN_IDIOMS = [
  "l'appât du gain",
  "appât du gain",
  "monde d'aujourd'hui",
  "monde de demain",
  "intelligence artificielle",
  "tout le monde",
  "dans ses mains",
  "entre ses mains",
  "à vingt ans",
  "d'aujourd'hui",
  "de demain",
  "où est passé",
  "nique le monde",
  "pouvoir d'achat",
  "réseaux sociaux",
  "changement climatique",
  "temps réel",
  "sans limites",
  "hors de contrôle",
];

function norm(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9'’ ]/g, "")
    .trim();
}

/**
 * Infers a clean 2-3 keyword journalism/press theme from the full text/lyrics
 * so article searches stay thematically cohesive instead of returning random
 * movie or biography stubs.
 */
export function inferEditorialTheme(
  fullText: string,
  lang: "fr" | "en" = "fr"
): string {
  const lower = fullText.toLowerCase();
  const buckets = lang === "fr" ? FRENCH_THEME_BUCKETS : ENGLISH_THEME_BUCKETS;

  let bestTheme = lang === "fr" ? "société actualité culture" : "society culture news";
  let bestScore = 0;

  for (const bucket of buckets) {
    let score = 0;
    for (const kw of bucket.keywords) {
      if (lower.includes(kw)) score += 1;
    }
    if (score > bestScore) {
      bestScore = score;
      bestTheme = bucket.theme;
    }
  }

  return bestTheme;
}

/**
 * Intelligently splits a multi-word phrase into 2 balanced, capturable sub-cuts
 * using natural French/English clause/idiom boundaries and exact Whisper word
 * timestamps when `rawWords` are provided.
 *
 * Example:
 *   "appâté par l'appât du gain" -> ["appâté", "l'appât du gain"]
 *   "Bah il est mort à vingt"    -> ["mort", "à vingt"]
 */
export function smartSplitPhrase(
  item: SyncedWordItem,
  rawWords?: SyncedWordItem[]
): SyncedWordItem[] {
  const tokens = item.word.trim().split(/\s+/).filter(Boolean);
  if (tokens.length <= 1) return [item];

  // Collect exact underlying Whisper words overlapping this [start, end] span
  const overlapping = (rawWords ?? []).filter(
    (rw) => rw.start >= item.start - 0.08 && rw.start < item.end - 0.02
  );

  // Build token timing array (exact Whisper times if token count matches, else proportional)
  const totalChars = tokens.reduce((s, t) => s + t.length, 0) || tokens.length;
  const span = Math.max(0.16, item.end - item.start);
  let cursor = item.start;

  const timedTokens = tokens.map((tok, idx) => {
    if (overlapping.length === tokens.length) {
      return {
        text: tok,
        start: overlapping[idx].start,
        end: overlapping[idx].end,
      };
    }
    const share = (tok.length / totalChars) * span;
    const start = Math.round(cursor * 1000) / 1000;
    cursor += share;
    const end =
      idx === tokens.length - 1
        ? item.end
        : Math.round(Math.max(start + 0.06, cursor) * 1000) / 1000;
    return { text: tok, start, end };
  });

  // Check if the right half forms a known idiom (e.g. "appâté par [l'appât du gain]")
  let splitIdx = -1;
  const fullLower = tokens.join(" ").toLowerCase();
  for (const idiom of KNOWN_IDIOMS) {
    const idiomTokens = idiom.split(/\s+/);
    if (idiomTokens.length >= 2 && idiomTokens.length < tokens.length) {
      if (fullLower.endsWith(idiom)) {
        splitIdx = tokens.length - idiomTokens.length;
        break;
      }
      if (fullLower.startsWith(idiom)) {
        splitIdx = idiomTokens.length;
        break;
      }
    }
  }

  // Otherwise split at the best grammatical boundary word near the middle
  if (splitIdx <= 0 || splitIdx >= tokens.length) {
    const mid = Math.floor(tokens.length / 2);
    let bestBoundary = -1;
    let bestDist = Infinity;

    for (let i = 1; i < tokens.length; i++) {
      const lowerTok = norm(tokens[i]);
      if (SPLIT_BOUNDARY_WORDS.has(lowerTok)) {
        const dist = Math.abs(i - mid);
        if (dist < bestDist) {
          bestDist = dist;
          bestBoundary = i;
        }
      }
    }
    splitIdx = bestBoundary > 0 ? bestBoundary : mid;
  }

  let leftSlice = timedTokens.slice(0, splitIdx);
  let rightSlice = timedTokens.slice(splitIdx);

  // Clean dangling pure-filler edges so sub-cuts are crisp and editorial
  // e.g. ["appâté", "par"] -> ["appâté"], ["Bah", "il", "est", "mort"] -> ["mort"]
  while (
    leftSlice.length > 1 &&
    (LEADING_INTERJECTIONS.has(norm(leftSlice[0].text)) ||
      DANGLING_EDGE_WORDS.has(norm(leftSlice[0].text)))
  ) {
    const firstStart = leftSlice[0].start;
    leftSlice = leftSlice.slice(1);
    leftSlice[0] = { ...leftSlice[0], start: firstStart };
  }
  while (
    leftSlice.length > 1 &&
    DANGLING_EDGE_WORDS.has(norm(leftSlice[leftSlice.length - 1].text))
  ) {
    const lastEnd = leftSlice[leftSlice.length - 1].end;
    leftSlice = leftSlice.slice(0, -1);
    leftSlice[leftSlice.length - 1] = {
      ...leftSlice[leftSlice.length - 1],
      end: lastEnd,
    };
  }
  while (
    rightSlice.length > 1 &&
    SPLIT_BOUNDARY_WORDS.has(norm(rightSlice[0].text)) &&
    !KNOWN_IDIOMS.some((id) =>
      rightSlice
        .map((t) => t.text.toLowerCase())
        .join(" ")
        .startsWith(id)
    )
  ) {
    const firstStart = rightSlice[0].start;
    rightSlice = rightSlice.slice(1);
    rightSlice[0] = { ...rightSlice[0], start: firstStart };
  }

  const out: SyncedWordItem[] = [];
  if (leftSlice.length > 0) {
    const text = leftSlice.map((t) => t.text).join(" ").trim();
    if (text) {
      out.push({
        id: `${item.id}_a`,
        word: text,
        start: leftSlice[0].start,
        end: Math.max(leftSlice[0].start + 0.08, leftSlice[leftSlice.length - 1].end),
        selected: true,
        rawTranscript: text,
      });
    }
  }
  if (rightSlice.length > 0) {
    const text = rightSlice.map((t) => t.text).join(" ").trim();
    if (text) {
      out.push({
        id: `${item.id}_b`,
        word: text,
        start: rightSlice[0].start,
        end: Math.max(rightSlice[0].start + 0.08, rightSlice[rightSlice.length - 1].end),
        selected: true,
        rawTranscript: text,
      });
    }
  }

  return out.length > 0 ? out : [item];
}

/**
 * Local zero-config Mini IA Chunker:
 * 1. Aligns reference lyrics if provided.
 * 2. Detects cohesive editorial theme across the full text.
 * 3. Groups words into natural 1-3 word editorial expressions (preserving known
 *    French idioms like "l'appât du gain", "monde d'aujourd'hui", breaking at
 *    clause boundaries & vocal pauses, stripping leading interjections like "Bah").
 * 4. Builds clean thematic press search queries for every single cut.
 */
function runLocalMiniAiPlanner(
  rawWords: SyncedWordItem[],
  referenceLyrics?: string,
  customTheme?: string,
  lang: "fr" | "en" = "fr"
): EditorialPlanResult {
  const corrected = referenceLyrics?.trim()
    ? alignLyricsToTimestamps(rawWords, referenceLyrics)
    : rawWords.map((w) => ({ ...w }));

  const fullText =
    referenceLyrics?.trim() || corrected.map((w) => w.word).join(" ");
  const theme = customTheme?.trim() || inferEditorialTheme(fullText, lang);
  const themeTag = theme.split(/\s+/).slice(0, 2).join(" ");

  const cuts: SyncedWordItem[] = [];
  let i = 0;

  const findIdiomLenAt = (pos: number): number => {
    for (let len = Math.min(4, corrected.length - pos); len >= 2; len--) {
      const candidate = corrected
        .slice(pos, pos + len)
        .map((w) => w.word.toLowerCase())
        .join(" ");
      if (KNOWN_IDIOMS.includes(candidate)) {
        return len;
      }
    }
    return 0;
  };

  while (i < corrected.length) {
    // Skip pure interjections at the start of a phrase (e.g. "Bah", "Eh")
    if (
      LEADING_INTERJECTIONS.has(norm(corrected[i].word)) &&
      i + 1 < corrected.length &&
      corrected[i + 1].start - corrected[i].end < 0.25
    ) {
      const interjStart = corrected[i].start;
      i += 1;
      corrected[i] = { ...corrected[i], start: interjStart };
    }

    // If a lone dangling connector ("par", "avec", "de") sits right before an idiom,
    // stretch the previous cut smoothly across it instead of making a lonely "par" cut
    if (
      DANGLING_EDGE_WORDS.has(norm(corrected[i].word)) &&
      i + 1 < corrected.length &&
      findIdiomLenAt(i + 1) >= 2 &&
      cuts.length > 0
    ) {
      cuts[cuts.length - 1].end = Math.max(
        cuts[cuts.length - 1].end,
        corrected[i].end
      );
      i += 1;
      continue;
    }

    // 1. Check if a known idiom starts at index `i` (up to 4 words)
    const matchedIdiomLen = findIdiomLenAt(i);

    if (matchedIdiomLen >= 2) {
      const slice = corrected.slice(i, i + matchedIdiomLen);
      const phrase = slice.map((w) => w.word).join(" ");
      cuts.push({
        id: slice[0].id,
        word: phrase,
        start: slice[0].start,
        end: Math.max(slice[0].end, slice[slice.length - 1].end),
        selected: true,
        rawTranscript: slice.map((w) => w.rawTranscript ?? w.word).join(" "),
        searchQuery: `"${phrase}" ${themeTag}`.trim(),
      });
      i += matchedIdiomLen;
      continue;
    }

    // 2. Otherwise build a comfortable, readable 2-to-4 word chunk (~0.90s - 1.65s)
    // to avoid frantic rapid transitions while respecting natural vocal pauses
    const bucket: SyncedWordItem[] = [corrected[i]];
    i += 1;

    while (i < corrected.length && bucket.length < 4) {
      const next = corrected[i];
      const prev = bucket[bucket.length - 1];
      const pause = next.start - prev.end;
      const bucketDur = next.start - bucket[0].start;

      // Always break cleanly on real vocal pauses so silence breathing stays intact
      if (pause > 0.35) break;

      // Stop if a known idiom starts at `next` and current bucket already has comfortable duration
      if (findIdiomLenAt(i) >= 2 && bucketDur >= 0.55) break;

      const prevIsFiller = DANGLING_EDGE_WORDS.has(norm(prev.word));
      const nextIsBoundary = SPLIT_BOUNDARY_WORDS.has(norm(next.word));

      // Always absorb the next content word if current bucket ends in a filler ("le", "de", "à", "mon")
      if (prevIsFiller) {
        bucket.push(next);
        i += 1;
        continue;
      }

      // Break before a clause boundary once we already have a readable span (>= 0.85s)
      if (nextIsBoundary && bucketDur >= 0.85) break;

      // Target ~0.95s - 1.55s per visual cut so every word stays clearly readable
      if (bucketDur >= 1.15 && bucket.length >= 2) break;

      // Avoid ending a 4-word group on a dangling preposition/article
      if (bucket.length === 3 && DANGLING_EDGE_WORDS.has(norm(next.word))) {
        break;
      }

      bucket.push(next);
      i += 1;
    }

    // Trim trailing pure-filler word back onto the next cut (e.g. "monde de" -> "monde" + "de demain")
    if (
      bucket.length >= 2 &&
      DANGLING_EDGE_WORDS.has(norm(bucket[bucket.length - 1].word)) &&
      i < corrected.length
    ) {
      bucket.pop();
      i -= 1;
    }

    const phrase = bucket.map((w) => w.word).join(" ");
    cuts.push({
      id: bucket[0].id,
      word: phrase,
      start: bucket[0].start,
      end: Math.max(bucket[0].end, bucket[bucket.length - 1].end),
      selected: true,
      rawTranscript: bucket.map((w) => w.rawTranscript ?? w.word).join(" "),
      searchQuery: `"${phrase}" ${themeTag}`.trim(),
    });
  }

  // Post-pass: absorb any ultra-short orphan cut (< 0.42s, 1 word) into its closest
  // non-paused neighbor so the viewer never gets an unreadable 0.2s flash!
  const smoothedCuts: SyncedWordItem[] = [];
  for (let idx = 0; idx < cuts.length; idx++) {
    const cur = cuts[idx];
    const curWords = cur.word.split(/\s+/).length;
    const curDur = cur.end - cur.start;
    const prev = smoothedCuts[smoothedCuts.length - 1];
    const next = cuts[idx + 1];

    if (curWords === 1 && curDur < 0.42) {
      const gapPrev = prev ? cur.start - prev.end : Infinity;
      const gapNext = next ? next.start - cur.end : Infinity;

      if (prev && gapPrev <= 0.22 && prev.word.split(/\s+/).length <= 3) {
        prev.word = `${prev.word} ${cur.word}`;
        prev.end = Math.max(prev.end, cur.end);
        prev.rawTranscript = `${prev.rawTranscript ?? prev.word} ${cur.rawTranscript ?? cur.word}`;
        prev.searchQuery = `"${prev.word}" ${themeTag}`.trim();
        continue;
      }
      if (next && gapNext <= 0.22 && next.word.split(/\s+/).length <= 3) {
        next.word = `${cur.word} ${next.word}`;
        next.start = cur.start;
        next.rawTranscript = `${cur.rawTranscript ?? cur.word} ${next.rawTranscript ?? next.word}`;
        next.searchQuery = `"${next.word}" ${themeTag}`.trim();
        continue;
      }
    }
    smoothedCuts.push(cur);
  }

  return {
    theme,
    cuts: smoothedCuts,
    engine: "local-ai",
  };
}

interface LlmPlanJson {
  theme: string;
  cuts: Array<{
    startIndex: number;
    endIndex: number;
    text: string;
    searchQuery?: string;
  }>;
}

function buildLlmPrompt(
  words: SyncedWordItem[],
  referenceLyrics?: string,
  customTheme?: string
): string {
  const indexed = words
    .map((w, idx) => `[${idx}] (${w.start.toFixed(2)}s-${w.end.toFixed(2)}s) ${w.word}`)
    .join("\n");

  return `Tu es un monteur documentaire expert en match-cut d'articles de presse (style Vox / Brut / Konbini).
On te donne une liste de mots horodatés extraits d'un extrait audio${referenceLyrics ? " ainsi que les vraies paroles de référence" : ""}.

Objectif :
1. Détermine un thème éditorial de presse cohérent en 2 ou 3 mots-clés propres (ex: "société jeunesse économie", "technologie futur IA")${customTheme ? ` (thème souhaité : "${customTheme}")` : ""}.
2. Regroupe les mots en séquences visuelles de 2 à 4 mots qui :
   - Ont un rythme fluide et lisible (~0.95s à 1.75s par plan, évite absolument les micro-plans < 0.45s qui clignotent trop vite).
   - Respectent toujours les vraies pauses vocales (> 0.35s) sans fusionner deux phrases séparées par un silence.
   - Correspondent à des expressions naturelles (ex : "l'appât du gain", "reine de mon palais", "monde d'aujourd'hui").
   - Sont couvrants et ordonnés (indices contigus de 0 à ${words.length - 1}, sans doublon).
3. Pour chaque coupe, fournis une "searchQuery" journalistique courte (en lien avec le thème global, sans mots vulgaires qui bloqueraient la recherche).

${referenceLyrics ? `Paroles de référence :\n${referenceLyrics.slice(0, 1500)}\n\n` : ""}Mots horodatés :
${indexed}

Réponds UNIQUEMENT en JSON valide de cette forme exacte :
{
  "theme": "2-3 mots clés éditoriaux",
  "cuts": [
    { "startIndex": 0, "endIndex": 2, "text": "le monde", "searchQuery": "\\"le monde\\" société actualité" }
  ]
}`;
}

function mapLlmPlanToSyncedWords(
  plan: LlmPlanJson,
  words: SyncedWordItem[],
  fallbackTheme: string
): EditorialPlanResult | null {
  if (!plan?.cuts || !Array.isArray(plan.cuts) || plan.cuts.length === 0) {
    return null;
  }

  const cuts: SyncedWordItem[] = [];
  const usedIds = new Set<string>();
  let minAllowedIdx = 0;

  for (let cutIdx = 0; cutIdx < plan.cuts.length; cutIdx++) {
    const c = plan.cuts[cutIdx];
    if (
      !c ||
      typeof c.startIndex !== "number" ||
      typeof c.endIndex !== "number" ||
      !Number.isFinite(c.startIndex) ||
      !Number.isFinite(c.endIndex)
    ) {
      continue;
    }

    const rawStart = Math.round(c.startIndex);
    const rawEnd = Math.round(c.endIndex);
    if (rawEnd < minAllowedIdx || rawStart >= words.length) continue;

    const sIdx = Math.max(minAllowedIdx, Math.min(words.length - 1, rawStart));
    const eIdx = Math.max(sIdx, Math.min(words.length - 1, rawEnd));
    minAllowedIdx = eIdx + 1;

    const first = words[sIdx];
    const last = words[eIdx];
    const text = (
      typeof c.text === "string" && c.text.trim()
        ? c.text
        : words.slice(sIdx, eIdx + 1).map((w) => w.word).join(" ")
    ).trim();
    if (!text) continue;

    const baseId = usedIds.has(first.id)
      ? `${first.id}_c${cutIdx}`
      : first.id;
    usedIds.add(baseId);

    cuts.push({
      id: baseId,
      word: text,
      start: first.start,
      end: Math.max(first.end, last.end),
      selected: true,
      rawTranscript: words
        .slice(sIdx, eIdx + 1)
        .map((w) => w.rawTranscript ?? w.word)
        .join(" "),
      searchQuery:
        typeof c.searchQuery === "string" && c.searchQuery.trim()
          ? c.searchQuery.trim().slice(0, 200)
          : undefined,
    });
  }

  if (cuts.length === 0) return null;
  return {
    theme:
      typeof plan.theme === "string" && plan.theme.trim()
        ? plan.theme.trim().slice(0, 120)
        : fallbackTheme,
    cuts,
    engine: "gemini",
  };
}

async function tryGeminiPlanner(
  apiKey: string,
  words: SyncedWordItem[],
  referenceLyrics?: string,
  customTheme?: string
): Promise<EditorialPlanResult | null> {
  try {
    const prompt = buildLlmPrompt(words, referenceLyrics, customTheme);
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(apiKey)}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: {
            responseMimeType: "application/json",
            temperature: 0.2,
          },
        }),
        signal: AbortSignal.timeout(15000),
      }
    );
    if (!res.ok) {
      console.warn(`[VoxCut Mini IA] Gemini HTTP ${res.status}, fallback local.`);
      return null;
    }
    const data = (await res.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    const rawJson = data.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!rawJson) return null;
    const parsed = JSON.parse(rawJson) as LlmPlanJson;
    const mapped = mapLlmPlanToSyncedWords(parsed, words, customTheme || "société actualité");
    return mapped ? { ...mapped, engine: "gemini" } : null;
  } catch (err) {
    console.warn("[VoxCut Mini IA] Erreur Gemini, fallback local :", err);
    return null;
  }
}

async function tryOpenAiCompatPlanner(
  provider: "groq" | "openai",
  apiKey: string,
  words: SyncedWordItem[],
  referenceLyrics?: string,
  customTheme?: string
): Promise<EditorialPlanResult | null> {
  try {
    const prompt = buildLlmPrompt(words, referenceLyrics, customTheme);
    const endpoint =
      provider === "groq"
        ? "https://api.groq.com/openai/v1/chat/completions"
        : "https://api.openai.com/v1/chat/completions";
    const model =
      provider === "groq" ? "llama-3.3-70b-versatile" : "gpt-4o-mini";

    const res = await fetch(endpoint, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model,
        temperature: 0.2,
        response_format: { type: "json_object" },
        messages: [{ role: "user", content: prompt }],
      }),
      signal: AbortSignal.timeout(15000),
    });
    if (!res.ok) {
      console.warn(`[VoxCut Mini IA] ${provider.toUpperCase()} HTTP ${res.status}, fallback local.`);
      return null;
    }
    const data = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const rawJson = data.choices?.[0]?.message?.content;
    if (!rawJson) return null;
    const parsed = JSON.parse(rawJson) as LlmPlanJson;
    const mapped = mapLlmPlanToSyncedWords(parsed, words, customTheme || "société actualité");
    return mapped ? { ...mapped, engine: provider } : null;
  } catch (err) {
    console.warn(`[VoxCut Mini IA] Erreur ${provider.toUpperCase()}, fallback local :`, err);
    return null;
  }
}

/**
 * Mini IA Editorial Planner:
 * Uses Gemini / Groq / OpenAI if an API key is configured, and falls back
 * seamlessly to the built-in zero-config local FR/EN Editorial AI Planner.
 */
export async function planEditorialCuts(params: {
  rawWords: SyncedWordItem[];
  referenceLyrics?: string;
  customTheme?: string;
  lang?: "fr" | "en";
}): Promise<EditorialPlanResult> {
  const { rawWords, referenceLyrics, customTheme, lang = "fr" } = params;
  if (rawWords.length === 0) {
    return {
      theme: customTheme || "société actualité",
      cuts: [],
      engine: "local-ai",
    };
  }

  const geminiKey = process.env.GEMINI_API_KEY?.trim();
  if (geminiKey) {
    const res = await tryGeminiPlanner(geminiKey, rawWords, referenceLyrics, customTheme);
    if (res) return res;
  }

  const groqKey = process.env.GROQ_API_KEY?.trim();
  if (groqKey) {
    const res = await tryOpenAiCompatPlanner("groq", groqKey, rawWords, referenceLyrics, customTheme);
    if (res) return res;
  }

  const openaiKey = process.env.OPENAI_API_KEY?.trim();
  if (openaiKey) {
    const res = await tryOpenAiCompatPlanner("openai", openaiKey, rawWords, referenceLyrics, customTheme);
    if (res) return res;
  }

  return runLocalMiniAiPlanner(rawWords, referenceLyrics, customTheme, lang);
}
