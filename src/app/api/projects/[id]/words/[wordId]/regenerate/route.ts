import { NextResponse } from "next/server";
import { z } from "zod";
import { regenerateWordCapture } from "@/lib/scraper/projectRunner";
import {
  assertSafePublicHttpUrl,
  verifyMutationRequest,
} from "@/lib/security/httpGuards";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const RegenerateSchema = z.object({
  customQuery: z.string().max(240).optional(),
  customUrl: z.string().max(2048).optional().or(z.literal("")),
  newWord: z.string().min(1).max(120).optional(),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string; wordId: string }> }
) {
  const guardError = verifyMutationRequest(request, { requireJson: true });
  if (guardError) return guardError;

  try {
    const { id, wordId } = await context.params;
    let body: unknown = {};
    try {
      body = await request.json();
    } catch {
      body = {};
    }

    const parsed = RegenerateSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Requête invalide." },
        { status: 400 }
      );
    }

    let safeCustomUrl: string | undefined;
    if (parsed.data.customUrl?.trim()) {
      try {
        const verified = await assertSafePublicHttpUrl(parsed.data.customUrl);
        safeCustomUrl = verified.toString();
      } catch (err) {
        return NextResponse.json(
          {
            error:
              err instanceof Error
                ? err.message
                : "URL personnalisée non autorisée.",
          },
          { status: 400 }
        );
      }
    }

    const project = await regenerateWordCapture(id, wordId, {
      customQuery: parsed.data.customQuery,
      customUrl: safeCustomUrl,
      newWord: parsed.data.newWord,
    });

    if (!project) {
      return NextResponse.json({ error: "Projet introuvable." }, { status: 404 });
    }

    return NextResponse.json({ project });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Impossible de relancer la capture.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
