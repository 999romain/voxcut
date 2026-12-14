"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  CheckCircle2,
  Link2,
  Loader2,
  Music,
  Pause,
  Play,
  Scissors,
  Sparkles,
  Upload,
} from "lucide-react";
import type WaveSurfer from "wavesurfer.js";
import type { AudioTrackConfig, ProjectSettings } from "@/types/project";

interface AudioTrimmerPanelProps {
  projectId?: string;
  audio?: AudioTrackConfig;
  settings: ProjectSettings;
  onAudioUploaded: (projectId: string, project: unknown) => void;
  onProjectUpdated: (project: unknown) => void;
}

function formatTimecode(sec: number): string {
  const safe = Math.max(0, sec);
  const mins = Math.floor(safe / 60);
  const rem = safe - mins * 60;
  return `${String(mins).padStart(2, "0")}:${rem.toFixed(1).padStart(4, "0")}`;
}

export function AudioTrimmerPanel({
  projectId,
  audio,
  settings,
  onAudioUploaded,
  onProjectUpdated,
}: AudioTrimmerPanelProps) {
  const waveformContainerRef = useRef<HTMLDivElement>(null);
  const wsRef = useRef<WaveSurfer | null>(null);
  const regionRef = useRef<{
    start: number;
    end: number;
    setOptions: (opts: { start?: number; end?: number; color?: string }) => void;
    play: () => void;
  } | null>(null);

  const [audioUrlInput, setAudioUrlInput] = useState("");
  const [showUrlInput, setShowUrlInput] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [busyStage, setBusyStage] = useState<string | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [trimStart, setTrimStart] = useState(audio?.trimStartSec ?? 0);
  const [trimEnd, setTrimEnd] = useState(audio?.trimEndSec ?? 15);
  const [language, setLanguage] = useState(audio?.language ?? "fr");
  const [localError, setLocalError] = useState<string | null>(null);

  const audioSourceUrl = audio?.sourceUrl;
  const audioTrimStart = audio?.trimStartSec;
  const audioTrimEnd = audio?.trimEndSec;
  const audioLanguage = audio?.language;

  useEffect(() => {
    if (audioTrimStart !== undefined) setTrimStart(audioTrimStart);
    if (audioTrimEnd !== undefined) setTrimEnd(audioTrimEnd);
    if (audioLanguage) setLanguage(audioLanguage);
  }, [audioSourceUrl, audioTrimStart, audioTrimEnd, audioLanguage]);

  useEffect(() => {
    if (!audio?.sourceUrl || !waveformContainerRef.current) return;

    let cancelled = false;
    let instance: WaveSurfer | null = null;

    void (async () => {
      const [{ default: WaveSurferLib }, { default: RegionsLib }] =
        await Promise.all([
          import("wavesurfer.js"),
          import("wavesurfer.js/dist/plugins/regions.esm.js"),
        ]);

      if (cancelled || !waveformContainerRef.current) return;

      const regions = RegionsLib.create();
      instance = WaveSurferLib.create({
        container: waveformContainerRef.current,
        waveColor: "rgba(255, 255, 255, 0.22)",
        progressColor: settings.highlighterColor,
        cursorColor: "#ffffff",
        cursorWidth: 2,
        height: 72,
        barWidth: 2,
        barGap: 2,
        barRadius: 2,
        normalize: true,
        url: audio.sourceUrl,
        plugins: [regions],
      });

      wsRef.current = instance;

      instance.on("ready", (duration) => {
        const start = Math.max(0, Math.min(duration - 0.5, audio.trimStartSec));
        const end = Math.max(
          start + 0.5,
          Math.min(duration, audio.trimEndSec || Math.min(duration, 15))
        );
        setTrimStart(Math.round(start * 10) / 10);
        setTrimEnd(Math.round(end * 10) / 10);

        regions.clearRegions();
        const region = regions.addRegion({
          id: "voxcut-trim",
          start,
          end,
          color: `${settings.highlighterColor}33`,
          drag: true,
          resize: true,
        });
        regionRef.current = region;

        region.on("update-end", () => {
          setTrimStart(Math.round(region.start * 100) / 100);
          setTrimEnd(Math.round(region.end * 100) / 100);
        });
      });

      instance.on("timeupdate", (time) => {
        setCurrentTime(time);
        const reg = regionRef.current;
        if (reg && instance?.isPlaying() && time >= reg.end) {
          instance.setTime(reg.start);
        }
      });

      instance.on("play", () => setIsPlaying(true));
      instance.on("pause", () => setIsPlaying(false));
      instance.on("finish", () => setIsPlaying(false));
    })();

    return () => {
      cancelled = true;
      regionRef.current = null;
      if (instance) instance.destroy();
      wsRef.current = null;
      setIsPlaying(false);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [audio?.sourceUrl]);

  const updateTrimWindow = useCallback(
    (nextStart: number, nextEnd: number) => {
      const maxDur = audio?.originalDurationSec ?? 60;
      const clampedStart = Math.max(0, Math.min(maxDur - 0.5, nextStart));
      const clampedEnd = Math.max(
        clampedStart + 0.5,
        Math.min(maxDur, nextEnd)
      );
      setTrimStart(Math.round(clampedStart * 100) / 100);
      setTrimEnd(Math.round(clampedEnd * 100) / 100);
      regionRef.current?.setOptions({ start: clampedStart, end: clampedEnd });
    },
    [audio?.originalDurationSec]
  );

  const handleTogglePlayRegion = () => {
    const ws = wsRef.current;
    if (!ws) return;
    if (ws.isPlaying()) {
      ws.pause();
      return;
    }
    const reg = regionRef.current;
    if (reg) {
      ws.setTime(reg.start);
      void ws.play();
    } else {
      void ws.play();
    }
  };

  const handleFileUpload = async (file: File) => {
    setLocalError(null);
    setIsUploading(true);
    try {
      const form = new FormData();
      form.append("file", file);
      form.append("settings", JSON.stringify(settings));
      const res = await fetch("/api/audio/upload", {
        method: "POST",
        body: form,
      });
      const data = (await res.json()) as {
        project?: { id: string };
        error?: string;
      };
      if (!res.ok || !data.project) {
        throw new Error(data.error || "Échec de l'import du fichier audio.");
      }
      onAudioUploaded(data.project.id, data.project);
    } catch (err) {
      setLocalError(
        err instanceof Error ? err.message : "Erreur d'import audio."
      );
    } finally {
      setIsUploading(false);
    }
  };

  const handleUrlImport = async () => {
    if (!audioUrlInput.trim()) return;
    setLocalError(null);
    setIsUploading(true);
    try {
      const res = await fetch("/api/audio/upload", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          audioUrl: audioUrlInput.trim(),
          settings,
        }),
      });
      const data = (await res.json()) as {
        project?: { id: string };
        error?: string;
      };
      if (!res.ok || !data.project) {
        throw new Error(data.error || "Échec du téléchargement audio.");
      }
      setAudioUrlInput("");
      setShowUrlInput(false);
      onAudioUploaded(data.project.id, data.project);
    } catch (err) {
      setLocalError(
        err instanceof Error ? err.message : "Impossible d'importer cette URL."
      );
    } finally {
      setIsUploading(false);
    }
  };

  /**
   * 1-Click Auto-Pilot:
   *  1. FFmpeg trim + DTW Whisper/LRCLIB vocal sync
   *  2. Mini IA editorial grouping & press theme
   *  3. Automatic Playwright HD captures with Auto-Split & broadsheet guarantee
   */
  const runPipeline = async (autoPilot: boolean) => {
    if (!projectId || busyStage) return;
    setLocalError(null);
    wsRef.current?.pause();

    try {
      setBusyStage("1/3 · Découpe audio & synchro vocale…");
      const transcribeRes = await fetch(
        `/api/projects/${projectId}/audio/transcribe`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            trimStartSec: trimStart,
            trimEndSec: trimEnd,
            language,
            highlightAnticipationMs: audio?.highlightAnticipationMs ?? 75,
          }),
        }
      );
      const transcribeData = (await transcribeRes.json()) as {
        project?: { syncedWords?: unknown[] };
        error?: string;
      };
      if (!transcribeRes.ok || !transcribeData.project) {
        throw new Error(
          transcribeData.error || "Impossible d'extraire les paroles de cet extrait."
        );
      }
      onProjectUpdated(transcribeData.project);

      if (!autoPilot) return;

      // Step 2: Mini IA smart grouping
      setBusyStage("2/3 · Découpage intelligent Mini IA…");
      const planRes = await fetch(`/api/projects/${projectId}/audio/plan`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
      const planData = (await planRes.json()) as {
        project?: { syncedWords?: unknown[] };
        error?: string;
      };
      if (planRes.ok && planData.project) {
        onProjectUpdated(planData.project);
      }

      // Step 3: Launch Playwright captures on all planned cuts
      setBusyStage("3/3 · Recherche d'articles presse HD…");
      const syncRes = await fetch(`/api/projects/${projectId}/audio/sync`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          captureNow: true,
        }),
      });
      const syncData = (await syncRes.json()) as {
        project?: unknown;
        error?: string;
      };
      if (!syncRes.ok || !syncData.project) {
        throw new Error(
          syncData.error || "Erreur lors du lancement des captures presse."
        );
      }
      onProjectUpdated(syncData.project);
    } catch (err) {
      setLocalError(
        err instanceof Error ? err.message : "Erreur lors de la génération."
      );
    } finally {
      setBusyStage(null);
    }
  };

  const clipLen = Math.max(0, trimEnd - trimStart);

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <span className="text-xs font-semibold text-zinc-200">
          Musique &amp; extrait
        </span>
        <button
          type="button"
          onClick={() => setShowUrlInput((v) => !v)}
          className="inline-flex items-center gap-1 text-[11px] text-zinc-400 hover:text-zinc-200"
        >
          <Link2 className="h-3 w-3" />
          {showUrlInput ? "Fermer" : "Via lien URL"}
        </button>
      </div>

      {/* Dropzone */}
      <label className="flex cursor-pointer flex-col items-center justify-center gap-1 rounded-xl border border-dashed border-white/15 bg-[#131317] px-3 py-3.5 text-center transition hover:border-white/30 hover:bg-[#17171c]">
        <input
          type="file"
          accept=".mp3,.wav,.flac,.m4a,.aac,.ogg,audio/*"
          className="hidden"
          disabled={isUploading}
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) void handleFileUpload(file);
            e.target.value = "";
          }}
        />
        {isUploading ? (
          <div className="flex items-center gap-2">
            <Loader2 className="h-4 w-4 animate-spin text-zinc-300" />
            <span className="text-xs text-zinc-300">Chargement de la piste…</span>
          </div>
        ) : (
          <>
            <Upload className="h-4 w-4 text-zinc-400" />
            <span className="text-xs font-medium text-zinc-100">
              {audio?.sourceUrl
                ? "Choisir un autre morceau"
                : "Glissez ou importez un morceau"}
            </span>
            <span className="text-[10px] text-zinc-500">
              MP3, WAV, M4A, FLAC
            </span>
          </>
        )}
      </label>

      {showUrlInput && (
        <div className="flex gap-1.5">
          <input
            type="url"
            value={audioUrlInput}
            onChange={(e) => setAudioUrlInput(e.target.value)}
            placeholder="https://…/musique.mp3"
            className="flex-1 rounded-lg border border-white/10 bg-[#131317] px-2.5 py-1.5 text-xs text-zinc-100 placeholder-zinc-500 outline-none focus:border-white/25"
          />
          <button
            type="button"
            disabled={isUploading || !audioUrlInput.trim()}
            onClick={handleUrlImport}
            className="rounded-lg border border-white/10 bg-white/[0.06] px-2.5 py-1.5 text-xs font-medium text-zinc-200 hover:bg-white/[0.12] disabled:opacity-40"
          >
            OK
          </button>
        </div>
      )}

      {localError && (
        <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-200">
          {localError}
        </div>
      )}

      {/* Waveform Trimmer */}
      {audio?.sourceUrl && (
        <div className="space-y-3 rounded-xl border border-white/[0.08] bg-[#121216] p-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-2">
              <Music className="h-3.5 w-3.5 shrink-0 text-zinc-400" />
              <span className="truncate text-xs font-medium text-zinc-100">
                {(audio.originalName || audio.sourceFilename).replace(
                  /^SpotiDownloader\.com\s*-\s*/i,
                  ""
                )}
              </span>
            </div>
            <span className="shrink-0 font-mono text-[10px] text-zinc-500">
              {formatTimecode(audio.originalDurationSec)}
            </span>
          </div>

          <div className="rounded-lg border border-white/[0.06] bg-black/50 p-2">
            <div ref={waveformContainerRef} className="w-full" />
            <p className="mt-1.5 text-center text-[10px] text-zinc-500">
              Déplacez la zone colorée pour choisir le passage (10–20s idéal)
            </p>
          </div>

          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={handleTogglePlayRegion}
              className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-white/[0.08] px-2.5 py-1.5 text-xs font-medium text-white transition hover:bg-white/[0.15]"
            >
              {isPlaying ? (
                <>
                  <Pause className="h-3.5 w-3.5" />
                  Pause
                </>
              ) : (
                <>
                  <Play className="h-3.5 w-3.5" />
                  Écouter
                </>
              )}
            </button>

            <span className="font-mono text-[11px] text-zinc-400">
              {formatTimecode(currentTime)} ·{" "}
              <span className="font-semibold text-zinc-100">
                {clipLen.toFixed(1)}s
              </span>
            </span>

            <select
              value={language}
              onChange={(e) => setLanguage(e.target.value)}
              className="rounded-md border border-white/10 bg-zinc-950 px-2 py-1 text-[11px] text-zinc-300 outline-none"
            >
              <option value="fr">Français</option>
              <option value="en">English</option>
              <option value="auto">Auto</option>
            </select>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <label className="block">
              <span className="mb-1 block text-[10px] text-zinc-500">
                Début (sec)
              </span>
              <input
                type="number"
                min={0}
                max={Math.max(0, trimEnd - 0.5)}
                step={0.1}
                value={trimStart}
                onChange={(e) =>
                  updateTrimWindow(parseFloat(e.target.value) || 0, trimEnd)
                }
                className="w-full rounded-md border border-white/10 bg-zinc-950 px-2 py-1 font-mono text-xs text-zinc-100 outline-none focus:border-white/30"
              />
            </label>
            <label className="block">
              <span className="mb-1 block text-[10px] text-zinc-500">
                Fin (sec)
              </span>
              <input
                type="number"
                min={trimStart + 0.5}
                max={audio.originalDurationSec}
                step={0.1}
                value={trimEnd}
                onChange={(e) =>
                  updateTrimWindow(
                    trimStart,
                    parseFloat(e.target.value) || trimStart + 1
                  )
                }
                className="w-full rounded-md border border-white/10 bg-zinc-950 px-2 py-1 font-mono text-xs text-zinc-100 outline-none focus:border-white/30"
              />
            </label>
          </div>

          {/* Primary 1-Click Magic Auto-Pilot CTA */}
          <button
            type="button"
            disabled={Boolean(busyStage)}
            onClick={() => void runPipeline(true)}
            className="flex w-full items-center justify-center gap-2 rounded-xl px-3.5 py-2.5 text-xs font-semibold text-black shadow-lg transition hover:brightness-105 disabled:cursor-not-allowed disabled:opacity-60"
            style={{ backgroundColor: settings.highlighterColor }}
          >
            {busyStage ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                {busyStage}
              </>
            ) : (
              <>
                <Sparkles className="h-4 w-4" />
                Créer la vidéo synchronisée ({clipLen.toFixed(1)}s)
              </>
            )}
          </button>

          {/* Secondary Pro Option: Transcribe only without launching captures */}
          <div className="flex items-center justify-between pt-0.5">
            <button
              type="button"
              disabled={Boolean(busyStage)}
              onClick={() => void runPipeline(false)}
              className="inline-flex items-center gap-1 text-[11px] text-zinc-400 transition hover:text-zinc-200 disabled:opacity-40"
            >
              <Scissors className="h-3 w-3" />
              Transcrire d&apos;abord (mode manuel)
            </button>

            {audio.trimmedDurationSec && (
              <span className="inline-flex items-center gap-1 text-[10px] text-emerald-400">
                <CheckCircle2 className="h-3 w-3" />
                Prêt
              </span>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
