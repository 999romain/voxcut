"use client";

import React, { useEffect, useState } from "react";
import {
  ExternalLink,
  RefreshCw,
  RotateCcw,
  SlidersHorizontal,
  Globe,
  Crosshair,
} from "lucide-react";
import {
  DEFAULT_FRAMING,
  type FramingAdjustment,
  type WordCapture,
} from "@/types/project";

interface WordInspectorProps {
  word: WordCapture;
  highlighterColor: string;
  onUpdateFraming: (
    wordId: string,
    framing: Partial<FramingAdjustment>,
    durationOverrideSec?: number | null
  ) => void;
  onRegenerate: (
    wordId: string,
    opts?: { customQuery?: string; customUrl?: string; newWord?: string }
  ) => void;
}

export function WordInspector({
  word,
  highlighterColor,
  onUpdateFraming,
  onRegenerate,
}: WordInspectorProps) {
  const [customQuery, setCustomQuery] = useState(word.query || word.word);
  const [customUrl, setCustomUrl] = useState("");
  const [showAdvanced, setShowAdvanced] = useState(false);

  useEffect(() => {
    setCustomQuery(word.query || word.word);
    setCustomUrl("");
  }, [word.id, word.query, word.word]);

  const isBusy =
    word.status === "pending" ||
    word.status === "searching" ||
    word.status === "capturing";

  return (
    <div className="rounded-xl border border-white/[0.08] bg-[#111114] p-4">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.07] pb-3">
        <div className="flex items-center gap-2.5">
          <span
            className="inline-flex h-6 min-w-6 items-center justify-center rounded-md px-1.5 font-mono text-xs font-semibold text-black"
            style={{ backgroundColor: highlighterColor }}
          >
            {String(word.index + 1).padStart(2, "0")}
          </span>
          <div>
            <h3 className="text-sm font-semibold text-zinc-100">
              Plan « {word.word} »
            </h3>
            {word.sourceDomain && (
              <a
                href={word.sourceUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 text-xs text-zinc-400 hover:text-zinc-200"
              >
                <span className="max-w-[280px] truncate">
                  {word.sourceTitle || word.sourceDomain}
                </span>
                <ExternalLink className="h-3 w-3 shrink-0" />
              </a>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setShowAdvanced((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.03] px-2.5 py-1.5 text-xs text-zinc-300 transition hover:bg-white/[0.08]"
          >
            <Globe className="h-3.5 w-3.5" />
            Source / URL
          </button>
          <button
            type="button"
            disabled={isBusy}
            onClick={() => onRegenerate(word.id)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.06] px-3 py-1.5 text-xs font-medium text-white transition hover:bg-white/[0.12] disabled:opacity-40"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${isBusy ? "animate-spin" : ""}`} />
            Nouvel article
          </button>
        </div>
      </div>

      {showAdvanced && (
        <div className="mt-3 grid gap-2.5 rounded-lg border border-white/[0.07] bg-black/30 p-3 md:grid-cols-2">
          <div>
            <label className="mb-1 block text-[11px] uppercase tracking-wider text-zinc-400">
              Requête de recherche personnalisée
            </label>
            <input
              type="text"
              value={customQuery}
              onChange={(e) => setCustomQuery(e.target.value)}
              placeholder={`ex: "${word.word}" économie`}
              className="w-full rounded-md border border-white/10 bg-zinc-950 px-2.5 py-1.5 text-xs text-zinc-100 outline-none focus:border-white/30"
            />
          </div>
          <div>
            <label className="mb-1 block text-[11px] uppercase tracking-wider text-zinc-400">
              URL d&apos;article spécifique (optionnel)
            </label>
            <input
              type="url"
              value={customUrl}
              onChange={(e) => setCustomUrl(e.target.value)}
              placeholder="https://www.francetvinfo.fr/..."
              className="w-full rounded-md border border-white/10 bg-zinc-950 px-2.5 py-1.5 text-xs text-zinc-100 outline-none focus:border-white/30"
            />
          </div>
          <div className="md:col-span-2 flex justify-end">
            <button
              type="button"
              disabled={isBusy}
              onClick={() => {
                onRegenerate(word.id, {
                  customQuery: customQuery.trim() || undefined,
                  customUrl: customUrl.trim() || undefined,
                });
                setShowAdvanced(false);
              }}
              className="rounded-md bg-zinc-100 px-3 py-1.5 text-xs font-semibold text-zinc-950 transition hover:bg-white disabled:opacity-40"
            >
              Capturer avec ces paramètres
            </button>
          </div>
        </div>
      )}

      {word.error && (
        <div className="mt-3 rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-300">
          {word.error}
        </div>
      )}

      {/* Framing Sliders */}
      <div className="mt-3.5 grid gap-4 md:grid-cols-2">
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-300">
              <SlidersHorizontal className="h-3.5 w-3.5 text-zinc-400" />
              Cadrage & Surlignage
            </span>
            <button
              type="button"
              onClick={() =>
                onUpdateFraming(word.id, { ...DEFAULT_FRAMING }, null)
              }
              className="inline-flex items-center gap-1 text-[11px] text-zinc-400 hover:text-zinc-200"
            >
              <RotateCcw className="h-3 w-3" />
              Réinitialiser
            </button>
          </div>

          <label className="block">
            <div className="mb-1 flex justify-between text-xs text-zinc-400">
              <span>Zoom caméra</span>
              <span className="font-mono text-zinc-200">
                {word.framing.zoom.toFixed(2)}×
              </span>
            </div>
            <input
              type="range"
              min={0.6}
              max={2.2}
              step={0.05}
              value={word.framing.zoom}
              onChange={(e) =>
                onUpdateFraming(word.id, { zoom: parseFloat(e.target.value) })
              }
              className="w-full"
            />
          </label>

          <div className="grid grid-cols-2 gap-3">
            <label className="block">
              <div className="mb-1 flex justify-between text-xs text-zinc-400">
                <span>Décalage X</span>
                <span className="font-mono text-zinc-200">
                  {word.framing.offsetX > 0 ? "+" : ""}
                  {word.framing.offsetX}%
                </span>
              </div>
              <input
                type="range"
                min={-30}
                max={30}
                step={1}
                value={word.framing.offsetX}
                onChange={(e) =>
                  onUpdateFraming(word.id, {
                    offsetX: parseInt(e.target.value, 10),
                  })
                }
                className="w-full"
              />
            </label>

            <label className="block">
              <div className="mb-1 flex justify-between text-xs text-zinc-400">
                <span>Décalage Y</span>
                <span className="font-mono text-zinc-200">
                  {word.framing.offsetY > 0 ? "+" : ""}
                  {word.framing.offsetY}%
                </span>
              </div>
              <input
                type="range"
                min={-30}
                max={30}
                step={1}
                value={word.framing.offsetY}
                onChange={(e) =>
                  onUpdateFraming(word.id, {
                    offsetY: parseInt(e.target.value, 10),
                  })
                }
                className="w-full"
              />
            </label>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <label className="block">
              <div className="mb-1 flex justify-between text-xs text-zinc-400">
                <span>Marge Stabilo X</span>
                <span className="font-mono text-zinc-200">
                  {word.framing.bboxPadX}px
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={24}
                step={1}
                value={word.framing.bboxPadX}
                onChange={(e) =>
                  onUpdateFraming(word.id, {
                    bboxPadX: parseInt(e.target.value, 10),
                  })
                }
                className="w-full"
              />
            </label>

            <label className="block">
              <div className="mb-1 flex justify-between text-xs text-zinc-400">
                <span>Marge Stabilo Y</span>
                <span className="font-mono text-zinc-200">
                  {word.framing.bboxPadY}px
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={16}
                step={1}
                value={word.framing.bboxPadY}
                onChange={(e) =>
                  onUpdateFraming(word.id, {
                    bboxPadY: parseInt(e.target.value, 10),
                  })
                }
                className="w-full"
              />
            </label>
          </div>
        </div>

        {/* DOM Coordinates & Context Metadata */}
        <div className="flex flex-col justify-between rounded-lg border border-white/[0.06] bg-black/35 p-3">
          <div>
            <div className="mb-2 flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wider text-zinc-400">
              <Crosshair className="h-3.5 w-3.5" />
              Coordonnées DOM (Playwright Range)
            </div>
            {word.bbox ? (
              <div className="grid grid-cols-4 gap-1.5 font-mono text-[11px]">
                <div className="rounded bg-white/[0.04] px-2 py-1">
                  <span className="text-zinc-500">X </span>
                  <span className="text-zinc-200">{Math.round(word.bbox.x)}</span>
                </div>
                <div className="rounded bg-white/[0.04] px-2 py-1">
                  <span className="text-zinc-500">Y </span>
                  <span className="text-zinc-200">{Math.round(word.bbox.y)}</span>
                </div>
                <div className="rounded bg-white/[0.04] px-2 py-1">
                  <span className="text-zinc-500">W </span>
                  <span className="text-zinc-200">{Math.round(word.bbox.width)}</span>
                </div>
                <div className="rounded bg-white/[0.04] px-2 py-1">
                  <span className="text-zinc-500">H </span>
                  <span className="text-zinc-200">{Math.round(word.bbox.height)}</span>
                </div>
              </div>
            ) : (
              <p className="text-xs text-zinc-500">En attente de capture…</p>
            )}
          </div>

          {word.contextSnippet && (
            <p className="mt-3 line-clamp-3 border-l-2 border-white/15 pl-2.5 text-xs leading-relaxed text-zinc-400">
              « {word.contextSnippet} »
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
