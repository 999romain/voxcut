"use client";

import React from "react";
import {
  ChevronDown,
  ChevronUp,
  Crosshair,
  Eye,
  Layers,
  Loader2,
  Monitor,
  Music,
  Play,
  SlidersHorizontal,
  Smartphone,
  Type,
  Volume2,
  VolumeX,
} from "lucide-react";
import {
  HIGHLIGHTER_PRESETS,
  type AnimationStyle,
  type IntroTitleConfig,
  type PaperLook,
  type ProjectData,
  type ProjectMode,
  type ProjectSettings,
  type TokenMode,
  type TransitionStyle,
  type VideoFps,
} from "@/types/project";
import { AudioTrimmerPanel } from "../AudioTrimmerPanel";

export type VisualPreset = "docu" | "dynamic" | "minimal";

const EXAMPLE_LABELS = ["IA et futur", "Climat", "Énergie"];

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
  showTiktokSafeZone: boolean;
  onToggleAdvanced: () => void;
  onToggleCrosshair: () => void;
  onToggleTiktokSafeZone: () => void;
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
  showTiktokSafeZone,
  onToggleAdvanced,
  onToggleCrosshair,
  onToggleTiktokSafeZone,
  onGenerate,
  onUpdateSettings,
  onApplyPreset,
  onAudioUploaded,
  onAudioProjectUpdated,
}: StudioSidebarProps) {
  const introTitle: IntroTitleConfig = settings.introTitle ?? {
    enabled: false,
    artist: "",
    trackTitle: "",
    showTopCredit: false,
  };

  const updateIntroTitle = (patch: Partial<IntroTitleConfig>) => {
    onUpdateSettings({
      introTitle: {
        ...introTitle,
        ...patch,
      },
    });
  };
  return (
    <aside className="flex flex-col gap-6 border-b border-[#efe9de]/[0.08] bg-[#12110f] p-4 lg:border-b-0 lg:border-r lg:p-5">
      {/* Section 1: Source */}
      <div className="space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-[13px] font-medium text-[#efe9de]">
            1. Choisir une source
          </h2>
          <span className="font-mono text-xs text-[#8a847a]">
            {studioMode === "text" ? "Phrase" : "Audio"}
          </span>
        </div>

        {/* Source Mode Switcher */}
        <div className="grid grid-cols-2 gap-1 rounded-xl border border-[#efe9de]/[0.08] bg-[#1c1a18] p-1">
          <button
            type="button"
            onClick={() => onChangeMode("text")}
            className={`flex h-9 items-center justify-center gap-2 rounded-lg text-[13px] font-medium transition-colors duration-150 ${
              studioMode === "text"
                ? "bg-[#262421] text-[#efe9de] shadow-[inset_0_1px_0_rgba(239,233,222,0.08)]"
                : "text-[#8a847a] hover:text-[#aaa398]"
            }`}
          >
            <Type className="h-4 w-4" strokeWidth={1.5} />
            Texte
          </button>
          <button
            type="button"
            onClick={() => onChangeMode("audio")}
            className={`flex h-9 items-center justify-center gap-2 rounded-lg text-[13px] font-medium transition-colors duration-150 ${
              studioMode === "audio"
                ? "bg-[#262421] text-[#efe9de] shadow-[inset_0_1px_0_rgba(239,233,222,0.08)]"
                : "text-[#8a847a] hover:text-[#aaa398]"
            }`}
          >
            <Music className="h-4 w-4" strokeWidth={1.5} />
            Musique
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
          <div className="space-y-3">
            <div>
              <div className="mb-2 flex items-center justify-between">
                <label
                  htmlFor="voxcut-text-input"
                  className="text-xs text-[#aaa398]"
                >
                  Phrase ou liste de mots
                </label>
                <span className="font-mono text-xs tabular-nums text-[#8a847a]">
                  {previewTokenCount} plans
                  {truncatedTokenCount > 0 ? " (max 24)" : ""}
                </span>
              </div>
              <textarea
                id="voxcut-text-input"
                rows={3}
                value={inputText}
                onChange={(e) => onChangeInputText(e.target.value)}
                placeholder="Saisissez une phrase à illustrer par des articles de presse"
                className="w-full resize-none rounded-xl border border-[#efe9de]/[0.08] bg-[#1c1a18] p-3 text-sm leading-relaxed text-[#efe9de] placeholder-[#8a847a] outline-none transition-colors duration-150 focus:border-[#efe9de]/[0.24]"
              />
              {truncatedTokenCount > 0 && (
                <p className="mt-2 text-xs text-[#e5a84d]">
                  Limite de 24 plans en mode texte : {truncatedTokenCount} mot
                  {truncatedTokenCount > 1 ? "s" : ""} ne seront pas retenus.
                </p>
              )}

              <div className="mt-2 flex flex-wrap items-center gap-2">
                <span className="text-xs text-[#8a847a]">Exemples :</span>
                {examplePrompts.map((preset, i) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => onChangeInputText(preset)}
                    className="rounded-md border border-[#efe9de]/[0.08] bg-[#1c1a18] px-2 py-1 text-xs text-[#aaa398] transition-colors duration-150 hover:border-[#efe9de]/[0.16] hover:text-[#efe9de]"
                  >
                    {EXAMPLE_LABELS[i] ?? `Exemple ${i + 1}`}
                  </button>
                ))}
              </div>
            </div>

            <button
              type="button"
              disabled={isCreating || previewTokenCount === 0}
              onClick={onGenerate}
              className="flex h-10 w-full items-center justify-center gap-2 rounded-lg px-4 text-sm font-medium text-[#12110f] transition-opacity duration-150 hover:opacity-90 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-40"
              style={{ backgroundColor: settings.highlighterColor }}
            >
              {isCreating || isScraping ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.5} />
                  <span className="font-mono tabular-nums">
                    {isScraping && project
                      ? `Capture des plans (${readyCount}/${project.words.length})…`
                      : "Préparation…"}
                  </span>
                </>
              ) : (
                <>
                  <Play className="h-4 w-4" strokeWidth={1.5} />
                  Générer le montage
                </>
              )}
            </button>
          </div>
        )}
      </div>

      <hr className="border-[#efe9de]/[0.08]" />

      {/* Section 2: Appearance */}
      <div className="space-y-4">
        <h2 className="text-[13px] font-medium text-[#efe9de]">
          Apparence du montage
        </h2>

        {/* Format */}
        <div>
          <span className="mb-2 block text-xs text-[#aaa398]">
            Format vidéo
          </span>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => onUpdateSettings({ format: "16:9" })}
              className={`flex h-9 items-center justify-center gap-2 rounded-lg border text-[13px] font-medium transition-colors duration-150 ${
                settings.format === "16:9"
                  ? "border-[#efe9de]/[0.24] bg-[#262421] text-[#efe9de]"
                  : "border-[#efe9de]/[0.08] bg-[#1c1a18] text-[#aaa398] hover:border-[#efe9de]/[0.16] hover:text-[#efe9de]"
              }`}
            >
              <Monitor className="h-4 w-4" strokeWidth={1.5} />
              16:9 Paysage
            </button>
            <button
              type="button"
              onClick={() => onUpdateSettings({ format: "9:16" })}
              className={`flex h-9 items-center justify-center gap-2 rounded-lg border text-[13px] font-medium transition-colors duration-150 ${
                settings.format === "9:16"
                  ? "border-[#efe9de]/[0.24] bg-[#262421] text-[#efe9de]"
                  : "border-[#efe9de]/[0.08] bg-[#1c1a18] text-[#aaa398] hover:border-[#efe9de]/[0.16] hover:text-[#efe9de]"
              }`}
            >
              <Smartphone className="h-4 w-4" strokeWidth={1.5} />
              9:16 Vertical
            </button>
          </div>

          {settings.format === "9:16" && (
            <div className="mt-2 grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={onToggleTiktokSafeZone}
                className={`flex h-8 items-center justify-center gap-1.5 rounded-lg border px-2 text-xs transition-colors duration-150 ${
                  showTiktokSafeZone
                    ? "border-[#e5484d]/50 bg-[#e5484d]/15 text-[#efe9de]"
                    : "border-[#efe9de]/[0.08] bg-[#1c1a18] text-[#8a847a] hover:text-[#aaa398]"
                }`}
              >
                <Eye className="h-3.5 w-3.5 shrink-0" strokeWidth={1.5} />
                Zone TikTok
              </button>
              <button
                type="button"
                onClick={() =>
                  onUpdateSettings({
                    tiktokFraming: settings.tiktokFraming === false,
                  })
                }
                title="Place le mot surligné légèrement plus haut pour dégager la légende TikTok"
                className={`flex h-8 items-center justify-center gap-1.5 rounded-lg border px-2 text-xs transition-colors duration-150 ${
                  settings.tiktokFraming !== false
                    ? "border-[#efe9de]/[0.2] bg-[#262421] text-[#efe9de]"
                    : "border-[#efe9de]/[0.08] bg-[#1c1a18] text-[#8a847a] hover:text-[#aaa398]"
                }`}
              >
                Cadrage haut TikTok
              </button>
            </div>
          )}
        </div>

        {/* Paper Look */}
        <div>
          <span className="mb-2 block text-xs text-[#aaa398]">
            Rendu papier
          </span>
          <div className="grid grid-cols-2 gap-2">
            {(
              [
                { id: "original", label: "Original" },
                { id: "bw-editorial", label: "N&B + Stabilo" },
                { id: "archive", label: "Archive journal" },
                { id: "night", label: "Nuit / Négatif" },
              ] as { id: PaperLook; label: string }[]
            ).map((look) => (
              <button
                key={look.id}
                type="button"
                onClick={() => onUpdateSettings({ paperLook: look.id })}
                className={`h-8 rounded-lg border text-xs font-medium transition-colors duration-150 ${
                  (settings.paperLook ?? "original") === look.id
                    ? "border-[#efe9de]/[0.24] bg-[#262421] text-[#efe9de]"
                    : "border-[#efe9de]/[0.08] bg-[#1c1a18] text-[#aaa398] hover:border-[#efe9de]/[0.16] hover:text-[#efe9de]"
                }`}
              >
                {look.label}
              </button>
            ))}
          </div>
        </div>

        {/* Cut Transitions */}
        <div>
          <span className="mb-2 block text-xs text-[#aaa398]">
            Transition entre plans
          </span>
          <div className="grid grid-cols-5 gap-1 rounded-lg border border-[#efe9de]/[0.08] bg-[#1c1a18] p-1">
            {(
              [
                { id: "cut", label: "Coupe" },
                { id: "flash", label: "Flash" },
                { id: "punch", label: "Punch" },
                { id: "shake", label: "Secousse" },
                { id: "whip", label: "Glissé" },
              ] as { id: TransitionStyle; label: string }[]
            ).map((tr) => (
              <button
                key={tr.id}
                type="button"
                onClick={() => onUpdateSettings({ transitionStyle: tr.id })}
                className={`h-7 rounded-md text-[11px] font-medium transition-colors duration-150 ${
                  (settings.transitionStyle ?? "flash") === tr.id
                    ? "bg-[#262421] text-[#efe9de]"
                    : "text-[#8a847a] hover:text-[#aaa398]"
                }`}
              >
                {tr.label}
              </button>
            ))}
          </div>
        </div>

        {/* Highlighter Color */}
        <div>
          <span className="mb-2 block text-xs text-[#aaa398]">Surligneur</span>
          <div className="flex items-center gap-2">
            {HIGHLIGHTER_PRESETS.map((preset) => {
              const isSelected =
                settings.highlighterColor.toLowerCase() ===
                preset.hex.toLowerCase();
              return (
                <button
                  key={preset.hex}
                  type="button"
                  title={preset.name}
                  aria-label={preset.name}
                  onClick={() =>
                    onUpdateSettings({ highlighterColor: preset.hex })
                  }
                  className={`h-7 w-7 rounded-md border transition-colors duration-150 ${
                    isSelected
                      ? "border-[#efe9de] ring-1 ring-[#efe9de]/50"
                      : "border-[#efe9de]/15 opacity-80 hover:opacity-100"
                  }`}
                  style={{ backgroundColor: preset.hex }}
                />
              );
            })}
            <label
              title="Choisir une autre couleur"
              className="ml-auto flex h-7 cursor-pointer items-center gap-2 rounded-md border border-[#efe9de]/[0.08] bg-[#1c1a18] px-2 text-xs text-[#aaa398] transition-colors duration-150 hover:border-[#efe9de]/[0.16] hover:text-[#efe9de]"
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

        {/* Visual Presets */}
        <div>
          <span className="mb-2 block text-xs text-[#aaa398]">Ambiance</span>
          <div className="grid grid-cols-3 gap-2">
            {(
              [
                { id: "docu", label: "Documentaire" },
                { id: "dynamic", label: "Dynamique" },
                { id: "minimal", label: "Sobre" },
              ] as { id: VisualPreset; label: string }[]
            ).map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => onApplyPreset(p.id)}
                className={`h-8 rounded-lg border text-xs font-medium transition-colors duration-150 ${
                  currentPreset === p.id
                    ? "border-[#efe9de]/[0.24] bg-[#262421] text-[#efe9de]"
                    : "border-[#efe9de]/[0.08] bg-[#1c1a18] text-[#aaa398] hover:border-[#efe9de]/[0.16] hover:text-[#efe9de]"
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>
        </div>

        {/* Collapsible Advanced Settings */}
        <div className="rounded-xl border border-[#efe9de]/[0.08] bg-[#1c1a18]">
          <button
            type="button"
            onClick={onToggleAdvanced}
            className="flex h-10 w-full items-center justify-between px-3 text-[13px] font-medium text-[#aaa398] transition-colors duration-150 hover:text-[#efe9de]"
          >
            <span className="inline-flex items-center gap-2">
              <SlidersHorizontal
                className="h-4 w-4 text-[#8a847a]"
                strokeWidth={1.5}
              />
              Paramètres avancés
            </span>
            {showAdvancedSidebar ? (
              <ChevronUp className="h-4 w-4 text-[#8a847a]" strokeWidth={1.5} />
            ) : (
              <ChevronDown
                className="h-4 w-4 text-[#8a847a]"
                strokeWidth={1.5}
              />
            )}
          </button>

          {showAdvancedSidebar && (
            <div className="space-y-4 border-t border-[#efe9de]/[0.08] p-3">
              {studioMode === "text" && (
                <>
                  <div>
                    <span className="mb-2 block text-xs text-[#aaa398]">
                      Découpage du texte
                    </span>
                    <div className="grid grid-cols-3 gap-1 rounded-lg border border-[#efe9de]/[0.08] bg-[#12110f] p-1">
                      {(
                        [
                          { id: "smart", label: "Auto" },
                          { id: "words", label: "Mot à mot" },
                          { id: "lines", label: "Virgules" },
                        ] as { id: TokenMode; label: string }[]
                      ).map((mode) => (
                        <button
                          key={mode.id}
                          type="button"
                          onClick={() =>
                            onUpdateSettings({ tokenMode: mode.id })
                          }
                          className={`h-7 rounded-md text-xs font-medium transition-colors duration-150 ${
                            settings.tokenMode === mode.id
                              ? "bg-[#262421] text-[#efe9de]"
                              : "text-[#8a847a] hover:text-[#aaa398]"
                          }`}
                        >
                          {mode.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <div className="mb-2 flex items-center justify-between text-xs">
                      <span className="text-[#aaa398]">Vitesse de coupe</span>
                      <span className="font-mono tabular-nums text-[#efe9de]">
                        {settings.bpm} BPM ({wordSec} s)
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
                <span className="mb-2 block text-xs text-[#aaa398]">
                  Cadence d&apos;export
                </span>
                <div className="grid grid-cols-2 gap-1 rounded-lg border border-[#efe9de]/[0.08] bg-[#12110f] p-1">
                  {(
                    [
                      { id: 30, label: "30 fps (rapide)" },
                      { id: 60, label: "60 fps (fluide)" },
                    ] as { id: VideoFps; label: string }[]
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => onUpdateSettings({ fps: opt.id })}
                      className={`h-7 rounded-md font-mono text-xs tabular-nums transition-colors duration-150 ${
                        projectFps === opt.id
                          ? "bg-[#262421] text-[#efe9de]"
                          : "text-[#8a847a] hover:text-[#aaa398]"
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <span className="mb-2 block text-xs text-[#aaa398]">
                  Animation caméra
                </span>
                <div className="grid grid-cols-2 gap-1 rounded-lg border border-[#efe9de]/[0.08] bg-[#12110f] p-1">
                  {(
                    [
                      { id: "varied", label: "Variée" },
                      { id: "smooth", label: "Cinéma doux" },
                      { id: "stop-motion", label: "Stop-motion" },
                      { id: "classic", label: "Fixe zoom" },
                    ] as { id: AnimationStyle; label: string }[]
                  ).map((anim) => (
                    <button
                      key={anim.id}
                      type="button"
                      onClick={() =>
                        onUpdateSettings({ animationStyle: anim.id })
                      }
                      className={`h-7 rounded-md text-xs font-medium transition-colors duration-150 ${
                        (settings.animationStyle ?? "varied") === anim.id
                          ? "bg-[#262421] text-[#efe9de]"
                          : "text-[#8a847a] hover:text-[#aaa398]"
                      }`}
                    >
                      {anim.label}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <div className="mb-2 flex items-center justify-between text-xs">
                  <span className="text-[#aaa398]">Amplitude du mouvement</span>
                  <span className="font-mono tabular-nums text-[#efe9de]">
                    {Math.round(settings.cameraIntensity * 100)} %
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

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() =>
                    onUpdateSettings({ paperGrain: !settings.paperGrain })
                  }
                  className={`flex h-8 items-center gap-2 rounded-lg border px-2 text-xs transition-colors duration-150 ${
                    settings.paperGrain
                      ? "border-[#efe9de]/[0.2] bg-[#262421] text-[#efe9de]"
                      : "border-[#efe9de]/[0.08] bg-[#12110f] text-[#8a847a] hover:text-[#aaa398]"
                  }`}
                >
                  <Layers className="h-3.5 w-3.5 shrink-0" strokeWidth={1.5} />
                  Grain papier
                </button>

                <button
                  type="button"
                  onClick={() =>
                    onUpdateSettings({ soundDesign: !settings.soundDesign })
                  }
                  className={`flex h-8 items-center gap-2 rounded-lg border px-2 text-xs transition-colors duration-150 ${
                    settings.soundDesign
                      ? "border-[#efe9de]/[0.2] bg-[#262421] text-[#efe9de]"
                      : "border-[#efe9de]/[0.08] bg-[#12110f] text-[#8a847a] hover:text-[#aaa398]"
                  }`}
                >
                  {settings.soundDesign ? (
                    <Volume2
                      className="h-3.5 w-3.5 shrink-0"
                      strokeWidth={1.5}
                    />
                  ) : (
                    <VolumeX
                      className="h-3.5 w-3.5 shrink-0"
                      strokeWidth={1.5}
                    />
                  )}
                  Sons marqueur
                </button>

                <button
                  type="button"
                  onClick={() =>
                    onUpdateSettings({
                      showSourceBadge: !settings.showSourceBadge,
                    })
                  }
                  className={`flex h-8 items-center gap-2 rounded-lg border px-2 text-xs transition-colors duration-150 ${
                    settings.showSourceBadge
                      ? "border-[#efe9de]/[0.2] bg-[#262421] text-[#efe9de]"
                      : "border-[#efe9de]/[0.08] bg-[#12110f] text-[#8a847a] hover:text-[#aaa398]"
                  }`}
                >
                  <Layers className="h-3.5 w-3.5 shrink-0" strokeWidth={1.5} />
                  Afficher source
                </button>

                <button
                  type="button"
                  onClick={onToggleCrosshair}
                  className={`flex h-8 items-center gap-2 rounded-lg border px-2 text-xs transition-colors duration-150 ${
                    showCrosshair
                      ? "border-[#efe9de]/[0.2] bg-[#262421] text-[#efe9de]"
                      : "border-[#efe9de]/[0.08] bg-[#12110f] text-[#8a847a] hover:text-[#aaa398]"
                  }`}
                >
                  <Crosshair
                    className="h-3.5 w-3.5 shrink-0"
                    strokeWidth={1.5}
                  />
                  Repère centre
                </button>
              </div>

              {/* Intro Title Card & Top Credit */}
              <div className="space-y-2.5 border-t border-[#efe9de]/[0.08] pt-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-[#efe9de]">
                    Carton titre (intro instru)
                  </span>
                  <label className="flex cursor-pointer items-center gap-1.5 text-xs text-[#aaa398]">
                    <input
                      type="checkbox"
                      checked={introTitle.enabled}
                      onChange={(e) =>
                        updateIntroTitle({ enabled: e.target.checked })
                      }
                      className="h-3.5 w-3.5 rounded accent-[#efe9de]"
                    />
                    Activer
                  </label>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="text"
                    value={introTitle.artist}
                    onChange={(e) =>
                      updateIntroTitle({ artist: e.target.value })
                    }
                    placeholder="Artiste"
                    className="h-8 rounded-lg border border-[#efe9de]/[0.08] bg-[#12110f] px-2.5 text-xs text-[#efe9de] placeholder-[#8a847a] outline-none focus:border-[#efe9de]/[0.24]"
                  />
                  <input
                    type="text"
                    value={introTitle.trackTitle}
                    onChange={(e) =>
                      updateIntroTitle({ trackTitle: e.target.value })
                    }
                    placeholder="Titre du morceau"
                    className="h-8 rounded-lg border border-[#efe9de]/[0.08] bg-[#12110f] px-2.5 text-xs text-[#efe9de] placeholder-[#8a847a] outline-none focus:border-[#efe9de]/[0.24]"
                  />
                </div>

                <label className="flex cursor-pointer items-center gap-2 text-xs text-[#aaa398]">
                  <input
                    type="checkbox"
                    checked={introTitle.showTopCredit}
                    onChange={(e) =>
                      updateIntroTitle({ showTopCredit: e.target.checked })
                    }
                    className="h-3.5 w-3.5 rounded accent-[#efe9de]"
                  />
                  Afficher le crédit discret en haut de la vidéo
                </label>
              </div>
            </div>
          )}
        </div>
      </div>
    </aside>
  );
}
