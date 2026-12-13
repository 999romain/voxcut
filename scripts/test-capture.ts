import path from "node:path";
import { captureWordFromWeb, closeSharedBrowser } from "../src/lib/scraper/captureService";
import { detectLanguage } from "../src/lib/scraper/tokenizer";

async function main() {
  const word = process.argv.slice(2).join(" ").trim() || "intelligence artificielle";
  const lang = detectLanguage(word);
  const outDir = path.join(process.cwd(), "data", "test-capture");

  console.log(`\n[VoxCut Test] Recherche et capture HD pour : "${word}" (${lang})`);
  const startedAt = Date.now();

  try {
    const result = await captureWordFromWeb({
      word,
      index: 0,
      outputDir: outDir,
      lang,
      onProgress: (stage) => console.log(`  -> Étape : ${stage}`),
    });

    const elapsed = ((Date.now() - startedAt) / 1000).toFixed(2);
    console.log(`\n[VoxCut Test] Capture réussie en ${elapsed}s !`);
    console.log(`  Image      : ${path.join(outDir, result.imageFilename)}`);
    console.log(`  JSON       : ${path.join(outDir, result.metadataFilename)}`);
    console.log(`  Article    : ${result.sourceTitle}`);
    console.log(`  Source URL : ${result.sourceUrl}`);
    console.log(`  Texte      : "${result.matchedText}"`);
    console.log(`  BBox (CSS) : x=${result.bbox.x}, y=${result.bbox.y}, w=${result.bbox.width}, h=${result.bbox.height}`);
    console.log(`  Contexte   : ${result.contextSnippet}\n`);
  } finally {
    await closeSharedBrowser();
  }
}

main().catch((err) => {
  console.error("[VoxCut Test] Erreur :", err);
  process.exit(1);
});
