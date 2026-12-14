"use client";

import React from "react";
import { Clock, Loader2, Search } from "lucide-react";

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
    <div className="space-y-3 rounded-xl border border-[#efe9de]/[0.08] bg-[#161513] p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-medium text-[#efe9de]">
          Paroles exactes de l&apos;extrait (corrige l&apos;orthographe et le rap)
        </span>
        <label className="flex items-center gap-2 text-xs text-[#aaa398]">
          <span>Mots par plan</span>
          <select
            value={maxWordsPerLine}
            onChange={(e) =>
              onChangeMaxWordsPerLine(parseInt(e.target.value, 10))
            }
            className="h-7 rounded-md border border-[#efe9de]/[0.08] bg-[#1c1a18] px-2 font-mono text-xs tabular-nums text-[#efe9de] outline-none"
          >
            <option value={2}>2</option>
            <option value={3}>3</option>
            <option value={4}>4</option>
            <option value={6}>6</option>
          </select>
        </label>
      </div>

      <div className="flex gap-2">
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
          placeholder="Rechercher un titre sur LRCLIB (ex. Orelsan Basique)"
          className="h-9 flex-1 rounded-lg border border-[#efe9de]/[0.08] bg-[#1c1a18] px-3 text-xs text-[#efe9de] placeholder-[#8a847a] outline-none focus:border-[#efe9de]/[0.24]"
        />
        <button
          type="button"
          disabled={isSearchingLyrics || !lrclibQuery.trim()}
          onClick={onSearchLrclib}
          className="inline-flex h-9 items-center gap-2 rounded-lg border border-[#efe9de]/[0.08] bg-[#262421] px-3 text-xs font-medium text-[#efe9de] transition-colors duration-150 hover:border-[#efe9de]/[0.2] disabled:opacity-40"
        >
          {isSearchingLyrics ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" strokeWidth={1.5} />
          ) : (
            <Search className="h-3.5 w-3.5" strokeWidth={1.5} />
          )}
          Rechercher
        </button>
      </div>

      {lrclibResults.length > 0 && (
        <div className="max-h-36 space-y-1 overflow-y-auto rounded-lg border border-[#efe9de]/[0.08] bg-[#12110f] p-2">
          {lrclibResults.map((hit) => (
            <div
              key={hit.id}
              className="flex h-8 items-center justify-between gap-2 rounded-md px-2 text-xs text-[#aaa398] transition-colors duration-150 hover:bg-[#1c1a18]"
            >
              <button
                type="button"
                onClick={() => onPickPlainHit(hit)}
                className="min-w-0 flex-1 truncate text-left"
              >
                <span className="font-medium text-[#efe9de]">
                  {hit.trackName}
                </span>
                <span className="ml-2 text-[#8a847a]">{hit.artistName}</span>
              </button>
              {hit.syncedLyrics && (
                <button
                  type="button"
                  onClick={() => onPickSyncedHit(hit)}
                  className="inline-flex h-6 shrink-0 items-center gap-1 rounded border border-[#4cc38a]/35 bg-[#4cc38a]/12 px-2 text-xs font-medium text-[#4cc38a] transition-colors duration-150 hover:bg-[#4cc38a]/20"
                >
                  <Clock className="h-3 w-3" strokeWidth={1.5} />
                  Synchro directe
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
        placeholder="Collez les paroles exactes de votre extrait ici"
        className="w-full resize-none rounded-lg border border-[#efe9de]/[0.08] bg-[#1c1a18] p-3 text-xs leading-relaxed text-[#efe9de] placeholder-[#8a847a] outline-none focus:border-[#efe9de]/[0.24]"
      />

      <div className="flex flex-wrap justify-end gap-2">
        <button
          type="button"
          disabled={isSaving || !lyricsInput.trim()}
          onClick={onApplySpellingOnly}
          className="h-8 rounded-lg border border-[#efe9de]/[0.12] bg-[#262421] px-3 text-xs font-medium text-[#efe9de] transition-colors duration-150 hover:border-[#efe9de]/[0.24] disabled:opacity-40"
        >
          Corriger le texte
        </button>
        <button
          type="button"
          disabled={isSaving || !lyricsInput.trim()}
          onClick={onApplyAndGroupLines}
          className="h-8 rounded-lg bg-[#efe9de] px-3 text-xs font-medium text-[#12110f] transition-colors duration-150 hover:bg-[#e5ddd0] disabled:opacity-40"
        >
          Corriger et grouper par lignes
        </button>
      </div>
    </div>
  );
}
