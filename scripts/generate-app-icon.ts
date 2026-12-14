import fs from "node:fs/promises";
import path from "node:path";
import { chromium } from "playwright";

/**
 * Generates a sharp 1024x1024 Warm Dark editorial app icon (`build/icon.png`)
 * that electron-builder automatically converts to .icns (macOS), .ico (Windows),
 * and PNG icon sets (Linux).
 */
async function main() {
  const outDir = path.resolve(process.cwd(), "build");
  await fs.mkdir(outDir, { recursive: true });
  const outPath = path.join(outDir, "icon.png");

  const svgHtml = `<!doctype html>
<html>
<head>
<style>
  * { margin: 0; padding: 0; box-sizing: border-box; }
  html, body { width: 1024px; height: 1024px; background: transparent; overflow: hidden; }
</style>
</head>
<body>
  <svg width="1024" height="1024" viewBox="0 0 1024 1024" xmlns="http://www.w3.org/2000/svg">
    <defs>
      <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="#1e1c1a"/>
        <stop offset="100%" stop-color="#100f0d"/>
      </linearGradient>
      <linearGradient id="paper" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="#f6f1e7"/>
        <stop offset="100%" stop-color="#e8e0d2"/>
      </linearGradient>
    </defs>

    <!-- Warm Dark rounded macOS/Win/Linux icon tile -->
    <rect x="44" y="44" width="936" height="936" rx="212" fill="url(#bg)"/>
    <rect x="48" y="48" width="928" height="928" rx="208" fill="none" stroke="rgba(239,233,222,0.12)" stroke-width="6"/>

    <!-- Subtle press paper sheet motif inside tile -->
    <rect x="192" y="196" width="640" height="632" rx="46" fill="url(#paper)"/>

    <!-- Abstract editorial newspaper lines -->
    <rect x="268" y="278" width="290" height="26" rx="13" fill="#161513" opacity="0.16"/>
    <rect x="268" y="330" width="488" height="22" rx="11" fill="#161513" opacity="0.12"/>
    <rect x="268" y="652" width="430" height="22" rx="11" fill="#161513" opacity="0.12"/>
    <rect x="268" y="704" width="320" height="22" rx="11" fill="#161513" opacity="0.10"/>

    <!-- Signature Stabilo highlighter stroke across the focal line -->
    <path d="M 244 438 C 390 426, 650 432, 782 424 L 770 594 C 636 602, 386 592, 236 598 Z" fill="#FFE838"/>

    <!-- Bold geometric editorial "V" monogram centered on the highlight -->
    <path d="M 382 414 L 444 414 L 512 564 L 580 414 L 642 414 L 542 622 L 482 622 Z" fill="#12110f"/>

    <!-- Crisp 2px-style bottom Stabilo signature bar -->
    <rect x="336" y="876" width="352" height="18" rx="9" fill="#FFE838"/>
  </svg>
</body>
</html>`;

  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({
      viewport: { width: 1024, height: 1024 },
      deviceScaleFactor: 1,
    });
    await page.setContent(svgHtml);
    await page.screenshot({
      path: outPath,
      type: "png",
      omitBackground: true,
    });
    console.log(`[VoxCut Icon] Générée : ${outPath}`);
  } finally {
    await browser.close();
  }
}

void main();
