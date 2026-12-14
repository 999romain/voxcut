"use client";

import React from "react";
import { AlertCircle, Check, Loader2, RefreshCw } from "lucide-react";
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
      className={`group relative flex flex-col overflow-hidden rounded-xl border text-left transition-colors duration-150 ${
        selected
          ? "border-[#efe9de]/[0.32] bg-[#262421]"
          : "border-[#efe9de]/[0.08] bg-[#1c1a18] hover:border-[#efe9de]/[0.18]"
      }`}
    >
      {/* Signature 2px highlighter top bar on active plan */}
      {selected && (
        <span
          aria-hidden="true"
          className="absolute inset-x-0 top-0 z-10 h-[2px]"
          style={{ backgroundColor: highlighterColor }}
        />
      )}

      {/* Lightweight Cropped Thumbnail Preview */}
      <div className="relative h-24 w-full overflow-hidden bg-[#12110f]">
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
            <div
              className="pointer-events-none absolute left-1/2 top-1/2 h-3.5 w-16 -translate-x-1/2 -translate-y-1/2 -rotate-1 rounded-xs opacity-75 mix-blend-multiply"
              style={{ backgroundColor: highlighterColor }}
            />
            <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#12110f]/75 via-transparent to-[#12110f]/20" />
          </>
        ) : (
          <div className="flex h-full w-full flex-col items-center justify-center gap-2 px-3 text-center">
            {isBusy ? (
              <>
                <Loader2
                  className="h-4 w-4 animate-spin text-[#aaa398]"
                  strokeWidth={1.5}
                />
                <span className="text-xs text-[#aaa398]">
                  {word.status === "searching"
                    ? "Recherche…"
                    : word.status === "capturing"
                      ? "Capture…"
                      : "En file…"}
                </span>
              </>
            ) : word.status === "error" ? (
              <>
                <AlertCircle
                  className="h-4 w-4 text-[#e5484d]"
                  strokeWidth={1.5}
                />
                <span className="line-clamp-2 text-xs text-[#e5484d]">
                  Capture échouée
                </span>
              </>
            ) : (
              <span className="text-xs text-[#8a847a]">En attente</span>
            )}
          </div>
        )}

        {/* Quiet mono index tag */}
        <div className="absolute left-2 top-2 flex items-center gap-1 rounded bg-[#12110f]/85 px-1.5 py-0.5 font-mono text-xs tabular-nums text-[#efe9de]">
          <span>{String(word.index + 1).padStart(2, "0")}</span>
          {word.status === "ready" && (
            <Check className="h-3 w-3 text-[#4cc38a]" strokeWidth={1.75} />
          )}
        </div>

        {/* Quick regenerate button */}
        <button
          type="button"
          title="Trouver un autre article"
          aria-label={`Trouver un autre article pour ${word.word}`}
          disabled={isBusy}
          onClick={(e) => {
            e.stopPropagation();
            onRegenerate(word.id);
          }}
          className="absolute right-2 top-2 flex h-7 w-7 items-center justify-center rounded-md border border-[#efe9de]/[0.14] bg-[#12110f]/85 text-[#aaa398] transition-colors duration-150 hover:border-[#efe9de]/[0.3] hover:text-[#efe9de] disabled:opacity-40"
        >
          <RefreshCw
            className={`h-3.5 w-3.5 ${isBusy ? "animate-spin" : ""}`}
            strokeWidth={1.5}
          />
        </button>
      </div>

      {/* Label + Domain */}
      <div className="flex flex-col gap-0.5 px-3 py-2">
        <span className="truncate text-[13px] font-medium text-[#efe9de]">
          {word.word}
        </span>
        <span className="truncate font-mono text-xs text-[#8a847a]">
          {word.isSyntheticFallback
            ? "Carte générée"
            : word.sourceDomain ||
              (word.status === "error" ? "Relancer la capture" : "—")}
        </span>
      </div>
    </div>
  );
});
