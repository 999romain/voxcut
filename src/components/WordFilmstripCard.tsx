"use client";

import React from "react";
import {
  AlertCircle,
  CheckCircle2,
  Loader2,
  RefreshCw,
} from "lucide-react";
import type { WordCapture } from "@/types/project";

interface WordFilmstripCardProps {
  word: WordCapture;
  selected: boolean;
  highlighterColor: string;
  onSelect: (wordId: string) => void;
  onRegenerate: (wordId: string) => void;
}

export const WordFilmstripCard = React.memo(function WordFilmstripCard({
  word,
  selected,
  highlighterColor,
  onSelect,
  onRegenerate,
}: WordFilmstripCardProps) {
  const isBusy =
    word.status === "pending" ||
    word.status === "searching" ||
    word.status === "capturing";

  const hasCroppedThumb = Boolean(word.thumbnailUrl);
  const previewSrc = word.thumbnailUrl || word.imageUrl;

  const centerPctX = word.bbox
    ? (word.bbox.nx + word.bbox.nWidth / 2) * 100
    : 50;
  const centerPctY = word.bbox
    ? (word.bbox.ny + word.bbox.nHeight / 2) * 100
    : 50;

  return (
    <div
      role="button"
      tabIndex={0}
      onClick={() => onSelect(word.id)}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onSelect(word.id);
        }
      }}
      className={`group relative flex flex-col overflow-hidden rounded-xl border text-left transition-colors ${
        selected
          ? "border-white/40 bg-zinc-900 ring-1 ring-white/25"
          : "border-white/[0.08] bg-[#111114] hover:border-white/20"
      }`}
    >
      {/* Lightweight Cropped Thumbnail Preview */}
      <div className="relative h-24 w-full overflow-hidden bg-zinc-950">
        {word.status === "ready" && previewSrc ? (
          <>
            <img
              src={previewSrc}
              alt={word.word}
              loading="lazy"
              decoding="async"
              className="h-full w-full object-cover"
              style={
                hasCroppedThumb
                  ? undefined
                  : {
                      objectPosition: `${centerPctX}% ${centerPctY}%`,
                      transform: "scale(1.65)",
                      transformOrigin: `${centerPctX}% ${centerPctY}%`,
                    }
              }
            />
            {/* Simulated mini highlighter center bar */}
            <div
              className="pointer-events-none absolute left-1/2 top-1/2 h-3.5 w-16 -translate-x-1/2 -translate-y-1/2 -rotate-1 rounded-xs mix-blend-multiply opacity-75"
              style={{ backgroundColor: highlighterColor }}
            />
            <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/70 via-transparent to-black/20" />
          </>
        ) : (
          <div className="flex h-full w-full flex-col items-center justify-center gap-1.5 px-3 text-center">
            {isBusy ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin text-zinc-400" />
                <span className="text-[11px] text-zinc-400">
                  {word.status === "searching"
                    ? "Recherche web…"
                    : word.status === "capturing"
                      ? "Capture HD…"
                      : "En file…"}
                </span>
              </>
            ) : word.status === "error" ? (
              <>
                <AlertCircle className="h-4 w-4 text-red-400" />
                <span className="line-clamp-2 text-[10px] text-red-300">
                  Échec capture
                </span>
              </>
            ) : (
              <span className="text-xs text-zinc-500">En attente</span>
            )}
          </div>
        )}

        {/* Top index pill */}
        <div className="absolute left-2 top-2 flex items-center gap-1 rounded bg-black/80 px-1.5 py-0.5 font-mono text-[10px] text-zinc-200">
          <span>{String(word.index + 1).padStart(2, "0")}</span>
          {word.status === "ready" && (
            <CheckCircle2 className="h-2.5 w-2.5 text-emerald-400" />
          )}
        </div>

        {/* Quick regenerate button */}
        <button
          type="button"
          title="Relancer la recherche pour ce mot"
          disabled={isBusy}
          onClick={(e) => {
            e.stopPropagation();
            onRegenerate(word.id);
          }}
          className="absolute right-2 top-2 rounded-md border border-white/15 bg-black/80 p-1.5 text-zinc-200 opacity-90 transition hover:bg-black hover:text-white disabled:opacity-40"
        >
          <RefreshCw className={`h-3 w-3 ${isBusy ? "animate-spin" : ""}`} />
        </button>
      </div>

      {/* Label + Domain */}
      <div className="flex flex-col gap-0.5 px-2.5 py-2">
        <span className="truncate text-xs font-semibold text-zinc-100">
          {word.word}
        </span>
        <span className="truncate font-mono text-[10px] text-zinc-500">
          {word.sourceDomain ||
            (word.status === "error" ? "Cliquez pour relancer" : "—")}
        </span>
      </div>
    </div>
  );
});
