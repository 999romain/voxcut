import fs from "node:fs/promises";
import path from "node:path";
import { installWhisperCpp } from "@remotion/install-whisper-cpp";

const WHISPER_CPP_VERSION = "1.5.5";

/**
 * Pre-builds/downloads only the tiny native whisper.cpp executable (~2-4 MB)
 * inside GitHub Actions CI so end-users never need Xcode, clang, make, or cmake.
 * The 466 MB ggml-small.bin model is NOT bundled — it downloads once on demand.
 */
async function main() {
  const whisperDir = path.resolve(process.cwd(), "data", "whisper.cpp");
  await fs.mkdir(whisperDir, { recursive: true });
  console.log(
    `[VoxCut CI] Préparation du binaire whisper.cpp v${WHISPER_CPP_VERSION} dans ${whisperDir}...`
  );
  await installWhisperCpp({
    to: whisperDir,
    version: WHISPER_CPP_VERSION,
    printOutput: true,
  });
  console.log("[VoxCut CI] Binaire whisper.cpp prêt.");
}

void main().catch((err) => {
  console.error("[VoxCut CI] Échec build whisper.cpp:", err);
  process.exit(1);
});
