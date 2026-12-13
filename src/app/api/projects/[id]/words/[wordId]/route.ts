import { NextResponse } from "next/server";
import { z } from "zod";
import { mutateProject } from "@/lib/storage/projectStore";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UpdateWordSchema = z.object({
  framing: z
    .object({
      zoom: z.number().min(0.5).max(2.5).optional(),
      offsetX: z.number().min(-35).max(35).optional(),
      offsetY: z.number().min(-35).max(35).optional(),
      bboxPadX: z.number().min(-10).max(40).optional(),
      bboxPadY: z.number().min(-10).max(30).optional(),
    })
    .optional(),
  durationOverrideSec: z.number().min(0.2).max(4).nullable().optional(),
});

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string; wordId: string }> }
) {
  try {
    const { id, wordId } = await context.params;
    const body = await request.json();
    const parsed = UpdateWordSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Ajustements invalides." }, { status: 400 });
    }

    const updated = await mutateProject(id, (p) => {
      const target = p.words.find((w) => w.id === wordId);
      if (!target) return;
      if (parsed.data.framing) {
        target.framing = {
          ...target.framing,
          ...parsed.data.framing,
        };
      }
      if (parsed.data.durationOverrideSec !== undefined) {
        target.durationOverrideSec =
          parsed.data.durationOverrideSec === null
            ? undefined
            : parsed.data.durationOverrideSec;
      }
    });

    if (!updated) {
      return NextResponse.json({ error: "Projet introuvable." }, { status: 404 });
    }

    return NextResponse.json({ project: updated });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Erreur de mise à jour du plan.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
