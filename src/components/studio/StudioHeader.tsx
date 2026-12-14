"use client";

import React from "react";
import {
  Check,
  Download,
  ExternalLink,
  Film,
  FolderOpen,
  Loader2,
  Trash2,
} from "lucide-react";
import type {
  ExportQuality,
  ProjectData,
  ProjectSettings,
  VideoFps,
} from "@/types/project";

interface StudioHeaderProps {
  project: ProjectData | null;
  recentProjects: ProjectData[];
  settings: ProjectSettings;
  dims: { width: number; height: number };
  projectFps: VideoFps;
  exportQuality: ExportQuality;
  totalSec: string;
  readyCount: number;
  isRendering: boolean;
  isScraping: boolean;
  onSelectProject: (project: ProjectData) => void;
  onDeleteProject: () => void;
  onToggleFps: () => void;
  onChangeExportQuality: (quality: ExportQuality) => void;
  onStartRender: () => void;
  onRevealRender: () => void;
}

export function StudioHeader({
  project,
  recentProjects,
  settings,
  dims,
  projectFps,
  exportQuality,
  totalSec,
  readyCount,
  isRendering,
  isScraping,
  onSelectProject,
  onDeleteProject,
  onToggleFps,
  onChangeExportQuality,
  onStartRender,
  onRevealRender,
}: StudioHeaderProps) {
  const hasSource = Boolean(
    project &&
      (project.words.length > 0 ||
        project.audio?.sourceUrl ||
        (project.syncedWords?.length ?? 0) > 0)
  );
  const hasReadyVideo = readyCount > 0;
  const hasExport = project?.render.status === "done" && Boolean(project.render.outputUrl);

  const activeStep = hasExport || isRendering ? 3 : hasReadyVideo || isScraping ? 2 : 1;

  const steps = [
    { id: 1, label: "Source", done: hasSource && activeStep > 1 },
    { id: 2, label: "Montage", done: hasReadyVideo && activeStep > 2 },
    { id: 3, label: "Export", done: hasExport },
  ];

  return (
    <header className="sticky top-0 z-30 flex h-14 items-center justify-between gap-4 border-b border-[#efe9de]/[0.08] bg-[#12110f] px-4 lg:px-6">
      {/* Left: Editorial wordmark + project switcher */}
      <div className="flex min-w-0 items-center gap-4">
        <div className="flex items-center gap-2">
          <span className="relative text-base font-semibold leading-none tracking-[-0.01em] text-[#efe9de]">
            VoxCut
            <span
              aria-hidden="true"
              className="mt-1 block h-[2px] w-full rounded-full"
              style={{ backgroundColor: settings.highlighterColor }}
            />
          </span>
        </div>

        {recentProjects.length > 0 && (
          <div className="hidden items-center gap-2 border-l border-[#efe9de]/[0.08] pl-4 sm:flex">
            <FolderOpen
              className="h-4 w-4 shrink-0 text-[#8a847a]"
              strokeWidth={1.5}
            />
            <select
              aria-label="Projets récents"
              value={project?.id ?? ""}
              onChange={(e) => {
                const found = recentProjects.find(
                  (p) => p.id === e.target.value
                );
                if (found) onSelectProject(found);
              }}
              className="h-8 max-w-[220px] rounded-lg border border-[#efe9de]/[0.08] bg-[#1c1a18] px-2 text-xs text-[#efe9de] outline-none transition-colors duration-150 hover:border-[#efe9de]/[0.16]"
            >
              {recentProjects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.mode === "audio" ? "Audio — " : "Texte — "}
                  {p.inputText.slice(0, 34)}
                  {p.inputText.length > 34 ? "…" : ""}
                </option>
              ))}
            </select>
            {project && (
              <button
                type="button"
                onClick={onDeleteProject}
                title="Supprimer ce projet et ses fichiers locaux"
                aria-label="Supprimer ce projet"
                className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#efe9de]/[0.08] bg-[#1c1a18] text-[#8a847a] transition-colors duration-150 hover:border-[#e5484d]/40 hover:text-[#e5484d]"
              >
                <Trash2 className="h-4 w-4" strokeWidth={1.5} />
              </button>
            )}
          </div>
        )}
      </div>

      {/* Center: 3-step workflow progress */}
      <nav
        aria-label="Étapes de création"
        className="hidden items-center gap-6 xl:flex"
      >
        {steps.map((step) => {
          const isCurrent = activeStep === step.id;
          return (
            <div
              key={step.id}
              className="relative flex h-14 items-center gap-2 text-[13px]"
            >
              <span
                className={`flex h-5 w-5 items-center justify-center rounded font-mono text-xs tabular-nums ${
                  step.done
                    ? "bg-[#4cc38a]/15 text-[#4cc38a]"
                    : isCurrent
                      ? "bg-[#262421] text-[#efe9de]"
                      : "text-[#8a847a]"
                }`}
              >
                {step.done ? (
                  <Check className="h-3.5 w-3.5" strokeWidth={1.75} />
                ) : (
                  step.id
                )}
              </span>
              <span
                className={
                  isCurrent
                    ? "font-medium text-[#efe9de]"
                    : step.done
                      ? "text-[#aaa398]"
                      : "text-[#8a847a]"
                }
              >
                {step.label}
              </span>
              {isCurrent && (
                <span
                  aria-hidden="true"
                  className="absolute inset-x-0 bottom-0 h-[2px]"
                  style={{ backgroundColor: settings.highlighterColor }}
                />
              )}
            </div>
          );
        })}
      </nav>

      {/* Right: Quiet specs + Export action */}
      <div className="flex items-center gap-2">
        <div className="hidden items-center gap-2 px-2 font-mono text-xs tabular-nums text-[#8a847a] md:flex">
          <span>{settings.format}</span>
          <span aria-hidden="true">·</span>
          <span>
            {dims.width}×{dims.height}
          </span>
          <span aria-hidden="true">·</span>
          <button
            type="button"
            onClick={onToggleFps}
            title="Changer la cadence d'export (30 fps deux fois plus rapide ou 60 fps fluide)"
            className="rounded px-1.5 py-0.5 text-[#aaa398] transition-colors duration-150 hover:bg-[#262421] hover:text-[#efe9de]"
          >
            {projectFps} fps
          </button>
          <span aria-hidden="true">·</span>
          <span>{totalSec} s</span>
        </div>

        {hasExport && project?.render.outputUrl && (
          <div className="flex items-center gap-1.5">
            <a
              href={`${project.render.outputUrl}?download=1${
                project.render.downloadName
                  ? `&name=${encodeURIComponent(project.render.downloadName)}`
                  : ""
              }`}
              download={project.render.downloadName}
              title={
                project.render.downloadName || "Télécharger la vidéo MP4"
              }
              className="inline-flex h-9 items-center gap-2 rounded-lg border border-[#4cc38a]/35 bg-[#4cc38a]/12 px-3 text-[13px] font-medium text-[#4cc38a] transition-colors duration-150 hover:bg-[#4cc38a]/20"
            >
              <Download className="h-4 w-4" strokeWidth={1.5} />
              <span>Télécharger</span>
              <span className="hidden font-mono text-[11px] opacity-80 sm:inline">
                {project.render.quality === "draft" ? "720p" : "1080p"}
              </span>
            </a>
            <button
              type="button"
              onClick={onRevealRender}
              title="Révéler dans le Finder (prêt pour AirDrop)"
              aria-label="Révéler dans le Finder"
              className="flex h-9 w-9 items-center justify-center rounded-lg border border-[#efe9de]/[0.1] bg-[#1c1a18] text-[#aaa398] transition-colors duration-150 hover:border-[#efe9de]/[0.24] hover:text-[#efe9de]"
            >
              <ExternalLink className="h-4 w-4" strokeWidth={1.5} />
            </button>
          </div>
        )}

        <div className="flex items-center rounded-lg border border-[#efe9de]/[0.1] bg-[#1c1a18] p-0.5">
          <button
            type="button"
            disabled={isRendering}
            onClick={() => onChangeExportQuality("draft")}
            title="Brouillon rapide 720p 30 fps (~3x plus rapide pour vérifier sur téléphone)"
            className={`h-8 rounded-md px-2 font-mono text-[11px] font-medium transition-colors duration-150 ${
              exportQuality === "draft"
                ? "bg-[#262421] text-[#efe9de]"
                : "text-[#8a847a] hover:text-[#aaa398]"
            }`}
          >
            720p
          </button>
          <button
            type="button"
            disabled={isRendering}
            onClick={() => onChangeExportQuality("hd")}
            title="Export final TikTok HD 1080p pleine qualité"
            className={`h-8 rounded-md px-2 font-mono text-[11px] font-medium transition-colors duration-150 ${
              exportQuality === "hd"
                ? "bg-[#262421] text-[#efe9de]"
                : "text-[#8a847a] hover:text-[#aaa398]"
            }`}
          >
            HD
          </button>
        </div>

        <button
          type="button"
          disabled={readyCount === 0 || isRendering || isScraping}
          onClick={onStartRender}
          className="inline-flex h-9 items-center gap-2 rounded-lg bg-[#efe9de] px-3.5 text-[13px] font-medium text-[#12110f] shadow-[inset_0_1px_0_rgba(255,255,255,0.2)] transition-colors duration-150 hover:bg-[#e5ddd0] active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-40"
        >
          {isRendering ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.5} />
              <span className="font-mono tabular-nums">
                {project?.render.status === "bundling"
                  ? "Préparation…"
                  : `Export ${project?.render.progress ?? 0} %`}
              </span>
            </>
          ) : (
            <>
              <Film className="h-4 w-4" strokeWidth={1.5} />
              {exportQuality === "draft" ? "Exporter 720p" : "Exporter HD"}
            </>
          )}
        </button>
      </div>
    </header>
  );
}
