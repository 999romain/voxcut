"use client";

import React from "react";
import { SlidersHorizontal } from "lucide-react";
import type { ProjectMode, WordCapture } from "@/types/project";

interface PlaybackCueBarProps {
  readyWords: WordCapture[];
  activePlaybackWordId: string | null;
  selectedWordId: string | null;
  effectiveMode: ProjectMode;
  highlighterColor: string;
  hasAudioWords: boolean;
  showSyncDrawer: boolean;
  onSelectWord: (wordId: string) => void;
  onToggleSyncDrawer: () => void;
}

export function PlaybackCueBar({
  readyWords,
  activePlaybackWordId,
  selectedWordId,
  effectiveMode,
  highlighterColor,
  hasAudioWords,
  showSyncDrawer,
  onSelectWord,
  onToggleSyncDrawer,
}: PlaybackCueBarProps) {
  if (readyWords.length === 0 && !hasAudioWords) return null;

  return (
    <div className="flex w-full flex-wrap items-center justify-between gap-2 border-t border-white/[0.06] pt-3">
      <div className="flex flex-1 flex-wrap items-center gap-1.5">
        {readyWords.map((w) => {
          const isPlayingNow = activePlaybackWordId === w.id;
          const isSelected = selectedWordId === w.id;
          return (
            <button
              key={w.id}
              type="button"
              onClick={() => onSelectWord(w.id)}
              className={`rounded-lg px-2.5 py-1 text-xs font-medium transition-all ${
                isPlayingNow
                  ? "scale-[1.03] text-black shadow-sm"
                  : isSelected
                    ? "border border-white/30 bg-white/12 text-white"
                    : "border border-white/[0.08] bg-white/[0.03] text-zinc-300 hover:border-white/20 hover:text-white"
              }`}
              style={
                isPlayingNow ? { backgroundColor: highlighterColor } : undefined
              }
            >
              {w.word}
            </button>
          );
        })}
        {effectiveMode === "audio" &&
          readyWords.length > 0 &&
          activePlaybackWordId === null && (
            <span className="rounded-lg border border-dashed border-white/10 px-2 py-1 font-mono text-[10px] text-zinc-500">
              ⏸ Respiration instrumentale
            </span>
          )}
      </div>

      {hasAudioWords && (
        <button
          type="button"
          onClick={onToggleSyncDrawer}
          className={`inline-flex shrink-0 items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition ${
            showSyncDrawer
              ? "border-white/30 bg-white/12 text-white"
              : "border-white/10 bg-white/[0.04] text-zinc-300 hover:bg-white/[0.1]"
          }`}
        >
          <SlidersHorizontal className="h-3.5 w-3.5" />
          {showSyncDrawer
            ? "Masquer l'éditeur de synchro"
            : "Ajuster paroles & synchro"}
        </button>
      )}
    </div>
  );
}
