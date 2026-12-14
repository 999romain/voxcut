import {
  DEFAULT_FRAMING,
  type ProjectData,
  type SyncedWordItem,
  type WordCapture,
} from "@/types/project";
import { inferEditorialTheme, smartSplitPhrase } from "../ai/editorialPlanner";
import { captureWordFromWeb } from "../scraper/captureService";
import { trackProjectCapture } from "../scraper/captureTracker";
import { detectLanguage } from "../scraper/tokenizer";
import {
  buildCaptureAssetUrl,
  getCapturesDir,
  loadProject,
  mutateProject,
} from "../storage/projectStore";

function computeStatus(words: WordCapture[]): ProjectData["status"] {
  if (words.length === 0) return "idle";
  const inFlight = words.some(
    (w) =>
      w.status === "pending" ||
      w.status === "searching" ||
      w.status === "capturing"
  );
  if (inFlight) return "processing";
  const readyCount = words.filter((w) => w.status === "ready").length;
  if (readyCount === words.length) return "ready";
  if (readyCount > 0) return "partial";
  return "error";
}

async function captureSyncedWord(
  projectId: string,
  wordId: string
): Promise<void> {
  const project = await loadProject(projectId);
  if (!project) return;
  const target = project.words.find((w) => w.id === wordId);
  if (!target) return;

  const lang =
    project.audio?.language === "en"
      ? "en"
      : project.audio?.language === "fr"
        ? "fr"
        : detectLanguage(project.inputText || target.word);
  const capturesDir = getCapturesDir(projectId);

  const editorialTheme =
    project.settings.editorialTheme?.trim() ||
    inferEditorialTheme(
      project.audio?.referenceLyrics || project.inputText || target.word,
      lang
    );

  const wordTokens = target.word.trim().split(/\s+/).filter(Boolean);
  const splitDepth = target.autoSplitDepth ?? 0;
  const clipSpanSec =
    target.endTimeSec !== undefined && target.startTimeSec !== undefined
      ? target.endTimeSec - target.startTimeSec
      : 1.0;

  // Only Auto-Split genuinely long phrases (>= 4 words or >= 1.5s) so short 2-3 word
  // groups aren't shattered into frantic unreadable 0.25s flashes!
  const canAutoSplit =
    project.settings.autoSplitOnFail !== false &&
    splitDepth < 1 &&
    (wordTokens.length >= 4 || (wordTokens.length >= 3 && clipSpanSec >= 1.55));

  try {
    const result = await captureWordFromWeb({
      word: target.word,
      index: target.index,
      outputDir: capturesDir,
      lang,
      customQuery: target.query !== target.word ? target.query : undefined,
      contextHint: project.inputText,
      editorialTheme,
      // When Auto-Split is active, require a verbatim phrase match so we split
      // cleanly into real sub-cuts instead of highlighting an unrelated word!
      strictPhrase: canAutoSplit,
      excludeUrls: target.triedUrls,
      onProgress: (stage) => {
        void mutateProject(projectId, (p) => {
          const w = p.words.find((item) => item.id === wordId);
          if (w) {
            w.status = stage;
            w.error = undefined;
          }
          p.status = computeStatus(p.words);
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
      w.isSyntheticFallback = result.isSyntheticFallback;
      w.contextSnippet = result.contextSnippet;
      w.triedUrls = result.triedUrls;
      w.capturedAt = result.capturedAt;

      if (p.syncedWords) {
        const sw = p.syncedWords.find((item) => item.id === wordId);
        if (sw) {
          sw.screenshotData = { ...w };
        }
      }
      const prevLog = p.activityLog ?? [];
      p.activityLog = [
        {
          id: `log_${Date.now().toString(36)}_${wordId.slice(-3)}`,
          at: new Date().toISOString(),
          kind: "success" as const,
          message: `Capture HD « ${w.word} » → ${result.sourceDomain}`,
        },
        ...prevLog,
      ].slice(0, 14);
      p.status = computeStatus(p.words);
    });
  } catch (err) {
    // Recursive Auto-Split: if a multi-word lyric group wasn't found verbatim in press articles,
    // automatically divide it at its best grammatical/idiom boundary using exact Whisper timestamps!
    if (canAutoSplit) {
      const freshProj = await loadProject(projectId);
      const start = target.startTimeSec ?? 0;
      const end = target.endTimeSec ?? start + 0.6;
      const subItems = smartSplitPhrase(
        {
          id: target.id,
          word: target.word,
          start,
          end,
          selected: true,
        },
        freshProj?.rawSyncedWords
      );

      if (
        subItems.length >= 2 ||
        (subItems.length === 1 &&
          subItems[0].word.toLowerCase() !== target.word.toLowerCase())
      ) {
        console.log(
          `[VoxCut Auto-Split] "${target.word}" introuvable tel quel -> découpé automatiquement en : ${subItems.map((s) => `"${s.word}" (${s.start}s)`).join(" + ")}`
        );

        const childIds: string[] = [];

        await mutateProject(projectId, (p) => {
          const wordIdx = p.words.findIndex((item) => item.id === wordId);
          if (wordIdx === -1) return;

          const newWordEntries: WordCapture[] = subItems.map((sub, sIdx) => {
            const childId = `${sub.id}_d${splitDepth + 1}_${sIdx}`;
            childIds.push(childId);
            return {
              id: childId,
              index: wordIdx + sIdx,
              word: sub.word,
              query: sub.word,
              status: "pending",
              triedUrls: [],
              framing: { ...DEFAULT_FRAMING },
              startTimeSec: sub.start,
              endTimeSec: sub.end,
              autoSplitDepth: splitDepth + 1,
            };
          });

          p.words.splice(wordIdx, 1, ...newWordEntries);
          p.words.forEach((w, idx) => {
            w.index = idx;
          });

          if (p.syncedWords) {
            const swIdx = p.syncedWords.findIndex((item) => item.id === wordId);
            if (swIdx !== -1) {
              const newSynced: SyncedWordItem[] = subItems.map((sub, sIdx) => ({
                ...sub,
                id: childIds[sIdx],
                selected: true,
              }));
              p.syncedWords.splice(swIdx, 1, ...newSynced);
            }
          }

          const prevLog = p.activityLog ?? [];
          p.activityLog = [
            {
              id: `log_split_${Date.now().toString(36)}`,
              at: new Date().toISOString(),
              kind: "split" as const,
              message: `Auto-Split : « ${target.word} » introuvable tel quel → coupé en ${subItems.map((s) => `« ${s.word} »`).join(" + ")}`,
            },
            ...prevLog,
          ].slice(0, 14);

          p.status = computeStatus(p.words);
        });

        if (childIds.length > 0) {
          await Promise.allSettled(
            childIds.map((cid) => captureSyncedWord(projectId, cid))
          );
          return;
        }
      }
    }

    const message =
      err instanceof Error ? err.message : "Échec de capture Playwright";
    await mutateProject(projectId, (p) => {
      const w = p.words.find((item) => item.id === wordId);
      if (!w) return;
      w.status = "error";
      w.error = message;
      p.status = computeStatus(p.words);
    });
  }
}

/**
 * Converts the user-curated `syncedWords` (keeping only `selected === true`)
 * into `WordCapture` entries carrying exact vocal `startTimeSec`/`endTimeSec`,
 * reusing unchanged ready captures and launching Playwright scraping (with
 * automatic recursive Auto-Split when a multi-word lyric phrase isn't found).
 */
export async function syncAndCaptureSelectedWords(
  projectId: string,
  syncedWords: SyncedWordItem[]
): Promise<ProjectData | null> {
  const existing = await loadProject(projectId);
  if (!existing) return null;

  const existingById = new Map(existing.words.map((w) => [w.id, w]));
  const selectedItems = syncedWords.filter(
    (item) => item.selected && item.word.trim().length > 0
  );

  if (selectedItems.length === 0) {
    throw new Error("Sélectionnez au moins un mot avant de lancer les captures.");
  }

  const wordsToScrape: string[] = [];

  const nextWords: WordCapture[] = selectedItems.map((item, idx) => {
    const prev = existingById.get(item.id) ?? item.screenshotData;
    const canReuse =
      prev &&
      prev.status === "ready" &&
      prev.imageUrl &&
      prev.bbox &&
      prev.word.toLowerCase() === item.word.trim().toLowerCase();

    if (canReuse) {
      return {
        ...prev,
        index: idx,
        startTimeSec: item.start,
        endTimeSec: item.end,
      };
    }

    wordsToScrape.push(item.id);
    return {
      id: item.id,
      index: idx,
      word: item.word.trim(),
      query: item.searchQuery?.trim() || item.word.trim(),
      status: "pending",
      triedUrls: [],
      framing: prev?.framing ? { ...prev.framing } : { ...DEFAULT_FRAMING },
      startTimeSec: item.start,
      endTimeSec: item.end,
      autoSplitDepth: 0,
    };
  });

  const updated = await mutateProject(projectId, (p) => {
    p.mode = "audio";
    p.syncedWords = syncedWords;
    p.words = nextWords;
    p.inputText = selectedItems.map((i) => i.word).join(" ");
    p.status = computeStatus(nextWords);
    if (p.render.status === "done") {
      p.render = { status: "idle", progress: 0 };
    }
  });

  if (wordsToScrape.length > 0) {
    void trackProjectCapture(
      projectId,
      Promise.allSettled(
        wordsToScrape.map((wid) => captureSyncedWord(projectId, wid))
      )
    );
  }

  return updated;
}
