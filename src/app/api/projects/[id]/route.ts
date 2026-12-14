import { NextResponse } from "next/server";
import { z } from "zod";
import { isRenderActiveInProcess } from "@/lib/remotion/renderService";
import { isCaptureActiveInProcess } from "@/lib/scraper/captureTracker";
import { verifyMutationRequest } from "@/lib/security/httpGuards";
import {
  deleteProject,
  loadProject,
  mutateProject,
} from "@/lib/storage/projectStore";
import { PartialProjectSettingsSchema } from "@/lib/validation/schemas";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UpdateSettingsSchema = z.object({
  settings: PartialProjectSettingsSchema.optional(),
});

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  let project = await loadProject(id);
  if (!project) {
    return NextResponse.json({ error: "Projet introuvable." }, { status: 404 });
  }

  const hasOrphanedRender =
    (project.render.status === "bundling" ||
      project.render.status === "rendering") &&
    !isRenderActiveInProcess(id);

  const hasOrphanedCaptures =
    (project.status === "processing" ||
      project.words.some(
        (w) =>
          w.status === "pending" ||
          w.status === "searching" ||
          w.status === "capturing"
      )) &&
    !isCaptureActiveInProcess(id);

  // Recover orphaned render or capture jobs after a dev hot-reload or server restart
  if (hasOrphanedRender || hasOrphanedCaptures) {
    const recovered = await mutateProject(id, (p) => {
      if (hasOrphanedRender) {
        p.render = {
          status: "idle",
          progress: 0,
        };
      }
      if (hasOrphanedCaptures) {
        for (const w of p.words) {
          if (
            w.status === "pending" ||
            w.status === "searching" ||
            w.status === "capturing"
          ) {
            w.status = "error";
            w.error =
              "Capture interrompue (redémarrage serveur) — cliquez pour relancer.";
          }
        }
        const readyCount = p.words.filter((w) => w.status === "ready").length;
        p.status =
          p.words.length === 0
            ? "idle"
            : readyCount === p.words.length
              ? "ready"
              : readyCount > 0
                ? "partial"
                : "error";
      }
    });
    if (recovered) project = recovered;
  }

  return NextResponse.json({ project });
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const guardError = verifyMutationRequest(request, { requireJson: true });
  if (guardError) return guardError;

  try {
    const { id } = await context.params;
    const body = await request.json();
    const parsed = UpdateSettingsSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Paramètres invalides." },
        { status: 400 }
      );
    }

    const updated = await mutateProject(id, (p) => {
      if (parsed.data.settings) {
        p.settings = {
          ...p.settings,
          ...parsed.data.settings,
        };
        if (p.render.status === "done") {
          p.render = { status: "idle", progress: 0 };
        }
      }
    });

    if (!updated) {
      return NextResponse.json({ error: "Projet introuvable." }, { status: 404 });
    }
    return NextResponse.json({ project: updated });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Impossible de mettre à jour le projet.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const guardError = verifyMutationRequest(request);
  if (guardError) return guardError;

  try {
    const { id } = await context.params;
    if (isRenderActiveInProcess(id) || isCaptureActiveInProcess(id)) {
      return NextResponse.json(
        { error: "Impossible de supprimer un projet pendant un rendu ou une capture active." },
        { status: 409 }
      );
    }

    const deleted = await deleteProject(id);
    if (!deleted) {
      return NextResponse.json({ error: "Projet introuvable." }, { status: 404 });
    }
    return NextResponse.json({ deleted: true, id });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Impossible de supprimer le projet.";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
