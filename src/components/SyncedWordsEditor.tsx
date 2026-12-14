"use client";

import React, { useMemo, useRef, useState } from "react";
import {
  Check,
  FileText,
  Keyboard,
  Layers,
  Loader2,
  Pause,
} from "lucide-react";
import {
  alignAndGroupByLyricsLines,
  alignLyricsToTimestamps,
  extractLrcExcerptPlainText,
  groupWordsByCount,
  groupWordsByMinDuration,
  isRapidFillerWord,
  parseSyncedLrcToWords,
  splitGroupedWord,
} from "@/lib/audio/lyricsMatcher";
import type {
  AiPlanSummary,
  AudioTrackConfig,
  SyncedWordItem,
} from "@/types/project";
import { AudioTimingControls } from "./sync/AudioTimingControls";
import {
  LrclibSearchDrawer,
  type LrclibHit,
} from "./sync/LrclibSearchDrawer";
import { SyncedWordRow } from "./sync/SyncedWordRow";
import { TapToSyncPanel } from "./sync/TapToSyncPanel";

interface SyncedWordsEditorProps {
  projectId: string;
  audio: AudioTrackConfig;
  syncedWords: SyncedWordItem[];
  rawSyncedWords?: SyncedWordItem[];
  aiPlan?: AiPlanSummary;
  editorialTheme?: string;
  autoSplitOnFail?: boolean;
  highlighterColor: string;
  isScraping: boolean;
  onUpdateAudioTimingLive: (patch: {
    highlightAnticipationMs?: number;
    syncOffsetMs?: number;
    silenceMode?: "fade" | "hold";
    silenceThresholdSec?: number;
    volume?: number;
    fadeInSec?: number;
    fadeOutSec?: number;
  }) => void;
  onUpdateEditorialPrefs: (patch: {
    editorialTheme?: string;
    autoSplitOnFail?: boolean;
  }) => void;
  onProjectUpdated: (project: unknown) => void;
}

const ENGINE_LABELS: Record<AiPlanSummary["engine"], string> = {
  gemini: "Gemini 2.5 Flash",
  groq: "Groq Llama 3.3",
  openai: "GPT-4o Mini",
  "local-ai": "Découpage local",
};

export function SyncedWordsEditor({
  projectId,
  audio,
  syncedWords,
  rawSyncedWords,
  aiPlan,
  editorialTheme = "",
  autoSplitOnFail = true,
  highlighterColor,
  isScraping,
  onUpdateAudioTimingLive,
  onUpdateEditorialPrefs,
  onProjectUpdated,
}: SyncedWordsEditorProps) {
  const [items, setItems] = useState<SyncedWordItem[]>(syncedWords);
  const initialRawRef = useRef<SyncedWordItem[]>(
    rawSyncedWords && rawSyncedWords.length > 0 ? rawSyncedWords : syncedWords
  );

  const [anticipationMs, setAnticipationMs] = useState(
    audio.highlightAnticipationMs ?? 75
  );
  const [syncOffsetMs, setSyncOffsetMs] = useState(audio.syncOffsetMs ?? 0);
  const [silenceMode, setSilenceMode] = useState<"fade" | "hold">(
    audio.silenceMode ?? "fade"
  );
  const [silenceThresholdSec, setSilenceThresholdSec] = useState(
    audio.silenceThresholdSec ?? 0.45
  );
  const [volume, setVolume] = useState(audio.volume ?? 1);
  const [fadeInSec, setFadeInSec] = useState(audio.fadeInSec ?? 0.25);
  const [fadeOutSec, setFadeOutSec] = useState(audio.fadeOutSec ?? 0.55);
  const [lyricsInput, setLyricsInput] = useState(audio.referenceLyrics ?? "");
  const [maxWordsPerLine, setMaxWordsPerLine] = useState(4);
  const [showLyricsDrawer, setShowLyricsDrawer] = useState(false);
  const [showTapToSync, setShowTapToSync] = useState(false);
  const [lrclibQuery, setLrclibQuery] = useState("");
  const [lrclibResults, setLrclibResults] = useState<LrclibHit[]>([]);
  const [isSearchingLyrics, setIsSearchingLyrics] = useState(false);
  const [isAiPlanning, setIsAiPlanning] = useState(false);
  const [localActionFeedback, setLocalActionFeedback] = useState<string | null>(
    null
  );
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const snippetAudioRef = useRef<HTMLAudioElement | null>(null);
  const stopTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  React.useEffect(() => {
    setItems(syncedWords);
    if (rawSyncedWords && rawSyncedWords.length > 0) {
      initialRawRef.current = rawSyncedWords;
    }
  }, [syncedWords, rawSyncedWords]);

  React.useEffect(() => {
    if (audio.referenceLyrics !== undefined) {
      setLyricsInput(audio.referenceLyrics);
    }
  }, [audio.referenceLyrics]);

  React.useEffect(() => {
    setAnticipationMs(audio.highlightAnticipationMs ?? 75);
    setSyncOffsetMs(audio.syncOffsetMs ?? 0);
    setSilenceMode(audio.silenceMode ?? "fade");
    setSilenceThresholdSec(audio.silenceThresholdSec ?? 0.45);
    setVolume(audio.volume ?? 1);
    setFadeInSec(audio.fadeInSec ?? 0.25);
    setFadeOutSec(audio.fadeOutSec ?? 0.55);
  }, [
    audio.highlightAnticipationMs,
    audio.syncOffsetMs,
    audio.silenceMode,
    audio.silenceThresholdSec,
    audio.volume,
    audio.fadeInSec,
    audio.fadeOutSec,
  ]);

  const rawBase =
    rawSyncedWords && rawSyncedWords.length > 0
      ? rawSyncedWords
      : initialRawRef.current;

  const selectedCount = useMemo(
    () => items.filter((i) => i.selected && i.word.trim().length > 0).length,
    [items]
  );

  const avgSecPerCut = useMemo(() => {
    if (selectedCount === 0) return 0;
    const total = audio.trimmedDurationSec ?? items[items.length - 1]?.end ?? 0;
    return total > 0 ? total / selectedCount : 0;
  }, [selectedCount, audio.trimmedDurationSec, items]);

  const playWordSnippet = (word: SyncedWordItem) => {
    if (!audio.trimmedUrl) return;
    if (!snippetAudioRef.current) {
      snippetAudioRef.current = new Audio(audio.trimmedUrl);
    } else if (!snippetAudioRef.current.src.endsWith(audio.trimmedUrl)) {
      snippetAudioRef.current.src = audio.trimmedUrl;
    }
    const el = snippetAudioRef.current;
    if (stopTimerRef.current) clearTimeout(stopTimerRef.current);
    el.currentTime = Math.max(0, word.start - 0.05);
    el.volume = volume;
    void el.play();
    const durMs = Math.max(380, (word.end - word.start + 0.25) * 1000);
    stopTimerRef.current = setTimeout(() => {
      el.pause();
    }, durMs);
  };

  const updateItem = (id: string, patch: Partial<SyncedWordItem>) => {
    setItems((prev) =>
      prev.map((item) => (item.id === id ? { ...item, ...patch } : item))
    );
  };

  const mergeWithNext = (index: number) => {
    setItems((prev) => {
      if (index < 0 || index >= prev.length - 1) return prev;
      const cur = prev[index];
      const next = prev[index + 1];
      const merged: SyncedWordItem = {
        ...cur,
        word: `${cur.word} ${next.word}`.trim(),
        end: Math.max(cur.end, next.end),
        selected: true,
        screenshotData: undefined,
      };
      return [...prev.slice(0, index), merged, ...prev.slice(index + 2)];
    });
  };

  const splitAtIndex = (index: number) => {
    setItems((prev) => {
      const target = prev[index];
      if (!target) return prev;
      const splitParts = splitGroupedWord(target);
      if (splitParts.length <= 1) return prev;
      return [...prev.slice(0, index), ...splitParts, ...prev.slice(index + 1)];
    });
  };

  const handleQuickTool = (action: string) => {
    if (!action) return;
    const base = rawBase.map((w) => ({ ...w, selected: true }));
    const aligned = lyricsInput.trim()
      ? alignLyricsToTimestamps(base, lyricsInput)
      : base;

    if (action === "dur-065") {
      const next = groupWordsByMinDuration(aligned, 0.65, 4, 0.35);
      setItems(next);
      setLocalActionFeedback(`Regroupé en ${next.length} plans (≥ 0.65s).`);
    } else if (action === "dur-095") {
      const next = groupWordsByMinDuration(aligned, 0.95, 4, 0.35);
      setItems(next);
      setLocalActionFeedback(`Regroupé en ${next.length} plans (≥ 0.95s).`);
    } else if (action === "count-2") {
      const next = groupWordsByCount(aligned, 2, 0.35);
      setItems(next);
      setLocalActionFeedback(`Regroupé par 2 mots (${next.length} plans).`);
    } else if (action === "count-3") {
      const next = groupWordsByCount(aligned, 3, 0.35);
      setItems(next);
      setLocalActionFeedback(`Regroupé par 3 mots (${next.length} plans).`);
    } else if (action === "lyrics-lines") {
      if (!lyricsInput.trim()) {
        setShowLyricsDrawer(true);
        return;
      }
      const next = alignAndGroupByLyricsLines(base, lyricsInput, maxWordsPerLine);
      setItems(next);
      setLocalActionFeedback(
        `Aligné & groupé par lignes de paroles (${next.length} plans).`
      );
    } else if (action === "filter-fillers") {
      setItems((prev) =>
        prev.map((item) =>
          isRapidFillerWord(item.word) ? { ...item, selected: false } : item
        )
      );
      setLocalActionFeedback("Mots de liaison décochés.");
    } else if (action === "filter-fast") {
      setItems((prev) =>
        prev.map((item, idx) => {
          const nextStart =
            prev[idx + 1]?.start ?? audio.trimmedDurationSec ?? item.end;
          return nextStart - item.start < 0.25
            ? { ...item, selected: false }
            : item;
        })
      );
      setLocalActionFeedback("Plans < 0.25s décochés.");
    } else if (action === "select-all") {
      setItems((prev) => prev.map((item) => ({ ...item, selected: true })));
      setLocalActionFeedback("Tous les plans sélectionnés.");
    } else if (action === "reset-raw") {
      setItems(rawBase.map((w) => ({ ...w })));
      setLocalActionFeedback(
        `Réinitialisé sur les ${rawBase.length} mots bruts Whisper.`
      );
    }
  };

  const handleSearchLrclib = async () => {
    if (!lrclibQuery.trim()) return;
    setIsSearchingLyrics(true);
    try {
      const res = await fetch(
        `/api/audio/lyrics?q=${encodeURIComponent(lrclibQuery.trim())}`
      );
      const data = (await res.json()) as { results?: LrclibHit[] };
      setLrclibResults(data.results ?? []);
    } catch {
      setLrclibResults([]);
    } finally {
      setIsSearchingLyrics(false);
    }
  };

  const handleRunMiniAiPlan = async () => {
    if (isAiPlanning) return;
    setError(null);
    setLocalActionFeedback(null);
    setIsAiPlanning(true);
    try {
      const res = await fetch(`/api/projects/${projectId}/audio/plan`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          referenceLyrics: lyricsInput.trim() || undefined,
          editorialTheme: editorialTheme.trim() || undefined,
        }),
      });
      const data = (await res.json()) as {
        project?: unknown;
        theme?: string;
        error?: string;
      };
      if (!res.ok || !data.project) {
        throw new Error(data.error || "Erreur du découpage Mini IA.");
      }
      if (data.theme) {
        onUpdateEditorialPrefs({ editorialTheme: data.theme });
      }
      onProjectUpdated(data.project);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erreur Mini IA.");
    } finally {
      setIsAiPlanning(false);
    }
  };

  const pushSync = async (opts: {
    captureNow?: boolean;
    applyLyricsMatch?: boolean;
    groupByLyricsLines?: boolean;
  }) => {
    setError(null);
    setIsSaving(true);
    try {
      const payload = items.map(
        ({ id, word, start, end, selected, rawTranscript, searchQuery }) => ({
          id,
          word: word.trim() || "mot",
          start,
          end,
          selected,
          rawTranscript,
          searchQuery,
        })
      );
      const res = await fetch(`/api/projects/${projectId}/audio/sync`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          syncedWords: payload,
          highlightAnticipationMs: anticipationMs,
          syncOffsetMs,
          silenceMode,
          silenceThresholdSec,
          volume,
          fadeInSec,
          fadeOutSec,
          referenceLyrics: lyricsInput,
          applyLyricsMatch: opts.applyLyricsMatch,
          groupByLyricsLines: opts.groupByLyricsLines,
          maxWordsPerLineGroup: maxWordsPerLine,
          captureNow: opts.captureNow,
        }),
      });
      const data = (await res.json()) as { project?: unknown; error?: string };
      if (!res.ok || !data.project) {
        throw new Error(data.error || "Erreur de synchronisation.");
      }
      onProjectUpdated(data.project);
      if (opts.applyLyricsMatch) {
        setShowLyricsDrawer(false);
        setLocalActionFeedback(
          opts.groupByLyricsLines
            ? "Paroles alignées et groupées par lignes."
            : "Orthographe corrigée depuis les paroles."
        );
      } else if (!opts.captureNow) {
        setLocalActionFeedback("Timings et groupes enregistrés.");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erreur de sauvegarde.");
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <section className="overflow-hidden rounded-xl border border-[#efe9de]/[0.08] bg-[#1c1a18]">
      {/* Clean Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#efe9de]/[0.08] px-4 py-3">
        <div className="flex flex-wrap items-center gap-3">
          <h2 className="text-sm font-medium text-[#efe9de]">
            Paroles et découpage
          </h2>
          <span className="font-mono text-xs tabular-nums text-[#8a847a]">
            {selectedCount} plans
            {avgSecPerCut > 0 ? ` · ~${avgSecPerCut.toFixed(2)} s / plan` : ""}
          </span>
          {aiPlan && (
            <span className="inline-flex items-center gap-1 text-xs text-[#4cc38a]">
              <Check className="h-3.5 w-3.5" strokeWidth={1.75} />
              Découpage prêt
            </span>
          )}
        </div>

        {/* Focused Action Bar */}
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={isAiPlanning}
            onClick={handleRunMiniAiPlan}
            className="inline-flex h-8 items-center gap-2 rounded-lg border border-[#efe9de]/[0.12] bg-[#262421] px-3 text-xs font-medium text-[#efe9de] transition-colors duration-150 hover:border-[#efe9de]/[0.24] disabled:opacity-45"
          >
            {isAiPlanning ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" strokeWidth={1.5} />
            ) : (
              <Layers className="h-3.5 w-3.5 text-[#aaa398]" strokeWidth={1.5} />
            )}
            {isAiPlanning ? "Découpage en cours…" : "Découpage automatique"}
          </button>

          <select
            aria-label="Outils de groupement"
            value=""
            onChange={(e) => {
              handleQuickTool(e.target.value);
              e.target.value = "";
            }}
            className="h-8 rounded-lg border border-[#efe9de]/[0.08] bg-[#161513] px-2.5 text-xs text-[#aaa398] outline-none transition-colors duration-150 hover:border-[#efe9de]/[0.16] hover:text-[#efe9de]"
          >
            <option value="">Grouper…</option>
            <option value="dur-065">Par rythme (≥ 0,65 s)</option>
            <option value="dur-095">Par rythme (≥ 0,95 s)</option>
            <option value="count-2">Par 2 mots</option>
            <option value="count-3">Par 3 mots</option>
            <option value="lyrics-lines">Par lignes de paroles</option>
            <option value="filter-fillers">Retirer les mots de liaison</option>
            <option value="filter-fast">Retirer les plans &lt; 0,25 s</option>
            <option value="select-all">Tout cocher</option>
            <option value="reset-raw">
              Revenir aux {rawBase.length} mots bruts
            </option>
          </select>

          {audio.trimmedUrl && (
            <button
              type="button"
              onClick={() => {
                setShowTapToSync((v) => !v);
                setShowLyricsDrawer(false);
              }}
              className={`inline-flex h-8 items-center gap-1.5 rounded-lg border px-3 text-xs font-medium transition-colors duration-150 ${
                showTapToSync
                  ? "border-[#efe9de]/[0.24] bg-[#262421] text-[#efe9de]"
                  : "border-[#efe9de]/[0.08] bg-[#161513] text-[#aaa398] hover:border-[#efe9de]/[0.16] hover:text-[#efe9de]"
              }`}
            >
              <Keyboard className="h-3.5 w-3.5" strokeWidth={1.5} />
              Caler au clavier
            </button>
          )}

          <button
            type="button"
            onClick={() => {
              setShowLyricsDrawer((v) => !v);
              setShowTapToSync(false);
            }}
            className={`inline-flex h-8 items-center gap-1.5 rounded-lg border px-3 text-xs font-medium transition-colors duration-150 ${
              showLyricsDrawer
                ? "border-[#efe9de]/[0.24] bg-[#262421] text-[#efe9de]"
                : "border-[#efe9de]/[0.08] bg-[#161513] text-[#aaa398] hover:border-[#efe9de]/[0.16] hover:text-[#efe9de]"
            }`}
          >
            <FileText className="h-3.5 w-3.5" strokeWidth={1.5} />
            Paroles exactes
            {lyricsInput.trim() && (
              <Check className="h-3.5 w-3.5 text-[#4cc38a]" strokeWidth={1.75} />
            )}
          </button>
        </div>
      </div>

      <div className="space-y-4 p-4">
        {/* Status Summary Banner */}
        {isAiPlanning ? (
          <div className="flex items-center gap-3 rounded-lg border border-[#efe9de]/[0.12] bg-[#161513] px-3 py-2.5 text-xs text-[#efe9de]">
            <Loader2
              className="h-4 w-4 shrink-0 animate-spin text-[#aaa398]"
              strokeWidth={1.5}
            />
            <div>
              <p className="font-medium">Analyse des paroles en cours…</p>
              <p className="text-[#8a847a]">
                Regroupement des expressions et choix du thème de recherche presse
              </p>
            </div>
          </div>
        ) : aiPlan ? (
          <div className="rounded-lg border border-[#4cc38a]/25 bg-[#4cc38a]/[0.06] px-3 py-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-medium text-[#4cc38a]">
                <Check className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
                <span>Découpage terminé ({ENGINE_LABELS[aiPlan.engine]})</span>
                <span className="font-mono font-normal tabular-nums text-[#aaa398]">
                  {aiPlan.inputWordCount} mots → {aiPlan.outputCutCount} plans
                </span>
              </div>
              <span className="font-mono text-xs text-[#aaa398]">
                Thème : {aiPlan.theme}
              </span>
            </div>
          </div>
        ) : (
          <div className="rounded-lg border border-[#efe9de]/[0.08] bg-[#161513] px-3 py-2 text-xs text-[#aaa398]">
            Transcription prête ({rawBase.length} mots). Utilisez{" "}
            <span className="font-medium text-[#efe9de]">
              Découpage automatique
            </span>{" "}
            pour regrouper les phrases ou collez vos paroles exactes.
          </div>
        )}

        {localActionFeedback && (
          <div className="rounded-lg border border-[#efe9de]/[0.1] bg-[#262421] px-3 py-2 text-xs text-[#efe9de]">
            {localActionFeedback}
          </div>
        )}

        {/* Optional Lyrics & LRCLIB Drawer */}
        {showLyricsDrawer && (
          <LrclibSearchDrawer
            lyricsInput={lyricsInput}
            maxWordsPerLine={maxWordsPerLine}
            lrclibQuery={lrclibQuery}
            lrclibResults={lrclibResults}
            isSearchingLyrics={isSearchingLyrics}
            isSaving={isSaving}
            onChangeLyrics={setLyricsInput}
            onChangeMaxWordsPerLine={setMaxWordsPerLine}
            onChangeLrclibQuery={setLrclibQuery}
            onSearchLrclib={() => void handleSearchLrclib()}
            onPickPlainHit={(hit) => {
              setLyricsInput(hit.plainLyrics || "");
              setLrclibResults([]);
            }}
            onPickSyncedHit={(hit) => {
              const synced = parseSyncedLrcToWords(
                hit.syncedLyrics!,
                audio.trimStartSec,
                audio.trimEndSec
              );
              if (synced.length > 0) {
                setItems(synced);
                const excerpt = extractLrcExcerptPlainText(
                  hit.syncedLyrics!,
                  audio.trimStartSec,
                  audio.trimEndSec
                );
                setLyricsInput(excerpt || hit.plainLyrics || "");
                setLrclibResults([]);
                setShowLyricsDrawer(false);
                setLocalActionFeedback(
                  `Synchro LRCLIB importée (${synced.length} mots pour ${audio.trimStartSec.toFixed(1)} s → ${audio.trimEndSec.toFixed(1)} s).`
                );
              } else {
                setLyricsInput(hit.plainLyrics || "");
                setLrclibResults([]);
              }
            }}
            onApplySpellingOnly={() =>
              void pushSync({
                applyLyricsMatch: true,
                groupByLyricsLines: false,
              })
            }
            onApplyAndGroupLines={() =>
              void pushSync({
                applyLyricsMatch: true,
                groupByLyricsLines: true,
              })
            }
          />
        )}

        {/* Editorial Theme + Auto-Split Bar */}
        <div className="flex flex-wrap items-center gap-4 rounded-lg border border-[#efe9de]/[0.08] bg-[#161513] px-3 py-2">
          <div className="flex min-w-[200px] flex-1 items-center gap-3">
            <label
              htmlFor="voxcut-editorial-theme"
              className="shrink-0 text-xs text-[#aaa398]"
            >
              Thème de recherche
            </label>
            <input
              id="voxcut-editorial-theme"
              type="text"
              value={editorialTheme}
              onChange={(e) =>
                onUpdateEditorialPrefs({ editorialTheme: e.target.value })
              }
              placeholder="ex. société jeunesse économie"
              className="h-8 w-full rounded-md border border-[#efe9de]/[0.08] bg-[#1c1a18] px-2.5 text-xs text-[#efe9de] placeholder-[#8a847a] outline-none focus:border-[#efe9de]/[0.24]"
            />
          </div>

          <label className="flex cursor-pointer items-center gap-2 text-xs text-[#aaa398]">
            <input
              type="checkbox"
              checked={autoSplitOnFail}
              onChange={(e) =>
                onUpdateEditorialPrefs({ autoSplitOnFail: e.target.checked })
              }
              className="h-4 w-4 accent-[#efe9de]"
            />
            <span>Diviser les phrases introuvables</span>
          </label>
        </div>

        {error && (
          <div className="rounded-lg border border-[#e5484d]/30 bg-[#e5484d]/10 px-3 py-2 text-xs text-[#efe9de]">
            {error}
          </div>
        )}

        {showTapToSync && audio.trimmedUrl && (
          <TapToSyncPanel
            audioUrl={audio.trimmedUrl}
            clipDurationSec={
              audio.trimmedDurationSec ??
              Math.max(1, audio.trimEndSec - audio.trimStartSec)
            }
            items={items}
            highlighterColor={highlighterColor}
            onApply={(updatedItems) => {
              setItems(updatedItems);
              setLocalActionFeedback(
                "Calage au clavier appliqué. Cliquez sur « Enregistrer les temps » pour mettre à jour l'aperçu."
              );
            }}
            onClose={() => setShowTapToSync(false)}
          />
        )}

        {/* Timeline Rows */}
        <div className="max-h-[320px] space-y-1.5 overflow-y-auto pr-1">
          {(() => {
            const firstSelected = items.find((x) => x.selected);
            const introGap = firstSelected
              ? Math.max(0, firstSelected.start + syncOffsetMs / 1000)
              : 0;
            if (introGap >= silenceThresholdSec) {
              return (
                <div className="flex items-center justify-between rounded-md border border-dashed border-[#efe9de]/[0.12] bg-[#12110f] px-3 py-1.5 font-mono text-xs tabular-nums text-[#8a847a]">
                  <span className="inline-flex items-center gap-2">
                    <Pause className="h-3 w-3" strokeWidth={1.5} />
                    Intro instrumentale · 0.00 s → {introGap.toFixed(2)} s
                  </span>
                  <span>
                    {silenceMode === "fade"
                      ? `Fondu sombre (${introGap.toFixed(2)} s)`
                      : "Plan 1 maintenu"}
                  </span>
                </div>
              );
            }
            return null;
          })()}

          {items.map((item, idx) => {
            const nextSelected = items.slice(idx + 1).find((x) => x.selected);
            const totalDur = audio.trimmedDurationSec ?? item.end;
            return (
              <SyncedWordRow
                key={item.id}
                item={item}
                index={idx}
                totalCount={items.length}
                nextSelectedStart={nextSelected?.start ?? null}
                totalDurationSec={totalDur}
                silenceThresholdSec={silenceThresholdSec}
                silenceMode={silenceMode}
                onPlaySnippet={playWordSnippet}
                onUpdate={updateItem}
                onSplit={splitAtIndex}
                onMergeWithNext={mergeWithNext}
              />
            );
          })}
        </div>

        <AudioTimingControls
          syncOffsetMs={syncOffsetMs}
          anticipationMs={anticipationMs}
          silenceThresholdSec={silenceThresholdSec}
          silenceMode={silenceMode}
          volume={volume}
          fadeInSec={fadeInSec}
          fadeOutSec={fadeOutSec}
          selectedCount={selectedCount}
          highlighterColor={highlighterColor}
          isSaving={isSaving}
          isScraping={isScraping}
          onChangeSyncOffsetMs={(val) => {
            setSyncOffsetMs(val);
            onUpdateAudioTimingLive({ syncOffsetMs: val });
          }}
          onChangeAnticipationMs={(val) => {
            setAnticipationMs(val);
            onUpdateAudioTimingLive({ highlightAnticipationMs: val });
          }}
          onChangeSilenceThresholdSec={(val) => {
            setSilenceThresholdSec(val);
            onUpdateAudioTimingLive({ silenceThresholdSec: val });
          }}
          onChangeSilenceMode={(mode) => {
            setSilenceMode(mode);
            onUpdateAudioTimingLive({ silenceMode: mode });
          }}
          onChangeVolume={(val) => {
            setVolume(val);
            onUpdateAudioTimingLive({ volume: val });
          }}
          onChangeFadeInSec={(val) => {
            setFadeInSec(val);
            onUpdateAudioTimingLive({ fadeInSec: val });
          }}
          onChangeFadeOutSec={(val) => {
            setFadeOutSec(val);
            onUpdateAudioTimingLive({ fadeOutSec: val });
          }}
          onApplyTimingsOnly={() => void pushSync({ captureNow: false })}
          onLaunchCaptures={() => void pushSync({ captureNow: true })}
        />
      </div>
    </section>
  );
}
