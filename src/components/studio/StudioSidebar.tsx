"use client";

import React from "react";
import {
  ChevronDown,
  ChevronUp,
  Clock,
  Crosshair,
  Layers,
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
} from "lucide-react";
import {
  HIGHLIGHTER_PRESETS,
  type AnimationStyle,
  type ProjectData,
  type ProjectMode,
  type ProjectSettings,
  type TokenMode,
  type VideoFps,
} from "@/types/project";
import { AudioTrimmerPanel } from "../AudioTrimmerPanel";

export type VisualPreset = "docu" | "dynamic" | "minimal";

interface StudioSidebarProps {
  studioMode: ProjectMode;
  onChangeMode: (mode: ProjectMode) => void;
  project: ProjectData | null;
  settings: ProjectSettings;
  projectFps: VideoFps;
  wordSec: string;
  inputText: string;
  onChangeInputText: (val: string) => void;
  examplePrompts: string[];
  previewTokenCount: number;
  truncatedTokenCount: number;
  readyCount: number;
  isCreating: boolean;
  isScraping: boolean;
  currentPreset: VisualPreset | null;
  showAdvancedSidebar: boolean;
  showCrosshair: boolean;
  onToggleAdvanced: () => void;
  onToggleCrosshair: () => void;
  onGenerate: () => void;
  onUpdateSettings: (patch: Partial<ProjectSettings>) => void;
  onApplyPreset: (preset: VisualPreset) => void;
  onAudioUploaded: (projectId: string, uploadedProject: unknown) => void;
  onAudioProjectUpdated: (updatedProject: unknown) => void;
}

export function StudioSidebar({
  studioMode,
  onChangeMode,
  project,
  settings,
  projectFps,
  wordSec,
  inputText,
  onChangeInputText,
  examplePrompts,
  previewTokenCount,
  truncatedTokenCount,
  readyCount,
  isCreating,
  isScraping,
  currentPreset,
  showAdvancedSidebar,
  showCrosshair,
  onToggleAdvanced,
  onToggleCrosshair,
  onGenerate,
  onUpdateSettings,
  onApplyPreset,
  onAudioUploaded,
  onAudioProjectUpdated,
}: StudioSidebarProps) {
  return (
    <aside className="flex flex-col gap-5 border-b border-white/[0.08] bg-[#0c0c0f] p-5 lg:border-b-0 lg:border-r">
      {/* Source Mode Switcher */}
      <div className="grid grid-cols-2 gap-1 rounded-xl border border-white/[0.08] bg-zinc-950 p-1">
        <button
          type="button"
          onClick={() => onChangeMode("text")}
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
          onClick={() => onChangeMode("audio")}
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
          onAudioUploaded={onAudioUploaded}
          onProjectUpdated={onAudioProjectUpdated}
        />
      ) : (
        <>
          <div>
            <div className="mb-2 flex items-center justify-between">
              <label className="text-xs font-semibold text-zinc-200">
                Votre phrase ou mots-clés
              </label>
              <span className="font-mono text-[11px] text-zinc-500">
                {previewTokenCount} plans
                {truncatedTokenCount > 0 ? " (max 24)" : ""}
              </span>
            </div>
            <textarea
              rows={3}
              value={inputText}
              onChange={(e) => onChangeInputText(e.target.value)}
              placeholder="Ex : L'intelligence artificielle transforme le monde de demain"
              className="w-full resize-none rounded-xl border border-white/10 bg-[#131317] p-3 text-sm leading-relaxed text-zinc-100 placeholder-zinc-600 outline-none transition focus:border-white/25"
            />
            {truncatedTokenCount > 0 && (
              <p className="mt-1.5 text-[11px] text-amber-300/90">
                Limite de 24 plans en mode Texte : {truncatedTokenCount} mot
                {truncatedTokenCount > 1 ? "s" : ""} supplémentaire
                {truncatedTokenCount > 1 ? "s" : ""} seront ignorés.
              </p>
            )}

            <div className="mt-2 flex flex-wrap gap-1.5">
              {examplePrompts.map((preset, i) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => onChangeInputText(preset)}
                  className="rounded-md border border-white/[0.07] bg-white/[0.03] px-2 py-1 text-[10px] text-zinc-400 transition hover:border-white/20 hover:text-zinc-200"
                >
                  Idée {i + 1}
                </button>
              ))}
            </div>
          </div>

          <button
            type="button"
            disabled={isCreating || previewTokenCount === 0}
            onClick={onGenerate}
            className="flex w-full items-center justify-center gap-2 rounded-xl px-4 py-3 text-sm font-semibold text-black shadow-lg transition hover:brightness-105 disabled:cursor-not-allowed disabled:opacity-50"
            style={{ backgroundColor: settings.highlighterColor }}
          >
            {isCreating || isScraping ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                {isScraping && project
                  ? `Création des plans (${readyCount}/${project.words.length})…`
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
            onClick={() => onUpdateSettings({ format: "16:9" })}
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
            onClick={() => onUpdateSettings({ format: "9:16" })}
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
              onClick={() => onUpdateSettings({ highlighterColor: preset.hex })}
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
                onUpdateSettings({ highlighterColor: e.target.value })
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
              onClick={() => onApplyPreset(p.id)}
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
          onClick={onToggleAdvanced}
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
                        onClick={() => onUpdateSettings({ tokenMode: mode.id })}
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
                      onUpdateSettings({ bpm: parseInt(e.target.value, 10) })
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
                    onClick={() => onUpdateSettings({ fps: opt.id })}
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
                      onUpdateSettings({ animationStyle: anim.id })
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
                  onUpdateSettings({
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
                  onUpdateSettings({ paperGrain: !settings.paperGrain })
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
                  onUpdateSettings({ soundDesign: !settings.soundDesign })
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
                  onUpdateSettings({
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
                onClick={onToggleCrosshair}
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
  );
}
