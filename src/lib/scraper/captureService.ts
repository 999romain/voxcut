import fs from "node:fs/promises";
import path from "node:path";
import { chromium, type Browser, type BrowserContext } from "playwright";
import type { WordBoundingBox } from "@/types/project";
import { cleanPopupsAndOverlays } from "./popupCleaner";
import { locateAndCenterWord } from "./domLocator";
import { captureQueue } from "./queue";
import { searchArticlesForWord, type SearchCandidate } from "./search";
import { slugifyWord } from "./tokenizer";
import { extractAnchorKeyword } from "../audio/lyricsMatcher";

export const CAPTURE_VIEWPORT = { width: 1440, height: 810 };
export const CAPTURE_DPR = 3;

const AD_AND_TRACKER_PATTERNS = [
  "doubleclick.net",
  "googlesyndication.com",
  "googletagmanager.com",
  "google-analytics.com",
  "facebook.net",
  "taboola.com",
  "outbrain.com",
  "criteo.com",
  "adnxs.com",
  "rubiconproject.com",
  "pubmatic.com",
  "amazon-adsystem.com",
  "chartbeat.com",
  "scorecardresearch.com",
  "hotjar.com",
  "intercom.io",
];

// Persist shared browser across Next.js hot reloads in dev mode
const globalForBrowser = globalThis as typeof globalThis & {
  __voxcutBrowser?: Browser;
  __voxcutBrowserPromise?: Promise<Browser>;
};

async function getSharedBrowser(): Promise<Browser> {
  if (globalForBrowser.__voxcutBrowser?.isConnected()) {
    return globalForBrowser.__voxcutBrowser;
  }
  if (!globalForBrowser.__voxcutBrowserPromise) {
    globalForBrowser.__voxcutBrowserPromise = chromium
      .launch({
        headless: true,
        args: [
          "--disable-blink-features=AutomationControlled",
          "--disable-dev-shm-usage",
          "--no-sandbox",
          "--disable-setuid-sandbox",
          "--disable-gpu-sandbox",
          "--font-render-hinting=none",
        ],
      })
      .then((browser) => {
        globalForBrowser.__voxcutBrowser = browser;
        browser.on("disconnected", () => {
          globalForBrowser.__voxcutBrowser = undefined;
          globalForBrowser.__voxcutBrowserPromise = undefined;
        });
        return browser;
      })
      .catch((err) => {
        globalForBrowser.__voxcutBrowserPromise = undefined;
        throw err;
      });
  }
  return globalForBrowser.__voxcutBrowserPromise;
}

export async function closeSharedBrowser(): Promise<void> {
  if (globalForBrowser.__voxcutBrowser) {
    const b = globalForBrowser.__voxcutBrowser;
    globalForBrowser.__voxcutBrowser = undefined;
    globalForBrowser.__voxcutBrowserPromise = undefined;
    await b.close().catch(() => {});
  }
}

export interface CaptureWordParams {
  word: string;
  index: number;
  outputDir: string;
  lang: "fr" | "en";
  customQuery?: string;
  customUrl?: string;
  contextHint?: string;
  editorialTheme?: string;
  /** When true, requires an exact phrase match so callers can Auto-Split instead of highlighting an unrelated word */
  strictPhrase?: boolean;
  excludeUrls?: string[];
  onProgress?: (stage: "searching" | "capturing") => void;
}

export interface CaptureWordOutput {
  imageFilename: string;
  thumbnailFilename: string;
  metadataFilename: string;
  bbox: WordBoundingBox;
  matchedText: string;
  sourceUrl: string;
  sourceTitle: string;
  sourceDomain: string;
  contextSnippet: string;
  triedUrls: string[];
  capturedAt: string;
}

async function createCleanContext(
  browser: Browser,
  lang: "fr" | "en"
): Promise<BrowserContext> {
  const context = await browser.newContext({
    viewport: CAPTURE_VIEWPORT,
    deviceScaleFactor: CAPTURE_DPR,
    locale: lang === "fr" ? "fr-FR" : "en-US",
    timezoneId: lang === "fr" ? "Europe/Paris" : "America/New_York",
    userAgent:
      "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36",
    extraHTTPHeaders: {
      "Accept-Language":
        lang === "fr" ? "fr-FR,fr;q=0.9,en;q=0.6" : "en-US,en;q=0.9,fr;q=0.5",
    },
    bypassCSP: true,
    ignoreHTTPSErrors: true,
  });

  // Block ads, trackers, and heavy video/audio streams to speed up page loads
  await context.route("**/*", (route) => {
    const req = route.request();
    const type = req.resourceType();
    const url = req.url().toLowerCase();

    if (type === "media" || type === "websocket") {
      return route.abort();
    }
    if (AD_AND_TRACKER_PATTERNS.some((p) => url.includes(p))) {
      return route.abort();
    }
    return route.continue();
  });

  return context;
}

/**
 * Core Playwright service:
 * 1. Searches the web for relevant press/editorial articles containing `word`
 *    (or opens `customUrl` directly).
 * 2. Opens candidate pages inside a concurrency-limited HD Chromium context (1920x1080 @2x).
 * 3. Automatically dismisses cookie banners, CMP dialogs, and overlays.
 * 4. Finds the exact DOM occurrence via Range.getBoundingClientRect() and centers it.
 * 5. Saves the crisp 4K PNG screenshot + JSON metadata sidecar.
 */
export async function captureWordFromWeb(
  params: CaptureWordParams
): Promise<CaptureWordOutput> {
  const {
    word,
    index,
    outputDir,
    lang,
    customQuery,
    customUrl,
    contextHint,
    editorialTheme,
    strictPhrase = false,
    excludeUrls = [],
    onProgress,
  } = params;

  await fs.mkdir(outputDir, { recursive: true });

  onProgress?.("searching");

  let candidates: SearchCandidate[] = [];
  if (customUrl?.trim()) {
    try {
      const parsed = new URL(customUrl.trim());
      candidates = [
        {
          url: parsed.toString(),
          title: parsed.hostname,
          domain: parsed.hostname.replace(/^www\./, ""),
          provider: "duckduckgo",
          score: 100,
        },
      ];
    } catch {
      throw new Error(`URL personnalisée invalide : ${customUrl}`);
    }
  } else {
    candidates = await searchArticlesForWord({
      word,
      customQuery,
      contextHint,
      editorialTheme,
      lang,
      excludeUrls,
    });
  }

  const isMultiWord = word.trim().split(/\s+/).length >= 2;
  const allowAnchorFallback = !strictPhrase && isMultiWord;
  const anchorKeyword = allowAnchorFallback ? extractAnchorKeyword(word) : word;

  if (candidates.length === 0 && allowAnchorFallback && anchorKeyword !== word) {
    candidates = await searchArticlesForWord({
      word: anchorKeyword,
      customQuery,
      contextHint,
      editorialTheme,
      lang,
      excludeUrls,
    });
  }

  if (candidates.length === 0) {
    throw new Error(`Aucun article trouvé pour « ${word} ».`);
  }

  const triedUrls = new Set<string>(excludeUrls);

  return captureQueue.run(async () => {
    onProgress?.("capturing");

    const browser = await getSharedBrowser();
    const activeCandidates = [...candidates];
    let didFallbackSearch = false;
    const maxAttempts = strictPhrase ? Math.min(activeCandidates.length, 4) : 6;
    let lastError = "Mot introuvable dans les articles parcourus.";

    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      if (
        attempt >= 3 &&
        allowAnchorFallback &&
        anchorKeyword !== word &&
        !didFallbackSearch &&
        !customUrl
      ) {
        didFallbackSearch = true;
        const extra = await searchArticlesForWord({
          word: anchorKeyword,
          contextHint,
          editorialTheme,
          lang,
          excludeUrls: Array.from(triedUrls),
        });
        const existingSet = new Set(activeCandidates.map((c) => c.url));
        for (const item of extra) {
          if (!existingSet.has(item.url)) {
            activeCandidates.push(item);
          }
        }
      }

      const candidate = activeCandidates[attempt];
      if (!candidate) break;
      triedUrls.add(candidate.url);

      let context: BrowserContext | null = null;
      try {
        context = await createCleanContext(browser, lang);
        const page = await context.newPage();

        await page.addInitScript(() => {
          Object.defineProperty(navigator, "webdriver", {
            get: () => undefined,
          });
        });

        const response = await page.goto(candidate.url, {
          waitUntil: "domcontentloaded",
          timeout: 10000,
        });

        if (response && response.status() >= 400) {
          lastError = `HTTP ${response.status()} sur ${candidate.domain}`;
          continue;
        }

        await Promise.race([
          page.evaluate(() => document.fonts?.ready).catch(() => {}),
          page.waitForTimeout(900),
        ]);

        await cleanPopupsAndOverlays(page);

        let located = await locateAndCenterWord(page, word, CAPTURE_DPR);
        if (!located && allowAnchorFallback && anchorKeyword && anchorKeyword !== word) {
          located = await locateAndCenterWord(page, anchorKeyword, CAPTURE_DPR);
        }
        if (!located) {
          lastError = `Mot « ${word} » absent ou masqué sur ${candidate.domain}`;
          continue;
        }

        const prefix = String(index + 1).padStart(2, "0");
        const slug = slugifyWord(word);
        const uniqueSuffix = Date.now().toString(36).slice(-4);
        const imageFilename = `${prefix}-${slug}-${uniqueSuffix}.png`;
        const thumbnailFilename = `${prefix}-${slug}-${uniqueSuffix}-thumb.jpg`;
        const metadataFilename = `${prefix}-${slug}-${uniqueSuffix}.json`;

        const imagePath = path.join(outputDir, imageFilename);
        const thumbnailPath = path.join(outputDir, thumbnailFilename);
        const metadataPath = path.join(outputDir, metadataFilename);

        // Lossless 3x Retina PNG (4320x2430) for razor-sharp typography under 3x match-cut zoom
        await page.screenshot({
          path: imagePath,
          type: "png",
          fullPage: false,
          animations: "disabled",
        });

        // Fast lightweight cropped thumbnail centered on the word for snappy Filmstrip rendering
        const thumbW = Math.min(460, CAPTURE_VIEWPORT.width);
        const thumbH = Math.min(240, CAPTURE_VIEWPORT.height);
        const clipX = Math.max(
          0,
          Math.min(
            CAPTURE_VIEWPORT.width - thumbW,
            Math.round(located.bbox.x + located.bbox.width / 2 - thumbW / 2)
          )
        );
        const clipY = Math.max(
          0,
          Math.min(
            CAPTURE_VIEWPORT.height - thumbH,
            Math.round(located.bbox.y + located.bbox.height / 2 - thumbH / 2)
          )
        );
        await page.screenshot({
          path: thumbnailPath,
          type: "jpeg",
          quality: 72,
          scale: "css",
          clip: { x: clipX, y: clipY, width: thumbW, height: thumbH },
          animations: "disabled",
        });

        const finalUrl = page.url() || candidate.url;
        let finalDomain = candidate.domain;
        try {
          finalDomain = new URL(finalUrl).hostname.replace(/^www\./, "");
        } catch {
          // Keep candidate domain
        }

        const capturedAt = new Date().toISOString();
        const output: CaptureWordOutput = {
          imageFilename,
          thumbnailFilename,
          metadataFilename,
          bbox: located.bbox,
          matchedText: located.matchedText,
          sourceUrl: finalUrl,
          sourceTitle: located.pageTitle || candidate.title || finalDomain,
          sourceDomain: finalDomain,
          contextSnippet: located.contextSnippet,
          triedUrls: Array.from(triedUrls),
          capturedAt,
        };

        await fs.writeFile(
          metadataPath,
          JSON.stringify(
            {
              word,
              matchedText: output.matchedText,
              sourceUrl: output.sourceUrl,
              sourceTitle: output.sourceTitle,
              sourceDomain: output.sourceDomain,
              contextSnippet: output.contextSnippet,
              imageFilename: output.imageFilename,
              thumbnailFilename: output.thumbnailFilename,
              bbox: output.bbox,
              capturedAt: output.capturedAt,
            },
            null,
            2
          ),
          "utf-8"
        );

        return output;
      } catch (err) {
        lastError =
          err instanceof Error ? err.message : "Erreur de chargement Playwright";
      } finally {
        if (context) {
          await context.close().catch(() => {});
        }
      }
    }

    throw new Error(
      `Échec de capture pour « ${word} » après ${maxAttempts} articles (${lastError})`
    );
  });
}
