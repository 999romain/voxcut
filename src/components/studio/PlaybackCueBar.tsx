"use client";

import React from "react";
import { Pause } from "lucide-react";
import type { ProjectMode, WordCapture } from "@/types/project";

interface PlaybackCueBarProps {
  readyWords: WordCapture[];
  activePlaybackWordId: string | null;
  selectedWordId: string | null;
  effectiveMode: ProjectMode;
  highlighterColor: string;
  onSelectWord: (wordId: string) => void;
}

export function PlaybackCueBar({
  readyWords,
  activePlaybackWordId,
  selectedWordId,
  effectiveMode,
  highlighterColor,
  onSelectWord,
}: PlaybackCueBarProps) {
  if (readyWords.length === 0) return null;

  return (
    <div className="flex w-full flex-wrap items-center gap-2 border-t border-[#efe9de]/[0.08] pt-4">
      <div className="flex flex-1 flex-wrap items-center gap-1.5">
        {readyWords.map((w) => {
          const isPlayingNow = activePlaybackWordId === w.id;
          const isSelected = selectedWordId === w.id;
          return (
            <button
              key={w.id}
              type="button"
              onClick={() => onSelectWord(w.id)}
              className={`relative rounded-md px-2.5 py-1 text-xs font-medium transition-colors duration-150 ${
                isPlayingNow
                  ? "text-[#12110f]"
                  : isSelected
                    ? "border border-[#efe9de]/[0.24] bg-[#262421] text-[#efe9de]"
                    : "border border-[#efe9de]/[0.08] bg-[#161513] text-[#aaa398] hover:border-[#efe9de]/[0.16] hover:text-[#efe9de]"
              }`}
              style={
                isPlayingNow ? { backgroundColor: highlighterColor } : undefined
              }
            >
              {w.word}
            </button>
          );
        })}

        {effectiveMode === "audio" && activePlaybackWordId === null && (
          <span className="inline-flex items-center gap-1.5 rounded-md border border-dashed border-[#efe9de]/[0.12] px-2 py-1 font-mono text-xs text-[#8a847a]">
            <Pause className="h-3 w-3" strokeWidth={1.5} />
            Respiration instrumentale
          </span>
        )}
      </div>
    </div>
  );
}
