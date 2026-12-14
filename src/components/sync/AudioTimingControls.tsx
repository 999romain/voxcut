"use client";

import React from "react";
import { Loader2, Volume2, Wand2 } from "lucide-react";

interface AudioTimingControlsProps {
  syncOffsetMs: number;
  anticipationMs: number;
  silenceThresholdSec: number;
  silenceMode: "fade" | "hold";
  volume: number;
  selectedCount: number;
  highlighterColor: string;
  isSaving: boolean;
  isScraping: boolean;
  onChangeSyncOffsetMs: (val: number) => void;
  onChangeAnticipationMs: (val: number) => void;
  onChangeSilenceThresholdSec: (val: number) => void;
  onChangeSilenceMode: (mode: "fade" | "hold") => void;
  onChangeVolume: (val: number) => void;
  onApplyTimingsOnly: () => void;
  onLaunchCaptures: () => void;
}

export function AudioTimingControls({
  syncOffsetMs,
  anticipationMs,
  silenceThresholdSec,
  silenceMode,
  volume,
  selectedCount,
  highlighterColor,
  isSaving,
  isScraping,
  onChangeSyncOffsetMs,
  onChangeAnticipationMs,
  onChangeSilenceThresholdSec,
  onChangeSilenceMode,
  onChangeVolume,
  onApplyTimingsOnly,
  onLaunchCaptures,
}: AudioTimingControlsProps) {
  return (
    <>
      <div className="grid gap-3 rounded-xl border border-white/[0.06] bg-black/30 p-3 sm:grid-cols-2 lg:grid-cols-4">
        <label className="block">
          <div className="mb-1 flex justify-between text-[11px] text-zinc-400">
            <span>Décalage global</span>
            <span className="font-mono text-zinc-200">
              {syncOffsetMs > 0 ? "+" : ""}
              {syncOffsetMs}ms
            </span>
          </div>
          <input
            type="range"
            min={-250}
            max={250}
            step={10}
            value={syncOffsetMs}
            onChange={(e) => onChangeSyncOffsetMs(parseInt(e.target.value, 10))}
            className="w-full"
          />
        </label>

        <label className="block">
          <div className="mb-1 flex justify-between text-[11px] text-zinc-400">
            <span>Anticipation Stabilo</span>
            <span className="font-mono text-zinc-200">-{anticipationMs}ms</span>
          </div>
          <input
            type="range"
            min={0}
            max={180}
            step={5}
            value={anticipationMs}
            onChange={(e) =>
              onChangeAnticipationMs(parseInt(e.target.value, 10))
            }
            className="w-full"
          />
        </label>

        <label className="block">
          <div className="mb-1 flex justify-between text-[11px] text-zinc-400">
            <span>Seuil vide / pause</span>
            <span className="font-mono text-zinc-200">
              {silenceThresholdSec.toFixed(2)}s
            </span>
          </div>
          <input
            type="range"
            min={0.2}
            max={1.5}
            step={0.05}
            value={silenceThresholdSec}
            onChange={(e) =>
              onChangeSilenceThresholdSec(parseFloat(e.target.value))
            }
            className="w-full"
          />
        </label>

        <div className="flex flex-col justify-between gap-1.5">
          <span className="text-[11px] text-zinc-400">Pendant les vides</span>
          <div className="grid grid-cols-2 gap-1 rounded-md border border-white/10 bg-zinc-950 p-0.5 text-[11px]">
            <button
              type="button"
              onClick={() => onChangeSilenceMode("fade")}
              className={`rounded py-1 font-medium transition ${
                silenceMode === "fade"
                  ? "bg-white/15 text-white"
                  : "text-zinc-500 hover:text-zinc-300"
              }`}
            >
              Fondu noir
            </button>
            <button
              type="button"
              onClick={() => onChangeSilenceMode("hold")}
              className={`rounded py-1 font-medium transition ${
                silenceMode === "hold"
                  ? "bg-white/15 text-white"
                  : "text-zinc-500 hover:text-zinc-300"
              }`}
            >
              Maintenir
            </button>
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-4 border-t border-white/[0.07] pt-3">
        <label className="flex items-center gap-2 text-xs text-zinc-400">
          <Volume2 className="h-3.5 w-3.5" />
          <span>Volume piste</span>
          <input
            type="range"
            min={0}
            max={1}
            step={0.05}
            value={volume}
            onChange={(e) => onChangeVolume(parseFloat(e.target.value))}
            className="w-24"
          />
          <span className="w-9 font-mono text-zinc-200">
            {Math.round(volume * 100)}%
          </span>
        </label>

        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={isSaving}
            onClick={onApplyTimingsOnly}
            className="rounded-lg border border-white/10 bg-white/[0.05] px-3 py-2 text-xs font-medium text-zinc-200 hover:bg-white/[0.12] disabled:opacity-40"
          >
            Appliquer timings
          </button>

          <button
            type="button"
            disabled={isSaving || isScraping || selectedCount === 0}
            onClick={onLaunchCaptures}
            className="inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold text-black shadow-lg transition hover:brightness-105 disabled:cursor-not-allowed disabled:opacity-45"
            style={{ backgroundColor: highlighterColor }}
          >
            {isSaving || isScraping ? (
              <>
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                Capture Playwright…
              </>
            ) : (
              <>
                <Wand2 className="h-3.5 w-3.5" />
                Lancer les {selectedCount} captures presse
              </>
            )}
          </button>
        </div>
      </div>
    </>
  );
}
