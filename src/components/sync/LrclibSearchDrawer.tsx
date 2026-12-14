"use client";

import React from "react";
import { Loader2, Search } from "lucide-react";

export interface LrclibHit {
  id: number;
  trackName: string;
  artistName: string;
  plainLyrics?: string;
  syncedLyrics?: string;
}

interface LrclibSearchDrawerProps {
  lyricsInput: string;
  maxWordsPerLine: number;
  lrclibQuery: string;
  lrclibResults: LrclibHit[];
  isSearchingLyrics: boolean;
  isSaving: boolean;
  onChangeLyrics: (val: string) => void;
  onChangeMaxWordsPerLine: (val: number) => void;
  onChangeLrclibQuery: (val: string) => void;
  onSearchLrclib: () => void;
  onPickPlainHit: (hit: LrclibHit) => void;
  onPickSyncedHit: (hit: LrclibHit) => void;
  onApplySpellingOnly: () => void;
  onApplyAndGroupLines: () => void;
}

export function LrclibSearchDrawer({
  lyricsInput,
  maxWordsPerLine,
  lrclibQuery,
  lrclibResults,
  isSearchingLyrics,
  isSaving,
  onChangeLyrics,
  onChangeMaxWordsPerLine,
  onChangeLrclibQuery,
  onSearchLrclib,
  onPickPlainHit,
  onPickSyncedHit,
  onApplySpellingOnly,
  onApplyAndGroupLines,
}: LrclibSearchDrawerProps) {
  return (
    <div className="space-y-2.5 rounded-xl border border-white/10 bg-black/45 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-[11px] font-medium text-zinc-300">
          Paroles exactes (corrige l&apos;orthographe Whisper / rap / noms propres)
        </span>
        <label className="flex items-center gap-1.5 text-[11px] text-zinc-400">
          <span>Max mots / ligne :</span>
          <select
            value={maxWordsPerLine}
            onChange={(e) =>
              onChangeMaxWordsPerLine(parseInt(e.target.value, 10))
            }
            className="rounded border border-white/10 bg-zinc-950 px-1.5 py-0.5 text-zinc-200 outline-none"
          >
            <option value={2}>2</option>
            <option value={3}>3</option>
            <option value={4}>4</option>
            <option value={6}>6</option>
          </select>
        </label>
      </div>

      <div className="flex gap-1.5">
        <input
          type="text"
          value={lrclibQuery}
          onChange={(e) => onChangeLrclibQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              onSearchLrclib();
            }
          }}
          placeholder="Rechercher un titre sur LRCLIB (ex: Orelsan Basique)…"
          className="flex-1 rounded-lg border border-white/10 bg-zinc-950 px-2.5 py-1.5 text-xs text-zinc-100 outline-none focus:border-white/25"
        />
        <button
          type="button"
          disabled={isSearchingLyrics || !lrclibQuery.trim()}
          onClick={onSearchLrclib}
          className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.06] px-3 py-1.5 text-xs text-zinc-200 hover:bg-white/[0.12] disabled:opacity-40"
        >
          {isSearchingLyrics ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <Search className="h-3.5 w-3.5" />
          )}
          LRCLIB
        </button>
      </div>

      {lrclibResults.length > 0 && (
        <div className="max-h-36 space-y-1 overflow-y-auto rounded-lg border border-white/[0.06] bg-zinc-950 p-1.5">
          {lrclibResults.map((hit) => (
            <div
              key={hit.id}
              className="flex items-center justify-between gap-2 rounded px-2 py-1 text-xs text-zinc-300 hover:bg-white/[0.06]"
            >
              <button
                type="button"
                onClick={() => onPickPlainHit(hit)}
                className="min-w-0 flex-1 truncate text-left"
              >
                <span className="font-medium text-zinc-100">
                  {hit.trackName}
                </span>
                <span className="ml-2 text-[11px] text-zinc-500">
                  {hit.artistName}
                </span>
              </button>
              {hit.syncedLyrics && (
                <button
                  type="button"
                  onClick={() => onPickSyncedHit(hit)}
                  className="shrink-0 rounded border border-emerald-500/35 bg-emerald-500/15 px-2 py-0.5 text-[10px] font-semibold text-emerald-300 hover:bg-emerald-500/25"
                >
                  ⚡ Synchro exacte
                </button>
              )}
            </div>
          ))}
        </div>
      )}

      <textarea
        rows={3}
        value={lyricsInput}
        onChange={(e) => onChangeLyrics(e.target.value)}
        placeholder="Collez les paroles de votre extrait ici…"
        className="w-full resize-none rounded-lg border border-white/10 bg-zinc-950 p-2.5 text-xs leading-relaxed text-zinc-100 placeholder-zinc-600 outline-none focus:border-white/30"
      />

      <div className="flex flex-wrap justify-end gap-2">
        <button
          type="button"
          disabled={isSaving || !lyricsInput.trim()}
          onClick={onApplySpellingOnly}
          className="rounded-lg border border-white/15 bg-white/[0.06] px-3 py-1.5 text-xs font-medium text-zinc-200 hover:bg-white/[0.12] disabled:opacity-40"
        >
          Corriger orthographe
        </button>
        <button
          type="button"
          disabled={isSaving || !lyricsInput.trim()}
          onClick={onApplyAndGroupLines}
          className="rounded-lg bg-zinc-100 px-3 py-1.5 text-xs font-semibold text-zinc-950 hover:bg-white disabled:opacity-40"
        >
          Corriger &amp; Grouper par lignes
        </button>
      </div>
    </div>
  );
}
