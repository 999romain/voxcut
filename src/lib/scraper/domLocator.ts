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
 *
 * Guarantees:
 *  - Skips hidden, sr-only, clipped, carousel/figure, and hatnote elements
 *  - Requires multi-word phrases to sit cleanly on ONE single visual line
 *  - Verifies via `elementsFromPoint` across left/center/right that no <img>,
 *    carousel slide, or overlay obscures the actual text before accepting it
 */
const BROWSER_LOCATOR_FN = `(async function ({ rawWord, dpr }) {
  const SKIP_TAGS = new Set([
    "SCRIPT", "STYLE", "NOSCRIPT", "SVG", "NAV", "HEADER", "FOOTER",
    "ASIDE", "FORM", "BUTTON", "SELECT", "OPTION", "TEXTAREA", "INPUT",
    "CODE", "PRE", "KBD", "SAMP", "IFRAME", "CANVAS", "FIGURE", "FIGCAPTION"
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
  const isMultiWord = trimmed.split(/\\s+/).length >= 2;
  const withoutElision = trimmed
    .replace(/^(j['’]te|j['’]me|t['’]es|m['’]en|l|d|qu|n|s|c|j|t|m)['’]?\\s*/i, "")
    .trim();

  const strategies = [
    { pattern: buildFlexiblePattern(trimmed), accentFold: false, bonus: 35 }
  ];

  // Only drop leading elision on single words (never silently drop the first word of a multi-word phrase!)
  if (
    !isMultiWord &&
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
      if (cur.getAttribute("aria-hidden") === "true" || cur.hidden) return true;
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
        /\\b(hatnote|homonymie|bandeau-article|bandeau-niveau-information|ambox|infobox|navbox|toc|mw-editsection|reference|breadcrumbs?|sr-only|visually-hidden|screen-reader|carousel|slider|swiper|gallery|slideshow|lightbox|mega-?menu|drawer|modal|paywall|poool|didomi|newsletter|cookie-?banner)\\b/i.test(
          cls
        )
      ) {
        return true;
      }
      cur = cur.parentElement;
    }
    return false;
  };

  // Thorough visibility check walking ancestors (catches sr-only, clipped carousels, opacity:0 containers)
  const isElementAndRectVisible = (el, targetRect) => {
    let cur = el;
    while (cur && cur !== document.documentElement) {
      const style = window.getComputedStyle(cur);
      if (
        style.display === "none" ||
        style.visibility === "hidden" ||
        style.visibility === "collapse" ||
        parseFloat(style.opacity || "1") < 0.45
      ) {
        return false;
      }
      // Screen-reader / visually-hidden clipping tricks
      if (
        style.clip === "rect(0px, 0px, 0px, 0px)" ||
        style.clip === "rect(1px, 1px, 1px, 1px)" ||
        (style.clipPath && style.clipPath.includes("inset(50%"))
      ) {
        return false;
      }
      const ov = style.overflow + " " + style.overflowX + " " + style.overflowY;
      if (/hidden|clip/.test(ov)) {
        const cr = cur.getBoundingClientRect();
        if (cr.width <= 4 || cr.height <= 4) return false;
        if (targetRect) {
          // Ensure target text rect is genuinely inside its overflow-hidden container
          if (
            targetRect.right <= cr.left + 2 ||
            targetRect.left >= cr.right - 2 ||
            targetRect.bottom <= cr.top + 2 ||
            targetRect.top >= cr.bottom - 2
          ) {
            return false;
          }
        }
      }
      cur = cur.parentElement;
    }
    const rect = el.getBoundingClientRect();
    return rect.width >= 4 && rect.height >= 4;
  };

  // Filter out 1-2px browser rounding slivers from getClientRects() and check single-line integrity
  const getVisualLineRects = (range) => {
    const raw = Array.from(range.getClientRects()).filter(
      (r) => r.width >= 4 && r.height >= 6
    );
    if (raw.length <= 1) return raw;
    // Group rects on the same visual line (within 40% of line height)
    const lines = [];
    for (const r of raw) {
      const existing = lines.find(
        (l) => Math.abs(l.top - r.top) <= Math.max(4, r.height * 0.45)
      );
      if (existing) {
        existing.left = Math.min(existing.left, r.left);
        existing.right = Math.max(existing.right, r.right);
        existing.top = Math.min(existing.top, r.top);
        existing.bottom = Math.max(existing.bottom, r.bottom);
        existing.width = existing.right - existing.left;
        existing.height = existing.bottom - existing.top;
      } else {
        lines.push({
          left: r.left,
          right: r.right,
          top: r.top,
          bottom: r.bottom,
          width: r.width,
          height: r.height
        });
      }
    }
    return lines;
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
    if (!parent || hasSkippedAncestor(textNode)) {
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

        const lineRects = getVisualLineRects(range);
        // CRITICAL: Never accept a phrase split across 2 lines (would highlight only half the phrase!)
        if (lineRects.length !== 1) continue;

        const primaryRect = lineRects[0];
        if (!isElementAndRectVisible(parent, primaryRect)) continue;

        const score = computeEditorialScore(parent, primaryRect, strat.bonus);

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

  const isPointClearForTarget = (px, py, targetParent) => {
    const stack = document.elementsFromPoint(px, py);
    for (const topEl of stack) {
      if (
        topEl === targetParent ||
        topEl.contains(targetParent) ||
        targetParent.contains(topEl)
      ) {
        return true;
      }
      const style = window.getComputedStyle(topEl);
      if (
        style.pointerEvents === "none" &&
        parseFloat(style.opacity || "1") < 0.2
      ) {
        continue;
      }
      // Hide lingering fixed/sticky overlays blocking the text
      if (
        style.position === "fixed" ||
        style.position === "sticky" ||
        parseInt(style.zIndex || "0", 10) >= 20
      ) {
        topEl.style.setProperty("display", "none", "important");
        continue;
      }
      // A normal page element (e.g. carousel <img>, card cover, sibling box) is covering the text!
      return false;
    }
    return false;
  };

  // Try top 5 scored candidates in case the first one is covered by an image/carousel
  const maxCheck = Math.min(candidates.length, 5);
  for (let cIdx = 0; cIdx < maxCheck; cIdx++) {
    const cand = candidates[cIdx];
    const targetParent = cand.node.parentElement;
    if (!targetParent) continue;

    const range = document.createRange();
    range.setStart(cand.node, cand.start);
    range.setEnd(cand.node, cand.end);

    const initialLines = getVisualLineRects(range);
    if (initialLines.length !== 1) continue;
    const initialRect = initialLines[0];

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

    const finalLines = getVisualLineRects(range);
    if (finalLines.length !== 1) continue;
    const finalRect = finalLines[0];

    if (
      finalRect.left < 8 ||
      finalRect.top < 8 ||
      finalRect.right > window.innerWidth - 8 ||
      finalRect.bottom > window.innerHeight - 8
    ) {
      continue;
    }

    if (!isElementAndRectVisible(targetParent, finalRect)) continue;

    // Verify 3 horizontal probe points across the word are genuinely uncovered (no photo/carousel on top!)
    const midY = Math.max(1, Math.min(window.innerHeight - 2, finalRect.top + finalRect.height / 2));
    const leftX = Math.max(1, Math.min(window.innerWidth - 2, finalRect.left + Math.min(6, finalRect.width * 0.2)));
    const centerX = Math.max(1, Math.min(window.innerWidth - 2, finalRect.left + finalRect.width / 2));
    const rightX = Math.max(1, Math.min(window.innerWidth - 2, finalRect.right - Math.min(6, finalRect.width * 0.2)));

    // First pass hides fixed/sticky obstructions, second pass confirms the text is truly exposed
    isPointClearForTarget(centerX, midY, targetParent);
    const exposed =
      isPointClearForTarget(leftX, midY, targetParent) &&
      isPointClearForTarget(centerX, midY, targetParent) &&
      isPointClearForTarget(rightX, midY, targetParent);

    if (!exposed) {
      continue;
    }

    // Re-settle 2 frames AFTER hiding any sticky/fixed overlays and re-measure exact bbox!
    await new Promise((resolve) =>
      requestAnimationFrame(() => requestAnimationFrame(resolve))
    );

    const settledLines = getVisualLineRects(range);
    if (settledLines.length !== 1) continue;
    const settledRect = settledLines[0];

    if (
      settledRect.left < 8 ||
      settledRect.top < 8 ||
      settledRect.right > window.innerWidth - 8 ||
      settledRect.bottom > window.innerHeight - 8
    ) {
      continue;
    }

    // Save the exact live Range and parent so captureService can detect late CLS or popups after screenshot
    window.__voxcutTargetRange = range;
    window.__voxcutTargetParent = targetParent;

    const vw = window.innerWidth;
    const vh = window.innerHeight;

    const container =
      targetParent.closest("p, h1, h2, h3, li, blockquote") || targetParent;
    const fullContext = ((container && container.textContent) || cand.node.nodeValue || "")
      .replace(/\\s+/g, " ")
      .trim();
    const contextSnippet =
      fullContext.length > 220 ? fullContext.slice(0, 217) + "…" : fullContext;

    const x = Math.round(settledRect.left * 100) / 100;
    const y = Math.round(settledRect.top * 100) / 100;
    const width = Math.round(settledRect.width * 100) / 100;
    const height = Math.round(settledRect.height * 100) / 100;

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
      matchedText: cand.matchedText,
      contextSnippet,
      pageTitle: (document.title || "").trim(),
      score: cand.score
    };
  }

  return null;
})`;

/**
 * Finds the best editorial occurrence of `targetWord` inside the live DOM
 * using TreeWalker + Range.getBoundingClientRect(), ensures it sits on a single
 * visual line and is genuinely uncovered by images/carousels/modals, scrolls it
 * to the center of the viewport, and returns pixel-accurate coordinates.
 */
export async function locateAndCenterWord(
  page: Page,
  targetWord: string,
  deviceScaleFactor = 2
): Promise<LocatedWordResult | null> {
  const payload = JSON.stringify({ rawWord: targetWord, dpr: deviceScaleFactor });
  const result = await page.evaluate(`${BROWSER_LOCATOR_FN}(${payload})`);
  return (result as LocatedWordResult | null) ?? null;
}

const BROWSER_REMEASURE_FN = `((dpr) => {
  const range = window.__voxcutTargetRange;
  const targetParent = window.__voxcutTargetParent;
  if (!range) return null;
  const rects = Array.from(range.getClientRects()).filter((r) => r.width >= 2 && r.height >= 4);
  if (rects.length === 0) return null;
  let minX = rects[0].left;
  let minY = rects[0].top;
  let maxX = rects[0].right;
  let maxY = rects[0].bottom;
  for (let i = 1; i < rects.length; i++) {
    if (Math.abs(rects[i].top - rects[0].top) > Math.max(8, rects[0].height * 0.55)) {
      return null;
    }
    minX = Math.min(minX, rects[i].left);
    minY = Math.min(minY, rects[i].top);
    maxX = Math.max(maxX, rects[i].right);
    maxY = Math.max(maxY, rects[i].bottom);
  }
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  if (minX < 4 || minY < 4 || maxX > vw - 4 || maxY > vh - 4) return null;
  // Also verify no delayed popup/mega-menu appeared on top of the text during screenshot
  if (targetParent) {
    const midX = Math.max(1, Math.min(vw - 2, (minX + maxX) / 2));
    const midY = Math.max(1, Math.min(vh - 2, (minY + maxY) / 2));
    const topEl = document.elementFromPoint(midX, midY);
    if (
      topEl &&
      topEl !== targetParent &&
      !topEl.contains(targetParent) &&
      !targetParent.contains(topEl)
    ) {
      return null;
    }
  }
  const x = Math.round(minX * 100) / 100;
  const y = Math.round(minY * 100) / 100;
  const width = Math.round((maxX - minX) * 100) / 100;
  const height = Math.round((maxY - minY) * 100) / 100;
  return {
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
  };
})`;

/**
 * Re-reads the exact live DOM Range coordinates right after screenshot to detect
 * any late layout shift (lazy ad banner, webfont swap, sticky bar collapse).
 */
export async function remeasureLocatedWord(
  page: Page,
  deviceScaleFactor = 2
): Promise<WordBoundingBox | null> {
  const result = await page.evaluate(
    `${BROWSER_REMEASURE_FN}(${JSON.stringify(deviceScaleFactor)})`
  );
  return (result as WordBoundingBox | null) ?? null;
}
