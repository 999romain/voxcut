"use client";

import React from "react";
import { Link2, Pause, Play, Scissors } from "lucide-react";
import type { SyncedWordItem } from "@/types/project";

interface SyncedWordRowProps {
  item: SyncedWordItem;
  index: number;
  totalCount: number;
  nextSelectedStart: number | null;
  totalDurationSec: number;
  silenceThresholdSec: number;
  silenceMode: "fade" | "hold";
  onPlaySnippet: (item: SyncedWordItem) => void;
  onUpdate: (id: string, patch: Partial<SyncedWordItem>) => void;
  onSplit: (index: number) => void;
  onMergeWithNext: (index: number) => void;
}

export function SyncedWordRow({
  item,
  index,
  totalCount,
  nextSelectedStart,
  totalDurationSec,
  silenceThresholdSec,
  silenceMode,
  onPlaySnippet,
  onUpdate,
  onSplit,
  onMergeWithNext,
}: SyncedWordRowProps) {
  const nextStart = nextSelectedStart ?? totalDurationSec;
  const vocalDur = Math.max(0.05, item.end - item.start);
  const gapAfter = item.selected ? nextStart - item.end : 0;
  const hasSilenceAfter = item.selected && gapAfter >= silenceThresholdSec;
  const isFast = nextStart - item.start < 0.32;
  const wordCount = item.word.trim().split(/\s+/).filter(Boolean).length;

  return (
    <>
      <div
        className={`flex min-h-10 flex-wrap items-center gap-2 rounded-lg border px-3 py-1 transition-colors duration-150 ${
          item.selected
            ? "border-[#efe9de]/[0.08] bg-[#161513] hover:border-[#efe9de]/[0.16]"
            : "border-[#efe9de]/[0.04] bg-[#12110f] opacity-45"
        }`}
      >
        <input
          type="checkbox"
          aria-label={`Inclure « ${item.word} »`}
          checked={item.selected}
          onChange={(e) => onUpdate(item.id, { selected: e.target.checked })}
          className="h-4 w-4 cursor-pointer accent-[#efe9de]"
        />

        <button
          type="button"
          title="Écouter ce passage"
          aria-label={`Écouter « ${item.word} »`}
          onClick={() => onPlaySnippet(item)}
          className="flex h-7 w-7 items-center justify-center rounded-md text-[#8a847a] transition-colors duration-150 hover:bg-[#262421] hover:text-[#efe9de]"
        >
          <Play className="h-3.5 w-3.5" strokeWidth={1.5} />
        </button>

        <input
          type="text"
          aria-label="Texte du plan"
          value={item.word}
          onChange={(e) => onUpdate(item.id, { word: e.target.value })}
          className="h-7 min-w-[140px] flex-1 rounded-md border border-transparent bg-transparent px-2 text-[13px] font-medium text-[#efe9de] outline-none focus:border-[#efe9de]/[0.2] focus:bg-[#1c1a18]"
        />

        <div className="flex items-center gap-1.5 font-mono text-xs tabular-nums">
          <input
            type="number"
            aria-label="Début en secondes"
            step={0.05}
            min={0}
            value={item.start}
            onChange={(e) => {
              const nextStartVal = Math.max(0, parseFloat(e.target.value) || 0);
              onUpdate(item.id, {
                start: nextStartVal,
                ...(item.end < nextStartVal ? { end: nextStartVal + 0.05 } : {}),
              });
            }}
            className="h-7 w-[68px] rounded-md border border-[#efe9de]/[0.08] bg-[#1c1a18] px-2 text-right text-[#efe9de] outline-none [appearance:textfield] focus:border-[#efe9de]/[0.24] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
          />
          <span className="text-[#8a847a]">→</span>
          <input
            type="number"
            aria-label="Fin en secondes"
            step={0.05}
            min={item.start}
            value={item.end}
            onChange={(e) =>
              onUpdate(item.id, {
                end: Math.max(
                  item.start + 0.05,
                  parseFloat(e.target.value) || item.start + 0.2
                ),
              })
            }
            className="h-7 w-[68px] rounded-md border border-[#efe9de]/[0.08] bg-[#1c1a18] px-2 text-right text-[#efe9de] outline-none [appearance:textfield] focus:border-[#efe9de]/[0.24] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
          />
          <span
            className={`w-12 text-right ${
              isFast ? "text-[#e5a84d]" : "text-[#4cc38a]"
            }`}
          >
            {vocalDur.toFixed(2)} s
          </span>
        </div>

        <div className="flex items-center gap-1">
          {wordCount > 1 ? (
            <button
              type="button"
              title="Diviser ce groupe"
              aria-label="Diviser ce groupe"
              onClick={() => onSplit(index)}
              className="flex h-7 w-7 items-center justify-center rounded-md border border-[#efe9de]/[0.08] bg-[#1c1a18] text-[#aaa398] transition-colors duration-150 hover:border-[#efe9de]/[0.2] hover:text-[#efe9de]"
            >
              <Scissors className="h-3.5 w-3.5" strokeWidth={1.5} />
            </button>
          ) : (
            <span className="h-7 w-7 shrink-0" aria-hidden="true" />
          )}
          {index < totalCount - 1 ? (
            <button
              type="button"
              title="Fusionner avec le plan suivant"
              aria-label="Fusionner avec le plan suivant"
              onClick={() => onMergeWithNext(index)}
              className="flex h-7 w-7 items-center justify-center rounded-md border border-[#efe9de]/[0.08] bg-[#1c1a18] text-[#aaa398] transition-colors duration-150 hover:border-[#efe9de]/[0.2] hover:text-[#efe9de]"
            >
              <Link2 className="h-3.5 w-3.5" strokeWidth={1.5} />
            </button>
          ) : (
            <span className="h-7 w-7 shrink-0" aria-hidden="true" />
          )}
        </div>
      </div>

      {hasSilenceAfter && (
        <div className="flex items-center justify-between rounded-md border border-dashed border-[#efe9de]/[0.12] bg-[#12110f] px-3 py-1.5 font-mono text-xs tabular-nums text-[#8a847a]">
          <span className="inline-flex items-center gap-2">
            <Pause className="h-3 w-3" strokeWidth={1.5} />
            {nextSelectedStart !== null ? "Pause instrumentale" : "Fin musicale"}{" "}
            · {item.end.toFixed(2)} s → {nextStart.toFixed(2)} s (
            {gapAfter.toFixed(2)} s)
          </span>
          <span>
            {silenceMode === "fade" ? "Fondu sombre" : "Plan maintenu"}
          </span>
        </div>
      )}
    </>
  );
}
