import { NextResponse } from "next/server";
import { z } from "zod";
import { planEditorialCuts } from "@/lib/ai/editorialPlanner";
import { verifyMutationRequest } from "@/lib/security/httpGuards";
import { loadProject, mutateProject } from "@/lib/storage/projectStore";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const PlanBodySchema = z.object({
  referenceLyrics: z.string().max(15000).optional(),
  editorialTheme: z.string().max(160).optional(),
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

    let body: unknown = {};
    try {
      body = await request.json();
    } catch {
      body = {};
    }

    const parsed = PlanBodySchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Paramètres invalides pour la Mini IA." },
        { status: 400 }
      );
    }

    const sourceWords =
      project.rawSyncedWords && project.rawSyncedWords.length > 0
        ? project.rawSyncedWords
        : project.syncedWords ?? [];

    if (sourceWords.length === 0) {
      return NextResponse.json(
        { error: "Aucun mot transcrit disponible à analyser." },
        { status: 400 }
      );
    }

    const lang = project.audio?.language === "en" ? "en" : "fr";
    const plan = await planEditorialCuts({
      rawWords: sourceWords,
      referenceLyrics:
        parsed.data.referenceLyrics ?? project.audio?.referenceLyrics,
      customTheme:
        parsed.data.editorialTheme ?? project.settings.editorialTheme,
      lang,
    });

    const usedRef = Boolean(
      (parsed.data.referenceLyrics ?? project.audio?.referenceLyrics)?.trim()
    );
    const steps: string[] = [];
    if (usedRef) {
      steps.push("Alignement & correction orthographique sur vos paroles");
    }
    steps.push(`Thème presse défini : « ${plan.theme} »`);
    steps.push(
      `Regroupement rythmique : ${sourceWords.length} mots bruts → ${plan.cuts.length} séquences`
    );
    steps.push("Génération des requêtes presse thématiques pour chaque plan");

    const updated = await mutateProject(id, (p) => {
      p.syncedWords = plan.cuts;
      p.settings.editorialTheme = plan.theme;
      if (p.render.status === "done") {
        p.render = { status: "idle", progress: 0 };
      }
      if (p.audio && parsed.data.referenceLyrics !== undefined) {
        p.audio.referenceLyrics = parsed.data.referenceLyrics;
      }
      p.aiPlan = {
        engine: plan.engine,
        ranAt: new Date().toISOString(),
        inputWordCount: sourceWords.length,
        outputCutCount: plan.cuts.length,
        theme: plan.theme,
        usedReferenceLyrics: usedRef,
        steps,
      };
      const prevLog = p.activityLog ?? [];
      p.activityLog = [
        {
          id: `log_${Date.now().toString(36)}`,
          at: new Date().toISOString(),
          kind: "ai" as const,
          message: `Mini IA (${plan.engine}) : ${sourceWords.length} mots → ${plan.cuts.length} plans · Thème « ${plan.theme} ».`,
        },
        ...prevLog,
      ].slice(0, 14);
    });

    return NextResponse.json({
      project: updated,
      theme: plan.theme,
      engine: plan.engine,
      cutCount: plan.cuts.length,
    });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Erreur de la Mini IA éditoriale.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
