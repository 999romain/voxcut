import { existsSync } from "node:fs";
import path from "node:path";
import { NextResponse } from "next/server";
import { z } from "zod";
import { syncAndCaptureSelectedWords } from "@/lib/audio/audioProjectRunner";
import {
  alignAndGroupByLyricsLines,
  alignLyricsToTimestamps,
} from "@/lib/audio/lyricsMatcher";
import {
  computeLyricsOverlap,
  transcribeAudioWords,
} from "@/lib/audio/transcribeService";
import { verifyMutationRequest } from "@/lib/security/httpGuards";
import { getAudioDir, loadProject, mutateProject } from "@/lib/storage/projectStore";
import { MAX_SYNCED_WORDS, SyncedWordItemSchema } from "@/lib/validation/schemas";
import type { SyncedWordItem } from "@/types/project";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const AudioSyncBodySchema = z.object({
  syncedWords: z.array(SyncedWordItemSchema).max(MAX_SYNCED_WORDS).optional(),
  referenceLyrics: z.string().max(15000).optional(),
  applyLyricsMatch: z.boolean().optional(),
  groupByLyricsLines: z.boolean().optional(),
  maxWordsPerLineGroup: z.number().min(2).max(8).optional(),
  highlightAnticipationMs: z.number().min(0).max(250).optional(),
  syncOffsetMs: z.number().min(-300).max(300).optional(),
  silenceMode: z.enum(["fade", "hold"]).optional(),
  silenceThresholdSec: z.number().min(0.2).max(2.0).optional(),
  volume: z.number().min(0).max(1).optional(),
  fadeInSec: z.number().min(0).max(2.0).optional(),
  fadeOutSec: z.number().min(0).max(2.5).optional(),
  captureNow: z.boolean().optional(),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const guardError = verifyMutationRequest(request, { requireJson: true });
  if (guardError) return guardError;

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
      fadeInSec,
      fadeOutSec,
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

    let refreshedRawWords: SyncedWordItem[] | undefined;
    let refreshedProvider: "groq" | "openai" | "whisper-cpp" | "lrclib-sync" | undefined;

    if (applyLyricsMatch && referenceLyrics?.trim() && nextSyncedWords.length > 0) {
      // Always align against raw ungrouped Whisper words if available so zero words are lost
      let alignmentSource = project.rawSyncedWords?.length
        ? project.rawSyncedWords
        : nextSyncedWords;

      // Self-heal: if stored raw words don't match the user's pasted lyrics at all (e.g. a previously
      // shifted auto-LRCLIB slice), immediately re-run Whisper on the trimmed WAV seeded with the user's
      // exact lyrics so we get true acoustic anchor timestamps!
      const overlap = computeLyricsOverlap(alignmentSource, referenceLyrics);
      const isStaleLrclib =
        project.audio?.transcriptionProvider === "lrclib-sync" &&
        overlap !== null &&
        overlap < 0.55;
      if (
        ((overlap !== null && overlap < 0.32) || isStaleLrclib) &&
        project.audio?.trimmedFilename
      ) {
        const audioDir = getAudioDir(id);
        const wavName = project.audio.trimmedFilename
          .replace(/^trimmed-/, "whisper-")
          .replace(/\.mp3$/i, ".wav");
        const wavPath = path.join(audioDir, wavName);
        if (existsSync(wavPath)) {
          try {
            console.log(
              `[VoxCut Sync] Recalibrage Whisper sur vos paroles exactes (overlap précédent ${Math.round(overlap * 100)}%)...`
            );
            const reTranscribed = await transcribeAudioWords({
              whisperWavPath: wavPath,
              clipDurationSec: project.audio.trimmedDurationSec ?? 15,
              language: project.audio.language || "fr",
              referenceLyrics,
              disableLrclibSyncRescue: true,
            });
            if (reTranscribed.words.length >= 2) {
              alignmentSource = reTranscribed.words;
              refreshedRawWords = reTranscribed.words;
              refreshedProvider = reTranscribed.provider;
            }
          } catch (err) {
            console.warn("[VoxCut Sync] Recalibrage Whisper ignoré :", err);
          }
        }
      }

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
      if (p.render.status === "done") {
        p.render = { status: "idle", progress: 0 };
      }
      p.syncedWords = nextSyncedWords;
      if (refreshedRawWords) {
        p.rawSyncedWords = refreshedRawWords;
      }
      if (p.audio) {
        if (refreshedProvider) {
          p.audio.transcriptionProvider = refreshedProvider;
        }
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
        if (fadeInSec !== undefined) p.audio.fadeInSec = fadeInSec;
        if (fadeOutSec !== undefined) p.audio.fadeOutSec = fadeOutSec;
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
