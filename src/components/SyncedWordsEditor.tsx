"use client";

import React, { useMemo, useRef, useState } from "react";
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Loader2,
  Sparkles,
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
  hasReadyCaptures: boolean;
  onUpdateAudioTimingLive: (patch: {
    highlightAnticipationMs?: number;
    syncOffsetMs?: number;
    silenceMode?: "fade" | "hold";
    silenceThresholdSec?: number;
    volume?: number;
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
  "local-ai": "Mini IA Locale",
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
  hasReadyCaptures,
  onUpdateAudioTimingLive,
  onUpdateEditorialPrefs,
  onProjectUpdated,
}: SyncedWordsEditorProps) {
  const [items, setItems] = useState<SyncedWordItem[]>(syncedWords);
  const [collapsed, setCollapsed] = useState(false);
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
  const [lyricsInput, setLyricsInput] = useState(audio.referenceLyrics ?? "");
  const [maxWordsPerLine, setMaxWordsPerLine] = useState(4);
  const [showLyricsDrawer, setShowLyricsDrawer] = useState(false);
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
  }, [
    audio.highlightAnticipationMs,
    audio.syncOffsetMs,
    audio.silenceMode,
    audio.silenceThresholdSec,
    audio.volume,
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
    <section className="rounded-2xl border border-white/[0.08] bg-[#111114] overflow-hidden">
      {/* Clean Collapsible Card Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 border-b border-white/[0.07]">
        <button
          type="button"
          onClick={() => setCollapsed((v) => !v)}
          className="flex items-center gap-2.5 text-left"
        >
          <span className="flex h-5 w-5 items-center justify-center rounded-full bg-white/10 font-mono text-[11px] font-bold text-white">
            2
          </span>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-xs font-semibold uppercase tracking-wider text-zinc-100">
                Paroles &amp; Découpage Mini IA
              </h2>
              <span className="rounded-full border border-white/10 bg-white/[0.04] px-2 py-0.5 font-mono text-[11px] text-zinc-300">
                {selectedCount} plans
              </span>
              {avgSecPerCut > 0 && (
                <span
                  className={`rounded-full border px-2 py-0.5 font-mono text-[11px] ${
                    avgSecPerCut >= 0.55
                      ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-300"
                      : avgSecPerCut >= 0.38
                        ? "border-amber-500/30 bg-amber-500/10 text-amber-300"
                        : "border-red-500/30 bg-red-500/10 text-red-300"
                  }`}
                >
                  ~{avgSecPerCut.toFixed(2)}s / plan
                </span>
              )}
              {aiPlan && (
                <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-medium text-emerald-300">
                  <CheckCircle2 className="h-3 w-3" />
                  Mini IA OK
                </span>
              )}
            </div>
          </div>
          {hasReadyCaptures && (
            <span className="ml-1 text-zinc-500">
              {collapsed ? (
                <ChevronDown className="h-4 w-4" />
              ) : (
                <ChevronUp className="h-4 w-4" />
              )}
            </span>
          )}
        </button>

        {/* Primary 3-Control Action Bar (Zero Button Soup) */}
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={isAiPlanning}
            onClick={handleRunMiniAiPlan}
            className="inline-flex items-center gap-1.5 rounded-lg border border-amber-300/40 bg-amber-300/15 px-3 py-1.5 text-xs font-semibold text-amber-200 transition hover:bg-amber-300/25 disabled:opacity-45"
          >
            {isAiPlanning ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Sparkles className="h-3.5 w-3.5" />
            )}
            {isAiPlanning ? "Analyse Mini IA…" : "Découpage Mini IA"}
          </button>

          <select
            value=""
            onChange={(e) => {
              handleQuickTool(e.target.value);
              e.target.value = "";
            }}
            className="rounded-lg border border-white/10 bg-zinc-950 px-2.5 py-1.5 text-xs text-zinc-300 outline-none hover:border-white/25"
          >
            <option value="">Outils de groupement…</option>
            <option value="dur-065">Grouper : Rythme ≥ 0.65s</option>
            <option value="dur-095">Grouper : Rythme ≥ 0.95s</option>
            <option value="count-2">Grouper : 2 mots</option>
            <option value="count-3">Grouper : 3 mots</option>
            <option value="lyrics-lines">Grouper : Par lignes de paroles</option>
            <option value="filter-fillers">Décocher les mots de liaison</option>
            <option value="filter-fast">Décocher les plans &lt; 0.25s</option>
            <option value="select-all">Tout sélectionner</option>
            <option value="reset-raw">
              Réinitialiser ({rawBase.length} mots bruts)
            </option>
          </select>

          <button
            type="button"
            onClick={() => {
              setCollapsed(false);
              setShowLyricsDrawer((v) => !v);
            }}
            className={`rounded-lg border px-2.5 py-1.5 text-xs font-medium transition ${
              showLyricsDrawer
                ? "border-white/30 bg-white/12 text-white"
                : "border-white/10 bg-white/[0.04] text-zinc-300 hover:bg-white/[0.1]"
            }`}
          >
            Paroles {lyricsInput.trim() ? "✓" : "+"}
          </button>
        </div>
      </div>

      {!collapsed && (
        <div className="space-y-3.5 p-4">
          {/* Explicit Mini IA Report Banner */}
          {isAiPlanning ? (
            <div className="flex items-center gap-3 rounded-xl border border-amber-400/30 bg-amber-400/10 px-3.5 py-2.5 text-xs text-amber-100">
              <Loader2 className="h-4 w-4 shrink-0 animate-spin text-amber-300" />
              <div>
                <p className="font-medium">Mini IA en cours d&apos;analyse…</p>
                <p className="text-[11px] text-amber-200/75">
                  Détection du thème éditorial, regroupement des expressions et génération des requêtes presse.
                </p>
              </div>
            </div>
          ) : aiPlan ? (
            <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/[0.06] px-3.5 py-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-semibold text-emerald-300">
                  <CheckCircle2 className="h-4 w-4 shrink-0" />
                  <span>
                    Mini IA terminée ({ENGINE_LABELS[aiPlan.engine]})
                  </span>
                  <span className="font-mono text-[11px] font-normal text-emerald-200/80">
                    {aiPlan.inputWordCount} mots → {aiPlan.outputCutCount} plans
                  </span>
                </div>
                <span className="rounded-md border border-emerald-400/20 bg-black/30 px-2 py-0.5 font-mono text-[10px] text-emerald-200">
                  Thème : {aiPlan.theme}
                </span>
              </div>
              <ul className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-emerald-100/75">
                {aiPlan.steps.map((step, i) => (
                  <li key={i}>• {step}</li>
                ))}
              </ul>
            </div>
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/[0.07] bg-white/[0.02] px-3.5 py-2 text-xs text-zinc-400">
              <span>
                Transcription brute prête ({rawBase.length} mots). Cliquez sur{" "}
                <strong className="text-amber-200">Découpage Mini IA</strong>{" "}
                pour grouper intelligemment et définir le thème presse.
              </span>
            </div>
          )}

          {localActionFeedback && (
            <div className="rounded-lg border border-white/10 bg-white/[0.04] px-3 py-1.5 text-[11px] text-zinc-300">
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
                    `Synchro LRCLIB importée (${synced.length} mots pour ${audio.trimStartSec.toFixed(1)}s → ${audio.trimEndSec.toFixed(1)}s). Cliquez « Découpage Mini IA » ou « Appliquer timings ».`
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
          <div className="flex flex-wrap items-center gap-3 rounded-xl border border-white/[0.06] bg-black/30 px-3 py-2">
            <div className="flex min-w-[200px] flex-1 items-center gap-2">
              <span className="shrink-0 text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                Thème presse
              </span>
              <input
                type="text"
                value={editorialTheme}
                onChange={(e) =>
                  onUpdateEditorialPrefs({ editorialTheme: e.target.value })
                }
                placeholder="ex : société jeunesse économie"
                className="w-full rounded-md border border-white/10 bg-zinc-950 px-2.5 py-1 text-xs text-zinc-100 placeholder-zinc-600 outline-none focus:border-white/30"
              />
            </div>

            <label className="flex cursor-pointer items-center gap-2 text-xs text-zinc-300">
              <input
                type="checkbox"
                checked={autoSplitOnFail}
                onChange={(e) =>
                  onUpdateEditorialPrefs({ autoSplitOnFail: e.target.checked })
                }
                className="h-3.5 w-3.5 accent-[#FFE838]"
              />
              <span>Auto-couper si introuvable</span>
            </label>
          </div>

          {error && (
            <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-200">
              {error}
            </div>
          )}

          {/* Clean Timeline Rows with Visual Instrumental Silence / Gap Markers */}
          <div className="max-h-[300px] space-y-1 overflow-y-auto pr-1">
            {(() => {
              const firstSelected = items.find((x) => x.selected);
              const introGap = firstSelected
                ? Math.max(0, firstSelected.start + syncOffsetMs / 1000)
                : 0;
              if (introGap >= silenceThresholdSec) {
                return (
                  <div className="flex items-center justify-between rounded-md border border-dashed border-sky-400/25 bg-sky-400/[0.05] px-2.5 py-1 font-mono text-[10px] text-sky-300/90">
                    <span>
                      ⏸ Intro instrumentale · 0.00s → {introGap.toFixed(2)}s
                    </span>
                    <span>
                      {silenceMode === "fade"
                        ? `Fond texturé (${introGap.toFixed(2)}s)`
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
            onApplyTimingsOnly={() => void pushSync({ captureNow: false })}
            onLaunchCaptures={() => void pushSync({ captureNow: true })}
          />
        </div>
      )}
    </section>
  );
}
