"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Activity,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Crosshair,
  Download,
  Film,
  Loader2,
  Monitor,
  Music2,
  Smartphone,
  Sparkles,
  Type,
  Volume2,
  VolumeX,
  Wand2,
  Clock,
  FolderOpen,
  Layers,
} from "lucide-react";
import { tokenizeInput } from "@/lib/scraper/tokenizer";
import {
  DEFAULT_SETTINGS,
  getTotalDurationInFrames,
  getWordDurationInFrames,
  HIGHLIGHTER_PRESETS,
  VIDEO_DIMENSIONS,
  VIDEO_FPS,
  type FramingAdjustment,
  type ProjectData,
  type ProjectMode,
  type ProjectSettings,
  type TokenMode,
} from "@/types/project";
import { AudioTrimmerPanel } from "./AudioTrimmerPanel";
import {
  RemotionPreview,
  type RemotionPreviewHandle,
} from "./RemotionPreview";
import { SyncedWordsEditor } from "./SyncedWordsEditor";
import { WordFilmstripCard } from "./WordFilmstripCard";
import { WordInspector } from "./WordInspector";

const EXAMPLE_PROMPTS = [
  "L'intelligence artificielle transforme le monde de demain",
  "Le climat redessine la géopolitique mondiale",
  "La révolution énergétique accélère l'économie européenne",
];

export function VoxCutStudio() {
  const [studioMode, setStudioMode] = useState<ProjectMode>("text");
  const [inputText, setInputText] = useState(EXAMPLE_PROMPTS[0]);
  const [settings, setSettings] = useState<ProjectSettings>(DEFAULT_SETTINGS);
  const [project, setProject] = useState<ProjectData | null>(null);
  const [recentProjects, setRecentProjects] = useState<ProjectData[]>([]);
  const [selectedWordId, setSelectedWordId] = useState<string | null>(null);
  const [showCrosshair, setShowCrosshair] = useState(false);
  const [showActivityLog, setShowActivityLog] = useState(false);
  const [isCreating, setIsCreating] = useState(false);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);

  const previewRef = useRef<RemotionPreviewHandle>(null);
  const settingsDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const framingDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const audioTimingDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(
    null
  );

  const previewTokens = useMemo(
    () => tokenizeInput(inputText, settings.tokenMode).slice(0, 24),
    [inputText, settings.tokenMode]
  );

  // Load recent projects on initial mount
  useEffect(() => {
    void (async () => {
      try {
        const res = await fetch("/api/projects");
        if (!res.ok) return;
        const data = (await res.json()) as { projects?: ProjectData[] };
        const list = data.projects ?? [];
        setRecentProjects(list);
        if (list.length > 0 && !project) {
          setProject(list[0]);
          setStudioMode(list[0].mode ?? "text");
          setInputText(list[0].inputText);
          setSettings(list[0].settings);
          setSelectedWordId(list[0].words[0]?.id ?? null);
        }
      } catch {
        // Ignore initial load errors
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const isScraping =
    project?.status === "processing" ||
    project?.words.some(
      (w) =>
        w.status === "pending" ||
        w.status === "searching" ||
        w.status === "capturing"
    );

  const isRendering =
    project?.render.status === "bundling" ||
    project?.render.status === "rendering";

  // Poll project only while scraping or rendering is active, skipping unchanged ticks
  useEffect(() => {
    if (!project?.id || (!isScraping && !isRendering)) return;

    const interval = setInterval(async () => {
      try {
        const res = await fetch(`/api/projects/${project.id}`, {
          cache: "no-store",
        });
        if (!res.ok) return;
        const data = (await res.json()) as { project: ProjectData };
        setProject((prev) => {
          if (!prev || prev.id !== data.project.id) return data.project;
          if (prev.updatedAt === data.project.updatedAt) return prev;
          return {
            ...data.project,
            settings: prev.settings,
          };
        });
      } catch {
        // Ignore transient poll errors
      }
    }, 1200);

    return () => clearInterval(interval);
  }, [project?.id, isScraping, isRendering]);

  const updateSettings = useCallback(
    (patch: Partial<ProjectSettings>) => {
      setSettings((prev) => {
        const next = { ...prev, ...patch };
        if (project?.id) {
          setProject((p) => (p ? { ...p, settings: next } : p));
          if (settingsDebounceRef.current) {
            clearTimeout(settingsDebounceRef.current);
          }
          settingsDebounceRef.current = setTimeout(() => {
            void fetch(`/api/projects/${project.id}`, {
              method: "PATCH",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ settings: next }),
            });
          }, 300);
        }
        return next;
      });
    },
    [project?.id]
  );

  // Create new Text/BPM project and launch Playwright scraper
  const handleGenerate = async () => {
    if (!inputText.trim() || isCreating) return;
    setErrorBanner(null);
    setIsCreating(true);
    try {
      const res = await fetch("/api/projects", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ inputText: inputText.trim(), settings }),
      });
      const data = (await res.json()) as {
        project?: ProjectData;
        error?: string;
      };
      if (!res.ok || !data.project) {
        throw new Error(data.error || "Impossible de lancer la génération.");
      }
      setProject(data.project);
      setStudioMode("text");
      setSelectedWordId(data.project.words[0]?.id ?? null);
      setRecentProjects((prev) => [
        data.project!,
        ...prev.filter((p) => p.id !== data.project!.id).slice(0, 11),
      ]);
    } catch (err) {
      setErrorBanner(
        err instanceof Error ? err.message : "Erreur de génération."
      );
    } finally {
      setIsCreating(false);
    }
  };

  // Callbacks for Audio Sync mode
  const handleAudioUploaded = useCallback(
    (_projectId: string, uploadedProject: unknown) => {
      const next = uploadedProject as ProjectData;
      setProject(next);
      setStudioMode("audio");
      setSettings(next.settings);
      setSelectedWordId(null);
      setRecentProjects((prev) => [
        next,
        ...prev.filter((p) => p.id !== next.id).slice(0, 11),
      ]);
    },
    []
  );

  const handleUpdateAudioTimingLive = useCallback(
    (patch: {
      highlightAnticipationMs?: number;
      syncOffsetMs?: number;
      silenceMode?: "fade" | "hold";
      silenceThresholdSec?: number;
      volume?: number;
    }) => {
      if (!project?.id) return;
      setProject((prev) =>
        prev && prev.audio
          ? {
              ...prev,
              audio: {
                ...prev.audio,
                ...patch,
              },
            }
          : prev
      );
      if (audioTimingDebounceRef.current) {
        clearTimeout(audioTimingDebounceRef.current);
      }
      audioTimingDebounceRef.current = setTimeout(() => {
        void fetch(`/api/projects/${project.id}/audio/sync`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            ...patch,
            captureNow: false,
          }),
        });
      }, 260);
    },
    [project?.id]
  );

  const handleAudioProjectUpdated = useCallback((updatedProject: unknown) => {
    const next = updatedProject as ProjectData;
    setProject((prev) =>
      prev && prev.id === next.id ? { ...next, settings: prev.settings } : next
    );
    if (next.words.length > 0) {
      setSelectedWordId((cur) => cur ?? next.words[0]?.id ?? null);
    }
  }, []);

  const handleRegenerateWord = useCallback(
    async (
      wordId: string,
      opts?: { customQuery?: string; customUrl?: string; newWord?: string }
    ) => {
      if (!project) return;
      setErrorBanner(null);
      try {
        const res = await fetch(
          `/api/projects/${project.id}/words/${wordId}/regenerate`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(opts ?? {}),
          }
        );
        const data = (await res.json()) as {
          project?: ProjectData;
          error?: string;
        };
        if (!res.ok || !data.project) {
          throw new Error(data.error || "Impossible de relancer ce mot.");
        }
        setProject((prev) =>
          prev ? { ...data.project!, settings: prev.settings } : data.project!
        );
      } catch (err) {
        setErrorBanner(
          err instanceof Error ? err.message : "Erreur lors de la relance."
        );
      }
    },
    [project]
  );

  const handleUpdateFraming = (
    wordId: string,
    framingPatch: Partial<FramingAdjustment>,
    durationOverrideSec?: number | null
  ) => {
    if (!project) return;
    setProject((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        words: prev.words.map((w) => {
          if (w.id !== wordId) return w;
          return {
            ...w,
            framing: { ...w.framing, ...framingPatch },
            durationOverrideSec:
              durationOverrideSec === undefined
                ? w.durationOverrideSec
                : durationOverrideSec === null
                  ? undefined
                  : durationOverrideSec,
          };
        }),
      };
    });

    if (framingDebounceRef.current) {
      clearTimeout(framingDebounceRef.current);
    }
    framingDebounceRef.current = setTimeout(() => {
      void fetch(`/api/projects/${project.id}/words/${wordId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          framing: framingPatch,
          ...(durationOverrideSec !== undefined ? { durationOverrideSec } : {}),
        }),
      });
    }, 220);
  };

  const handleStartRender = async () => {
    if (!project || isRendering) return;
    setErrorBanner(null);
    try {
      const res = await fetch(`/api/projects/${project.id}/render`, {
        method: "POST",
      });
      const data = (await res.json()) as {
        project?: ProjectData;
        error?: string;
      };
      if (!res.ok || !data.project) {
        throw new Error(data.error || "Impossible de démarrer l'export MP4.");
      }
      setProject({ ...data.project, settings });
    } catch (err) {
      setErrorBanner(
        err instanceof Error ? err.message : "Erreur d'export MP4."
      );
    }
  };

  // Seek Remotion Player to selected word in either Audio Sync or BPM mode
  const handleSelectWord = useCallback(
    (wordId: string) => {
      setSelectedWordId(wordId);
      if (!project) return;

      const isAudioMode = project.mode === "audio" && Boolean(project.audio?.trimmedUrl);
      if (isAudioMode) {
        const found = project.words.find((w) => w.id === wordId);
        if (found && found.startTimeSec !== undefined) {
          const targetFrame = Math.max(
            0,
            Math.round(found.startTimeSec * VIDEO_FPS) + 4
          );
          previewRef.current?.seekToFrame(targetFrame);
        }
        return;
      }

      let startFrame = 0;
      for (const w of project.words) {
        if (w.status !== "ready" || !w.imageUrl || !w.bbox) continue;
        if (w.id === wordId) {
          previewRef.current?.seekToFrame(startFrame + 16);
          break;
        }
        startFrame += getWordDurationInFrames(settings.bpm, w.durationOverrideSec);
      }
    },
    [project, settings.bpm]
  );

  const handleCardRegenerate = useCallback(
    (wordId: string) => {
      void handleRegenerateWord(wordId);
    },
    [handleRegenerateWord]
  );

  const readyWords = useMemo(
    () =>
      (project?.words ?? []).filter(
        (w) => w.status === "ready" && w.imageUrl && w.bbox
      ),
    [project?.words]
  );

  const selectedWord = useMemo(
    () =>
      project?.words.find((w) => w.id === selectedWordId) ??
      project?.words[0] ??
      null,
    [project?.words, selectedWordId]
  );

  const effectiveMode: ProjectMode = project?.mode ?? studioMode;
  const wordSec = (60 / settings.bpm).toFixed(2);
  const totalFrames = getTotalDurationInFrames(
    project?.words ?? [],
    settings,
    effectiveMode,
    project?.audio
  );
  const totalSec = (totalFrames / VIDEO_FPS).toFixed(1);
  const dims = VIDEO_DIMENSIONS[settings.format];

  return (
    <div className="flex min-h-screen flex-col bg-[#09090b] text-zinc-100">
      {/* Studio Top Bar */}
      <header className="sticky top-0 z-30 flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.08] bg-[#09090b]/95 px-5 py-3">
        <div className="flex items-center gap-3">
          <div className="flex items-center gap-2">
            <div
              className="flex h-7 w-7 items-center justify-center rounded-md font-mono text-xs font-black text-black shadow-sm"
              style={{ backgroundColor: settings.highlighterColor }}
            >
              VC
            </div>
            <span className="text-sm font-semibold tracking-tight text-white">
              VOXCUT
            </span>
            <span className="rounded border border-white/10 bg-white/[0.04] px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-wider text-zinc-400">
              {effectiveMode === "audio" ? "Audio Sync" : "Match-Cut"}
            </span>
          </div>

          {recentProjects.length > 0 && (
            <div className="hidden items-center gap-1.5 border-l border-white/10 pl-3 sm:flex">
              <FolderOpen className="h-3.5 w-3.5 text-zinc-500" />
              <select
                value={project?.id ?? ""}
                onChange={(e) => {
                  const found = recentProjects.find(
                    (p) => p.id === e.target.value
                  );
                  if (found) {
                    setProject(found);
                    setStudioMode(found.mode ?? "text");
                    setInputText(found.inputText);
                    setSettings(found.settings);
                    setSelectedWordId(found.words[0]?.id ?? null);
                  }
                }}
                className="max-w-[230px] rounded-md border border-white/10 bg-zinc-950 px-2 py-1 text-xs text-zinc-300 outline-none focus:border-white/25"
              >
                {recentProjects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.mode === "audio" ? "♪ " : ""}
                    {p.inputText.slice(0, 40)}
                    {p.inputText.length > 40 ? "…" : ""}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>

        <div className="flex items-center gap-2.5">
          <div className="hidden items-center gap-2 rounded-lg border border-white/[0.08] bg-white/[0.02] px-2.5 py-1.5 font-mono text-[11px] text-zinc-400 md:flex">
            <span>
              {dims.width}×{dims.height}
            </span>
            <span className="text-zinc-600">·</span>
            <span>{VIDEO_FPS} FPS</span>
            <span className="text-zinc-600">·</span>
            <span>{totalSec}s</span>
          </div>

          {project?.render.status === "done" && project.render.outputUrl && (
            <a
              href={`${project.render.outputUrl}?download=1`}
              className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-3 py-1.5 text-xs font-medium text-emerald-300 transition hover:bg-emerald-500/25"
            >
              <Download className="h-3.5 w-3.5" />
              Télécharger MP4
            </a>
          )}

          <button
            type="button"
            disabled={readyWords.length === 0 || isRendering || isScraping}
            onClick={handleStartRender}
            className="inline-flex items-center gap-1.5 rounded-lg bg-white px-3.5 py-1.5 text-xs font-semibold text-zinc-950 transition hover:bg-zinc-200 disabled:cursor-not-allowed disabled:opacity-40"
          >
            {isRendering ? (
              <>
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                {project?.render.status === "bundling"
                  ? "Préparation Remotion…"
                  : `Rendu H.264 ${project?.render.progress ?? 0}%`}
              </>
            ) : (
              <>
                <Film className="h-3.5 w-3.5" />
                Exporter MP4 (60fps)
              </>
            )}
          </button>
        </div>
      </header>

      {errorBanner && (
        <div className="border-b border-red-500/30 bg-red-500/10 px-5 py-2.5 text-xs text-red-200">
          {errorBanner}
        </div>
      )}

      {project?.render.status === "error" && project.render.error && (
        <div className="border-b border-red-500/30 bg-red-500/10 px-5 py-2.5 text-xs text-red-200">
          Erreur de rendu MP4 : {project.render.error}
        </div>
      )}

      {/* Main Studio Grid */}
      <div className="grid flex-1 grid-cols-1 lg:grid-cols-[380px_1fr]">
        {/* Left Sidebar: Mode Switcher + Input/Audio Trimmer + Style Controls */}
        <aside className="flex flex-col gap-5 border-b border-white/[0.08] bg-[#0c0c0f] p-5 lg:border-b-0 lg:border-r">
          {/* Source Mode Switcher: Texte (BPM) vs Musique (Audio Sync) */}
          <div className="grid grid-cols-2 gap-1 rounded-xl border border-white/[0.08] bg-zinc-950 p-1">
            <button
              type="button"
              onClick={() => setStudioMode("text")}
              className={`flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-medium transition ${
                studioMode === "text"
                  ? "bg-white/12 text-white"
                  : "text-zinc-500 hover:text-zinc-300"
              }`}
            >
              <Type className="h-3.5 w-3.5" />
              Texte & BPM
            </button>
            <button
              type="button"
              onClick={() => setStudioMode("audio")}
              className={`flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-medium transition ${
                studioMode === "audio"
                  ? "bg-white/12 text-white"
                  : "text-zinc-500 hover:text-zinc-300"
              }`}
            >
              <Music2 className="h-3.5 w-3.5" />
              Musique (Sync)
            </button>
          </div>

          {studioMode === "audio" ? (
            <AudioTrimmerPanel
              projectId={project?.mode === "audio" ? project.id : undefined}
              audio={project?.mode === "audio" ? project.audio : undefined}
              settings={settings}
              onAudioUploaded={handleAudioUploaded}
              onTranscribed={handleAudioProjectUpdated}
            />
          ) : (
            <>
              {/* Script Input */}
              <div>
                <div className="mb-2 flex items-center justify-between">
                  <label className="text-xs font-semibold uppercase tracking-wider text-zinc-300">
                    Phrase ou mots-clés
                  </label>
                  <span className="font-mono text-[11px] text-zinc-500">
                    {previewTokens.length} plans
                  </span>
                </div>
                <textarea
                  rows={3}
                  value={inputText}
                  onChange={(e) => setInputText(e.target.value)}
                  placeholder="Ex : L'intelligence artificielle transforme le monde de demain"
                  className="w-full resize-none rounded-xl border border-white/10 bg-[#131317] p-3 text-sm leading-relaxed text-zinc-100 placeholder-zinc-600 outline-none transition focus:border-white/25"
                />

                <div className="mt-2 flex flex-wrap gap-1.5">
                  {EXAMPLE_PROMPTS.map((preset, i) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setInputText(preset)}
                      className="rounded-md border border-white/[0.07] bg-white/[0.03] px-2 py-1 text-[10px] text-zinc-400 transition hover:border-white/20 hover:text-zinc-200"
                    >
                      Exemple {i + 1}
                    </button>
                  ))}
                </div>

                <div className="mt-3 grid grid-cols-3 gap-1 rounded-lg border border-white/[0.08] bg-zinc-950 p-1">
                  {(
                    [
                      { id: "smart", label: "Intelligent" },
                      { id: "words", label: "Mot / mot" },
                      { id: "lines", label: "Virgules" },
                    ] as { id: TokenMode; label: string }[]
                  ).map((mode) => (
                    <button
                      key={mode.id}
                      type="button"
                      onClick={() => updateSettings({ tokenMode: mode.id })}
                      className={`rounded-md py-1 text-[11px] font-medium transition ${
                        settings.tokenMode === mode.id
                          ? "bg-white/12 text-white"
                          : "text-zinc-500 hover:text-zinc-300"
                      }`}
                    >
                      {mode.label}
                    </button>
                  ))}
                </div>

                {previewTokens.length > 0 && (
                  <div className="mt-2.5 flex flex-wrap gap-1">
                    {previewTokens.map((tok, i) => (
                      <span
                        key={`${tok}-${i}`}
                        className="rounded border border-white/[0.08] bg-white/[0.03] px-1.5 py-0.5 font-mono text-[10px] text-zinc-300"
                      >
                        {tok}
                      </span>
                    ))}
                  </div>
                )}
              </div>

              <button
                type="button"
                disabled={isCreating || previewTokens.length === 0}
                onClick={handleGenerate}
                className="flex w-full items-center justify-center gap-2 rounded-xl px-4 py-3 text-sm font-semibold text-black shadow-lg transition hover:brightness-105 disabled:cursor-not-allowed disabled:opacity-50"
                style={{ backgroundColor: settings.highlighterColor }}
              >
                {isCreating || isScraping ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    {isScraping && project
                      ? `Capture Playwright (${readyWords.length}/${project.words.length})…`
                      : "Initialisation…"}
                  </>
                ) : (
                  <>
                    <Wand2 className="h-4 w-4" />
                    Générer les captures presse HD
                  </>
                )}
              </button>
            </>
          )}

          <hr className="border-white/[0.07]" />

          {/* Format Toggle */}
          <div>
            <span className="mb-2 block text-xs font-semibold uppercase tracking-wider text-zinc-400">
              Format vidéo
            </span>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => updateSettings({ format: "16:9" })}
                className={`flex items-center justify-center gap-2 rounded-xl border py-2.5 text-xs font-medium transition ${
                  settings.format === "16:9"
                    ? "border-white/30 bg-white/10 text-white"
                    : "border-white/[0.08] bg-white/[0.02] text-zinc-400 hover:border-white/15"
                }`}
              >
                <Monitor className="h-4 w-4" />
                16:9 Paysage
              </button>
              <button
                type="button"
                onClick={() => updateSettings({ format: "9:16" })}
                className={`flex items-center justify-center gap-2 rounded-xl border py-2.5 text-xs font-medium transition ${
                  settings.format === "9:16"
                    ? "border-white/30 bg-white/10 text-white"
                    : "border-white/[0.08] bg-white/[0.02] text-zinc-400 hover:border-white/15"
                }`}
              >
                <Smartphone className="h-4 w-4" />
                9:16 Vertical
              </button>
            </div>
          </div>

          {/* Rythme / BPM (shown in text mode) */}
          {studioMode === "text" && (
            <div>
              <div className="mb-1.5 flex items-center justify-between text-xs">
                <span className="inline-flex items-center gap-1.5 font-semibold uppercase tracking-wider text-zinc-400">
                  <Clock className="h-3.5 w-3.5" />
                  Rythme Match-Cut
                </span>
                <span className="font-mono text-zinc-200">
                  {settings.bpm} BPM · {wordSec}s/mot
                </span>
              </div>
              <input
                type="range"
                min={45}
                max={160}
                step={5}
                value={settings.bpm}
                onChange={(e) =>
                  updateSettings({ bpm: parseInt(e.target.value, 10) })
                }
                className="w-full"
              />
            </div>
          )}

          {/* Highlighter Color */}
          <div>
            <div className="mb-2 flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                Surligneur Stabilo
              </span>
              <span className="font-mono text-[11px] uppercase text-zinc-500">
                {settings.highlighterColor}
              </span>
            </div>
            <div className="flex items-center gap-2">
              {HIGHLIGHTER_PRESETS.map((preset) => (
                <button
                  key={preset.hex}
                  type="button"
                  title={preset.name}
                  onClick={() =>
                    updateSettings({ highlighterColor: preset.hex })
                  }
                  className={`h-7 w-7 rounded-full border-2 transition ${
                    settings.highlighterColor.toLowerCase() ===
                    preset.hex.toLowerCase()
                      ? "scale-110 border-white"
                      : "border-transparent opacity-80 hover:opacity-100"
                  }`}
                  style={{ backgroundColor: preset.hex }}
                />
              ))}
              <label
                title="Couleur personnalisée"
                className="ml-auto flex h-7 cursor-pointer items-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.04] px-2 text-[11px] text-zinc-300"
              >
                <input
                  type="color"
                  value={settings.highlighterColor}
                  onChange={(e) =>
                    updateSettings({ highlighterColor: e.target.value })
                  }
                  className="h-4 w-4 cursor-pointer border-0 bg-transparent p-0"
                />
                Custom
              </label>
            </div>
          </div>

          {/* Camera Intensity */}
          <div>
            <div className="mb-1.5 flex items-center justify-between text-xs">
              <span className="font-semibold uppercase tracking-wider text-zinc-400">
                Dynamique Caméra & 3D
              </span>
              <span className="font-mono text-zinc-200">
                {Math.round(settings.cameraIntensity * 100)}%
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={settings.cameraIntensity}
              onChange={(e) =>
                updateSettings({
                  cameraIntensity: parseFloat(e.target.value),
                })
              }
              className="w-full"
            />
          </div>

          {/* Documentary Atmosphere Toggles */}
          <div className="space-y-2">
            <span className="block text-xs font-semibold uppercase tracking-wider text-zinc-400">
              Texture & Sound Design
            </span>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() =>
                  updateSettings({ paperGrain: !settings.paperGrain })
                }
                className={`flex items-center gap-2 rounded-lg border px-2.5 py-2 text-xs transition ${
                  settings.paperGrain
                    ? "border-white/25 bg-white/10 text-white"
                    : "border-white/[0.07] bg-white/[0.02] text-zinc-500"
                }`}
              >
                <Sparkles className="h-3.5 w-3.5" />
                Grain papier
              </button>

              <button
                type="button"
                onClick={() =>
                  updateSettings({ soundDesign: !settings.soundDesign })
                }
                className={`flex items-center gap-2 rounded-lg border px-2.5 py-2 text-xs transition ${
                  settings.soundDesign
                    ? "border-white/25 bg-white/10 text-white"
                    : "border-white/[0.07] bg-white/[0.02] text-zinc-500"
                }`}
              >
                {settings.soundDesign ? (
                  <Volume2 className="h-3.5 w-3.5" />
                ) : (
                  <VolumeX className="h-3.5 w-3.5" />
                )}
                SFX Stabilo
              </button>

              <button
                type="button"
                onClick={() =>
                  updateSettings({
                    showSourceBadge: !settings.showSourceBadge,
                  })
                }
                className={`flex items-center gap-2 rounded-lg border px-2.5 py-2 text-xs transition ${
                  settings.showSourceBadge
                    ? "border-white/25 bg-white/10 text-white"
                    : "border-white/[0.07] bg-white/[0.02] text-zinc-500"
                }`}
              >
                <Layers className="h-3.5 w-3.5" />
                Crédit presse
              </button>

              <button
                type="button"
                onClick={() => setShowCrosshair((v) => !v)}
                className={`flex items-center gap-2 rounded-lg border px-2.5 py-2 text-xs transition ${
                  showCrosshair
                    ? "border-pink-400/40 bg-pink-500/15 text-pink-200"
                    : "border-white/[0.07] bg-white/[0.02] text-zinc-500"
                }`}
              >
                <Crosshair className="h-3.5 w-3.5" />
                Réticule
              </button>
            </div>
          </div>
        </aside>

        {/* Main Workspace: Stepper + Live Remotion Player + Sync Editor + Activity + Filmstrip */}
        <main className="flex flex-col gap-5 p-5 lg:p-6">
          {/* 3-Step Visual Workflow Stepper (Audio Sync Mode) */}
          {studioMode === "audio" && (
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              {/* Step 1: Audio */}
              {(() => {
                const done = Boolean(project?.mode === "audio" && project.audio?.trimmedUrl);
                const hasSrc = Boolean(project?.mode === "audio" && project.audio?.sourceUrl);
                return (
                  <div
                    className={`flex items-center gap-2.5 rounded-xl border px-3 py-2.5 ${
                      done
                        ? "border-emerald-500/25 bg-emerald-500/[0.05]"
                        : hasSrc
                          ? "border-white/20 bg-white/[0.04]"
                          : "border-white/[0.07] bg-[#111114]"
                    }`}
                  >
                    {done ? (
                      <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
                    ) : (
                      <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-white/10 font-mono text-[10px] font-bold text-zinc-200">
                        1
                      </span>
                    )}
                    <div className="min-w-0">
                      <p className="text-[11px] font-semibold text-zinc-100">
                        Extrait audio
                      </p>
                      <p className="truncate text-[10px] text-zinc-400">
                        {done
                          ? `Découpé (${project?.audio?.trimmedDurationSec?.toFixed(1)}s) + Whisper OK`
                          : hasSrc
                            ? "Choisissez la plage puis transcrivez"
                            : "Importez un morceau à gauche"}
                      </p>
                    </div>
                  </div>
                );
              })()}

              {/* Step 2: Mini IA & Sync */}
              {(() => {
                const hasWords = Boolean(
                  project?.mode === "audio" && (project.syncedWords?.length ?? 0) > 0
                );
                const aiDone = Boolean(project?.mode === "audio" && project.aiPlan);
                return (
                  <div
                    className={`flex items-center gap-2.5 rounded-xl border px-3 py-2.5 ${
                      aiDone
                        ? "border-emerald-500/25 bg-emerald-500/[0.05]"
                        : hasWords
                          ? "border-amber-400/30 bg-amber-400/[0.06]"
                          : "border-white/[0.07] bg-[#111114] opacity-60"
                    }`}
                  >
                    {aiDone ? (
                      <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
                    ) : (
                      <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-white/10 font-mono text-[10px] font-bold text-zinc-200">
                        2
                      </span>
                    )}
                    <div className="min-w-0">
                      <p className="text-[11px] font-semibold text-zinc-100">
                        Paroles &amp; Mini IA
                      </p>
                      <p className="truncate text-[10px] text-zinc-400">
                        {aiDone
                          ? `Mini IA : ${project?.aiPlan?.outputCutCount} plans · ${project?.aiPlan?.theme}`
                          : hasWords
                            ? `${project?.syncedWords?.length} mots détectés — lancez la Mini IA`
                            : "En attente de transcription"}
                      </p>
                    </div>
                  </div>
                );
              })()}

              {/* Step 3: Captures & Export */}
              {(() => {
                const total = project?.mode === "audio" ? project.words.length : 0;
                const ready = project?.mode === "audio" ? readyWords.length : 0;
                const done = total > 0 && ready === total && !isScraping;
                return (
                  <div
                    className={`flex items-center gap-2.5 rounded-xl border px-3 py-2.5 ${
                      done
                        ? "border-emerald-500/25 bg-emerald-500/[0.05]"
                        : isScraping
                          ? "border-white/25 bg-white/[0.05]"
                          : "border-white/[0.07] bg-[#111114] opacity-60"
                    }`}
                  >
                    {done ? (
                      <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
                    ) : isScraping ? (
                      <Loader2 className="h-4 w-4 shrink-0 animate-spin text-zinc-200" />
                    ) : (
                      <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-white/10 font-mono text-[10px] font-bold text-zinc-200">
                        3
                      </span>
                    )}
                    <div className="min-w-0">
                      <p className="text-[11px] font-semibold text-zinc-100">
                        Captures &amp; MP4
                      </p>
                      <p className="truncate text-[10px] text-zinc-400">
                        {isScraping
                          ? `Capture Playwright (${ready}/${total})…`
                          : done
                            ? `${ready}/${total} plans prêts à exporter`
                            : "Lancez les captures depuis l'étape 2"}
                      </p>
                    </div>
                  </div>
                );
              })()}
            </div>
          )}

          {/* Player Stage */}
          <section className="flex flex-col items-center justify-center rounded-2xl border border-white/[0.07] bg-[radial-gradient(circle_at_top,_rgba(255,255,255,0.04),_transparent_65%)] p-4 lg:p-6">
            <RemotionPreview
              ref={previewRef}
              words={project?.words ?? []}
              settings={settings}
              mode={effectiveMode}
              audio={project?.audio}
              showCrosshair={showCrosshair}
            />
          </section>

          {/* Word-Level Audio Sync Editor (visible in Audio Sync mode once transcribed) */}
          {project?.mode === "audio" &&
            project.audio?.trimmedUrl &&
            project.syncedWords &&
            project.syncedWords.length > 0 && (
              <SyncedWordsEditor
                projectId={project.id}
                audio={project.audio}
                syncedWords={project.syncedWords}
                rawSyncedWords={project.rawSyncedWords}
                aiPlan={project.aiPlan}
                editorialTheme={settings.editorialTheme ?? ""}
                autoSplitOnFail={settings.autoSplitOnFail ?? true}
                highlighterColor={settings.highlighterColor}
                isScraping={Boolean(isScraping)}
                hasReadyCaptures={readyWords.length > 0}
                onUpdateAudioTimingLive={handleUpdateAudioTimingLive}
                onUpdateEditorialPrefs={(patch) => updateSettings(patch)}
                onProjectUpdated={handleAudioProjectUpdated}
              />
            )}

          {/* Live Pipeline Activity Strip (shows exact Mini IA, Auto-Split, and Capture events) */}
          {project?.activityLog && project.activityLog.length > 0 && (
            <div className="rounded-xl border border-white/[0.07] bg-[#111114] px-3.5 py-2">
              <button
                type="button"
                onClick={() => setShowActivityLog((v) => !v)}
                className="flex w-full items-center justify-between gap-3 text-left"
              >
                <div className="flex min-w-0 items-center gap-2 text-xs">
                  <Activity className="h-3.5 w-3.5 shrink-0 text-zinc-400" />
                  <span className="shrink-0 font-mono text-[10px] uppercase tracking-wider text-zinc-500">
                    Journal ({project.activityLog.length})
                  </span>
                  <span className="truncate text-zinc-300">
                    {project.activityLog[0].message}
                  </span>
                </div>
                <span className="shrink-0 text-zinc-500">
                  {showActivityLog ? (
                    <ChevronUp className="h-3.5 w-3.5" />
                  ) : (
                    <ChevronDown className="h-3.5 w-3.5" />
                  )}
                </span>
              </button>

              {showActivityLog && (
                <ul className="mt-2 space-y-1 border-t border-white/[0.06] pt-2 font-mono text-[11px]">
                  {project.activityLog.slice(0, 10).map((entry) => (
                    <li
                      key={entry.id}
                      className={`flex items-start gap-2 ${
                        entry.kind === "ai"
                          ? "text-amber-300"
                          : entry.kind === "split"
                            ? "text-sky-300"
                            : entry.kind === "success"
                              ? "text-emerald-300/85"
                              : entry.kind === "error"
                                ? "text-red-300"
                                : "text-zinc-400"
                      }`}
                    >
                      <span className="shrink-0 text-zinc-600">
                        {new Date(entry.at).toLocaleTimeString("fr-FR", {
                          hour: "2-digit",
                          minute: "2-digit",
                          second: "2-digit",
                        })}
                      </span>
                      <span>{entry.message}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}

          {/* Filmstrip of Captured Words */}
          {project && project.words.length > 0 && (
            <section className="space-y-4">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <h2 className="text-xs font-semibold uppercase tracking-wider text-zinc-300">
                    Séquences capturées
                  </h2>
                  <span className="rounded-full border border-white/10 bg-white/[0.04] px-2 py-0.5 font-mono text-[11px] text-zinc-400">
                    {readyWords.length} / {project.words.length} prêts
                  </span>
                </div>
                <span className="text-[11px] text-zinc-500">
                  Cliquez sur un plan pour ajuster le cadrage ou changer d&apos;article
                </span>
              </div>

              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5">
                {project.words.map((word) => (
                  <WordFilmstripCard
                    key={word.id}
                    word={word}
                    selected={selectedWord?.id === word.id}
                    highlighterColor={settings.highlighterColor}
                    onSelect={handleSelectWord}
                    onRegenerate={handleCardRegenerate}
                  />
                ))}
              </div>

              {selectedWord && (
                <WordInspector
                  word={selectedWord}
                  highlighterColor={settings.highlighterColor}
                  onUpdateFraming={handleUpdateFraming}
                  onRegenerate={handleRegenerateWord}
                />
              )}
            </section>
          )}
        </main>
      </div>
    </div>
  );
}
