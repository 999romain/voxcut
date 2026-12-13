"use client";

import React, { useMemo, useRef, useState } from "react";
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Link2,
  Loader2,
  Play,
  Scissors,
  Search,
  Sparkles,
  Volume2,
  Wand2,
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

interface LrclibHit {
  id: number;
  trackName: string;
  artistName: string;
  plainLyrics?: string;
  syncedLyrics?: string;
}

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
                      setMaxWordsPerLine(parseInt(e.target.value, 10))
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
                  onChange={(e) => setLrclibQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      void handleSearchLrclib();
                    }
                  }}
                  placeholder="Rechercher un titre sur LRCLIB (ex: Orelsan Basique)…"
                  className="flex-1 rounded-lg border border-white/10 bg-zinc-950 px-2.5 py-1.5 text-xs text-zinc-100 outline-none focus:border-white/25"
                />
                <button
                  type="button"
                  disabled={isSearchingLyrics || !lrclibQuery.trim()}
                  onClick={handleSearchLrclib}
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
                        onClick={() => {
                          setLyricsInput(hit.plainLyrics || "");
                          setLrclibResults([]);
                        }}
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
                          onClick={() => {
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
                onChange={(e) => setLyricsInput(e.target.value)}
                placeholder="Collez les paroles de votre extrait ici…"
                className="w-full resize-none rounded-lg border border-white/10 bg-zinc-950 p-2.5 text-xs leading-relaxed text-zinc-100 placeholder-zinc-600 outline-none focus:border-white/30"
              />

              <div className="flex flex-wrap justify-end gap-2">
                <button
                  type="button"
                  disabled={isSaving || !lyricsInput.trim()}
                  onClick={() =>
                    void pushSync({
                      applyLyricsMatch: true,
                      groupByLyricsLines: false,
                    })
                  }
                  className="rounded-lg border border-white/15 bg-white/[0.06] px-3 py-1.5 text-xs font-medium text-zinc-200 hover:bg-white/[0.12] disabled:opacity-40"
                >
                  Corriger orthographe
                </button>
                <button
                  type="button"
                  disabled={isSaving || !lyricsInput.trim()}
                  onClick={() =>
                    void pushSync({
                      applyLyricsMatch: true,
                      groupByLyricsLines: true,
                    })
                  }
                  className="rounded-lg bg-zinc-100 px-3 py-1.5 text-xs font-semibold text-zinc-950 hover:bg-white disabled:opacity-40"
                >
                  Corriger &amp; Grouper par lignes
                </button>
              </div>
            </div>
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
              const nextStart = nextSelected?.start ?? totalDur;
              const vocalDur = Math.max(0.05, item.end - item.start);
              const gapAfter = item.selected ? nextStart - item.end : 0;
              const hasSilenceAfter =
                item.selected && gapAfter >= silenceThresholdSec;
              const isFast = nextStart - item.start < 0.32;
              const wordCount = item.word
                .trim()
                .split(/\s+/)
                .filter(Boolean).length;

              return (
                <React.Fragment key={item.id}>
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
                      onChange={(e) =>
                        updateItem(item.id, { selected: e.target.checked })
                      }
                      className="h-3.5 w-3.5 cursor-pointer accent-[#FFE838]"
                    />

                    <button
                      type="button"
                      title="Écouter ce passage"
                      onClick={() => playWordSnippet(item)}
                      className="rounded p-1 text-zinc-400 hover:bg-white/10 hover:text-white"
                    >
                      <Play className="h-3 w-3" />
                    </button>

                    <input
                      type="text"
                      value={item.word}
                      onChange={(e) =>
                        updateItem(item.id, { word: e.target.value })
                      }
                      className="min-w-[140px] flex-1 rounded border border-transparent bg-transparent px-1.5 py-0.5 text-xs font-medium text-zinc-100 outline-none focus:border-white/20 focus:bg-zinc-950"
                    />

                    <div className="flex items-center gap-1 font-mono text-[11px]">
                      <input
                        type="number"
                        step={0.05}
                        min={0}
                        value={item.start}
                        onChange={(e) =>
                          updateItem(item.id, {
                            start: Math.max(0, parseFloat(e.target.value) || 0),
                          })
                        }
                        className="w-15 rounded border border-white/10 bg-zinc-950 px-1.5 py-0.5 text-right text-zinc-200 outline-none focus:border-white/30"
                      />
                      <span className="text-zinc-600">→</span>
                      <input
                        type="number"
                        step={0.05}
                        min={item.start}
                        value={item.end}
                        onChange={(e) =>
                          updateItem(item.id, {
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
                          onClick={() => splitAtIndex(idx)}
                          className="rounded border border-white/10 bg-white/[0.04] p-1 text-zinc-300 hover:bg-white/[0.12]"
                        >
                          <Scissors className="h-2.5 w-2.5" />
                        </button>
                      )}
                      {idx < items.length - 1 && (
                        <button
                          type="button"
                          title="Fusionner avec le suivant"
                          onClick={() => mergeWithNext(idx)}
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
                        ⏸ {nextSelected ? "Pause instrumentale" : "Outro"} ·{" "}
                        {item.end.toFixed(2)}s → {nextStart.toFixed(2)}s (
                        {gapAfter.toFixed(2)}s)
                      </span>
                      <span>
                        {silenceMode === "fade"
                          ? "Fondu texturé"
                          : "Plan maintenu"}
                      </span>
                    </div>
                  )}
                </React.Fragment>
              );
            })}
          </div>

          {/* Live Precision Sync & Silence Behavior Controls */}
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
                onChange={(e) => {
                  const val = parseInt(e.target.value, 10);
                  setSyncOffsetMs(val);
                  onUpdateAudioTimingLive({ syncOffsetMs: val });
                }}
                className="w-full"
              />
            </label>

            <label className="block">
              <div className="mb-1 flex justify-between text-[11px] text-zinc-400">
                <span>Anticipation Stabilo</span>
                <span className="font-mono text-zinc-200">
                  -{anticipationMs}ms
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={180}
                step={5}
                value={anticipationMs}
                onChange={(e) => {
                  const val = parseInt(e.target.value, 10);
                  setAnticipationMs(val);
                  onUpdateAudioTimingLive({ highlightAnticipationMs: val });
                }}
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
                onChange={(e) => {
                  const val = parseFloat(e.target.value);
                  setSilenceThresholdSec(val);
                  onUpdateAudioTimingLive({ silenceThresholdSec: val });
                }}
                className="w-full"
              />
            </label>

            <div className="flex flex-col justify-between gap-1.5">
              <span className="text-[11px] text-zinc-400">
                Pendant les vides
              </span>
              <div className="grid grid-cols-2 gap-1 rounded-md border border-white/10 bg-zinc-950 p-0.5 text-[11px]">
                <button
                  type="button"
                  onClick={() => {
                    setSilenceMode("fade");
                    onUpdateAudioTimingLive({ silenceMode: "fade" });
                  }}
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
                  onClick={() => {
                    setSilenceMode("hold");
                    onUpdateAudioTimingLive({ silenceMode: "hold" });
                  }}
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

          {/* Footer: Volume + Launch Captures CTA */}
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
                onChange={(e) => {
                  const val = parseFloat(e.target.value);
                  setVolume(val);
                  onUpdateAudioTimingLive({ volume: val });
                }}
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
                onClick={() => void pushSync({ captureNow: false })}
                className="rounded-lg border border-white/10 bg-white/[0.05] px-3 py-2 text-xs font-medium text-zinc-200 hover:bg-white/[0.12] disabled:opacity-40"
              >
                Appliquer timings
              </button>

              <button
                type="button"
                disabled={isSaving || isScraping || selectedCount === 0}
                onClick={() => void pushSync({ captureNow: true })}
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
        </div>
      )}
    </section>
  );
}
