"use client";

import React from "react";
import { Download, Film, FolderOpen, Loader2, Trash2 } from "lucide-react";
import type { ProjectData, ProjectSettings, VideoFps } from "@/types/project";

interface StudioHeaderProps {
  project: ProjectData | null;
  recentProjects: ProjectData[];
  settings: ProjectSettings;
  dims: { width: number; height: number };
  projectFps: VideoFps;
  totalSec: string;
  readyCount: number;
  isRendering: boolean;
  isScraping: boolean;
  onSelectProject: (project: ProjectData) => void;
  onDeleteProject: () => void;
  onToggleFps: () => void;
  onStartRender: () => void;
}

export function StudioHeader({
  project,
  recentProjects,
  settings,
  dims,
  projectFps,
  totalSec,
  readyCount,
  isRendering,
  isScraping,
  onSelectProject,
  onDeleteProject,
  onToggleFps,
  onStartRender,
}: StudioHeaderProps) {
  return (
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
                if (found) onSelectProject(found);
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
            {project && (
              <button
                type="button"
                onClick={onDeleteProject}
                title="Supprimer ce projet et ses fichiers locaux"
                className="rounded-lg border border-white/10 bg-zinc-950 p-1.5 text-zinc-500 transition hover:border-red-500/40 hover:bg-red-500/10 hover:text-red-300"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        )}
      </div>

      <div className="flex items-center gap-2.5">
        <div className="hidden items-center gap-2 rounded-lg border border-white/[0.08] bg-white/[0.02] px-2.5 py-1.5 font-mono text-[11px] text-zinc-400 md:flex">
          <span>{settings.format}</span>
          <span className="text-zinc-600">·</span>
          <span>
            {dims.width}×{dims.height}
          </span>
          <span className="text-zinc-600">·</span>
          <button
            type="button"
            onClick={onToggleFps}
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
          disabled={readyCount === 0 || isRendering || isScraping}
          onClick={onStartRender}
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
  );
}
