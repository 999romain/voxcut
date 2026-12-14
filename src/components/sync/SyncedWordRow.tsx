"use client";

import React from "react";
import { Link2, Play, Scissors } from "lucide-react";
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
        className={`flex flex-wrap items-center gap-2 rounded-lg border px-2.5 py-1.5 transition ${
          item.selected
            ? "border-white/[0.09] bg-white/[0.03]"
            : "border-white/[0.03] bg-black/25 opacity-40"
        }`}
      >
        <input
          type="checkbox"
          checked={item.selected}
          onChange={(e) => onUpdate(item.id, { selected: e.target.checked })}
          className="h-3.5 w-3.5 cursor-pointer accent-[#FFE838]"
        />

        <button
          type="button"
          title="Écouter ce passage"
          onClick={() => onPlaySnippet(item)}
          className="rounded p-1 text-zinc-400 hover:bg-white/10 hover:text-white"
        >
          <Play className="h-3 w-3" />
        </button>

        <input
          type="text"
          value={item.word}
          onChange={(e) => onUpdate(item.id, { word: e.target.value })}
          className="min-w-[140px] flex-1 rounded border border-transparent bg-transparent px-1.5 py-0.5 text-xs font-medium text-zinc-100 outline-none focus:border-white/20 focus:bg-zinc-950"
        />

        <div className="flex items-center gap-1 font-mono text-[11px]">
          <input
            type="number"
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
            className="w-15 rounded border border-white/10 bg-zinc-950 px-1.5 py-0.5 text-right text-zinc-200 outline-none focus:border-white/30"
          />
          <span className="text-zinc-600">→</span>
          <input
            type="number"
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
            className="w-15 rounded border border-white/10 bg-zinc-950 px-1.5 py-0.5 text-right text-zinc-200 outline-none focus:border-white/30"
          />
          <span
            className={`w-11 text-right text-[10px] ${
              isFast ? "text-amber-400" : "text-emerald-400/80"
            }`}
          >
            {vocalDur.toFixed(2)}s
          </span>
        </div>

        <div className="flex items-center gap-1">
          {wordCount > 1 && (
            <button
              type="button"
              title="Diviser ce groupe"
              onClick={() => onSplit(index)}
              className="rounded border border-white/10 bg-white/[0.04] p-1 text-zinc-300 hover:bg-white/[0.12]"
            >
              <Scissors className="h-2.5 w-2.5" />
            </button>
          )}
          {index < totalCount - 1 && (
            <button
              type="button"
              title="Fusionner avec le suivant"
              onClick={() => onMergeWithNext(index)}
              className="inline-flex items-center gap-0.5 rounded border border-white/10 bg-white/[0.04] px-1.5 py-0.5 text-[10px] text-zinc-300 hover:bg-white/[0.12]"
            >
              <Link2 className="h-2.5 w-2.5" />+
            </button>
          )}
        </div>
      </div>

      {hasSilenceAfter && (
        <div className="flex items-center justify-between rounded-md border border-dashed border-sky-400/25 bg-sky-400/[0.05] px-2.5 py-1 font-mono text-[10px] text-sky-300/90">
          <span>
            ⏸ {nextSelectedStart !== null ? "Pause instrumentale" : "Outro"} ·{" "}
            {item.end.toFixed(2)}s → {nextStart.toFixed(2)}s (
            {gapAfter.toFixed(2)}s)
          </span>
          <span>
            {silenceMode === "fade" ? "Fondu texturé" : "Plan maintenu"}
          </span>
        </div>
      )}
    </>
  );
}
