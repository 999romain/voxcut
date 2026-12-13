import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { NextResponse } from "next/server";
import { probeAudioDuration } from "@/lib/audio/ffmpeg";
import {
  buildAudioAssetUrl,
  getAudioDir,
  saveProject,
} from "@/lib/storage/projectStore";
import {
  DEFAULT_SETTINGS,
  type ProjectData,
  type ProjectSettings,
} from "@/types/project";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const ALLOWED_EXTS = new Set([".mp3", ".wav", ".flac", ".m4a", ".aac", ".ogg", ".webm"]);
const MAX_AUDIO_BYTES = 80 * 1024 * 1024; // 80 MB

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
  try {
    const contentType = request.headers.get("content-type") || "";
    let audioBuffer: Buffer;
    let originalName = "piste-audio.mp3";
    let ext = ".mp3";
    let partialSettings: Partial<ProjectSettings> = {};

    if (contentType.includes("multipart/form-data")) {
      const formData = await request.formData();
      const file = formData.get("file");
      const rawSettings = formData.get("settings");

      if (typeof rawSettings === "string" && rawSettings.trim()) {
        try {
          partialSettings = JSON.parse(rawSettings) as Partial<ProjectSettings>;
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

      originalName = file.name || originalName;
      ext = inferAudioExtension(originalName, file.type);
      audioBuffer = Buffer.from(await file.arrayBuffer());
    } else {
      const body = (await request.json()) as {
        audioUrl?: string;
        settings?: Partial<ProjectSettings>;
      };
      if (!body.audioUrl?.trim()) {
        return NextResponse.json(
          { error: "Veuillez fournir une URL audio directe." },
          { status: 400 }
        );
      }
      partialSettings = body.settings ?? {};

      let parsedUrl: URL;
      try {
        parsedUrl = new URL(body.audioUrl.trim());
        if (parsedUrl.protocol !== "http:" && parsedUrl.protocol !== "https:") {
          throw new Error("invalid protocol");
        }
      } catch {
        return NextResponse.json(
          { error: "URL audio invalide (http:// ou https:// requis)." },
          { status: 400 }
        );
      }

      const res = await fetch(parsedUrl.toString(), {
        headers: {
          "User-Agent": "Mozilla/5.0 VoxCutAudioFetcher/1.0",
        },
        signal: AbortSignal.timeout(25000),
      });
      if (!res.ok) {
        return NextResponse.json(
          { error: `Impossible de télécharger l'audio (HTTP ${res.status}).` },
          { status: 400 }
        );
      }
      const resContentType = res.headers.get("content-type") || "";
      if (resContentType.includes("text/html")) {
        return NextResponse.json(
          {
            error:
              "Ce lien pointe vers une page web et non un fichier audio direct (.mp3, .wav, .m4a, .flac).",
          },
          { status: 400 }
        );
      }

      const arrBuf = await res.arrayBuffer();
      if (arrBuf.byteLength === 0 || arrBuf.byteLength > MAX_AUDIO_BYTES) {
        return NextResponse.json(
          { error: "Fichier audio distant vide ou supérieur à 80 Mo." },
          { status: 400 }
        );
      }

      originalName = path.basename(parsedUrl.pathname) || "remote-audio.mp3";
      ext = inferAudioExtension(parsedUrl.toString(), resContentType);
      audioBuffer = Buffer.from(arrBuf);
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

    const project: ProjectData = {
      id: projectId,
      mode: "audio",
      inputText: originalName.replace(/\.[^.]+$/, ""),
      settings: {
        ...DEFAULT_SETTINGS,
        ...partialSettings,
        // Disable marker SFX by default in music mode so vocals stay crystal clear
        soundDesign: false,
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
