import crypto from "node:crypto";
import {
  DEFAULT_FRAMING,
  DEFAULT_SETTINGS,
  type ProjectData,
  type ProjectSettings,
  type WordCapture,
} from "@/types/project";
import { captureWordFromWeb } from "./captureService";
import { detectLanguage, tokenizeInput } from "./tokenizer";
import {
  buildCaptureAssetUrl,
  getCapturesDir,
  loadProject,
  mutateProject,
  saveProject,
} from "../storage/projectStore";

function computeProjectStatus(words: WordCapture[]): ProjectData["status"] {
  if (words.length === 0) return "idle";
  const inFlight = words.some(
    (w) => w.status === "pending" || w.status === "searching" || w.status === "capturing"
  );
  if (inFlight) return "processing";
  const readyCount = words.filter((w) => w.status === "ready").length;
  if (readyCount === words.length) return "ready";
  if (readyCount > 0) return "partial";
  return "error";
}

async function processSingleWord(
  projectId: string,
  wordId: string,
  options?: { customQuery?: string; customUrl?: string }
): Promise<void> {
  const project = await loadProject(projectId);
  if (!project) return;
  const target = project.words.find((w) => w.id === wordId);
  if (!target) return;

  const lang = detectLanguage(project.inputText || target.word);
  const capturesDir = getCapturesDir(projectId);

  try {
    const result = await captureWordFromWeb({
      word: target.word,
      index: target.index,
      outputDir: capturesDir,
      lang,
      customQuery: options?.customQuery ?? (target.query !== target.word ? target.query : undefined),
      customUrl: options?.customUrl,
      contextHint: project.inputText,
      editorialTheme: project.settings.editorialTheme,
      excludeUrls: target.triedUrls,
      onProgress: (stage) => {
        void mutateProject(projectId, (p) => {
          const w = p.words.find((item) => item.id === wordId);
          if (w) {
            w.status = stage;
            w.error = undefined;
          }
          p.status = computeProjectStatus(p.words);
        });
      },
    });

    await mutateProject(projectId, (p) => {
      const w = p.words.find((item) => item.id === wordId);
      if (!w) return;
      w.status = "ready";
      w.error = undefined;
      w.imageFilename = result.imageFilename;
      w.imageUrl = buildCaptureAssetUrl(projectId, result.imageFilename);
      w.thumbnailUrl = buildCaptureAssetUrl(projectId, result.thumbnailFilename);
      w.bbox = result.bbox;
      w.sourceUrl = result.sourceUrl;
      w.sourceTitle = result.sourceTitle;
      w.sourceDomain = result.sourceDomain;
      w.contextSnippet = result.contextSnippet;
      w.triedUrls = result.triedUrls;
      w.capturedAt = result.capturedAt;
      if (options?.customQuery) {
        w.query = options.customQuery;
      }
      p.status = computeProjectStatus(p.words);
    });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Échec de capture Playwright";
    await mutateProject(projectId, (p) => {
      const w = p.words.find((item) => item.id === wordId);
      if (!w) return;
      w.status = "error";
      w.error = message;
      p.status = computeProjectStatus(p.words);
    });
  }
}

export async function createAndStartProject(
  inputText: string,
  partialSettings?: Partial<ProjectSettings>
): Promise<ProjectData> {
  const settings: ProjectSettings = {
    ...DEFAULT_SETTINGS,
    ...partialSettings,
  };

  const tokens = tokenizeInput(inputText, settings.tokenMode).slice(0, 24);
  if (tokens.length === 0) {
    throw new Error("Veuillez saisir au moins un mot ou une phrase.");
  }

  const projectId = `proj_${Date.now().toString(36)}_${crypto.randomBytes(3).toString("hex")}`;
  const now = new Date().toISOString();

  const words: WordCapture[] = tokens.map((word, index) => ({
    id: `w_${index}_${crypto.randomBytes(3).toString("hex")}`,
    index,
    word,
    query: word,
    status: "pending",
    triedUrls: [],
    framing: { ...DEFAULT_FRAMING },
  }));

  const project: ProjectData = {
    id: projectId,
    inputText: inputText.trim(),
    settings,
    words,
    status: "processing",
    render: { status: "idle", progress: 0 },
    createdAt: now,
    updatedAt: now,
  };

  await saveProject(project);

  // Fire-and-forget capture pipeline (bounded internally by captureQueue semaphore)
  void Promise.allSettled(
    words.map((w) => processSingleWord(projectId, w.id))
  );

  return project;
}

export async function regenerateWordCapture(
  projectId: string,
  wordId: string,
  options?: { customQuery?: string; customUrl?: string; newWord?: string }
): Promise<ProjectData | null> {
  const updated = await mutateProject(projectId, (p) => {
    const w = p.words.find((item) => item.id === wordId);
    if (!w) return;
    if (options?.newWord?.trim()) {
      w.word = options.newWord.trim();
      w.triedUrls = [];
    }
    if (options?.customQuery !== undefined) {
      w.query = options.customQuery.trim() || w.word;
    }
    w.status = "pending";
    w.error = undefined;
    p.status = "processing";
  });

  if (!updated) return null;

  void processSingleWord(projectId, wordId, {
    customQuery: options?.customQuery,
    customUrl: options?.customUrl,
  });

  return updated;
}
