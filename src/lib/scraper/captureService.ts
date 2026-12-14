import fs from "node:fs/promises";
import path from "node:path";
import { chromium, type Browser, type BrowserContext } from "playwright";
import {
  assertSafePublicHttpUrl,
  isObviouslyUnsafeUrl,
} from "@/lib/security/httpGuards";
import type { WordBoundingBox } from "@/types/project";
import { resolvePlaywrightBrowserExecutable } from "./browserResolver";
import { cleanPopupsAndOverlays } from "./popupCleaner";
import { locateAndCenterWord, remeasureLocatedWord } from "./domLocator";
import { captureQueue } from "./queue";
import { searchArticlesForWord, type SearchCandidate } from "./search";
import { slugifyWord } from "./tokenizer";

export const CAPTURE_VIEWPORT = { width: 1440, height: 1080 };
export const CAPTURE_DPR = 2.5;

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
    const launchArgs = [
      "--disable-blink-features=AutomationControlled",
      "--disable-dev-shm-usage",
      "--font-render-hinting=none",
    ];
    // Keep Chromium OS sandbox enabled by default; allow explicit opt-out only for restricted containers
    if (process.env.VOXCUT_ALLOW_NO_SANDBOX === "1") {
      launchArgs.push("--no-sandbox", "--disable-setuid-sandbox");
    }

    const executablePath = resolvePlaywrightBrowserExecutable();
    globalForBrowser.__voxcutBrowserPromise = chromium
      .launch({
        headless: true,
        executablePath,
        args: launchArgs,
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

function withTimeout<T>(
  promise: Promise<T>,
  ms: number,
  message: string
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([
    promise,
    new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error(message)), ms);
    }),
  ]).finally(() => {
    if (timer) clearTimeout(timer);
  });
}

async function safeCloseContext(context: BrowserContext | null): Promise<void> {
  if (!context) return;
  await withTimeout(
    context.close().catch(() => {}),
    2500,
    "Context close timeout"
  ).catch(() => {});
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
  isSyntheticFallback?: boolean;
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
    colorScheme: "light",
    locale: lang === "fr" ? "fr-FR" : "en-US",
    timezoneId: lang === "fr" ? "Europe/Paris" : "America/New_York",
    userAgent:
      "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36",
    extraHTTPHeaders: {
      "Accept-Language":
        lang === "fr" ? "fr-FR,fr;q=0.9,en;q=0.6" : "en-US,en;q=0.9,fr;q=0.5",
    },
  });

  // Block ads, trackers, heavy streams, and any private/local SSRF redirect targets
  await context.route("**/*", (route) => {
    const req = route.request();
    const type = req.resourceType();
    const rawUrl = req.url();
    const url = rawUrl.toLowerCase();

    if (
      !url.startsWith("data:") &&
      !url.startsWith("about:") &&
      !url.startsWith("blob:") &&
      isObviouslyUnsafeUrl(rawUrl)
    ) {
      return route.abort("blockedbyclient");
    }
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
    const verified = await assertSafePublicHttpUrl(customUrl.trim());
    candidates = [
      {
        url: verified.toString(),
        title: verified.hostname,
        domain: verified.hostname.replace(/^www\./, ""),
        provider: "duckduckgo",
        score: 100,
      },
    ];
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

  if (candidates.length === 0 && strictPhrase) {
    throw new Error(`Aucun article trouvé pour « ${word} ».`);
  }

  const triedUrls = new Set<string>(excludeUrls);

  return captureQueue.run(async () => {
    onProgress?.("capturing");

    const browser = await getSharedBrowser();
    const activeCandidates = [...candidates];
    const maxAttempts = strictPhrase
      ? Math.min(activeCandidates.length, 4)
      : Math.min(activeCandidates.length, 5);
    let lastError = "Mot introuvable dans les articles parcourus.";
    const wordLoopStartedAt = Date.now();
    const WORD_BUDGET_MS = 22000;
    const ATTEMPT_TIMEOUT_MS = 12000;

    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      if (attempt > 0 && Date.now() - wordLoopStartedAt >= WORD_BUDGET_MS) {
        lastError = `Délai de recherche atteint pour « ${word} ».`;
        break;
      }

      const candidate = activeCandidates[attempt];
      if (!candidate) break;
      triedUrls.add(candidate.url);

      let context: BrowserContext | null = null;
      try {
        // Verify DNS & public IP before Chromium navigates to any candidate URL
        const safeCandidateUrl = await withTimeout(
          assertSafePublicHttpUrl(candidate.url),
          4000,
          `DNS trop lent sur ${candidate.domain}`
        );

        context = await createCleanContext(browser, lang);
        const activeContext = context;

        const attemptResult = await withTimeout(
          (async (): Promise<CaptureWordOutput | null> => {
            const page = await activeContext.newPage();
            page.setDefaultTimeout(6500);
            page.setDefaultNavigationTimeout(8500);
            page.on("dialog", (d) => {
              void d.dismiss().catch(() => {});
            });

            await page.addInitScript(() => {
              Object.defineProperty(navigator, "webdriver", {
                get: () => undefined,
              });
            });

            const response = await page.goto(safeCandidateUrl.toString(), {
              waitUntil: "domcontentloaded",
              timeout: 8000,
            });

            if (response && response.status() >= 400) {
              lastError = `HTTP ${response.status()} sur ${candidate.domain}`;
              return null;
            }

            await Promise.race([
              page.evaluate(() => document.fonts?.ready).catch(() => {}),
              page.waitForTimeout(800),
            ]);

            await cleanPopupsAndOverlays(page);

            // Require the COMPLETE target phrase on a single uncovered line (never highlight half a phrase!)
            const located = await locateAndCenterWord(page, word, CAPTURE_DPR);
            if (!located) {
              lastError = `Mot « ${word} » absent ou masqué sur ${candidate.domain}`;
              return null;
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

            // Lossless HiDPI PNG (3600x2700) with hard timeout so broken webfonts never stall the worker
            await page.screenshot({
              path: imagePath,
              type: "png",
              fullPage: false,
              animations: "disabled",
              timeout: 6500,
            });

            // Verify no late ad/font layout shift or delayed overlay covered the word during screenshot
            const postShotBbox = await remeasureLocatedWord(page, CAPTURE_DPR);
            if (!postShotBbox) {
              lastError = `Overlay tardif ou décalage sur ${candidate.domain}`;
              return null;
            }
            if (
              Math.abs(postShotBbox.x - located.bbox.x) > 3 ||
              Math.abs(postShotBbox.y - located.bbox.y) > 3 ||
              Math.abs(postShotBbox.height - located.bbox.height) > 3
            ) {
              located.bbox = postShotBbox;
              await page.screenshot({
                path: imagePath,
                type: "png",
                fullPage: false,
                animations: "disabled",
                timeout: 6500,
              });
            }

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
              timeout: 5000,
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
          })(),
          ATTEMPT_TIMEOUT_MS,
          `Délai dépassé (12s) sur ${candidate.domain}`
        );

        if (attemptResult) {
          return attemptResult;
        }
      } catch (err) {
        lastError =
          err instanceof Error ? err.message : "Erreur de chargement Playwright";
      } finally {
        await safeCloseContext(context);
      }
    }

    // Guaranteed editorial broadsheet fallback when strictPhrase is false and no live web article
    // matched (e.g. rap slang, contractions, or ad-libs) so a project NEVER ends up with broken red slots!
    if (!strictPhrase && !customUrl) {
      let fallbackCtx: BrowserContext | null = null;
      try {
        fallbackCtx = await createCleanContext(browser, lang);
        const page = await fallbackCtx.newPage();

        const esc = (s: string) =>
          s
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;");

        const themeHeader = (
          editorialTheme ||
          (lang === "fr" ? "CULTURE & SOCIÉTÉ" : "CULTURE & SOCIETY")
        )
          .toUpperCase()
          .slice(0, 42);
        const surroundingRaw = (contextHint || word).trim();

        // Wrap the exact target phrase in `white-space: nowrap` inside the broadsheet HTML
        // so it ALWAYS renders completely on a single line (never half-highlighted!)
        const escapedWord = esc(word);
        const targetIdx = surroundingRaw
          .toLowerCase()
          .indexOf(word.toLowerCase());
        let formattedQuoteHtml: string;
        if (targetIdx !== -1) {
          const before = esc(surroundingRaw.slice(0, targetIdx));
          const exact = esc(
            surroundingRaw.slice(targetIdx, targetIdx + word.length)
          );
          const after = esc(surroundingRaw.slice(targetIdx + word.length));
          formattedQuoteHtml = `${before}<span style="white-space:nowrap;">${exact}</span>${after}`;
        } else {
          formattedQuoteHtml = `${esc(surroundingRaw)} — <span style="white-space:nowrap;">${escapedWord}</span>`;
        }

        const html = `<!doctype html>
<html lang="${lang}">
<head>
<meta charset="utf-8" />
<style>
  * { box-sizing: border-box; }
  body {
    margin: 0;
    background: #f6f3ec;
    color: #161513;
    font-family: Georgia, "Times New Roman", Times, serif;
    line-height: 1.62;
  }
  .sheet {
    max-width: 820px;
    margin: 70px auto;
    padding: 46px 56px;
    background: #fbf9f4;
    border-top: 3px solid #161513;
    border-bottom: 1px solid #d7d2c6;
  }
  .kicker {
    display: flex;
    justify-content: space-between;
    font-family: -apple-system, BlinkMacSystemFont, "Helvetica Neue", sans-serif;
    font-size: 11px;
    letter-spacing: 0.14em;
    text-transform: uppercase;
    color: #5c574f;
    padding-bottom: 12px;
    border-bottom: 1px solid #ded9ce;
    margin-bottom: 24px;
  }
  h1 {
    font-size: 32px;
    line-height: 1.22;
    font-weight: 700;
    margin: 0 0 18px 0;
    letter-spacing: -0.015em;
  }
  .lead {
    font-size: 20px;
    color: #2b2926;
    margin: 0 0 22px 0;
    font-style: italic;
  }
  article p {
    font-size: 19px;
    margin: 0 0 18px 0;
    text-align: justify;
  }
</style>
</head>
<body>
  <div class="sheet">
    <div class="kicker">
      <span>CHRONIQUE · ${esc(themeHeader)}</span>
      <span>ÉDITION ARCHIVE</span>
    </div>
    <h1>${esc(lang === "fr" ? "Regards contemporains sur les mots de notre époque" : "Contemporary Voices and Modern Expressions")}</h1>
    <p class="lead">${esc(lang === "fr" ? "Analyse éditoriale des expressions qui marquent la culture actuelle et traversent les générations." : "An editorial look at the phrases defining modern culture across generations.")}</p>
    <article>
      <p>${esc(lang === "fr" ? "Dans le paysage culturel actuel, chaque formule résonne comme un marqueur générationnel. Comme le souligne cet extrait :" : "Across today's cultural landscape, certain phrases stand out as defining echoes of their era. As noted in this passage:")} « ${formattedQuoteHtml} ».</p>
      <p>${esc(lang === "fr" ? "Les observateurs de la presse et de la scène contemporaine relèvent la force immédiate de ces images, capables de condenser en quelques syllabes toute une époque." : "Critics and cultural observers point to the immediacy of these lines, condensing an entire moment into a handful of resonant words.")}</p>
    </article>
  </div>
</body>
</html>`;

        await page.setContent(html, { waitUntil: "load" });
        const located = await locateAndCenterWord(page, word, CAPTURE_DPR);

        if (located) {
          const prefix = String(index + 1).padStart(2, "0");
          const slug = slugifyWord(word);
          const uniqueSuffix = Date.now().toString(36).slice(-4);
          const imageFilename = `${prefix}-${slug}-${uniqueSuffix}.png`;
          const thumbnailFilename = `${prefix}-${slug}-${uniqueSuffix}-thumb.jpg`;
          const metadataFilename = `${prefix}-${slug}-${uniqueSuffix}.json`;

          const imagePath = path.join(outputDir, imageFilename);
          const thumbnailPath = path.join(outputDir, thumbnailFilename);
          const metadataPath = path.join(outputDir, metadataFilename);

          await page.screenshot({
            path: imagePath,
            type: "png",
            fullPage: false,
            animations: "disabled",
            timeout: 6000,
          });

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
            timeout: 5000,
          });

          const capturedAt = new Date().toISOString();
          const output: CaptureWordOutput = {
            imageFilename,
            thumbnailFilename,
            metadataFilename,
            bbox: located.bbox,
            matchedText: located.matchedText,
            sourceUrl: "",
            sourceTitle: `Carte éditoriale générée (aucun article web) — ${word}`,
            sourceDomain: "carte générée",
            isSyntheticFallback: true,
            contextSnippet: located.contextSnippet,
            triedUrls: Array.from(triedUrls),
            capturedAt,
          };

          await fs.writeFile(
            metadataPath,
            JSON.stringify({ word, ...output }, null, 2),
            "utf-8"
          );

          return output;
        }
      } catch {
        // Fall through to error if even local fallback fails
      } finally {
        await safeCloseContext(fallbackCtx);
      }
    }

    throw new Error(
      `Échec de capture pour « ${word} » après ${maxAttempts} articles (${lastError})`
    );
  });
}
