import fs from "node:fs/promises";
import { existsSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { bundle } from "@remotion/bundler";
import {
  openBrowser,
  renderMedia,
  selectComposition,
} from "@remotion/renderer";
import { chromium } from "playwright";
import type {
  ExportQuality,
  MatchCutCompositionProps,
  ProjectData,
} from "@/types/project";
import {
  buildRenderAssetUrl,
  getRendersDir,
  loadProject,
  mutateProject,
} from "../storage/projectStore";

const globalForRemotion = globalThis as typeof globalThis & {
  __voxcutServeUrl?: string;
  __voxcutBundleKey?: string;
  __voxcutBundlePromise?: Promise<string>;
  __voxcutActiveRenders?: Set<string>;
};

const activeRenders =
  globalForRemotion.__voxcutActiveRenders ??
  (globalForRemotion.__voxcutActiveRenders = new Set<string>());

export function isRenderActiveInProcess(projectId: string): boolean {
  return activeRenders.has(projectId);
}

function resolveRemotionBrowser(): {
  browserExecutable?: string;
  chromeMode: "headless-shell" | "chrome-for-testing";
} {
  const platformVariants: Array<{ folder: string; binary: string }> =
    process.platform === "darwin"
      ? process.arch === "arm64"
        ? [{ folder: "mac-arm64", binary: "chrome-headless-shell" }]
        : [{ folder: "mac-x64", binary: "chrome-headless-shell" }]
      : process.platform === "win32"
        ? [
            { folder: "win64", binary: "chrome-headless-shell.exe" },
            { folder: "win32", binary: "chrome-headless-shell.exe" },
          ]
        : [
            { folder: "linux64", binary: "chrome-headless-shell" },
            { folder: "linux-arm64", binary: "chrome-headless-shell" },
          ];

  for (const variant of platformVariants) {
    const remotionHeadless = path.join(
      process.cwd(),
      "node_modules",
      ".remotion",
      "chrome-headless-shell",
      variant.folder,
      `chrome-headless-shell-${variant.folder}`,
      variant.binary
    );
    if (existsSync(remotionHeadless)) {
      return {
        browserExecutable: remotionHeadless,
        chromeMode: "headless-shell",
      };
    }
  }

  try {
    const pwExec = chromium.executablePath();
    if (pwExec && existsSync(pwExec)) {
      return {
        browserExecutable: pwExec,
        chromeMode: "chrome-for-testing",
      };
    }
  } catch {
    // Fallback to Remotion's default discovery
  }

  return { chromeMode: "headless-shell" };
}

async function getRemotionSourceKey(): Promise<string> {
  const remotionDir = path.join(process.cwd(), "src", "remotion");
  const files = [
    "index.ts",
    "Root.tsx",
    "MatchCutComposition.tsx",
    "WordHighlightSequence.tsx",
    "PaperGrainOverlay.tsx",
    "IntroTitleCard.tsx",
    "TiktokSafeZoneOverlay.tsx",
  ];
  const stats = await Promise.all(
    files.map(async (f) => {
      try {
        const s = await fs.stat(path.join(remotionDir, f));
        return `${f}:${s.mtimeMs}`;
      } catch {
        return f;
      }
    })
  );
  return stats.join("|");
}

async function getRemotionBundle(): Promise<string> {
  const sourceKey = await getRemotionSourceKey();
  if (
    globalForRemotion.__voxcutServeUrl &&
    globalForRemotion.__voxcutBundleKey === sourceKey
  ) {
    return globalForRemotion.__voxcutServeUrl;
  }

  if (globalForRemotion.__voxcutBundleKey !== sourceKey) {
    globalForRemotion.__voxcutServeUrl = undefined;
    globalForRemotion.__voxcutBundlePromise = undefined;
    globalForRemotion.__voxcutBundleKey = sourceKey;
  }

  if (!globalForRemotion.__voxcutBundlePromise) {
    const entryPoint = path.join(process.cwd(), "src", "remotion", "index.ts");

    globalForRemotion.__voxcutBundlePromise = bundle({
      entryPoint,
      webpackOverride: (config) => ({
        ...config,
        resolve: {
          ...config.resolve,
          alias: {
            ...(config.resolve?.alias ?? {}),
            "@": path.resolve(process.cwd(), "src"),
          },
        },
      }),
    })
      .then((serveUrl) => {
        globalForRemotion.__voxcutServeUrl = serveUrl;
        return serveUrl;
      })
      .catch((err) => {
        globalForRemotion.__voxcutBundlePromise = undefined;
        throw err;
      });
  }

  return globalForRemotion.__voxcutBundlePromise;
}

function buildExportFilenames(
  project: ProjectData,
  quality: ExportQuality
): { outputFilename: string; downloadName: string } {
  const artist = project.settings.introTitle?.artist?.trim() ?? "";
  const track = project.settings.introTitle?.trackTitle?.trim() ?? "";
  const rawLabel =
    artist && track
      ? `${artist} - ${track}`
      : track ||
        (project.audio?.originalName || project.inputText || "voxcut")
          .replace(/\.[^.]+$/, "")
          .replace(/^SpotiDownloader\.com\s*-\s*/i, "")
          .trim();

  const cleanDisplay = rawLabel
    .replace(/[\\/:*?"<>|]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 56) || "VoxCut";

  const formatTag = project.settings.format === "9:16" ? "9x16" : "16x9";
  const qualityTag = quality === "draft" ? "720p" : "1080p";
  const downloadName = `${cleanDisplay} (${formatTag} ${qualityTag}).mp4`;

  const slug = cleanDisplay
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40) || "voxcut";

  const suffix = Date.now().toString(36).slice(-4);
  const outputFilename = `${slug}-${formatTag}-${qualityTag}-${suffix}.mp4`;

  return { outputFilename, downloadName };
}

/**
 * Triggers a background server-side MP4 (H.264) render via @remotion/renderer
 * supporting both ultra-fast 720p 30fps Draft and full 1080p HD export.
 */
export async function startProjectMp4Render(
  projectId: string,
  assetBaseUrl: string,
  quality: ExportQuality = "hd"
): Promise<void> {
  // Acquire lock synchronously BEFORE any await to prevent concurrent double-render races
  if (activeRenders.has(projectId)) {
    return;
  }
  activeRenders.add(projectId);

  let project: Awaited<ReturnType<typeof loadProject>>;
  try {
    project = await loadProject(projectId);
    if (!project) {
      throw new Error("Projet introuvable.");
    }

    const readyWords = project.words.filter(
      (w) => w.status === "ready" && w.imageUrl && w.bbox
    );
    if (readyWords.length === 0) {
      throw new Error("Aucune capture prête à rendre.");
    }

    await mutateProject(projectId, (p) => {
      p.render = {
        status: "bundling",
        progress: 4,
        quality,
        startedAt: new Date().toISOString(),
        error: undefined,
      };
    });
  } catch (err) {
    activeRenders.delete(projectId);
    throw err;
  }

  void (async () => {
    try {
      console.log(`[VoxCut Render] Bundling Remotion pour ${projectId}...`);
      const serveUrl = await getRemotionBundle();

      await mutateProject(projectId, (p) => {
        p.render.status = "bundling";
        p.render.progress = 8;
      });

      const freshProject = (await loadProject(projectId)) ?? project;
      const isDraft = quality === "draft";
      const effectiveSettings = isDraft
        ? { ...freshProject.settings, fps: 30 as const }
        : freshProject.settings;
      const inputProps: MatchCutCompositionProps = {
        words: freshProject.words,
        settings: effectiveSettings,
        mode: freshProject.mode ?? "text",
        audio: freshProject.audio,
        assetBaseUrl,
        showCrosshair: false,
        showTiktokSafeZone: false,
      };

      const renderStartMs = Date.now();
      const browserOpts = resolveRemotionBrowser();
      const chromiumOptions =
        process.platform === "darwin" ? { gl: "angle" as const } : undefined;

      // Open one headless browser and reuse it for both metadata & frame rendering
      const browser = await openBrowser("chrome", {
        browserExecutable: browserOpts.browserExecutable,
        chromeMode: browserOpts.chromeMode,
        chromiumOptions,
      });

      try {
        const composition = await selectComposition({
          serveUrl,
          id: "MatchCutVideo",
          inputProps: inputProps as unknown as Record<string, unknown>,
          puppeteerInstance: browser,
        });

        const rendersDir = getRendersDir(projectId);
        await fs.mkdir(rendersDir, { recursive: true });
        const { outputFilename, downloadName } = buildExportFilenames(
          freshProject,
          quality
        );
        const outputPath = path.join(rendersDir, outputFilename);

        await mutateProject(projectId, (p) => {
          p.render.status = "rendering";
          p.render.progress = 12;
        });

        let lastReportedProgress = 12;
        const envConcurrency = Number(process.env.VOXCUT_RENDER_CONCURRENCY);
        const renderConcurrency =
          Number.isFinite(envConcurrency) && envConcurrency >= 1
            ? Math.min(12, Math.floor(envConcurrency))
            : Math.max(4, Math.min(10, os.cpus().length - 1));

        const renderScale = isDraft ? 2 / 3 : 1;
        const outW = Math.round(composition.width * renderScale);
        const outH = Math.round(composition.height * renderScale);

        console.log(
          `[VoxCut Render] Rendu ${quality.toUpperCase()} ${outW}x${outH} (${composition.durationInFrames} frames @ ${composition.fps}fps, concurrency=${renderConcurrency}, gl=${chromiumOptions?.gl ?? "default"}, hwAccel=if-possible)...`
        );

        await renderMedia({
          composition,
          serveUrl,
          scale: renderScale,
          codec: "h264",
          pixelFormat: "yuv420p",
          hardwareAcceleration: "if-possible",
          videoBitrate: isDraft ? "6M" : "14M",
          imageFormat: "jpeg",
          jpegQuality: isDraft ? 85 : 95,
          concurrency: renderConcurrency,
          chromiumOptions,
          puppeteerInstance: browser,
          outputLocation: outputPath,
          inputProps: inputProps as unknown as Record<string, unknown>,
          onProgress: ({ progress }) => {
            const pct = Math.min(
              99,
              Math.max(12, Math.round(12 + progress * 87))
            );
            if (pct - lastReportedProgress >= 2) {
              lastReportedProgress = pct;
              void mutateProject(projectId, (p) => {
                p.render.status = "rendering";
                p.render.progress = pct;
              });
            }
          },
        });

        const elapsedSec = ((Date.now() - renderStartMs) / 1000).toFixed(1);
        const outputUrl = buildRenderAssetUrl(projectId, outputFilename);
        console.log(
          `[VoxCut Render] Export MP4 (${quality}) terminé en ${elapsedSec}s : ${outputPath}`
        );

        await mutateProject(projectId, (p) => {
          p.render = {
            status: "done",
            progress: 100,
            quality,
            outputFilename,
            downloadName,
            outputUrl,
            startedAt: p.render.startedAt,
            finishedAt: new Date().toISOString(),
          };
        });
      } finally {
        await browser.close({ silent: true }).catch(() => {});
      }
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Erreur de rendu Remotion MP4";
      console.error(`[VoxCut Render] Échec pour ${projectId}:`, err);
      await mutateProject(projectId, (p) => {
        p.render = {
          status: "error",
          progress: 0,
          error: message,
          startedAt: p.render.startedAt,
          finishedAt: new Date().toISOString(),
        };
      });
    } finally {
      activeRenders.delete(projectId);
    }
  })();
}
