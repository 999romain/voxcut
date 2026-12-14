import { inferEditorialTheme } from "../ai/editorialPlanner";

export interface SearchCandidate {
  url: string;
  title: string;
  snippet?: string;
  domain: string;
  provider: "serper" | "duckduckgo" | "bing-news" | "wikipedia";
  score: number;
}

const BLOCKED_DOMAINS = [
  "youtube.com",
  "youtu.be",
  "tiktok.com",
  "instagram.com",
  "facebook.com",
  "fb.com",
  "twitter.com",
  "x.com",
  "reddit.com",
  "linkedin.com",
  "pinterest.com",
  "pinterest.fr",
  "amazon.com",
  "amazon.fr",
  "ebay.com",
  "ebay.fr",
  "aliexpress.com",
  "dailymotion.com",
  "vimeo.com",
  "spotify.com",
  "apple.com",
  "apps.apple.com",
  "play.google.com",
  "maps.google.com",
  "translate.google.com",
  "duckduckgo.com",
  "bing.com",
  "google.com",
  "yahoo.com",
  "msn.com",
  // Strict hard-paywall or anti-bot domains that rarely render clean text
  "wsj.com",
  "ft.com",
  "nytimes.com",
  "bloomberg.com",
  "mediapart.fr",
  "letelegramme.fr",
  "larousse.fr",
  "linternaute.fr",
  "wordreference.com",
  "linguee.fr",
  "reverso.net",
  "wiktionary.org",
  "cnrtl.fr",
];

const PREFERRED_EDITORIAL_DOMAINS = [
  "francetvinfo.fr",
  "radiofrance.fr",
  "theconversation.com",
  "rfi.fr",
  "france24.com",
  "20minutes.fr",
  "ouest-france.fr",
  "lemonde.fr",
  "lefigaro.fr",
  "liberation.fr",
  "lesechos.fr",
  "leparisien.fr",
  "lepoint.fr",
  "numerama.com",
  "futura-sciences.com",
  "sciencesetavenir.fr",
  "courrierinternational.com",
  "huffingtonpost.fr",
  "bfmtv.com",
  "arte.tv",
  "slate.fr",
  "konbini.com",
  "lexpress.fr",
  "nouvelobs.com",
  "la-croix.com",
  "sudouest.fr",
  "theguardian.com",
  "bbc.com",
  "bbc.co.uk",
  "npr.org",
  "apnews.com",
  "reuters.com",
  "aljazeera.com",
  "wired.com",
  "theverge.com",
  "arstechnica.com",
  "nature.com",
  "scientificamerican.com",
  "fr.wikipedia.org",
  "en.wikipedia.org",
];

const USER_AGENT =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36";

function extractDomain(rawUrl: string): string | null {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return null;
    }
    const lowerPath = parsed.pathname.toLowerCase();
    if (
      lowerPath.endsWith(".pdf") ||
      lowerPath.endsWith(".doc") ||
      lowerPath.endsWith(".docx") ||
      lowerPath.endsWith(".ppt") ||
      lowerPath.endsWith(".xml") ||
      lowerPath.endsWith(".jpg") ||
      lowerPath.endsWith(".png") ||
      lowerPath.endsWith(".mp4")
    ) {
      return null;
    }
    return parsed.hostname.replace(/^www\./, "").toLowerCase();
  } catch {
    return null;
  }
}

function isDomainBlocked(domain: string): boolean {
  return BLOCKED_DOMAINS.some(
    (blocked) => domain === blocked || domain.endsWith(`.${blocked}`)
  );
}

function scoreCandidate(
  domain: string,
  title: string,
  word: string,
  provider: SearchCandidate["provider"]
): number {
  let score = 50;
  const isWiki = domain.includes("wikipedia.org");
  if (
    !isWiki &&
    PREFERRED_EDITORIAL_DOMAINS.some(
      (pref) => domain === pref || domain.endsWith(`.${pref}`)
    )
  ) {
    score += 48;
  }
  if (isWiki) {
    // Keep Wikipedia strictly as fallback behind real press/editorial journalism
    score -= 28;
  }
  if (provider === "serper") score += 24;
  if (provider === "bing-news") score += 26;
  if (provider === "duckduckgo") score += 16;

  // Strongly penalize disambiguation & random movie/album stubs unless relevant
  if (/\((homonymie|film|chanson|album|série|roman|épisode)\)/i.test(title)) {
    score -= 45;
  }

  const normTitle = title.toLowerCase();
  const normWord = word.toLowerCase().replace(/^l['’]|^d['’]/i, "");
  if (normWord.length >= 3 && normTitle.includes(normWord)) {
    score += 15;
  }

  return score;
}

function decodeHtmlEntities(text: string): string {
  return text
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#x27;/g, "'")
    .replace(/<[^>]+>/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Provider 1: Serper.dev (optional, when SERPER_API_KEY is configured)
 */
async function searchViaSerper(
  query: string,
  word: string,
  lang: "fr" | "en"
): Promise<SearchCandidate[]> {
  const apiKey = process.env.SERPER_API_KEY?.trim();
  if (!apiKey) return [];

  try {
    const res = await fetch("https://google.serper.dev/search", {
      method: "POST",
      headers: {
        "X-API-KEY": apiKey,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        q: query,
        gl: lang === "fr" ? "fr" : "us",
        hl: lang,
        num: 12,
      }),
      signal: AbortSignal.timeout(4000),
    });
    if (!res.ok) return [];
    const data = (await res.json()) as {
      organic?: Array<{ link?: string; title?: string; snippet?: string }>;
      news?: Array<{ link?: string; title?: string; snippet?: string }>;
    };

    const items = [...(data.news ?? []), ...(data.organic ?? [])];
    const results: SearchCandidate[] = [];
    for (const item of items) {
      if (!item.link) continue;
      const domain = extractDomain(item.link);
      if (!domain || isDomainBlocked(domain)) continue;
      const title = item.title?.trim() || domain;
      results.push({
        url: item.link,
        title,
        snippet: item.snippet,
        domain,
        provider: "serper",
        score: scoreCandidate(domain, title, word, "serper"),
      });
    }
    return results;
  } catch {
    return [];
  }
}

/**
 * Provider 2: DuckDuckGo HTML Search (frictionless, zero API key)
 */
async function searchViaDuckDuckGo(
  query: string,
  word: string,
  lang: "fr" | "en"
): Promise<SearchCandidate[]> {
  try {
    const params = new URLSearchParams({
      q: query,
      kl: lang === "fr" ? "fr-fr" : "us-en",
    });

    const res = await fetch(`https://html.duckduckgo.com/html/?${params}`, {
      headers: {
        "User-Agent": USER_AGENT,
        Accept: "text/html,application/xhtml+xml",
        "Accept-Language": lang === "fr" ? "fr-FR,fr;q=0.9,en;q=0.5" : "en-US,en;q=0.9",
      },
      signal: AbortSignal.timeout(4000),
    });
    if (!res.ok) return [];
    const html = await res.text();

    const results: SearchCandidate[] = [];
    // Match DuckDuckGo result anchor links: <a rel="nofollow" class="result__a" href="...">Title</a>
    const linkRegex =
      /<a[^>]*class="[^"]*result__a[^"]*"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi;
    let match: RegExpExecArray | null;

    while ((match = linkRegex.exec(html)) !== null && results.length < 15) {
      let href = decodeHtmlEntities(match[1]);
      const title = decodeHtmlEntities(match[2]);

      // Extract real target URL from DuckDuckGo redirect parameter uddg=...
      if (href.includes("uddg=")) {
        try {
          const wrapped = new URL(
            href.startsWith("//") ? `https:${href}` : href,
            "https://duckduckgo.com"
          );
          const target = wrapped.searchParams.get("uddg");
          if (target) href = target;
        } catch {
          continue;
        }
      } else if (href.startsWith("//")) {
        href = `https:${href}`;
      }

      const domain = extractDomain(href);
      if (!domain || isDomainBlocked(domain)) continue;

      results.push({
        url: href,
        title: title || domain,
        domain,
        provider: "duckduckgo",
        score: scoreCandidate(domain, title, word, "duckduckgo"),
      });
    }

    return results;
  } catch {
    return [];
  }
}

/**
 * Provider 3: Bing News RSS (frictionless real press/news articles, zero API key)
 */
async function searchViaBingNewsRss(
  query: string,
  word: string,
  lang: "fr" | "en"
): Promise<SearchCandidate[]> {
  try {
    const params = new URLSearchParams({
      q: query,
      format: "rss",
      mkt: lang === "fr" ? "fr-FR" : "en-US",
      setlang: lang,
    });
    const res = await fetch(
      `https://www.bing.com/news/search?${params.toString()}`,
      {
        headers: {
          "User-Agent": USER_AGENT,
          Accept: "application/rss+xml, application/xml, text/xml",
        },
        signal: AbortSignal.timeout(4000),
      }
    );
    if (!res.ok) return [];
    const xml = await res.text();

    const results: SearchCandidate[] = [];
    const itemRegex = /<item>([\s\S]*?)<\/item>/gi;
    let itemMatch: RegExpExecArray | null;

    while ((itemMatch = itemRegex.exec(xml)) !== null && results.length < 12) {
      const block = itemMatch[1];
      const titleMatch = block.match(/<title>([\s\S]*?)<\/title>/i);
      const linkMatch = block.match(/<link>([\s\S]*?)<\/link>/i);
      if (!linkMatch) continue;

      let href = decodeHtmlEntities(linkMatch[1]);
      // Unwrap Bing news redirect URLs (?url=https%3A%2F%2F...)
      try {
        const parsed = new URL(href);
        const unwrapped = parsed.searchParams.get("url");
        if (unwrapped) href = unwrapped;
      } catch {
        continue;
      }

      const domain = extractDomain(href);
      if (!domain || isDomainBlocked(domain)) continue;

      const title = titleMatch ? decodeHtmlEntities(titleMatch[1]) : domain;
      results.push({
        url: href,
        title,
        domain,
        provider: "bing-news",
        score: scoreCandidate(domain, title, word, "bing-news"),
      });
    }

    return results;
  } catch {
    return [];
  }
}

/**
 * Provider 4: Wikipedia MediaWiki Search API (always clean, fast, zero-paywall fallback)
 */
async function searchViaWikipedia(
  word: string,
  lang: "fr" | "en",
  themeHint?: string
): Promise<SearchCandidate[]> {
  try {
    const host = lang === "fr" ? "fr.wikipedia.org" : "en.wikipedia.org";
    const cleanWord = word.replace(/^l['’]|^d['’]/i, "").trim() || word;
    const primaryTheme = themeHint?.split(/\s+/)[0] || "";
    const srsearch = primaryTheme
      ? `"${cleanWord}" ${primaryTheme}`
      : `"${cleanWord}"`;

    const params = new URLSearchParams({
      action: "query",
      list: "search",
      srsearch,
      srlimit: "8",
      format: "json",
    });

    const res = await fetch(`https://${host}/w/api.php?${params.toString()}`, {
      headers: {
        "User-Agent": "VoxCutDocumentaryBot/1.0 (https://localhost)",
      },
      signal: AbortSignal.timeout(3000),
    });
    if (!res.ok) return [];

    const data = (await res.json()) as {
      query?: {
        search?: Array<{ title: string; snippet?: string }>;
      };
    };

    const hits = (data.query?.search ?? []).filter((hit) => {
      const t = hit.title.toLowerCase();
      const s = (hit.snippet || "").toLowerCase();
      // Reject disambiguation pages & unrelated film/album stubs
      if (t.includes("homonymie") || s.includes("homonymie") || s.includes("redirige ici")) {
        return false;
      }
      if (/\((film|chanson|album|série télévisée|mini-série)\)/i.test(hit.title)) {
        return false;
      }
      return true;
    });

    return hits.slice(0, 4).map((hit) => {
      const slug = encodeURIComponent(hit.title.replace(/ /g, "_"));
      const url = `https://${host}/wiki/${slug}`;
      return {
        url,
        title: `${hit.title} — Wikipédia`,
        snippet: hit.snippet ? decodeHtmlEntities(hit.snippet) : undefined,
        domain: host,
        provider: "wikipedia",
        score: scoreCandidate(host, hit.title, word, "wikipedia"),
      };
    });
  } catch {
    return [];
  }
}

export interface SearchOptions {
  word: string;
  customQuery?: string;
  contextHint?: string;
  editorialTheme?: string;
  lang: "fr" | "en";
  excludeUrls?: string[];
  preferDiverseDomains?: boolean;
}

/**
 * Searches multiple frictionless providers in parallel and returns ranked,
 * deduplicated editorial/press article URLs containing the target word.
 * Uses clean thematic keywords (never raw slang/lyrics) so press articles stay cohesive.
 */
export async function searchArticlesForWord(
  options: SearchOptions
): Promise<SearchCandidate[]> {
  const {
    word,
    customQuery,
    contextHint,
    editorialTheme,
    lang,
    excludeUrls = [],
  } = options;
  const cleanWord = word.trim();
  const excludedSet = new Set(excludeUrls.map((u) => u.trim()));

  const coreTerm = cleanWord.replace(/^l['’]|^d['’]/i, "").trim() || cleanWord;
  const cleanTheme =
    editorialTheme?.trim() ||
    (contextHint ? inferEditorialTheme(contextHint, lang) : "");
  const themeKeyword = cleanTheme.split(/\s+/).slice(0, 1).join(" ");

  const pressQuery = customQuery?.trim()
    ? customQuery.trim()
    : lang === "fr"
      ? `"${coreTerm}" ${themeKeyword}`.replace(/\s+/g, " ").trim()
      : `"${coreTerm}" ${themeKeyword}`.replace(/\s+/g, " ").trim();

  // Keep Bing News query clean and focused so journalism articles actually return results
  const newsQuery = customQuery?.trim()
    ? customQuery.trim()
    : `"${coreTerm}"`;

  const [serperRes, bingRes, ddgRes, wikiRes] = await Promise.all([
    searchViaSerper(pressQuery, cleanWord, lang),
    searchViaBingNewsRss(newsQuery, cleanWord, lang),
    searchViaDuckDuckGo(pressQuery, cleanWord, lang),
    searchViaWikipedia(cleanWord, lang, cleanTheme),
  ]);

  const combined = [...serperRes, ...bingRes, ...ddgRes, ...wikiRes];

  // Deduplicate by normalized URL and exclude previously tried URLs
  const seenUrls = new Set<string>();
  const filtered: SearchCandidate[] = [];

  for (const item of combined) {
    const normUrl = item.url.split("#")[0];
    if (seenUrls.has(normUrl) || excludedSet.has(item.url) || excludedSet.has(normUrl)) {
      continue;
    }
    seenUrls.add(normUrl);
    filtered.push(item);
  }

  // Sort by score descending, while slightly favoring domain diversity on top candidates
  filtered.sort((a, b) => b.score - a.score);

  if (options.preferDiverseDomains !== false) {
    const domainCounts = new Map<string, number>();
    const reordered: SearchCandidate[] = [];
    const overflow: SearchCandidate[] = [];

    for (const item of filtered) {
      const count = domainCounts.get(item.domain) ?? 0;
      if (count < 2) {
        domainCounts.set(item.domain, count + 1);
        reordered.push(item);
      } else {
        overflow.push(item);
      }
    }
    return [...reordered, ...overflow].slice(0, 14);
  }

  return filtered.slice(0, 14);
}
