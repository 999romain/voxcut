import { execFile } from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { NextResponse } from "next/server";
import { verifyMutationRequest } from "@/lib/security/httpGuards";
import { getRendersDir, loadProject } from "@/lib/storage/projectStore";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const execFileAsync = promisify(execFile);

/**
 * Reveals the latest rendered MP4 in macOS Finder (ready for instant AirDrop).
 * Strictly validates that the file sits inside the project's renders/ folder.
 */
export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const guardError = verifyMutationRequest(request);
  if (guardError) return guardError;

  try {
    const { id } = await context.params;
    const project = await loadProject(id);
    if (!project?.render.outputFilename) {
      return NextResponse.json(
        { error: "Aucun export MP4 disponible pour ce projet." },
        { status: 404 }
      );
    }

    const rendersDir = getRendersDir(id);
    const resolved = path.resolve(rendersDir, path.basename(project.render.outputFilename));
    if (!resolved.startsWith(rendersDir + path.sep)) {
      return NextResponse.json({ error: "Accès refusé." }, { status: 403 });
    }

    await fs.access(resolved);

    if (process.platform === "darwin") {
      await execFileAsync("open", ["-R", resolved]);
      return NextResponse.json({ ok: true, revealed: true });
    }

    if (process.platform === "win32") {
      await execFileAsync("explorer.exe", [`/select,${resolved}`]);
      return NextResponse.json({ ok: true, revealed: true });
    }

    if (process.platform === "linux") {
      await execFileAsync("xdg-open", [rendersDir]);
      return NextResponse.json({ ok: true, revealed: true });
    }

    return NextResponse.json(
      {
        ok: false,
        error: "Plateforme non prise en charge pour l'ouverture du dossier.",
      },
      { status: 501 }
    );
  } catch {
    return NextResponse.json(
      { error: "Impossible d'ouvrir le fichier exporté dans le Finder." },
      { status: 400 }
    );
  }
}
