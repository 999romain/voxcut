"use client";

import React, { useEffect, useState } from "react";
import {
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Globe,
  RefreshCw,
  RotateCcw,
  SlidersHorizontal,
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
  const [showSourceForm, setShowSourceForm] = useState(false);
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
    <div className="rounded-xl border border-[#efe9de]/[0.08] bg-[#1c1a18] p-4">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#efe9de]/[0.08] pb-3">
        <div className="flex min-w-0 items-center gap-3">
          <span
            className="inline-flex h-7 min-w-7 items-center justify-center rounded-md px-2 font-mono text-xs font-medium tabular-nums text-[#12110f]"
            style={{ backgroundColor: highlighterColor }}
          >
            {String(word.index + 1).padStart(2, "0")}
          </span>
          <div className="min-w-0">
            <h3 className="truncate text-sm font-medium text-[#efe9de]">
              « {word.word} »
            </h3>
            {word.isSyntheticFallback ? (
              <span className="text-xs text-[#8a847a]">
                Carte typographique locale (aucun article web trouvé)
              </span>
            ) : word.sourceDomain ? (
              <a
                href={word.sourceUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 text-xs text-[#aaa398] transition-colors duration-150 hover:text-[#efe9de]"
              >
                <span className="max-w-[340px] truncate">
                  {word.sourceTitle || word.sourceDomain}
                </span>
                <ExternalLink
                  className="h-3.5 w-3.5 shrink-0 text-[#8a847a]"
                  strokeWidth={1.5}
                />
              </a>
            ) : null}
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setShowSourceForm((v) => !v)}
            className={`inline-flex h-8 items-center gap-2 rounded-lg border px-3 text-xs font-medium transition-colors duration-150 ${
              showSourceForm
                ? "border-[#efe9de]/[0.24] bg-[#262421] text-[#efe9de]"
                : "border-[#efe9de]/[0.08] bg-[#161513] text-[#aaa398] hover:border-[#efe9de]/[0.16] hover:text-[#efe9de]"
            }`}
          >
            <Globe className="h-3.5 w-3.5" strokeWidth={1.5} />
            Choisir un lien
          </button>
          <button
            type="button"
            disabled={isBusy}
            onClick={() => onRegenerate(word.id)}
            className="inline-flex h-8 items-center gap-2 rounded-lg border border-[#efe9de]/[0.12] bg-[#262421] px-3 text-xs font-medium text-[#efe9de] transition-colors duration-150 hover:border-[#efe9de]/[0.24] disabled:opacity-40"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${isBusy ? "animate-spin" : ""}`}
              strokeWidth={1.5}
            />
            Autre article
          </button>
        </div>
      </div>

      {showSourceForm && (
        <div className="mt-3 grid gap-3 rounded-lg border border-[#efe9de]/[0.08] bg-[#161513] p-3 md:grid-cols-2">
          <div>
            <label className="mb-1.5 block text-xs text-[#aaa398]">
              Mots-clés de recherche
            </label>
            <input
              type="text"
              value={customQuery}
              onChange={(e) => setCustomQuery(e.target.value)}
              placeholder={`"${word.word}" société`}
              className="h-9 w-full rounded-lg border border-[#efe9de]/[0.08] bg-[#1c1a18] px-3 text-xs text-[#efe9de] placeholder-[#8a847a] outline-none focus:border-[#efe9de]/[0.24]"
            />
          </div>
          <div>
            <label className="mb-1.5 block text-xs text-[#aaa398]">
              URL précise d&apos;article (facultatif)
            </label>
            <input
              type="url"
              value={customUrl}
              onChange={(e) => setCustomUrl(e.target.value)}
              placeholder="https://www.lemonde.fr/…"
              className="h-9 w-full rounded-lg border border-[#efe9de]/[0.08] bg-[#1c1a18] px-3 text-xs text-[#efe9de] placeholder-[#8a847a] outline-none focus:border-[#efe9de]/[0.24]"
            />
          </div>
          <div className="flex justify-end md:col-span-2">
            <button
              type="button"
              disabled={isBusy}
              onClick={() => {
                onRegenerate(word.id, {
                  customQuery: customQuery.trim() || undefined,
                  customUrl: customUrl.trim() || undefined,
                });
                setShowSourceForm(false);
              }}
              className="h-8 rounded-lg bg-[#efe9de] px-3 text-xs font-medium text-[#12110f] transition-colors duration-150 hover:bg-[#e5ddd0] disabled:opacity-40"
            >
              Capturer cet article
            </button>
          </div>
        </div>
      )}

      {word.error && (
        <div className="mt-3 rounded-lg border border-[#e5484d]/30 bg-[#e5484d]/10 px-3 py-2 text-xs text-[#efe9de]">
          {word.error}
        </div>
      )}

      {/* Framing controls */}
      <div className="mt-4 space-y-3">
        <div className="flex items-center justify-between">
          <span className="inline-flex items-center gap-2 text-xs font-medium text-[#aaa398]">
            <SlidersHorizontal
              className="h-3.5 w-3.5 text-[#8a847a]"
              strokeWidth={1.5}
            />
            Recadrage du plan sélectionné
          </span>
          <div className="flex items-center gap-4">
            <button
              type="button"
              onClick={() => setShowAdvanced((v) => !v)}
              className="inline-flex items-center gap-1 text-xs text-[#8a847a] transition-colors duration-150 hover:text-[#efe9de]"
            >
              Marge surligneur
              {showAdvanced ? (
                <ChevronUp className="h-3.5 w-3.5" strokeWidth={1.5} />
              ) : (
                <ChevronDown className="h-3.5 w-3.5" strokeWidth={1.5} />
              )}
            </button>
            <button
              type="button"
              onClick={() =>
                onUpdateFraming(word.id, { ...DEFAULT_FRAMING }, null)
              }
              className="inline-flex items-center gap-1 text-xs text-[#8a847a] transition-colors duration-150 hover:text-[#efe9de]"
            >
              <RotateCcw className="h-3.5 w-3.5" strokeWidth={1.5} />
              Réinitialiser
            </button>
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-3">
          <label className="block">
            <div className="mb-1.5 flex justify-between text-xs">
              <span className="text-[#aaa398]">Zoom</span>
              <span className="font-mono tabular-nums text-[#efe9de]">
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

          <label className="block">
            <div className="mb-1.5 flex justify-between text-xs">
              <span className="text-[#aaa398]">Décalage horizontal</span>
              <span className="font-mono tabular-nums text-[#efe9de]">
                {word.framing.offsetX > 0 ? "+" : ""}
                {word.framing.offsetX} %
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
            <div className="mb-1.5 flex justify-between text-xs">
              <span className="text-[#aaa398]">Décalage vertical</span>
              <span className="font-mono tabular-nums text-[#efe9de]">
                {word.framing.offsetY > 0 ? "+" : ""}
                {word.framing.offsetY} %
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

        {showAdvanced && (
          <div className="grid gap-4 rounded-lg border border-[#efe9de]/[0.08] bg-[#161513] p-3 sm:grid-cols-2">
            <label className="block">
              <div className="mb-1.5 flex justify-between text-xs">
                <span className="text-[#aaa398]">Largeur du trait</span>
                <span className="font-mono tabular-nums text-[#efe9de]">
                  +{word.framing.bboxPadX} px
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
              <div className="mb-1.5 flex justify-between text-xs">
                <span className="text-[#aaa398]">Hauteur du trait</span>
                <span className="font-mono tabular-nums text-[#efe9de]">
                  +{word.framing.bboxPadY} px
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

            {word.contextSnippet && (
              <p className="line-clamp-2 text-xs leading-relaxed text-[#8a847a] sm:col-span-2">
                Extrait : « {word.contextSnippet} »
              </p>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
