import type { TokenMode } from "@/types/project";

const LEADING_CLITICS = new Set([
  // French short determiners / prepositions
  "le",
  "la",
  "les",
  "un",
  "une",
  "des",
  "de",
  "du",
  "au",
  "aux",
  "à",
  "en",
  "et",
  "ou",
  "ni",
  "par",
  "sur",
  "dans",
  "avec",
  "sans",
  "pour",
  "ce",
  "cet",
  "cette",
  "ces",
  "son",
  "sa",
  "ses",
  "mon",
  "ma",
  "mes",
  "notre",
  "nos",
  "leur",
  "leurs",
  // English short articles / prepositions
  "the",
  "a",
  "an",
  "of",
  "in",
  "to",
  "for",
  "on",
  "at",
  "by",
  "and",
  "or",
]);

function cleanEdgePunctuation(token: string): string {
  return token
    .replace(/^[\s.,;:!?«»"“”()[\]{}—–-]+/, "")
    .replace(/[\s.,;:!?«»"“”()[\]{}—–-]+$/, "")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Splits user input into an ordered list of words or short phrases to capture.
 * - "lines": splits on newlines, commas, semicolons, or pipes.
 * - "words": every individual word becomes a cut.
 * - "smart": if delimiters (comma/newline/semicolon/pipe) exist, uses them;
 *   otherwise groups short leading articles/prepositions with the following word
 *   (e.g. "le monde", "de demain") for punchier editorial match-cuts.
 */
export function tokenizeInput(input: string, mode: TokenMode = "smart"): string[] {
  const normalized = input.trim();
  if (!normalized) return [];

  if (mode === "lines") {
    return normalized
      .split(/[\n,;|]+/)
      .map(cleanEdgePunctuation)
      .filter(Boolean);
  }

  if (mode === "smart" && /[\n,;|]/.test(normalized)) {
    const segments = normalized
      .split(/[\n,;|]+/)
      .map(cleanEdgePunctuation)
      .filter(Boolean);
    if (segments.length >= 2) {
      return segments;
    }
  }

  const rawWords = normalized
    .split(/\s+/)
    .map(cleanEdgePunctuation)
    .filter(Boolean);

  if (mode === "words" || rawWords.length <= 2) {
    return rawWords;
  }

  // Smart editorial grouping: bind short leading clitics to the next word
  const grouped: string[] = [];
  let i = 0;
  while (i < rawWords.length) {
    const current = rawWords[i];
    const lower = current.toLowerCase();

    if (
      LEADING_CLITICS.has(lower) &&
      i + 1 < rawWords.length &&
      !LEADING_CLITICS.has(rawWords[i + 1].toLowerCase())
    ) {
      grouped.push(`${current} ${rawWords[i + 1]}`);
      i += 2;
      continue;
    }

    grouped.push(current);
    i += 1;
  }

  return grouped;
}

/**
 * Heuristic language detection (fr vs en) based on accents, common markers,
 * and French morphological cues. Defaults to "fr" when ambiguous.
 */
export function detectLanguage(text: string): "fr" | "en" {
  const lower = ` ${text.toLowerCase()} `;
  if (/[éèêëàâäîïôöùûüçœæ]/.test(lower)) {
    return "fr";
  }

  const enMarkers = [
    " the ",
    " and ",
    " with ",
    " from ",
    " that ",
    " this ",
    " are ",
    " was ",
    " were ",
    " will ",
    " about ",
    " into ",
    " artificial ",
    " tomorrow ",
    " world ",
    " future ",
    " transforms ",
  ];
  const frMarkers = [
    " le ",
    " la ",
    " les ",
    " des ",
    " une ",
    " dans ",
    " pour ",
    " avec ",
    " sur ",
    " l'",
    " d'",
    " qu'",
    " est ",
    " sont ",
    " demain ",
    " monde ",
    " artificielle ",
    " transforme ",
    " climat ",
  ];

  let enScore = 0;
  let frScore = 0;
  for (const m of enMarkers) if (lower.includes(m)) enScore++;
  for (const m of frMarkers) if (lower.includes(m)) frScore++;

  if (enScore > frScore) return "en";
  return "fr";
}

export function slugifyWord(word: string): string {
  return (
    word
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 32) || "word"
  );
}
