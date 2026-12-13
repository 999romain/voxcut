import type { Page } from "playwright";
import type { WordBoundingBox } from "@/types/project";

export interface LocatedWordResult {
  bbox: WordBoundingBox;
  matchedText: string;
  contextSnippet: string;
  pageTitle: string;
  score: number;
}

/**
 * Self-contained browser-side DOM walker script kept as a raw JS string so
 * bundlers (esbuild / tsx / SWC / Next.js) never inject Node-side helpers
 * like `__name(...)` into `page.evaluate()`.
 */
const BROWSER_LOCATOR_FN = `(async function ({ rawWord, dpr }) {
  const SKIP_TAGS = new Set([
    "SCRIPT", "STYLE", "NOSCRIPT", "SVG", "NAV", "HEADER", "FOOTER",
    "ASIDE", "FORM", "BUTTON", "SELECT", "OPTION", "TEXTAREA", "INPUT",
    "CODE", "PRE", "KBD", "SAMP", "IFRAME", "CANVAS"
  ]);

  const escapeRegex = (str) => str.replace(/[.*+?^$()|[\\]\\\\{}]/g, "\\\\$&");

  const buildFlexiblePattern = (phrase) => {
    const parts = phrase
      .trim()
      .split(/\\s+/)
      .map((part) => escapeRegex(part).replace(/['’\`ʼ]/g, "['’\`ʼ]"));
    const body = parts.join("\\\\s+");
    return new RegExp("(?<![\\\\p{L}\\\\p{N}])" + body + "(?![\\\\p{L}\\\\p{N}])", "giu");
  };

  const stripAccents = (str) =>
    str.normalize("NFD").replace(/[\\u0300-\\u036f]/g, "");

  const trimmed = rawWord.trim();
  const withoutElision = trimmed.replace(/^(l|d|qu|n|s|c|j)['’]/i, "").trim();

  const strategies = [
    { pattern: buildFlexiblePattern(trimmed), accentFold: false, bonus: 30 }
  ];

  if (
    withoutElision &&
    withoutElision.toLowerCase() !== trimmed.toLowerCase() &&
    withoutElision.length >= 3
  ) {
    strategies.push({
      pattern: buildFlexiblePattern(withoutElision),
      accentFold: false,
      bonus: 15
    });
  }

  const folded = stripAccents(trimmed);
  if (folded !== trimmed) {
    strategies.push({
      pattern: buildFlexiblePattern(folded),
      accentFold: true,
      bonus: 10
    });
  }

  const hasSkippedAncestor = (node) => {
    let cur = node.parentElement;
    while (cur && cur !== document.body) {
      if (SKIP_TAGS.has(cur.tagName)) return true;
      const role = cur.getAttribute("role");
      if (
        role === "navigation" ||
        role === "banner" ||
        role === "contentinfo" ||
        role === "dialog" ||
        role === "alertdialog" ||
        role === "menu" ||
        role === "note"
      ) {
        return true;
      }
      const cls = typeof cur.className === "string" ? cur.className : "";
      if (
        /\\b(hatnote|homonymie|bandeau-article|bandeau-niveau-information|ambox|infobox|navbox|toc|mw-editsection|reference|breadcrumbs?)\\b/i.test(
          cls
        )
      ) {
        return true;
      }
      cur = cur.parentElement;
    }
    return false;
  };

  const isElementVisible = (el) => {
    const style = window.getComputedStyle(el);
    if (
      style.display === "none" ||
      style.visibility === "hidden" ||
      parseFloat(style.opacity || "1") < 0.25
    ) {
      return false;
    }
    const rect = el.getBoundingClientRect();
    return rect.width >= 2 && rect.height >= 2;
  };

  const computeEditorialScore = (el, rect, strategyBonus) => {
    let score = strategyBonus;
    const style = window.getComputedStyle(el);
    const fontSize = parseFloat(style.fontSize || "16");

    if (
      el.closest(
        "article, main, [itemprop='articleBody'], .article-body, .article__content, .post-content, #mw-content-text, .story-body, .entry-content"
      )
    ) {
      score += 55;
    }

    const p = el.closest("p");
    const heading = el.closest("h1, h2, h3, blockquote");
    if (p) {
      score += 40;
      const pTextLen = (p.innerText || "").trim().length;
      if (pTextLen >= 100) score += 25;
      else if (pTextLen >= 45) score += 12;
      const pRect = p.getBoundingClientRect();
      if (pRect.width >= 320) score += 15;
    } else if (heading) {
      score += 22;
    }

    if (fontSize >= 15 && fontSize <= 26) score += 20;
    else if (fontSize > 26 && fontSize <= 48) score += 14;
    else if (fontSize < 12) score -= 25;

    if (rect.width < 12 || rect.height < 10) score -= 50;
    if (el.closest("a")) score -= 6;

    const docY = rect.top + window.scrollY;
    if (docY < 100) score -= 18;
    else if (docY >= 180 && docY <= 3500) score += 12;

    return score;
  };

  const candidates = [];
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);

  let textNode = walker.nextNode();
  let inspectedNodes = 0;

  while (textNode && inspectedNodes < 4000 && candidates.length < 40) {
    inspectedNodes++;
    const rawText = textNode.nodeValue || "";
    if (rawText.trim().length < 2) {
      textNode = walker.nextNode();
      continue;
    }

    const parent = textNode.parentElement;
    if (!parent || hasSkippedAncestor(textNode) || !isElementVisible(parent)) {
      textNode = walker.nextNode();
      continue;
    }

    for (const strat of strategies) {
      const searchSource = strat.accentFold ? stripAccents(rawText) : rawText;
      if (searchSource.length !== rawText.length) continue;

      strat.pattern.lastIndex = 0;
      const match = strat.pattern.exec(searchSource);
      if (!match) continue;

      const start = match.index;
      const end = start + match[0].length;

      try {
        const range = document.createRange();
        range.setStart(textNode, start);
        range.setEnd(textNode, end);

        const rects = Array.from(range.getClientRects()).filter(
          (r) => r.width > 1 && r.height > 1
        );
        if (rects.length === 0) continue;

        const primaryRect =
          rects.length === 1
            ? rects[0]
            : rects.reduce((best, r) => (r.width > best.width ? r : best), rects[0]);

        const multiLinePenalty = rects.length > 1 ? -35 : 0;
        const score =
          computeEditorialScore(parent, primaryRect, strat.bonus) + multiLinePenalty;

        candidates.push({
          node: textNode,
          start,
          end,
          matchedText: rawText.slice(start, end),
          score
        });
        break;
      } catch {
        // Ignore range errors
      }
    }

    textNode = walker.nextNode();
  }

  if (candidates.length === 0) {
    return null;
  }

  candidates.sort((a, b) => b.score - a.score);
  const best = candidates[0];

  const range = document.createRange();
  range.setStart(best.node, best.start);
  range.setEnd(best.node, best.end);

  const getBestRect = () => {
    const rects = Array.from(range.getClientRects()).filter(
      (r) => r.width > 1 && r.height > 1
    );
    if (rects.length === 0) {
      const fallback = range.getBoundingClientRect();
      return fallback.width > 1 && fallback.height > 1 ? fallback : null;
    }
    return rects.reduce(
      (widest, r) => (r.width > widest.width ? r : widest),
      rects[0]
    );
  };

  const initialRect = getBestRect();
  if (!initialRect) return null;

  const targetScrollY = Math.max(
    0,
    Math.round(
      initialRect.top + window.scrollY - window.innerHeight / 2 + initialRect.height / 2
    )
  );
  window.scrollTo({ top: targetScrollY, left: 0, behavior: "instant" });

  await new Promise((resolve) =>
    requestAnimationFrame(() => requestAnimationFrame(resolve))
  );

  let finalRect = getBestRect();
  if (!finalRect) return null;

  const centerX = Math.max(
    0,
    Math.min(window.innerWidth - 1, finalRect.left + finalRect.width / 2)
  );
  const centerY = Math.max(
    0,
    Math.min(window.innerHeight - 1, finalRect.top + finalRect.height / 2)
  );
  const stack = document.elementsFromPoint(centerX, centerY);
  const targetParent = best.node.parentElement;

  for (const topEl of stack) {
    if (!targetParent) break;
    if (
      topEl === targetParent ||
      topEl.contains(targetParent) ||
      targetParent.contains(topEl)
    ) {
      break;
    }
    const style = window.getComputedStyle(topEl);
    if (
      style.position === "fixed" ||
      style.position === "sticky" ||
      parseInt(style.zIndex || "0", 10) >= 10
    ) {
      topEl.style.setProperty("display", "none", "important");
    }
  }

  finalRect = getBestRect();
  if (!finalRect) return null;

  if (
    finalRect.left < 0 ||
    finalRect.top < 0 ||
    finalRect.right > window.innerWidth ||
    finalRect.bottom > window.innerHeight
  ) {
    return null;
  }

  const vw = window.innerWidth;
  const vh = window.innerHeight;

  const container =
    (best.node.parentElement &&
      best.node.parentElement.closest("p, h1, h2, h3, li, blockquote")) ||
    best.node.parentElement;
  const fullContext = ((container && container.textContent) || best.node.nodeValue || "")
    .replace(/\\s+/g, " ")
    .trim();
  const contextSnippet =
    fullContext.length > 220 ? fullContext.slice(0, 217) + "…" : fullContext;

  const x = Math.round(finalRect.left * 100) / 100;
  const y = Math.round(finalRect.top * 100) / 100;
  const width = Math.round(finalRect.width * 100) / 100;
  const height = Math.round(finalRect.height * 100) / 100;

  return {
    bbox: {
      x,
      y,
      width,
      height,
      imageWidth: vw,
      imageHeight: vh,
      deviceScaleFactor: dpr,
      nx: Number((x / vw).toFixed(6)),
      ny: Number((y / vh).toFixed(6)),
      nWidth: Number((width / vw).toFixed(6)),
      nHeight: Number((height / vh).toFixed(6))
    },
    matchedText: best.matchedText,
    contextSnippet,
    pageTitle: (document.title || "").trim(),
    score: best.score
  };
})`;

/**
 * Finds the best editorial occurrence of `targetWord` inside the live DOM
 * using TreeWalker + Range.getBoundingClientRect(), scrolls it smoothly to
 * the exact center of the HD viewport, clears any fixed overlays covering it,
 * and returns pixel-accurate coordinates for Remotion match-cut framing.
 */
export async function locateAndCenterWord(
  page: Page,
  targetWord: string,
  deviceScaleFactor = 2
): Promise<LocatedWordResult | null> {
  const payload = JSON.stringify({ rawWord: targetWord, dpr: deviceScaleFactor });
  const result = await page.evaluate(
    `${BROWSER_LOCATOR_FN}(${payload})`
  );
  return (result as LocatedWordResult | null) ?? null;
}
