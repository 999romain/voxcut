import { NextResponse } from "next/server";
import { z } from "zod";
import { syncAndCaptureSelectedWords } from "@/lib/audio/audioProjectRunner";
import {
  alignAndGroupByLyricsLines,
  alignLyricsToTimestamps,
} from "@/lib/audio/lyricsMatcher";
import { loadProject, mutateProject } from "@/lib/storage/projectStore";
import type { SyncedWordItem } from "@/types/project";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const SyncedWordSchema = z.object({
  id: z.string().min(1),
  word: z.string().min(1).max(160),
  start: z.number().min(0),
  end: z.number().min(0),
  selected: z.boolean(),
  rawTranscript: z.string().optional(),
  searchQuery: z.string().optional(),
});

const AudioSyncBodySchema = z.object({
  syncedWords: z.array(SyncedWordSchema).optional(),
  referenceLyrics: z.string().max(15000).optional(),
  applyLyricsMatch: z.boolean().optional(),
  groupByLyricsLines: z.boolean().optional(),
  maxWordsPerLineGroup: z.number().min(2).max(8).optional(),
  highlightAnticipationMs: z.number().min(0).max(250).optional(),
  syncOffsetMs: z.number().min(-300).max(300).optional(),
  silenceMode: z.enum(["fade", "hold"]).optional(),
  silenceThresholdSec: z.number().min(0.2).max(2.0).optional(),
  volume: z.number().min(0).max(1).optional(),
  captureNow: z.boolean().optional(),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const project = await loadProject(id);
    if (!project) {
      return NextResponse.json({ error: "Projet introuvable." }, { status: 404 });
    }

    const body = await request.json();
    const parsed = AudioSyncBodySchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Données de synchronisation invalides." },
        { status: 400 }
      );
    }

    const {
      syncedWords: incomingWords,
      referenceLyrics,
      applyLyricsMatch,
      groupByLyricsLines,
      maxWordsPerLineGroup,
      highlightAnticipationMs,
      syncOffsetMs,
      silenceMode,
      silenceThresholdSec,
      volume,
      captureNow,
    } = parsed.data;

    // Preserve existing screenshotData links if client sends trimmed word objects
    const existingScreenshotMap = new Map(
      (project.syncedWords ?? []).map((w) => [w.id, w.screenshotData])
    );

    let nextSyncedWords: SyncedWordItem[] = (
      incomingWords ?? project.syncedWords ?? []
    ).map((w) => ({
      ...w,
      screenshotData:
        "screenshotData" in w
          ? (w as SyncedWordItem).screenshotData
          : existingScreenshotMap.get(w.id),
    }));

    if (applyLyricsMatch && referenceLyrics?.trim() && nextSyncedWords.length > 0) {
      // Align against raw ungrouped Whisper words if available so line grouping is exact!
      const alignmentSource =
        groupByLyricsLines && project.rawSyncedWords?.length
          ? project.rawSyncedWords
          : nextSyncedWords;

      nextSyncedWords = groupByLyricsLines
        ? alignAndGroupByLyricsLines(
            alignmentSource,
            referenceLyrics,
            maxWordsPerLineGroup ?? 4
          )
        : alignLyricsToTimestamps(alignmentSource, referenceLyrics);
    }

    // Update audio preferences & syncedWords
    await mutateProject(id, (p) => {
      p.mode = "audio";
      p.syncedWords = nextSyncedWords;
      if (p.audio) {
        if (referenceLyrics !== undefined) p.audio.referenceLyrics = referenceLyrics;
        if (highlightAnticipationMs !== undefined) {
          p.audio.highlightAnticipationMs = highlightAnticipationMs;
        }
        if (syncOffsetMs !== undefined) {
          p.audio.syncOffsetMs = syncOffsetMs;
        }
        if (silenceMode !== undefined) {
          p.audio.silenceMode = silenceMode;
        }
        if (silenceThresholdSec !== undefined) {
          p.audio.silenceThresholdSec = silenceThresholdSec;
        }
        if (volume !== undefined) p.audio.volume = volume;
      }
      // Also live-update startTimeSec/endTimeSec on already-captured words for instant preview
      const mapById = new Map(nextSyncedWords.map((w) => [w.id, w]));
      p.words = p.words
        .filter((w) => {
          const sw = mapById.get(w.id);
          return sw ? sw.selected : true;
        })
        .map((w) => {
          const sw = mapById.get(w.id);
          if (!sw) return w;
          return {
            ...w,
            startTimeSec: sw.start,
            endTimeSec: sw.end,
          };
        });
    });

    if (captureNow) {
      const updated = await syncAndCaptureSelectedWords(id, nextSyncedWords);
      return NextResponse.json({ project: updated });
    }

    const fresh = await loadProject(id);
    return NextResponse.json({ project: fresh });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Erreur de synchronisation audio.";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
