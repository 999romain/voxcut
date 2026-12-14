import fs from "node:fs/promises";
import path from "node:path";
import { NextResponse } from "next/server";
import { getProjectDir } from "@/lib/storage/projectStore";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MIME_TYPES: Record<string, string> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".json": "application/json; charset=utf-8",
  ".mp4": "video/mp4",
  ".mp3": "audio/mpeg",
  ".wav": "audio/wav",
  ".flac": "audio/flac",
  ".m4a": "audio/mp4",
  ".aac": "audio/aac",
  ".ogg": "audio/ogg",
};

export async function GET(
  request: Request,
  context: { params: Promise<{ projectId: string; filepath: string[] }> }
) {
  try {
    const { projectId, filepath } = await context.params;
    if (!filepath || filepath.length === 0) {
      return NextResponse.json({ error: "Fichier manquant." }, { status: 400 });
    }

    const projectDir = getProjectDir(projectId);
    const resolved = path.resolve(projectDir, ...filepath);

    if (!resolved.startsWith(projectDir + path.sep)) {
      return NextResponse.json({ error: "Accès refusé." }, { status: 403 });
    }

    const data = await fs.readFile(resolved);
    const totalLength = data.byteLength;
    const ext = path.extname(resolved).toLowerCase();
    const contentType = MIME_TYPES[ext] || "application/octet-stream";
    const url = new URL(request.url);
    const shouldDownload = url.searchParams.get("download") === "1";

    // Support HTTP Range requests so WaveSurfer, <audio>, and Remotion <Audio>/<Video> can seek cleanly
    const rangeHeader = request.headers.get("range");
    if (rangeHeader && !shouldDownload) {
      const match = /^bytes=(\d*)-(\d*)$/.exec(rangeHeader.trim());
      if (match) {
        const start = match[1] ? parseInt(match[1], 10) : 0;
        const end = match[2]
          ? Math.min(totalLength - 1, parseInt(match[2], 10))
          : totalLength - 1;
        if (start >= 0 && start <= end && end < totalLength) {
          const chunk = data.subarray(start, end + 1);
          return new NextResponse(new Uint8Array(chunk), {
            status: 206,
            headers: {
              "Content-Type": contentType,
              "Content-Range": `bytes ${start}-${end}/${totalLength}`,
              "Accept-Ranges": "bytes",
              "Content-Length": String(chunk.byteLength),
              "Cache-Control": "public, max-age=31536000, immutable",
            },
          });
        }
      }
    }

    const headers: Record<string, string> = {
      "Content-Type": contentType,
      "Content-Length": String(totalLength),
      "Accept-Ranges": "bytes",
      "Cache-Control": "public, max-age=31536000, immutable",
    };

    if (shouldDownload) {
      const requestedName = url.searchParams.get("name")?.trim();
      const safeName = requestedName
        ? requestedName
            .replace(/[\r\n"\\/:*?<>|]+/g, " ")
            .replace(/\s+/g, " ")
            .trim()
            .slice(0, 96)
        : path.basename(resolved);
      const fallbackAscii = safeName
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/[^a-zA-Z0-9._() -]+/g, "_")
        .trim() || path.basename(resolved);
      headers["Content-Disposition"] =
        `attachment; filename="${fallbackAscii}"; filename*=UTF-8''${encodeURIComponent(safeName)}`;
    }

    return new NextResponse(new Uint8Array(data), { status: 200, headers });
  } catch {
    return NextResponse.json({ error: "Asset introuvable." }, { status: 404 });
  }
}
