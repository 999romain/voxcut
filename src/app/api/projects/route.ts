import { NextResponse } from "next/server";
import { z } from "zod";
import { createAndStartProject } from "@/lib/scraper/projectRunner";
import { verifyMutationRequest } from "@/lib/security/httpGuards";
import { listRecentProjects } from "@/lib/storage/projectStore";
import { PartialProjectSettingsSchema } from "@/lib/validation/schemas";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const CreateProjectSchema = z.object({
  inputText: z.string().min(1, "Veuillez saisir une phrase ou des mots-clés.").max(800),
  settings: PartialProjectSettingsSchema.optional(),
});

export async function GET() {
  const projects = await listRecentProjects(12);
  return NextResponse.json({ projects });
}

export async function POST(request: Request) {
  const guardError = verifyMutationRequest(request, { requireJson: true });
  if (guardError) return guardError;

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
