import { NextResponse } from "next/server";
import { z } from "zod";
import { isRenderActiveInProcess } from "@/lib/remotion/renderService";
import { loadProject, mutateProject } from "@/lib/storage/projectStore";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UpdateSettingsSchema = z.object({
  settings: z
    .object({
      format: z.enum(["16:9", "9:16"]).optional(),
      fps: z.union([z.literal(30), z.literal(60)]).optional(),
      bpm: z.number().min(30).max(200).optional(),
      highlighterColor: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
      highlighterOpacity: z.number().min(0.25).max(1).optional(),
      paperGrain: z.boolean().optional(),
      soundDesign: z.boolean().optional(),
      showSourceBadge: z.boolean().optional(),
      cameraIntensity: z.number().min(0).max(1).optional(),
      animationStyle: z
        .enum(["varied", "smooth", "stop-motion", "classic"])
        .optional(),
      tokenMode: z.enum(["smart", "words", "lines"]).optional(),
      editorialTheme: z.string().max(160).optional(),
      autoSplitOnFail: z.boolean().optional(),
    })
    .optional(),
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

  // Recover orphaned render state after a dev hot-reload or server restart
  if (
    (project.render.status === "bundling" ||
      project.render.status === "rendering") &&
    !isRenderActiveInProcess(id)
  ) {
    const recovered = await mutateProject(id, (p) => {
      p.render = {
        status: "idle",
        progress: 0,
      };
    });
    if (recovered) project = recovered;
  }

  return NextResponse.json({ project });
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const body = await request.json();
    const parsed = UpdateSettingsSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Paramètres invalides." }, { status: 400 });
    }

    const updated = await mutateProject(id, (p) => {
      if (parsed.data.settings) {
        p.settings = {
          ...p.settings,
          ...parsed.data.settings,
        };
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
