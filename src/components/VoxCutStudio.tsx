"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { CheckCircle2, Loader2 } from "lucide-react";
import { tokenizeInput } from "@/lib/scraper/tokenizer";
import {
  DEFAULT_SETTINGS,
  getProjectFps,
  getTotalDurationInFrames,
  getWordDurationInFrames,
  VIDEO_DIMENSIONS,
  type FramingAdjustment,
  type ProjectData,
  type ProjectMode,
  type ProjectSettings,
} from "@/types/project";
import {
  RemotionPreview,
  type RemotionPreviewHandle,
} from "./RemotionPreview";
import { SyncedWordsEditor } from "./SyncedWordsEditor";
import { WordFilmstripCard } from "./WordFilmstripCard";
import { WordInspector } from "./WordInspector";
import { ActivityLogPanel } from "./studio/ActivityLogPanel";
import { PlaybackCueBar } from "./studio/PlaybackCueBar";
import { StudioHeader } from "./studio/StudioHeader";
import { StudioSidebar, type VisualPreset } from "./studio/StudioSidebar";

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
  const framingPendingRef = useRef<
    Map<
      string,
      {
        timer: ReturnType<typeof setTimeout>;
        projectId: string;
        framing: Partial<FramingAdjustment>;
        durationOverrideSec?: number | null;
      }
    >
  >(new Map());
  const audioTimingDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(
    null
  );
  const audioTimingPendingRef = useRef<{
    projectId: string;
    patch: {
      highlightAnticipationMs?: number;
      syncOffsetMs?: number;
      silenceMode?: "fade" | "hold";
      silenceThresholdSec?: number;
      volume?: number;
    };
  } | null>(null);
  const lastActiveWordRef = useRef<string | null>(null);

  const allPreviewTokens = useMemo(
    () => tokenizeInput(inputText, settings.tokenMode),
    [inputText, settings.tokenMode]
  );
  const previewTokens = useMemo(
    () => allPreviewTokens.slice(0, 24),
    [allPreviewTokens]
  );
  const truncatedTokenCount = Math.max(0, allPreviewTokens.length - 24);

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
          const targetProjectId = project.id;
          setProject((p) =>
            p
              ? {
                  ...p,
                  settings: next,
                  render:
                    p.render.status === "done"
                      ? { status: "idle", progress: 0 }
                      : p.render,
                }
              : p
          );
          if (settingsDebounceRef.current) {
            clearTimeout(settingsDebounceRef.current);
          }
          settingsDebounceRef.current = setTimeout(() => {
            void fetch(`/api/projects/${targetProjectId}`, {
              method: "PATCH",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ settings: next }),
            })
              .then(async (res) => {
                if (!res.ok) {
                  const data = (await res.json().catch(() => ({}))) as {
                    error?: string;
                  };
                  setErrorBanner(
                    data.error || "Échec de sauvegarde des réglages."
                  );
                }
              })
              .catch(() => {
                setErrorBanner("Impossible de sauvegarder les réglages.");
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
      const targetProjectId = project.id;
      setProject((prev) =>
        prev && prev.audio
          ? {
              ...prev,
              audio: {
                ...prev.audio,
                ...patch,
              },
              render:
                prev.render.status === "done"
                  ? { status: "idle", progress: 0 }
                  : prev.render,
            }
          : prev
      );

      // Accumulate rapid slider edits so no timing change is ever dropped
      const prevPending =
        audioTimingPendingRef.current?.projectId === targetProjectId
          ? audioTimingPendingRef.current.patch
          : {};
      audioTimingPendingRef.current = {
        projectId: targetProjectId,
        patch: { ...prevPending, ...patch },
      };

      if (audioTimingDebounceRef.current) {
        clearTimeout(audioTimingDebounceRef.current);
      }
      audioTimingDebounceRef.current = setTimeout(() => {
        const queued = audioTimingPendingRef.current;
        audioTimingPendingRef.current = null;
        if (!queued) return;

        void fetch(`/api/projects/${queued.projectId}/audio/sync`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            ...queued.patch,
            captureNow: false,
          }),
        })
          .then(async (res) => {
            if (!res.ok) {
              const data = (await res.json().catch(() => ({}))) as {
                error?: string;
              };
              setErrorBanner(
                data.error || "Échec de sauvegarde du calage audio."
              );
            }
          })
          .catch(() => {
            setErrorBanner("Impossible de sauvegarder le calage audio.");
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
    const targetProjectId = project.id;
    setProject((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        render:
          prev.render.status === "done"
            ? { status: "idle", progress: 0 }
            : prev.render,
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

    // Per-word accumulating debounce map: rapid edits across sliders or across words are never lost
    const existing = framingPendingRef.current.get(wordId);
    if (existing) {
      clearTimeout(existing.timer);
    }

    const mergedFraming: Partial<FramingAdjustment> = {
      ...(existing?.projectId === targetProjectId ? existing.framing : {}),
      ...framingPatch,
    };
    const mergedDuration =
      durationOverrideSec !== undefined
        ? durationOverrideSec
        : existing?.projectId === targetProjectId
          ? existing.durationOverrideSec
          : undefined;

    const timer = setTimeout(() => {
      const queued = framingPendingRef.current.get(wordId);
      framingPendingRef.current.delete(wordId);
      if (!queued) return;

      void fetch(`/api/projects/${queued.projectId}/words/${wordId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          framing: queued.framing,
          ...(queued.durationOverrideSec !== undefined
            ? { durationOverrideSec: queued.durationOverrideSec }
            : {}),
        }),
      })
        .then(async (res) => {
          if (!res.ok) {
            const data = (await res.json().catch(() => ({}))) as {
              error?: string;
            };
            setErrorBanner(data.error || "Échec de sauvegarde du cadrage.");
          }
        })
        .catch(() => {
          setErrorBanner("Impossible de sauvegarder le cadrage.");
        });
    }, 220);

    framingPendingRef.current.set(wordId, {
      timer,
      projectId: targetProjectId,
      framing: mergedFraming,
      durationOverrideSec: mergedDuration,
    });
  };

  const handleDeleteCurrentProject = async () => {
    if (!project) return;
    if (
      !window.confirm(
        "Supprimer ce projet et tous ses fichiers locaux (captures, audio, MP4) ?"
      )
    ) {
      return;
    }
    setErrorBanner(null);
    try {
      const res = await fetch(`/api/projects/${project.id}`, {
        method: "DELETE",
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(data.error || "Impossible de supprimer ce projet.");
      }
      const remaining = recentProjects.filter((p) => p.id !== project.id);
      setRecentProjects(remaining);
      const next = remaining[0] ?? null;
      setProject(next);
      setSelectedWordId(next?.words[0]?.id ?? null);
      if (next) {
        setStudioMode(next.mode ?? "text");
        setInputText(next.inputText);
        setSettings(next.settings);
      }
    } catch (err) {
      setErrorBanner(
        err instanceof Error ? err.message : "Erreur lors de la suppression."
      );
    }
  };

  const handleStartRender = async () => {
    if (!project || isRendering) return;
    setErrorBanner(null);
    try {
      const res = await fetch(`/api/projects/${project.id}/render`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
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

  const handleSelectProject = useCallback((found: ProjectData) => {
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
  }, []);

  return (
    <div className="flex min-h-screen flex-col bg-[#09090b] text-zinc-100">
      <StudioHeader
        project={project}
        recentProjects={recentProjects}
        settings={settings}
        dims={dims}
        projectFps={projectFps}
        totalSec={totalSec}
        readyCount={readyWords.length}
        isRendering={Boolean(isRendering)}
        isScraping={Boolean(isScraping)}
        onSelectProject={handleSelectProject}
        onDeleteProject={handleDeleteCurrentProject}
        onToggleFps={() =>
          updateSettings({ fps: projectFps === 60 ? 30 : 60 })
        }
        onStartRender={handleStartRender}
      />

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
        <StudioSidebar
          studioMode={studioMode}
          onChangeMode={setStudioMode}
          project={project}
          settings={settings}
          projectFps={projectFps}
          wordSec={wordSec}
          inputText={inputText}
          onChangeInputText={setInputText}
          examplePrompts={EXAMPLE_PROMPTS}
          previewTokenCount={previewTokens.length}
          truncatedTokenCount={truncatedTokenCount}
          readyCount={readyWords.length}
          isCreating={isCreating}
          isScraping={Boolean(isScraping)}
          currentPreset={currentPreset}
          showAdvancedSidebar={showAdvancedSidebar}
          showCrosshair={showCrosshair}
          onToggleAdvanced={() => setShowAdvancedSidebar((v) => !v)}
          onToggleCrosshair={() => setShowCrosshair((v) => !v)}
          onGenerate={handleGenerate}
          onUpdateSettings={updateSettings}
          onApplyPreset={applyVisualPreset}
          onAudioUploaded={handleAudioUploaded}
          onAudioProjectUpdated={handleAudioProjectUpdated}
        />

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

            <PlaybackCueBar
              readyWords={readyWords}
              activePlaybackWordId={activePlaybackWordId}
              selectedWordId={selectedWord?.id ?? null}
              effectiveMode={effectiveMode}
              highlighterColor={settings.highlighterColor}
              hasAudioWords={hasAudioWords}
              showSyncDrawer={showSyncDrawer}
              onSelectWord={handleSelectWord}
              onToggleSyncDrawer={() => setShowSyncDrawer((v) => !v)}
            />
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

          {project?.activityLog && project.activityLog.length > 0 && (
            <ActivityLogPanel
              entries={project.activityLog}
              expanded={showActivityLog}
              onToggle={() => setShowActivityLog((v) => !v)}
            />
          )}
        </main>
      </div>
    </div>
  );
}
