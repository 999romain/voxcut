"use client";

import React from "react";
import { Loader2, Play, Volume2 } from "lucide-react";

interface AudioTimingControlsProps {
  syncOffsetMs: number;
  anticipationMs: number;
  silenceThresholdSec: number;
  silenceMode: "fade" | "hold";
  volume: number;
  fadeInSec: number;
  fadeOutSec: number;
  selectedCount: number;
  highlighterColor: string;
  isSaving: boolean;
  isScraping: boolean;
  onChangeSyncOffsetMs: (val: number) => void;
  onChangeAnticipationMs: (val: number) => void;
  onChangeSilenceThresholdSec: (val: number) => void;
  onChangeSilenceMode: (mode: "fade" | "hold") => void;
  onChangeVolume: (val: number) => void;
  onChangeFadeInSec: (val: number) => void;
  onChangeFadeOutSec: (val: number) => void;
  onApplyTimingsOnly: () => void;
  onLaunchCaptures: () => void;
}

export function AudioTimingControls({
  syncOffsetMs,
  anticipationMs,
  silenceThresholdSec,
  silenceMode,
  volume,
  fadeInSec,
  fadeOutSec,
  selectedCount,
  highlighterColor,
  isSaving,
  isScraping,
  onChangeSyncOffsetMs,
  onChangeAnticipationMs,
  onChangeSilenceThresholdSec,
  onChangeSilenceMode,
  onChangeVolume,
  onChangeFadeInSec,
  onChangeFadeOutSec,
  onApplyTimingsOnly,
  onLaunchCaptures,
}: AudioTimingControlsProps) {
  return (
    <>
      <div className="grid gap-4 rounded-xl border border-[#efe9de]/[0.08] bg-[#161513] p-4 sm:grid-cols-2 lg:grid-cols-4">
        <label className="block">
          <div className="mb-1.5 flex justify-between text-xs">
            <span className="text-[#aaa398]">Décalage global</span>
            <span className="font-mono tabular-nums text-[#efe9de]">
              {syncOffsetMs > 0 ? "+" : ""}
              {syncOffsetMs} ms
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
          <div className="mb-1.5 flex justify-between text-xs">
            <span className="text-[#aaa398]">Anticipation trait</span>
            <span className="font-mono tabular-nums text-[#efe9de]">
              -{anticipationMs} ms
            </span>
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
          <div className="mb-1.5 flex justify-between text-xs">
            <span className="text-[#aaa398]">Seuil de silence</span>
            <span className="font-mono tabular-nums text-[#efe9de]">
              {silenceThresholdSec.toFixed(2)} s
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

        <div className="flex flex-col justify-between gap-2">
          <span className="text-xs text-[#aaa398]">Pendant les silences</span>
          <div className="grid grid-cols-2 gap-1 rounded-lg border border-[#efe9de]/[0.08] bg-[#12110f] p-1 text-xs">
            <button
              type="button"
              onClick={() => onChangeSilenceMode("fade")}
              className={`h-7 rounded-md font-medium transition-colors duration-150 ${
                silenceMode === "fade"
                  ? "bg-[#262421] text-[#efe9de]"
                  : "text-[#8a847a] hover:text-[#aaa398]"
              }`}
            >
              Fondu sombre
            </button>
            <button
              type="button"
              onClick={() => onChangeSilenceMode("hold")}
              className={`h-7 rounded-md font-medium transition-colors duration-150 ${
                silenceMode === "hold"
                  ? "bg-[#262421] text-[#efe9de]"
                  : "text-[#8a847a] hover:text-[#aaa398]"
              }`}
            >
              Maintenir
            </button>
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-4 border-t border-[#efe9de]/[0.08] pt-4">
        <div className="flex flex-wrap items-center gap-5">
          <label className="flex items-center gap-2 text-xs text-[#aaa398]">
            <Volume2 className="h-4 w-4 text-[#8a847a]" strokeWidth={1.5} />
            <span>Volume</span>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={volume}
              onChange={(e) => onChangeVolume(parseFloat(e.target.value))}
              className="w-20"
            />
            <span className="w-11 whitespace-nowrap font-mono tabular-nums text-[#efe9de]">
              {Math.round(volume * 100)}%
            </span>
          </label>

          <label className="flex items-center gap-2 text-xs text-[#aaa398]">
            <span className="whitespace-nowrap">Fondu entrée</span>
            <input
              type="range"
              min={0}
              max={1.5}
              step={0.05}
              value={fadeInSec}
              onChange={(e) => onChangeFadeInSec(parseFloat(e.target.value))}
              className="w-16"
            />
            <span className="w-11 whitespace-nowrap font-mono tabular-nums text-[#efe9de]">
              {fadeInSec.toFixed(2)}s
            </span>
          </label>

          <label className="flex items-center gap-2 text-xs text-[#aaa398]">
            <span className="whitespace-nowrap">Fondu sortie</span>
            <input
              type="range"
              min={0}
              max={2.0}
              step={0.05}
              value={fadeOutSec}
              onChange={(e) => onChangeFadeOutSec(parseFloat(e.target.value))}
              className="w-16"
            />
            <span className="w-11 whitespace-nowrap font-mono tabular-nums text-[#efe9de]">
              {fadeOutSec.toFixed(2)}s
            </span>
          </label>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={isSaving}
            onClick={onApplyTimingsOnly}
            className="h-9 rounded-lg border border-[#efe9de]/[0.12] bg-[#262421] px-3 text-[13px] font-medium text-[#efe9de] transition-colors duration-150 hover:border-[#efe9de]/[0.24] disabled:opacity-40"
          >
            Enregistrer les temps
          </button>

          <button
            type="button"
            disabled={isSaving || isScraping || selectedCount === 0}
            onClick={onLaunchCaptures}
            className="inline-flex h-9 items-center gap-2 rounded-lg px-4 text-[13px] font-medium text-[#12110f] transition-opacity duration-150 hover:opacity-90 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-45"
            style={{ backgroundColor: highlighterColor }}
          >
            {isSaving || isScraping ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.5} />
                Capture des articles…
              </>
            ) : (
              <>
                <Play className="h-4 w-4" strokeWidth={1.5} />
                Capturer les {selectedCount} plans
              </>
            )}
          </button>
        </div>
      </div>
    </>
  );
}
