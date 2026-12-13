import React from "react";
import {
  AbsoluteFill,
  Audio,
  Easing,
  Img,
  interpolate,
  spring,
  useCurrentFrame,
  useVideoConfig,
} from "remotion";
import type { ProjectSettings, WordCapture } from "@/types/project";

export interface WordHighlightSequenceProps {
  capture: WordCapture;
  clipIndex: number;
  durationInFrames: number;
  settings: ProjectSettings;
  assetBaseUrl?: string;
  showCrosshair?: boolean;
  /** Frame offset inside this sequence when the Stabilo highlight begins */
  highlightDelayFrames?: number;
  /** Optional smooth fade-out at the end of the shot when followed by an instrumental silence */
  fadeOutFrames?: number;
}

function resolveAssetUrl(url: string, assetBaseUrl?: string): string {
  if (!url) return "";
  if (/^https?:\/\//i.test(url) || url.startsWith("data:")) {
    return url;
  }
  if (assetBaseUrl) {
    return `${assetBaseUrl.replace(/\/$/, "")}${url.startsWith("/") ? "" : "/"}${url}`;
  }
  return url;
}

/**
 * Renders a single press-article match-cut shot at full native HiDPI sharpness:
 * - Bakes `baseScale` directly into CSS layout dimensions so Chromium rasterizes
 *   the high-DPI screenshot and SVG highlighter at native final pixel density
 *   (avoiding GPU bilinear upscaling blur from large CSS `transform: scale(...)`)
 * - Locks the word's exact DOM center to the video focal point across every cut
 * - Animates a chisel-tip Stabilo SVG stroke + Ken Burns & subtle 3D parallax
 */
export const WordHighlightSequence: React.FC<WordHighlightSequenceProps> = ({
  capture,
  clipIndex,
  durationInFrames,
  settings,
  assetBaseUrl,
  showCrosshair = false,
  highlightDelayFrames = 2,
  fadeOutFrames = 0,
}) => {
  const frame = useCurrentFrame();
  const { fps, width: canvasW, height: canvasH } = useVideoConfig();

  const bbox = capture.bbox;
  const imgSrc = capture.imageUrl
    ? resolveAssetUrl(capture.imageUrl, assetBaseUrl)
    : "";

  if (!bbox || !imgSrc) {
    return (
      <AbsoluteFill
        style={{
          backgroundColor: "#0c0c0f",
          alignItems: "center",
          justifyContent: "center",
          color: "#a1a1aa",
          fontFamily: "system-ui, sans-serif",
          fontSize: 32,
        }}
      >
        {capture.word}
      </AbsoluteFill>
    );
  }

  const imgW = bbox.imageWidth || 1920;
  const imgH = bbox.imageHeight || 1080;

  // Exact word center in logical screenshot pixels
  const wordCenterX = bbox.x + bbox.width / 2;
  const wordCenterY = bbox.y + bbox.height / 2;

  // Match-cut focal point on output canvas (50%, 50% + user fine-tuning)
  const framing = capture.framing;
  const focalX = canvasW * (0.5 + (framing.offsetX || 0) / 100);
  const focalY = canvasH * (0.5 + (framing.offsetY || 0) / 100);

  // Adaptive editorial zoom so every word has balanced visual presence across cuts
  const minCanvasDim = Math.min(canvasW, canvasH);
  const scaleByHeight = (minCanvasDim * 0.068) / Math.max(14, bbox.height);
  const scaleByWidth = (canvasW * 0.56) / Math.max(36, bbox.width);
  const autoBaseScale = Math.max(
    1.35,
    Math.min(3.15, Math.min(scaleByHeight, scaleByWidth))
  );
  const baseScale = autoBaseScale * (framing.zoom || 1);

  // Bake `baseScale` directly into CSS layout dimensions so Chromium samples the
  // full 2x/3x retina pixels natively instead of upscaling a 1x compositor bitmap!
  const layoutW = imgW * baseScale;
  const layoutH = imgH * baseScale;
  const layoutCenterX = wordCenterX * baseScale;
  const layoutCenterY = wordCenterY * baseScale;

  // Camera dynamics scaled by settings.cameraIntensity (0..1)
  const intensity = Math.max(0, Math.min(1, settings.cameraIntensity));
  const direction = clipIndex % 2 === 0 ? 1 : -1;

  const entrySpring = spring({
    fps,
    frame,
    config: {
      damping: 20,
      stiffness: 150,
      mass: 0.65,
    },
  });

  // Only the subtle Ken Burns delta (~0.95 -> ~1.07) lives inside CSS transform
  const kenBurns = interpolate(
    frame,
    [0, Math.max(1, durationInFrames)],
    [1 - 0.035 * intensity, 1 + 0.095 * intensity],
    {
      extrapolateLeft: "clamp",
      extrapolateRight: "clamp",
      easing: Easing.out(Easing.quad),
    }
  );

  const impactScale = interpolate(
    entrySpring,
    [0, 1],
    [1 - 0.05 * intensity, 1]
  );
  const deltaScale = kenBurns * impactScale;

  // Subtle 3D tilt / perspective parallax anchored directly on the highlighted word
  const rotateZ = interpolate(
    frame,
    [0, Math.max(1, durationInFrames)],
    [direction * -0.55 * intensity, direction * 0.85 * intensity],
    { extrapolateLeft: "clamp", extrapolateRight: "clamp" }
  );

  const rotateY = interpolate(
    frame,
    [0, Math.max(1, durationInFrames)],
    [direction * 2.4 * intensity, direction * -2.2 * intensity],
    { extrapolateLeft: "clamp", extrapolateRight: "clamp" }
  );

  const rotateX = interpolate(
    frame,
    [0, Math.max(1, durationInFrames)],
    [1.6 * intensity, -1.2 * intensity],
    { extrapolateLeft: "clamp", extrapolateRight: "clamp" }
  );

  // Smooth Stabilo highlighter sweep using natural cubic-bezier acceleration
  const highlightStartFrame = Math.max(0, highlightDelayFrames);
  const availableFrames = Math.max(8, durationInFrames - highlightStartFrame);
  const highlightDuration = Math.min(
    Math.max(8, Math.round(availableFrames * 0.42)),
    18
  );
  const highlightProgress = interpolate(
    frame,
    [highlightStartFrame, highlightStartFrame + highlightDuration],
    [0, 1],
    {
      extrapolateLeft: "clamp",
      extrapolateRight: "clamp",
      easing: Easing.bezier(0.22, 1, 0.36, 1),
    }
  );

  const cutFlashOpacity = interpolate(frame, [0, 3], [0.14, 0], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });

  // Smooth fade-out into dark archival grain when followed by a real vocal silence / outro
  const sequenceOpacity =
    fadeOutFrames > 0 && durationInFrames > fadeOutFrames
      ? interpolate(
          frame,
          [durationInFrames - fadeOutFrames, durationInFrames],
          [1, 0],
          {
            extrapolateLeft: "clamp",
            extrapolateRight: "clamp",
            easing: Easing.out(Easing.quad),
          }
        )
      : 1;

  // Highlighter dimensions scaled cleanly into native layout pixels
  const padX = framing.bboxPadX ?? 8;
  const padY = framing.bboxPadY ?? 4;
  const hlX = (bbox.x - padX) * baseScale;
  const hlY = (bbox.y - padY) * baseScale;
  const hlW = (bbox.width + padX * 2) * baseScale;
  const hlH = (bbox.height + padY * 2) * baseScale;

  const markerSkew = clipIndex % 2 === 0 ? -0.7 : 0.6;

  const markerSfxUrl = resolveAssetUrl("/sfx/marker-stroke.wav", assetBaseUrl);
  const shutterSfxUrl = resolveAssetUrl("/sfx/shutter-click.wav", assetBaseUrl);

  return (
    <AbsoluteFill
      style={{
        backgroundColor: "#141312",
        overflow: "hidden",
        opacity: sequenceOpacity,
      }}
    >
      {/* Optional documentary sound design */}
      {settings.soundDesign && (
        <>
          <Audio src={shutterSfxUrl} volume={0.32} />
          <Audio src={markerSfxUrl} startFrom={0} volume={0.48} />
        </>
      )}

      {/* 3D Perspective Stage */}
      <div
        style={{
          position: "absolute",
          inset: 0,
          perspective: "1400px",
          transformStyle: "preserve-3d",
        }}
      >
        {/* Native-Resolution Paper Layer: Screenshot + Stabilo stroke at full pixel density */}
        <div
          style={{
            position: "absolute",
            width: layoutW,
            height: layoutH,
            left: focalX - layoutCenterX,
            top: focalY - layoutCenterY,
            transformOrigin: `${layoutCenterX}px ${layoutCenterY}px`,
            transform: `scale(${deltaScale}) rotateX(${rotateX}deg) rotateY(${rotateY}deg) rotateZ(${rotateZ}deg)`,
          }}
        >
          {/* Ultra-Sharp HiDPI Captured Article Screenshot */}
          <Img
            src={imgSrc}
            style={{
              width: layoutW,
              height: layoutH,
              display: "block",
            }}
          />

          {/* Subtle archival warmth wash across the page */}
          <div
            style={{
              position: "absolute",
              inset: 0,
              background:
                "linear-gradient(135deg, rgba(247, 241, 227, 0.08) 0%, rgba(220, 210, 190, 0.04) 100%)",
              mixBlendMode: "multiply",
              pointerEvents: "none",
            }}
          />

          {/* Organic Chisel-Tip Stabilo SVG Highlight Stroke */}
          <div
            style={{
              position: "absolute",
              left: hlX,
              top: hlY,
              width: hlW,
              height: hlH,
              transform: `rotate(${markerSkew}deg)`,
              transformOrigin: "left center",
              mixBlendMode: "multiply",
              pointerEvents: "none",
              clipPath: `inset(-10px ${(1 - highlightProgress) * 100}% -10px -8px)`,
            }}
          >
            <svg
              width={hlW}
              height={hlH}
              viewBox="0 0 100 32"
              preserveAspectRatio="none"
              style={{ display: "block", overflow: "visible" }}
            >
              <path
                d="M 2.2 3.5 C 24 1.8, 74 2.4, 98.8 1.5 L 97.2 29.8 C 72 30.8, 28 29.4, 0.8 30.2 Z"
                fill={settings.highlighterColor}
                fillOpacity={settings.highlighterOpacity}
              />
              <path
                d="M 1.5 6.2 C 30 5.0, 70 5.5, 98.2 4.6 L 97.6 26.8 C 68 27.6, 30 26.6, 1.2 27.4 Z"
                fill={settings.highlighterColor}
                fillOpacity={Math.min(0.45, settings.highlighterOpacity * 0.52)}
              />
            </svg>
          </div>
        </div>
      </div>

      {/* Editorial Vignette focusing attention on the match-cut center */}
      <AbsoluteFill
        style={{
          pointerEvents: "none",
          background:
            "radial-gradient(ellipse 68% 62% at 50% 50%, rgba(10,10,12,0) 34%, rgba(10,10,12,0.28) 76%, rgba(8,8,10,0.62) 100%)",
        }}
      />

      {/* Tactile 2-frame paper cut flash */}
      {cutFlashOpacity > 0.005 && (
        <AbsoluteFill
          style={{
            backgroundColor: "#f8f4e8",
            opacity: cutFlashOpacity,
            pointerEvents: "none",
          }}
        />
      )}

      {/* Optional subtle documentary source badge */}
      {settings.showSourceBadge && capture.sourceDomain && (
        <div
          style={{
            position: "absolute",
            bottom: canvasH > canvasW ? 96 : 42,
            left: canvasH > canvasW ? 44 : 52,
            display: "flex",
            alignItems: "center",
            gap: 10,
            padding: "8px 14px",
            borderRadius: 6,
            backgroundColor: "rgba(10, 10, 12, 0.84)",
            border: "1px solid rgba(255, 255, 255, 0.14)",
            color: "rgba(244, 244, 245, 0.9)",
            fontFamily:
              "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace",
            fontSize: canvasH > canvasW ? 20 : 18,
            letterSpacing: "0.04em",
            textTransform: "uppercase",
          }}
        >
          <span
            style={{
              width: 9,
              height: 9,
              borderRadius: "9999px",
              backgroundColor: settings.highlighterColor,
              display: "inline-block",
              flexShrink: 0,
            }}
          />
          <span>{capture.sourceDomain}</span>
          <span style={{ opacity: 0.4 }}>·</span>
          <span style={{ opacity: 0.62 }}>
            {String(clipIndex + 1).padStart(2, "0")}
          </span>
        </div>
      )}

      {/* Optional Studio Match-Cut Alignment Crosshair */}
      {showCrosshair && (
        <AbsoluteFill style={{ pointerEvents: "none" }}>
          <div
            style={{
              position: "absolute",
              left: 0,
              right: 0,
              top: "50%",
              height: 1,
              backgroundColor: "rgba(255, 82, 168, 0.45)",
            }}
          />
          <div
            style={{
              position: "absolute",
              top: 0,
              bottom: 0,
              left: "50%",
              width: 1,
              backgroundColor: "rgba(255, 82, 168, 0.45)",
            }}
          />
          <div
            style={{
              position: "absolute",
              left: "50%",
              top: "50%",
              width: 28,
              height: 28,
              transform: "translate(-50%, -50%)",
              borderRadius: "9999px",
              border: "1.5px solid rgba(255, 82, 168, 0.7)",
            }}
          />
        </AbsoluteFill>
      )}
    </AbsoluteFill>
  );
};
