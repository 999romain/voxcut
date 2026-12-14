import { NextResponse } from "next/server";
import { startProjectMp4Render } from "@/lib/remotion/renderService";
import {
  resolveSafeRenderBaseUrl,
  verifyMutationRequest,
} from "@/lib/security/httpGuards";
import { loadProject } from "@/lib/storage/projectStore";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const project = await loadProject(id);
  if (!project) {
    return NextResponse.json({ error: "Projet introuvable." }, { status: 404 });
  }
  return NextResponse.json({ render: project.render });
}

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const guardError = verifyMutationRequest(request, { requireJson: true });
  if (guardError) return guardError;

  try {
    const { id } = await context.params;
    const assetBaseUrl = resolveSafeRenderBaseUrl(request);

    await startProjectMp4Render(id, assetBaseUrl);
    const project = await loadProject(id);
    return NextResponse.json({ project }, { status: 202 });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Impossible de démarrer le rendu MP4.";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
