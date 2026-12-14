import { NextResponse } from "next/server";
import { checkForGitHubUpdate } from "@/lib/updates/updateChecker";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const url = new URL(request.url);
  const force = url.searchParams.get("force") === "1";
  const result = await checkForGitHubUpdate({ force });
  return NextResponse.json(result);
}
