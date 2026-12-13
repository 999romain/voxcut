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
  SlidersHorizontal,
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
  getProjectFps,
  getTotalDurationInFrames,
  getWordDurationInFrames,
  HIGHLIGHTER_PRESETS,
  VIDEO_DIMENSIONS,
  type AnimationStyle,
  type FramingAdjustment,
  type ProjectData,
  type ProjectMode,
  type ProjectSettings,
  type TokenMode,
  type VideoFps,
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

type VisualPreset = "docu" | "dynamic" | "minimal";

export function VoxCutStudio() {
  const [studioMode, setStudioMode] = useState<ProjectMode>("text");
  const [inputText, setInputText] = useState(EXAMPLE_PROMPTS[0]);
  const [settings, setSettings] = useState<ProjectSettings>(DEFAULT_SETTINGS);
  const [project, setProject] = useState<ProjectData | null>(null);
  const [recentProjects, setRecentProjects] = useState<ProjectData[]>([]);
  const [selectedWordId, setSelectedWordId] = useState<string | null>(null);
  const [activePlaybackWordId, setActivePlaybackWordId] = useState<string | null>(
    null
  );
  const [showCrosshair, setShowCrosshair] = useState(false);
  const [showAdvancedSidebar, setShowAdvancedSidebar] = useState(false);
  const [showSyncDrawer, setShowSyncDrawer] = useState(false);
  const [showActivityLog, setShowActivityLog] = useState(false);
  const [isCreating, setIsCreating] = useState(false);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);

  const previewRef = useRef<RemotionPreviewHandle>(null);
  const settingsDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const framingDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const audioTimingDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(
    null
  );
  const lastActiveWordRef = useRef<string | null>(null);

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
          const latest = list[0];
          setProject(latest);
          setStudioMode(latest.mode ?? "text");
          setInputText(latest.inputText);
          setSettings(latest.settings);
          setSelectedWordId(latest.words[0]?.id ?? null);
          // Open sync editor automatically only if transcribed but not yet captured
          setShowSyncDrawer(
            latest.mode === "audio" &&
              (latest.syncedWords?.length ?? 0) > 0 &&
              latest.words.length === 0
          );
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

  const applyVisualPreset = (preset: VisualPreset) => {
    if (preset === "docu") {
      updateSettings({
        cameraIntensity: 0.75,
        animationStyle: "varied",
        paperGrain: true,
        showSourceBadge: true,
      });
    } else if (preset === "dynamic") {
      updateSettings({
        cameraIntensity: 1.0,
        animationStyle: "varied",
        paperGrain: true,
        showSourceBadge: false,
      });
    } else {
      updateSettings({
        cameraIntensity: 0.45,
        animationStyle: "smooth",
        paperGrain: false,
        showSourceBadge: false,
      });
    }
  };

  const currentPreset: VisualPreset | null =
    settings.cameraIntensity >= 0.9 && settings.paperGrain && !settings.showSourceBadge
      ? "dynamic"
      : settings.cameraIntensity <= 0.5 && !settings.paperGrain && !settings.showSourceBadge
        ? "minimal"
        : settings.paperGrain && settings.showSourceBadge
          ? "docu"
          : null;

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

  const handleAudioUploaded = useCallback(
    (_projectId: string, uploadedProject: unknown) => {
      const next = uploadedProject as ProjectData;
      setProject(next);
      setStudioMode("audio");
      setSettings(next.settings);
      setSelectedWordId(null);
      setShowSyncDrawer(false);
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
    } else if ((next.syncedWords?.length ?? 0) > 0) {
      // Manual transcribe-only mode: open sync editor so user sees extracted words immediately
      setShowSyncDrawer(true);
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

  const readyWords = useMemo(
    () =>
      (project?.words ?? []).filter(
        (w) => w.status === "ready" && w.imageUrl && w.bbox
      ),
    [project?.words]
  );

  const projectFps = getProjectFps(settings);

  // Track which word is currently playing in Remotion Player (only updates React state on word boundary!)
  const handlePlayerFrameChange = useCallback(
    (frame: number) => {
      if (!project || readyWords.length === 0) return;

      let activeId: string | null = null;
      const isAudioMode =
        project.mode === "audio" && Boolean(project.audio?.trimmedUrl);

      if (isAudioMode) {
        const currentSec =
          frame / projectFps - (project.audio?.syncOffsetMs ?? 0) / 1000;
        const anticipationSec =
          (project.audio?.highlightAnticipationMs ?? 120) / 1000;
        const silenceMode = project.audio?.silenceMode ?? "fade";
        const silenceThreshold = project.audio?.silenceThresholdSec ?? 0.45;

        for (let i = 0; i < readyWords.length; i++) {
          const w = readyWords[i];
          const s = (w.startTimeSec ?? 0) - anticipationSec;
          const next = readyWords[i + 1];
          const e =
            silenceMode === "fade" &&
            (next ? (next.startTimeSec ?? 0) : 9999) - (w.endTimeSec ?? s + 0.5) >=
              silenceThreshold
              ? (w.endTimeSec ?? s + 0.5) + 0.2
              : next
                ? (next.startTimeSec ?? 0) - anticipationSec
                : 9999;

          if (currentSec >= s && currentSec < e) {
            activeId = w.id;
            break;
          }
        }
      } else {
        let cursor = 0;
        for (const w of readyWords) {
          const dur = getWordDurationInFrames(
            settings.bpm,
            w.durationOverrideSec,
            projectFps
          );
          if (frame >= cursor && frame < cursor + dur) {
            activeId = w.id;
            break;
          }
          cursor += dur;
        }
      }

      if (activeId !== lastActiveWordRef.current) {
        lastActiveWordRef.current = activeId;
        setActivePlaybackWordId(activeId);
      }
    },
    [project, readyWords, settings.bpm, projectFps]
  );

  const handleSelectWord = useCallback(
    (wordId: string) => {
      setSelectedWordId(wordId);
      if (!project) return;

      const isAudioMode =
        project.mode === "audio" && Boolean(project.audio?.trimmedUrl);
      if (isAudioMode) {
        const found = project.words.find((w) => w.id === wordId);
        if (found && found.startTimeSec !== undefined) {
          const offsetSec = (project.audio?.syncOffsetMs ?? 0) / 1000;
          const targetFrame = Math.max(
            0,
            Math.round((found.startTimeSec + offsetSec) * projectFps) +
              Math.max(2, Math.round(projectFps * 0.06))
          );
          previewRef.current?.seekToFrame(targetFrame);
        }
        return;
      }

      let startFrame = 0;
      for (const w of project.words) {
        if (w.status !== "ready" || !w.imageUrl || !w.bbox) continue;
        if (w.id === wordId) {
          previewRef.current?.seekToFrame(
            startFrame + Math.round(projectFps * 0.26)
          );
          break;
        }
        startFrame += getWordDurationInFrames(
          settings.bpm,
          w.durationOverrideSec,
          projectFps
        );
      }
    },
    [project, settings.bpm, projectFps]
  );

  const handleCardRegenerate = useCallback(
    (wordId: string) => {
      void handleRegenerateWord(wordId);
    },
    [handleRegenerateWord]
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
  const totalSec = (totalFrames / projectFps).toFixed(1);
  const dims = VIDEO_DIMENSIONS[settings.format];

  const hasAudioWords = Boolean(
    project?.mode === "audio" &&
      project.audio?.trimmedUrl &&
      (project.syncedWords?.length ?? 0) > 0
  );

  return (
    <div className="flex min-h-screen flex-col bg-[#09090b] text-zinc-100">
      {/* Clean Studio Top Bar */}
      <header className="sticky top-0 z-30 flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.08] bg-[#09090b]/95 px-5 py-3">
        <div className="flex items-center gap-3">
          <div className="flex items-center gap-2">
            <div
              className="flex h-7 w-7 items-center justify-center rounded-lg font-mono text-xs font-black text-black shadow-sm"
              style={{ backgroundColor: settings.highlighterColor }}
            >
              VC
            </div>
            <span className="text-sm font-semibold tracking-tight text-white">
              VoxCut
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
                    setShowSyncDrawer(
                      found.mode === "audio" &&
                        (found.syncedWords?.length ?? 0) > 0 &&
                        found.words.length === 0
                    );
                  }
                }}
                className="max-w-[230px] rounded-lg border border-white/10 bg-zinc-950 px-2.5 py-1 text-xs text-zinc-300 outline-none focus:border-white/25"
              >
                {recentProjects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.mode === "audio" ? "♪ " : ""}
                    {p.inputText.slice(0, 38)}
                    {p.inputText.length > 38 ? "…" : ""}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>

        <div className="flex items-center gap-2.5">
          <div className="hidden items-center gap-2 rounded-lg border border-white/[0.08] bg-white/[0.02] px-2.5 py-1.5 font-mono text-[11px] text-zinc-400 md:flex">
            <span>{settings.format}</span>
            <span className="text-zinc-600">·</span>
            <span>{dims.width}×{dims.height}</span>
            <span className="text-zinc-600">·</span>
            <button
              type="button"
              onClick={() =>
                updateSettings({ fps: projectFps === 60 ? 30 : 60 })
              }
              title="Basculer 30 fps (export 2× plus rapide) / 60 fps (ultra-fluide)"
              className="rounded bg-white/[0.06] px-1.5 py-0.5 text-zinc-200 transition hover:bg-white/15"
            >
              {projectFps}fps
            </button>
            <span className="text-zinc-600">·</span>
            <span>{totalSec}s</span>
          </div>

          {project?.render.status === "done" && project.render.outputUrl && (
            <a
              href={`${project.render.outputUrl}?download=1`}
              className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-3 py-1.5 text-xs font-medium text-emerald-300 transition hover:bg-emerald-500/25"
            >
              <Download className="h-3.5 w-3.5" />
              Télécharger la vidéo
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
                  ? "Préparation…"
                  : `Export ${project?.render.progress ?? 0}%`}
              </>
            ) : (
              <>
                <Film className="h-3.5 w-3.5" />
                Exporter en MP4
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
          Erreur d&apos;export MP4 : {project.render.error}
        </div>
      )}

      {/* Main Studio Grid */}
      <div className="grid flex-1 grid-cols-1 lg:grid-cols-[370px_1fr]">
        {/* Left Sidebar: Friendly Source + Essential Visual Picks + Collapsible Advanced */}
        <aside className="flex flex-col gap-5 border-b border-white/[0.08] bg-[#0c0c0f] p-5 lg:border-b-0 lg:border-r">
          {/* Source Mode Switcher */}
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
              Depuis un texte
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
              Sur une musique
            </button>
          </div>

          {studioMode === "audio" ? (
            <AudioTrimmerPanel
              projectId={project?.mode === "audio" ? project.id : undefined}
              audio={project?.mode === "audio" ? project.audio : undefined}
              settings={settings}
              onAudioUploaded={handleAudioUploaded}
              onProjectUpdated={handleAudioProjectUpdated}
            />
          ) : (
            <>
              <div>
                <div className="mb-2 flex items-center justify-between">
                  <label className="text-xs font-semibold text-zinc-200">
                    Votre phrase ou mots-clés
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
                      Idée {i + 1}
                    </button>
                  ))}
                </div>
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
                      ? `Création des plans (${readyWords.length}/${project.words.length})…`
                      : "Préparation…"}
                  </>
                ) : (
                  <>
                    <Wand2 className="h-4 w-4" />
                    Créer la vidéo
                  </>
                )}
              </button>
            </>
          )}

          <hr className="border-white/[0.07]" />

          {/* Essential 1: Format */}
          <div>
            <span className="mb-2 block text-xs font-semibold text-zinc-300">
              Format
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
                16:9 YouTube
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
                9:16 Reels
              </button>
            </div>
          </div>

          {/* Essential 2: Highlighter Color */}
          <div>
            <span className="mb-2 block text-xs font-semibold text-zinc-300">
              Couleur du surligneur
            </span>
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
                title="Autre couleur"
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
                Autre
              </label>
            </div>
          </div>

          {/* Essential 3: Quick Style Presets */}
          <div>
            <span className="mb-2 block text-xs font-semibold text-zinc-300">
              Style visuel
            </span>
            <div className="grid grid-cols-3 gap-1.5">
              {(
                [
                  { id: "docu", label: "Docu" },
                  { id: "dynamic", label: "Dynamique" },
                  { id: "minimal", label: "Épuré" },
                ] as { id: VisualPreset; label: string }[]
              ).map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => applyVisualPreset(p.id)}
                  className={`rounded-lg border py-2 text-xs font-medium transition ${
                    currentPreset === p.id
                      ? "border-white/30 bg-white/12 text-white"
                      : "border-white/[0.08] bg-white/[0.02] text-zinc-400 hover:border-white/15 hover:text-zinc-200"
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>
          </div>

          {/* Collapsible Pro / Advanced Visual Settings */}
          <div className="rounded-xl border border-white/[0.07] bg-white/[0.02]">
            <button
              type="button"
              onClick={() => setShowAdvancedSidebar((v) => !v)}
              className="flex w-full items-center justify-between px-3 py-2.5 text-xs font-medium text-zinc-400 hover:text-zinc-200"
            >
              <span className="inline-flex items-center gap-1.5">
                <SlidersHorizontal className="h-3.5 w-3.5" />
                Réglages avancés
              </span>
              {showAdvancedSidebar ? (
                <ChevronUp className="h-3.5 w-3.5" />
              ) : (
                <ChevronDown className="h-3.5 w-3.5" />
              )}
            </button>

            {showAdvancedSidebar && (
              <div className="space-y-4 border-t border-white/[0.06] p-3">
                {studioMode === "text" && (
                  <>
                    <div>
                      <span className="mb-1.5 block text-[11px] text-zinc-400">
                        Découpage du texte
                      </span>
                      <div className="grid grid-cols-3 gap-1 rounded-lg border border-white/[0.08] bg-zinc-950 p-1">
                        {(
                          [
                            { id: "smart", label: "Auto" },
                            { id: "words", label: "Mot / mot" },
                            { id: "lines", label: "Virgules" },
                          ] as { id: TokenMode; label: string }[]
                        ).map((mode) => (
                          <button
                            key={mode.id}
                            type="button"
                            onClick={() =>
                              updateSettings({ tokenMode: mode.id })
                            }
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
                    </div>

                    <div>
                      <div className="mb-1 flex items-center justify-between text-xs text-zinc-400">
                        <span className="inline-flex items-center gap-1">
                          <Clock className="h-3 w-3" />
                          Rythme
                        </span>
                        <span className="font-mono text-zinc-200">
                          {settings.bpm} BPM ({wordSec}s)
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
                  </>
                )}

                <div>
                  <span className="mb-1.5 block text-[11px] text-zinc-400">
                    Fluidité export (FPS)
                  </span>
                  <div className="grid grid-cols-2 gap-1 rounded-lg border border-white/[0.08] bg-zinc-950 p-1">
                    {(
                      [
                        { id: 30, label: "30 fps · Rapide (2×)" },
                        { id: 60, label: "60 fps · Fluide" },
                      ] as { id: VideoFps; label: string }[]
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => updateSettings({ fps: opt.id })}
                        className={`rounded-md py-1.5 text-[11px] font-medium transition ${
                          projectFps === opt.id
                            ? "bg-white/12 text-white"
                            : "text-zinc-500 hover:text-zinc-300"
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <span className="mb-1.5 block text-[11px] text-zinc-400">
                    Style d&apos;animation caméra
                  </span>
                  <div className="grid grid-cols-2 gap-1 rounded-lg border border-white/[0.08] bg-zinc-950 p-1">
                    {(
                      [
                        { id: "varied", label: "Variée (Auto)" },
                        { id: "smooth", label: "Cinéma doux" },
                        { id: "stop-motion", label: "Stop-Motion" },
                        { id: "classic", label: "Classique" },
                      ] as { id: AnimationStyle; label: string }[]
                    ).map((anim) => (
                      <button
                        key={anim.id}
                        type="button"
                        onClick={() =>
                          updateSettings({ animationStyle: anim.id })
                        }
                        className={`rounded-md py-1 text-[11px] font-medium transition ${
                          (settings.animationStyle ?? "varied") === anim.id
                            ? "bg-white/12 text-white"
                            : "text-zinc-500 hover:text-zinc-300"
                        }`}
                      >
                        {anim.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <div className="mb-1 flex items-center justify-between text-xs text-zinc-400">
                    <span>Mouvement caméra &amp; 3D</span>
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

                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() =>
                      updateSettings({ paperGrain: !settings.paperGrain })
                    }
                    className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-2 text-[11px] transition ${
                      settings.paperGrain
                        ? "border-white/25 bg-white/10 text-white"
                        : "border-white/[0.07] bg-white/[0.02] text-zinc-500"
                    }`}
                  >
                    <Sparkles className="h-3 w-3" />
                    Grain papier
                  </button>

                  <button
                    type="button"
                    onClick={() =>
                      updateSettings({ soundDesign: !settings.soundDesign })
                    }
                    className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-2 text-[11px] transition ${
                      settings.soundDesign
                        ? "border-white/25 bg-white/10 text-white"
                        : "border-white/[0.07] bg-white/[0.02] text-zinc-500"
                    }`}
                  >
                    {settings.soundDesign ? (
                      <Volume2 className="h-3 w-3" />
                    ) : (
                      <VolumeX className="h-3 w-3" />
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
                    className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-2 text-[11px] transition ${
                      settings.showSourceBadge
                        ? "border-white/25 bg-white/10 text-white"
                        : "border-white/[0.07] bg-white/[0.02] text-zinc-500"
                    }`}
                  >
                    <Layers className="h-3 w-3" />
                    Crédit presse
                  </button>

                  <button
                    type="button"
                    onClick={() => setShowCrosshair((v) => !v)}
                    className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-2 text-[11px] transition ${
                      showCrosshair
                        ? "border-pink-400/40 bg-pink-500/15 text-pink-200"
                        : "border-white/[0.07] bg-white/[0.02] text-zinc-500"
                    }`}
                  >
                    <Crosshair className="h-3 w-3" />
                    Réticule
                  </button>
                </div>
              </div>
            )}
          </div>
        </aside>

        {/* Main Stage: Player + Live Playhead Word Strip + Expandable Sync Editor + Filmstrip */}
        <main className="flex flex-col gap-5 p-5 lg:p-6">
          {/* Live Progress Banner while scraping */}
          {isScraping && project && (
            <div className="flex items-center justify-between gap-3 rounded-xl border border-amber-300/25 bg-amber-300/[0.07] px-4 py-2.5 text-xs text-amber-100">
              <div className="flex items-center gap-2.5">
                <Loader2 className="h-4 w-4 animate-spin text-amber-300" />
                <span>
                  Création des plans presse HD en cours (
                  <strong>
                    {readyWords.length} / {project.words.length}
                  </strong>
                  )… L&apos;aperçu se met à jour en direct.
                </span>
              </div>
              <div className="hidden h-1.5 w-32 overflow-hidden rounded-full bg-black/40 sm:block">
                <div
                  className="h-full rounded-full transition-all duration-300"
                  style={{
                    width: `${Math.round(
                      (readyWords.length / Math.max(1, project.words.length)) *
                        100
                    )}%`,
                    backgroundColor: settings.highlighterColor,
                  }}
                />
              </div>
            </div>
          )}

          {/* Hero Remotion Player Stage */}
          <section className="flex flex-col items-center gap-4 rounded-2xl border border-white/[0.07] bg-[radial-gradient(circle_at_top,_rgba(255,255,255,0.045),_transparent_65%)] p-4 lg:p-6">
            <RemotionPreview
              ref={previewRef}
              words={project?.words ?? []}
              settings={settings}
              mode={effectiveMode}
              audio={project?.audio}
              showCrosshair={showCrosshair}
              onFrameChange={handlePlayerFrameChange}
            />

            {/* Live Playhead-Synced Word Cue Bar */}
            {(readyWords.length > 0 || hasAudioWords) && (
              <div className="flex w-full flex-wrap items-center justify-between gap-2 border-t border-white/[0.06] pt-3">
                <div className="flex flex-1 flex-wrap items-center gap-1.5">
                  {readyWords.map((w) => {
                    const isPlayingNow = activePlaybackWordId === w.id;
                    const isSelected = selectedWord?.id === w.id;
                    return (
                      <button
                        key={w.id}
                        type="button"
                        onClick={() => handleSelectWord(w.id)}
                        className={`rounded-lg px-2.5 py-1 text-xs font-medium transition-all ${
                          isPlayingNow
                            ? "scale-[1.03] text-black shadow-sm"
                            : isSelected
                              ? "border border-white/30 bg-white/12 text-white"
                              : "border border-white/[0.08] bg-white/[0.03] text-zinc-300 hover:border-white/20 hover:text-white"
                        }`}
                        style={
                          isPlayingNow
                            ? { backgroundColor: settings.highlighterColor }
                            : undefined
                        }
                      >
                        {w.word}
                      </button>
                    );
                  })}
                  {effectiveMode === "audio" &&
                    readyWords.length > 0 &&
                    activePlaybackWordId === null && (
                      <span className="rounded-lg border border-dashed border-white/10 px-2 py-1 font-mono text-[10px] text-zinc-500">
                        ⏸ Respiration instrumentale
                      </span>
                    )}
                </div>

                {hasAudioWords && (
                  <button
                    type="button"
                    onClick={() => setShowSyncDrawer((v) => !v)}
                    className={`inline-flex shrink-0 items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition ${
                      showSyncDrawer
                        ? "border-white/30 bg-white/12 text-white"
                        : "border-white/10 bg-white/[0.04] text-zinc-300 hover:bg-white/[0.1]"
                    }`}
                  >
                    <SlidersHorizontal className="h-3.5 w-3.5" />
                    {showSyncDrawer
                      ? "Masquer l'éditeur de synchro"
                      : "Ajuster paroles & synchro"}
                  </button>
                )}
              </div>
            )}
          </section>

          {/* Expandable Step 2: Synced Words & Mini IA Editor */}
          {hasAudioWords &&
            showSyncDrawer &&
            project?.audio &&
            project.syncedWords && (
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

          {/* Filmstrip of Captured Sequences */}
          {project && project.words.length > 0 && (
            <section className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <h2 className="text-xs font-semibold uppercase tracking-wider text-zinc-300">
                    Plans de la vidéo
                  </h2>
                  <span className="inline-flex items-center gap-1 rounded-full border border-white/10 bg-white/[0.04] px-2 py-0.5 font-mono text-[11px] text-zinc-400">
                    {readyWords.length === project.words.length && !isScraping && (
                      <CheckCircle2 className="h-3 w-3 text-emerald-400" />
                    )}
                    {readyWords.length} / {project.words.length} prêts
                  </span>
                </div>
                <span className="text-[11px] text-zinc-500">
                  Cliquez sur un plan pour recadrer ou changer d&apos;article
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

          {/* Subtle Collapsible Activity Log at bottom */}
          {project?.activityLog && project.activityLog.length > 0 && (
            <div className="rounded-xl border border-white/[0.06] bg-[#111114]/70 px-3.5 py-2">
              <button
                type="button"
                onClick={() => setShowActivityLog((v) => !v)}
                className="flex w-full items-center justify-between gap-3 text-left"
              >
                <div className="flex min-w-0 items-center gap-2 text-[11px]">
                  <Activity className="h-3.5 w-3.5 shrink-0 text-zinc-500" />
                  <span className="truncate text-zinc-400">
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
        </main>
      </div>
    </div>
  );
}
