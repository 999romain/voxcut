import { NextResponse } from "next/server";
import { z } from "zod";
import { createAndStartProject } from "@/lib/scraper/projectRunner";
import { listRecentProjects } from "@/lib/storage/projectStore";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const CreateProjectSchema = z.object({
  inputText: z.string().min(1, "Veuillez saisir une phrase ou des mots-clés.").max(800),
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

export async function GET() {
  const projects = await listRecentProjects(12);
  return NextResponse.json({ projects });
}

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const parsed = CreateProjectSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Paramètres invalides." },
        { status: 400 }
      );
    }

    const project = await createAndStartProject(
      parsed.data.inputText,
      parsed.data.settings
    );
    return NextResponse.json({ project }, { status: 201 });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Erreur lors de la création du projet.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
