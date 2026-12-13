import { NextResponse } from "next/server";
import { searchLrclibLyrics } from "@/lib/audio/lyricsMatcher";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const url = new URL(request.url);
    const q = url.searchParams.get("q")?.trim() || "";
    if (!q) {
      return NextResponse.json({ results: [] });
    }
    const results = await searchLrclibLyrics(q);
    return NextResponse.json({ results });
  } catch {
    return NextResponse.json({ results: [] });
  }
}
