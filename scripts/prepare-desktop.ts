import { execFileSync } from "node:child_process";
import fs from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import { bundle } from "@remotion/bundler";

const ROOT = process.cwd();
const NEXT_DESKTOP_DIR = path.join(ROOT, ".next-desktop");
const DESKTOP_DIST = path.join(ROOT, "desktop-dist");
const SERVER_DIR = path.join(DESKTOP_DIST, "server");
const REMOTION_BUNDLE_DIR = path.join(DESKTOP_DIST, "remotion-bundle");
const WHISPER_STAGE_DIR = path.join(DESKTOP_DIST, "whisper");

function runNpmBin(bin: string, args: string[], extraEnv?: Record<string, string>) {
  const binName = process.platform === "win32" ? `${bin}.cmd` : bin;
  const localBin = path.join(ROOT, "node_modules", ".bin", binName);
  const cmd = existsSync(localBin) ? localBin : binName;
  execFileSync(cmd, args, {
    cwd: ROOT,
    stdio: "inherit",
    shell: process.platform === "win32",
    env: {
      ...process.env,
      ...extraEnv,
    },
  });
}

async function copyPackageWithDeps(
  pkgNames: string[],
  srcNodeModules: string,
  destNodeModules: string,
  forceOverwriteRoot = false
) {
  const visited = new Set<string>();
  const rootSet = new Set(pkgNames);
  const queue = [...pkgNames];

  while (queue.length > 0) {
    const pkgName = queue.shift()!;
    if (visited.has(pkgName)) continue;
    visited.add(pkgName);

    const srcDir = path.join(srcNodeModules, ...pkgName.split("/"));
    if (!existsSync(srcDir)) continue;

    const destDir = path.join(destNodeModules, ...pkgName.split("/"));
    const shouldForce = forceOverwriteRoot && rootSet.has(pkgName);
    if (shouldForce || !existsSync(destDir)) {
      await fs.mkdir(path.dirname(destDir), { recursive: true });
      await fs.cp(srcDir, destDir, {
        recursive: true,
        dereference: true,
        force: true,
      });
    }

    try {
      const rawPkg = await fs.readFile(path.join(srcDir, "package.json"), "utf-8");
      const parsed = JSON.parse(rawPkg) as {
        dependencies?: Record<string, string>;
        optionalDependencies?: Record<string, string>;
      };
      for (const dep of Object.keys(parsed.dependencies ?? {})) {
        if (!visited.has(dep)) queue.push(dep);
      }
      for (const dep of Object.keys(parsed.optionalDependencies ?? {})) {
        if (!visited.has(dep)) queue.push(dep);
      }
    } catch {
      // Ignore packages without readable package.json
    }
  }
}

async function main() {
  console.log("[VoxCut Desktop] 1/5 — Vérification de l'icône d'application...");
  const iconPath = path.join(ROOT, "build", "icon.png");
  if (!existsSync(iconPath)) {
    runNpmBin("tsx", ["scripts/generate-app-icon.ts"]);
  }

  console.log("[VoxCut Desktop] 2/5 — Build Next.js standalone (.next-desktop)...");
  await fs.rm(NEXT_DESKTOP_DIR, { recursive: true, force: true });
  await fs.rm(DESKTOP_DIST, { recursive: true, force: true });
  runNpmBin("next", ["build"], { VOXCUT_STANDALONE: "1" });

  console.log("[VoxCut Desktop] 3/5 — Assemblage du serveur standalone...");
  const standaloneDir = path.join(NEXT_DESKTOP_DIR, "standalone");
  await fs.mkdir(SERVER_DIR, { recursive: true });
  const skipTopLevel = new Set([
    "data",
    "dist",
    "desktop-dist",
    "docs",
    "build",
    "electron",
  ]);
  await fs.cp(standaloneDir, SERVER_DIR, {
    recursive: true,
    dereference: true,
    filter: (src) => {
      const rel = path.relative(standaloneDir, src);
      if (!rel) return true;
      const firstSeg = rel.split(path.sep)[0];
      return !skipTopLevel.has(firstSeg);
    },
  });

  // Next.js standalone requires static assets & public/ copied alongside server.js
  await fs.cp(
    path.join(NEXT_DESKTOP_DIR, "static"),
    path.join(SERVER_DIR, ".next-desktop", "static"),
    { recursive: true }
  );
  await fs.cp(path.join(ROOT, "public"), path.join(SERVER_DIR, "public"), {
    recursive: true,
  });

  // Never package local dev user data or build caches inside the desktop installer
  for (const unwanted of ["data", "dist", "desktop-dist", "docs", "build", "electron"]) {
    const p = path.join(SERVER_DIR, unwanted);
    if (existsSync(p)) {
      await fs.rm(p, { recursive: true, force: true });
    }
  }

  // Ensure externalized server packages (Playwright, Remotion renderer/compositor/FFmpeg, Whisper) are copied WITH binaries
  const srcNm = path.join(ROOT, "node_modules");
  const destNm = path.join(SERVER_DIR, "node_modules");
  const remotionScope = path.join(srcNm, "@remotion");
  const compositorPkgs: string[] = [];
  if (existsSync(remotionScope)) {
    for (const entry of await fs.readdir(remotionScope)) {
      if (entry.startsWith("compositor-")) {
        compositorPkgs.push(`@remotion/${entry}`);
      }
    }
  }

  await copyPackageWithDeps(
    [
      "playwright",
      "playwright-core",
      "@remotion/renderer",
      "@remotion/install-whisper-cpp",
      "@remotion/captions",
      "remotion",
      ...compositorPkgs,
    ],
    srcNm,
    destNm,
    true
  );

  // Strip unused dev/build-only packages if Next.js traced any of them
  for (const stripPkg of [
    "electron",
    "electron-builder",
    "app-builder-bin",
    "typescript",
    "webpack",
    "@remotion/studio",
    "@remotion/codemods",
    ".remotion",
  ]) {
    const p = path.join(destNm, ...stripPkg.split("/"));
    if (existsSync(p)) {
      await fs.rm(p, { recursive: true, force: true });
    }
  }

  // Sanity check: ensure Next.js runtime AND native FFmpeg binary are genuinely bundled
  if (!existsSync(path.join(destNm, "next", "package.json"))) {
    throw new Error(`Module Next.js incomplet dans ${destNm}/next (package.json manquant).`);
  }
  const expectedFfmpeg = process.platform === "win32" ? "ffmpeg.exe" : "ffmpeg";
  const hasFfmpeg = compositorPkgs.some((pkg) =>
    existsSync(path.join(destNm, ...pkg.split("/"), expectedFfmpeg))
  );
  if (!hasFfmpeg) {
    throw new Error(
      `Binaire FFmpeg introuvable dans ${destNm}/@remotion/compositor-*`
    );
  }

  console.log("[VoxCut Desktop] 4/5 — Pré-bundling Remotion (export 0s startup)...");
  const builtBundle = await bundle({
    entryPoint: path.join(ROOT, "src", "remotion", "index.ts"),
    outDir: REMOTION_BUNDLE_DIR,
    webpackOverride: (config) => ({
      ...config,
      resolve: {
        ...config.resolve,
        alias: {
          ...(config.resolve?.alias ?? {}),
          "@": path.resolve(ROOT, "src"),
        },
      },
    }),
  });
  console.log(`[VoxCut Desktop] Bundle Remotion prêt : ${builtBundle}`);

  console.log("[VoxCut Desktop] 5/5 — Copie du binaire whisper.cpp (si présent)...");
  const localWhisperDir = path.join(ROOT, "data", "whisper.cpp");
  await fs.mkdir(WHISPER_STAGE_DIR, { recursive: true });
  if (existsSync(localWhisperDir)) {
    const allowedFiles = new Set([
      "main",
      "main.exe",
      "whisper-cli",
      "whisper-cli.exe",
      "ggml-metal.metal",
      "default.metallib",
      "whisper.dll",
      "ggml.dll",
      "SDL2.dll",
    ]);
    let copied = 0;
    for (const entry of await fs.readdir(localWhisperDir, { withFileTypes: true })) {
      if (!entry.isFile()) continue;
      if (
        allowedFiles.has(entry.name) ||
        entry.name.endsWith(".dll") ||
        entry.name.endsWith(".dylib") ||
        entry.name.endsWith(".so")
      ) {
        const src = path.join(localWhisperDir, entry.name);
        const dst = path.join(WHISPER_STAGE_DIR, entry.name);
        await fs.copyFile(src, dst);
        if (process.platform !== "win32" && (entry.name === "main" || entry.name === "whisper-cli")) {
          await fs.chmod(dst, 0o755);
        }
        copied++;
      }
    }
    console.log(`[VoxCut Desktop] ${copied} fichier(s) whisper.cpp embarqué(s).`);
  } else {
    console.log("[VoxCut Desktop] Aucun binaire whisper.cpp pré-compilé trouvé (téléchargement au 1er lancement).");
  }

  console.log("[VoxCut Desktop] Préparation terminée -> desktop-dist/");
}

void main().catch((err) => {
  console.error("[VoxCut Desktop] Erreur de préparation :", err);
  process.exit(1);
});
