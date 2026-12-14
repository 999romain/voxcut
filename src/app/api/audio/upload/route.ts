import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { NextResponse } from "next/server";
import { z } from "zod";
import { probeAudioDuration } from "@/lib/audio/ffmpeg";
import { parseArtistAndTitleFromFilename } from "@/lib/audio/lyricsMatcher";
import {
  fetchPublicBinaryWithLimit,
  verifyMutationRequest,
} from "@/lib/security/httpGuards";
import {
  buildAudioAssetUrl,
  getAudioDir,
  saveProject,
} from "@/lib/storage/projectStore";
import { PartialProjectSettingsSchema } from "@/lib/validation/schemas";
import {
  DEFAULT_SETTINGS,
  type ProjectData,
  type ProjectSettings,
} from "@/types/project";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const ALLOWED_EXTS = new Set([".mp3", ".wav", ".flac", ".m4a", ".aac", ".ogg", ".webm"]);
const MAX_AUDIO_BYTES = 80 * 1024 * 1024; // 80 MB

const RemoteAudioBodySchema = z.object({
  audioUrl: z.string().trim().min(1, "Veuillez fournir une URL audio directe.").max(2048),
  settings: PartialProjectSettingsSchema.optional(),
});

function inferAudioExtension(filenameOrUrl: string, mimeType?: string): string {
  const clean = filenameOrUrl.split("?")[0].split("#")[0];
  const ext = path.extname(clean).toLowerCase();
  if (ALLOWED_EXTS.has(ext)) return ext;
  if (mimeType) {
    if (mimeType.includes("mpeg") || mimeType.includes("mp3")) return ".mp3";
    if (mimeType.includes("wav")) return ".wav";
    if (mimeType.includes("flac")) return ".flac";
    if (mimeType.includes("mp4") || mimeType.includes("m4a") || mimeType.includes("aac")) {
      return ".m4a";
    }
    if (mimeType.includes("ogg")) return ".ogg";
  }
  return ".mp3";
}

export async function POST(request: Request) {
  const guardError = verifyMutationRequest(request);
  if (guardError) return guardError;

  try {
    const contentType = (request.headers.get("content-type") || "").toLowerCase();
    let audioBuffer: Buffer;
    let originalName = "piste-audio.mp3";
    let ext = ".mp3";
    let partialSettings: Partial<ProjectSettings> = {};

    if (contentType.includes("multipart/form-data")) {
      const contentLength = Number(request.headers.get("content-length") || 0);
      if (Number.isFinite(contentLength) && contentLength > MAX_AUDIO_BYTES + 2 * 1024 * 1024) {
        return NextResponse.json(
          { error: "Le fichier audio doit faire 80 Mo maximum." },
          { status: 413 }
        );
      }

      const formData = await request.formData();
      const file = formData.get("file");
      const rawSettings = formData.get("settings");

      if (typeof rawSettings === "string" && rawSettings.trim()) {
        try {
          const parsedSettings = PartialProjectSettingsSchema.safeParse(
            JSON.parse(rawSettings)
          );
          if (parsedSettings.success) {
            partialSettings = parsedSettings.data;
          }
        } catch {
          // Ignore malformed settings JSON
        }
      }

      if (!(file instanceof File)) {
        return NextResponse.json(
          { error: "Veuillez fournir un fichier audio (MP3, WAV, FLAC, M4A)." },
          { status: 400 }
        );
      }
      if (file.size === 0 || file.size > MAX_AUDIO_BYTES) {
        return NextResponse.json(
          { error: "Le fichier audio doit faire entre 1 Ko et 80 Mo." },
          { status: 400 }
        );
      }

      originalName = path.basename(file.name || originalName);
      ext = inferAudioExtension(originalName, file.type);
      audioBuffer = Buffer.from(await file.arrayBuffer());
    } else if (contentType.includes("application/json")) {
      const rawBody = await request.json();
      const parsedBody = RemoteAudioBodySchema.safeParse(rawBody);
      if (!parsedBody.success) {
        return NextResponse.json(
          { error: parsedBody.error.issues[0]?.message || "Requête invalide." },
          { status: 400 }
        );
      }

      partialSettings = parsedBody.data.settings ?? {};

      let downloaded: { buffer: Buffer; contentType: string; finalUrl: URL };
      try {
        downloaded = await fetchPublicBinaryWithLimit(parsedBody.data.audioUrl, {
          maxBytes: MAX_AUDIO_BYTES,
          maxRedirects: 4,
          timeoutMs: 25000,
        });
      } catch (err) {
        const msg =
          err instanceof Error ? err.message : "Impossible de télécharger l'audio distant.";
        return NextResponse.json({ error: msg }, { status: 400 });
      }

      if (downloaded.contentType.toLowerCase().includes("text/html")) {
        return NextResponse.json(
          {
            error:
              "Ce lien pointe vers une page web et non un fichier audio direct (.mp3, .wav, .m4a, .flac).",
          },
          { status: 400 }
        );
      }

      originalName = path.basename(downloaded.finalUrl.pathname) || "remote-audio.mp3";
      ext = inferAudioExtension(downloaded.finalUrl.toString(), downloaded.contentType);
      audioBuffer = downloaded.buffer;
    } else {
      return NextResponse.json(
        { error: "Content-Type multipart/form-data ou application/json requis." },
        { status: 415 }
      );
    }

    const projectId = `proj_${Date.now().toString(36)}_${crypto.randomBytes(3).toString("hex")}`;
    const audioDir = getAudioDir(projectId);
    await fs.mkdir(audioDir, { recursive: true });

    const sourceFilename = `source-${Date.now().toString(36)}${ext}`;
    const sourcePath = path.join(audioDir, sourceFilename);
    await fs.writeFile(sourcePath, audioBuffer);

    const originalDurationSec = await probeAudioDuration(sourcePath);
    const defaultEnd = Math.min(originalDurationSec, 15);
    const now = new Date().toISOString();
    const parsedTrack = parseArtistAndTitleFromFilename(originalName);

    const project: ProjectData = {
      id: projectId,
      mode: "audio",
      inputText: originalName.replace(/\.[^.]+$/, ""),
      settings: {
        ...DEFAULT_SETTINGS,
        ...partialSettings,
        // Disable marker SFX by default in music mode so vocals stay crystal clear
        soundDesign: false,
        introTitle: partialSettings.introTitle ?? {
          enabled: Boolean(parsedTrack.trackTitle),
          artist: parsedTrack.artist,
          trackTitle: parsedTrack.trackTitle,
          showTopCredit: false,
        },
      },
      words: [],
      audio: {
        sourceFilename,
        sourceUrl: buildAudioAssetUrl(projectId, sourceFilename),
        originalName,
        originalDurationSec,
        trimStartSec: 0,
        trimEndSec: Math.round(defaultEnd * 100) / 100,
        highlightAnticipationMs: 120,
        syncOffsetMs: 0,
        silenceMode: "fade",
        silenceThresholdSec: 0.45,
        volume: 1,
        fadeInSec: 0.25,
        fadeOutSec: 0.55,
      },
      syncedWords: [],
      status: "idle",
      render: { status: "idle", progress: 0 },
      createdAt: now,
      updatedAt: now,
    };

    await saveProject(project);
    return NextResponse.json({ project }, { status: 201 });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Erreur lors de l'import audio.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
