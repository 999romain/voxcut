import path from "node:path";
import { NextResponse } from "next/server";
import { z } from "zod";
import { trimAudioSegment } from "@/lib/audio/ffmpeg";
import { transcribeAudioWords } from "@/lib/audio/transcribeService";
import { inferEditorialTheme } from "@/lib/ai/editorialPlanner";
import { verifyMutationRequest } from "@/lib/security/httpGuards";
import {
  buildAudioAssetUrl,
  getAudioDir,
  loadProject,
  mutateProject,
} from "@/lib/storage/projectStore";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const TranscribeSchema = z.object({
  trimStartSec: z.number().min(0),
  trimEndSec: z.number().min(0.5),
  language: z.string().max(12).optional(),
  referenceLyrics: z.string().max(15000).optional(),
  highlightAnticipationMs: z.number().min(0).max(250).optional(),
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
    if (!project || !project.audio?.sourceFilename) {
      return NextResponse.json(
        { error: "Aucune piste audio associée à ce projet." },
        { status: 404 }
      );
    }

    const body = await request.json();
    const parsed = TranscribeSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Paramètres de découpe invalides." },
        { status: 400 }
      );
    }

    const { trimStartSec, trimEndSec, language, referenceLyrics, highlightAnticipationMs } =
      parsed.data;

    const maxDur = project.audio.originalDurationSec;
    const clampedStart = Math.max(0, Math.min(maxDur - 0.5, trimStartSec));
    const clampedEnd = Math.max(clampedStart + 0.5, Math.min(maxDur, trimEndSec));

    if (clampedEnd - clampedStart > 90) {
      return NextResponse.json(
        { error: "Sélectionnez un extrait de 90 secondes maximum pour une synchronisation optimale." },
        { status: 400 }
      );
    }

    const audioDir = getAudioDir(id);
    const inputPath = path.join(audioDir, project.audio.sourceFilename);
    const stamp = Date.now().toString(36);
    const trimmedFilename = `trimmed-${stamp}.mp3`;
    const whisperWavFilename = `whisper-${stamp}.wav`;
    const trimmedMp3Path = path.join(audioDir, trimmedFilename);
    const whisperWavPath = path.join(audioDir, whisperWavFilename);

    // Step 1: Cut exact segment starting at 0.0s via FFmpeg
    const trimResult = await trimAudioSegment({
      inputPath,
      trimmedMp3Path,
      whisperWavPath,
      startSec: clampedStart,
      endSec: clampedEnd,
    });

    // Step 2: Hybrid word-level transcription (Whisper + duration-verified LRCLIB synced rescue)
    const transcription = await transcribeAudioWords({
      whisperWavPath,
      clipDurationSec: trimResult.durationSec,
      language: language || "fr",
      referenceLyrics,
      originalFilename: project.audio.originalName,
      originalDurationSec: project.audio.originalDurationSec,
      trimStartSec: clampedStart,
      trimEndSec: clampedEnd,
    });

    const trimmedUrl = buildAudioAssetUrl(id, trimmedFilename);

    const updated = await mutateProject(id, (p) => {
      p.mode = "audio";
      if (p.audio) {
        p.audio.trimStartSec = Math.round(clampedStart * 1000) / 1000;
        p.audio.trimEndSec = Math.round(clampedEnd * 1000) / 1000;
        p.audio.trimmedFilename = trimmedFilename;
        p.audio.trimmedUrl = trimmedUrl;
        p.audio.trimmedDurationSec = trimResult.durationSec;
        p.audio.transcriptionProvider = transcription.provider;
        p.audio.language = transcription.language;
        if (referenceLyrics !== undefined) {
          p.audio.referenceLyrics = referenceLyrics;
        } else if (transcription.detectedLyrics && !p.audio.referenceLyrics) {
          p.audio.referenceLyrics = transcription.detectedLyrics;
        }
        if (highlightAnticipationMs !== undefined) {
          p.audio.highlightAnticipationMs = highlightAnticipationMs;
        }
      }
      p.syncedWords = transcription.words;
      p.rawSyncedWords = transcription.words;
      p.aiPlan = undefined;
      if (p.render.status === "done") {
        p.render = { status: "idle", progress: 0 };
      }
      if (transcription.words.length > 0) {
        p.inputText = transcription.words.map((w) => w.word).join(" ");
        if (!p.settings.editorialTheme?.trim()) {
          p.settings.editorialTheme = inferEditorialTheme(
            referenceLyrics || p.inputText,
            transcription.language === "en" ? "en" : "fr"
          );
        }
      }
      const prevLog = p.activityLog ?? [];
      p.activityLog = [
        {
          id: `log_${Date.now().toString(36)}`,
          at: new Date().toISOString(),
          kind: "success" as const,
          message: `FFmpeg (${trimResult.durationSec.toFixed(1)}s) + Whisper (${transcription.provider}) : ${transcription.words.length} mots détectés.`,
        },
        ...prevLog,
      ].slice(0, 14);
      // Reset render because trimmed audio changed
      p.render = { status: "idle", progress: 0 };
    });

    return NextResponse.json({
      project: updated,
      wordCount: transcription.words.length,
      provider: transcription.provider,
    });
  } catch (err) {
    const message =
      err instanceof Error
        ? err.message
        : "Erreur lors de la découpe FFmpeg ou de la transcription Whisper.";
    console.error("[VoxCut Audio Transcribe] Erreur:", err);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
