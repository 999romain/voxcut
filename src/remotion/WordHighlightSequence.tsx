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
import type {
  AnimationStyle,
  PaperLook,
  ProjectSettings,
  WordCapture,
} from "@/types/project";

export interface WordHighlightSequenceProps {
  capture: WordCapture;
  clipIndex: number;
  durationInFrames: number;
  settings: ProjectSettings;
  assetBaseUrl?: string;
  showCrosshair?: boolean;
  /** Frame offset inside this sequence when the Stabilo highlight begins */
  highlightDelayFrames?: number;
  /** Optional custom sweep duration in frames matched to the actual spoken phrase duration */
  highlightSweepFrames?: number;
  /** Optional smooth fade-out at the end of the shot when followed by an instrumental silence */
  fadeOutFrames?: number;
}

type ShotChoreography =
  | "push-in"
  | "pull-back"
  | "pan-glide"
  | "snap-tilt"
  | "depth-sweep"
  | "stop-motion";

type HighlightStyle = "chisel-sweep" | "double-pass" | "ink-stamp";

const VARIED_SEQUENCE: ShotChoreography[] = [
  "push-in",
  "pull-back",
  "pan-glide",
  "snap-tilt",
  "depth-sweep",
  "stop-motion",
];

const SMOOTH_SEQUENCE: ShotChoreography[] = [
  "push-in",
  "pull-back",
  "pan-glide",
  "depth-sweep",
];

function pickChoreography(
  style: AnimationStyle | undefined,
  clipIndex: number
): { motion: ShotChoreography; highlight: HighlightStyle } {
  const mode = style ?? "varied";

  let motion: ShotChoreography;
  if (mode === "classic") {
    motion = "push-in";
  } else if (mode === "stop-motion") {
    motion = "stop-motion";
  } else if (mode === "smooth") {
    motion = SMOOTH_SEQUENCE[clipIndex % SMOOTH_SEQUENCE.length];
  } else {
    motion = VARIED_SEQUENCE[clipIndex % VARIED_SEQUENCE.length];
  }

  let highlight: HighlightStyle = "chisel-sweep";
  if (mode !== "classic") {
    if (motion === "pull-back" || motion === "depth-sweep") {
      highlight = "double-pass";
    } else if (motion === "snap-tilt") {
      highlight = "ink-stamp";
    }
  }

  return { motion, highlight };
}

function getPaperFilter(look: PaperLook | undefined): string | undefined {
  switch (look) {
    case "bw-editorial":
      return "grayscale(1) contrast(1.22) brightness(1.04)";
    case "archive":
      return "sepia(0.34) contrast(1.06) brightness(0.96) saturate(0.82)";
    case "night":
      return "invert(0.92) hue-rotate(180deg) contrast(1.1) brightness(0.88)";
    default:
      return undefined;
  }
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
 * - Rotates across 6 distinct documentary camera choreographies & 3 organic
 *   highlighter styles so consecutive cuts never feel repetitive
 * - Keeps the highlighted word mathematically locked to the match-cut focal zone
 */
export const WordHighlightSequence: React.FC<WordHighlightSequenceProps> = ({
  capture,
  clipIndex,
  durationInFrames,
  settings,
  assetBaseUrl,
  showCrosshair = false,
  highlightDelayFrames = 2,
  highlightSweepFrames,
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

  // Match-cut focal point on output canvas (44% vertically in 9:16 TikTok framing so lyrics clear bottom captions)
  const framing = capture.framing;
  const isVertical = canvasH > canvasW;
  const baseFocalYRatio =
    isVertical && settings.tiktokFraming !== false ? 0.44 : 0.5;
  const focalX = canvasW * (0.5 + (framing.offsetX || 0) / 100);
  const focalY = canvasH * (baseFocalYRatio + (framing.offsetY || 0) / 100);
  const paperLook = settings.paperLook ?? "original";
  const paperFilter = getPaperFilter(paperLook);
  const highlightBlendMode = paperLook === "night" ? "screen" : "multiply";

  // Adaptive editorial zoom so every word has balanced visual presence across cuts
  const minCanvasDim = Math.min(canvasW, canvasH);
  const scaleByHeight = (minCanvasDim * 0.068) / Math.max(14, bbox.height);
  const scaleByWidth = (canvasW * 0.62) / Math.max(36, bbox.width);
  const maxReadableScale = Math.min(
    3.15,
    (canvasW * 0.86) / Math.max(36, bbox.width)
  );
  // In 9:16 vertical TikTok mode, gently raise the floor so tall canvas stays filled whenever the phrase still fits horizontally
  const verticalCoverFloor = isVertical
    ? Math.min(maxReadableScale, (canvasH / Math.max(400, imgH)) * 1.02)
    : 1.35;
  const autoBaseScale = Math.max(
    1.35,
    Math.min(
      3.15,
      Math.max(Math.min(scaleByHeight, scaleByWidth), verticalCoverFloor)
    )
  );
  const baseScale = autoBaseScale * (framing.zoom || 1);

  // Bake `baseScale` directly into CSS layout dimensions so Chromium samples full HiDPI pixels
  const layoutW = imgW * baseScale;
  const layoutH = imgH * baseScale;
  const layoutCenterX = wordCenterX * baseScale;
  const layoutCenterY = wordCenterY * baseScale;
  const paperLeft = focalX - layoutCenterX;
  const paperTop = focalY - layoutCenterY;
  // Detect if an edge-near headline (e.g. top-of-page <h1>) leaves any canvas edge exposed
  const edgeMargin = 80;
  const needsPaperBackdrop =
    paperLeft > -edgeMargin ||
    paperTop > -edgeMargin ||
    paperLeft + layoutW < canvasW + edgeMargin ||
    paperTop + layoutH < canvasH + edgeMargin;

  // Pick varied choreography so consecutive cuts feel fresh and handcrafted
  const { motion, highlight } = pickChoreography(
    settings.animationStyle,
    clipIndex
  );
  const intensity = Math.max(0, Math.min(1, settings.cameraIntensity));
  const direction = clipIndex % 2 === 0 ? 1 : -1;
  const safeDur = Math.max(1, durationInFrames);

  // For tactile stop-motion choreography, quantize camera timing to 15fps steps
  const stopMotionStep = Math.max(1, Math.round(fps / 15));
  const motionFrame =
    motion === "stop-motion"
      ? Math.floor(frame / stopMotionStep) * stopMotionStep
      : frame;

  const entrySpring = spring({
    fps,
    frame: motionFrame,
    config:
      motion === "snap-tilt"
        ? { damping: 14, stiffness: 195, mass: 0.6 }
        : { damping: 20, stiffness: 150, mass: 0.65 },
  });

  let deltaScale = 1;
  let translateX = 0;
  let translateY = 0;
  let rotateX = 0;
  let rotateY = 0;
  let rotateZ = 0;

  switch (motion) {
    case "push-in": {
      const kb = interpolate(
        motionFrame,
        [0, safeDur],
        [1 - 0.04 * intensity, 1 + 0.09 * intensity],
        {
          extrapolateLeft: "clamp",
          extrapolateRight: "clamp",
          easing: Easing.out(Easing.quad),
        }
      );
      const pop = interpolate(entrySpring, [0, 1], [1 - 0.045 * intensity, 1]);
      deltaScale = kb * pop;
      rotateZ = interpolate(
        motionFrame,
        [0, safeDur],
        [direction * -0.55 * intensity, direction * 0.85 * intensity],
        { extrapolateLeft: "clamp", extrapolateRight: "clamp" }
      );
      rotateY = interpolate(
        motionFrame,
        [0, safeDur],
        [direction * 2.5 * intensity, direction * -2.1 * intensity],
        { extrapolateLeft: "clamp", extrapolateRight: "clamp" }
      );
      rotateX = interpolate(
        motionFrame,
        [0, safeDur],
        [1.5 * intensity, -1.1 * intensity],
        { extrapolateLeft: "clamp", extrapolateRight: "clamp" }
      );
      break;
    }

    case "pull-back": {
      // Starts tight on the highlighted phrase and reveals surrounding press context
      deltaScale = interpolate(
        motionFrame,
        [0, safeDur],
        [1 + 0.12 * intensity, 1 - 0.025 * intensity],
        {
          extrapolateLeft: "clamp",
          extrapolateRight: "clamp",
          easing: Easing.out(Easing.cubic),
        }
      );
      rotateZ = interpolate(
        motionFrame,
        [0, safeDur],
        [direction * 1.15 * intensity, direction * -0.45 * intensity],
        { extrapolateLeft: "clamp", extrapolateRight: "clamp" }
      );
      rotateY = interpolate(
        motionFrame,
        [0, safeDur],
        [direction * -2.6 * intensity, direction * 1.7 * intensity],
        { extrapolateLeft: "clamp", extrapolateRight: "clamp" }
      );
      rotateX = interpolate(
        motionFrame,
        [0, safeDur],
        [-1.1 * intensity, 0.9 * intensity],
        { extrapolateLeft: "clamp", extrapolateRight: "clamp" }
      );
      break;
    }

    case "pan-glide": {
      // Smooth rostrum camera lateral tracking across the line of newsprint
      deltaScale = interpolate(
        motionFrame,
        [0, safeDur],
        [1 + 0.01 * intensity, 1 + 0.065 * intensity],
        { extrapolateLeft: "clamp", extrapolateRight: "clamp" }
      );
      translateX = interpolate(
        motionFrame,
        [0, safeDur],
        [direction * 26 * intensity, direction * -18 * intensity],
        {
          extrapolateLeft: "clamp",
          extrapolateRight: "clamp",
          easing: Easing.out(Easing.cubic),
        }
      );
      rotateY = interpolate(
        motionFrame,
        [0, safeDur],
        [direction * 1.9 * intensity, direction * -1.4 * intensity],
        { extrapolateLeft: "clamp", extrapolateRight: "clamp" }
      );
      rotateZ = interpolate(
        motionFrame,
        [0, safeDur],
        [direction * -0.4 * intensity, direction * 0.35 * intensity],
        { extrapolateLeft: "clamp", extrapolateRight: "clamp" }
      );
      break;
    }

    case "snap-tilt": {
      // Kinetic spring impact with expressive Dutch-tilt settle
      const springZoom = interpolate(
        entrySpring,
        [0, 1],
        [1 - 0.1 * intensity, 1 + 0.03 * intensity]
      );
      const drift = interpolate(
        motionFrame,
        [0, safeDur],
        [1, 1 + 0.045 * intensity],
        { extrapolateLeft: "clamp", extrapolateRight: "clamp" }
      );
      deltaScale = springZoom * drift;
      rotateZ = interpolate(
        entrySpring,
        [0, 1],
        [direction * -2.1 * intensity, direction * 0.45 * intensity]
      );
      rotateY = interpolate(
        motionFrame,
        [0, safeDur],
        [direction * 1.4 * intensity, direction * -1.8 * intensity],
        { extrapolateLeft: "clamp", extrapolateRight: "clamp" }
      );
      break;
    }

    case "depth-sweep": {
      // Subtle 3D vertical crane tilt pivoting directly through the highlighted word
      deltaScale = interpolate(
        motionFrame,
        [0, safeDur],
        [1 - 0.02 * intensity, 1 + 0.075 * intensity],
        {
          extrapolateLeft: "clamp",
          extrapolateRight: "clamp",
          easing: Easing.out(Easing.quad),
        }
      );
      translateY = interpolate(
        motionFrame,
        [0, safeDur],
        [20 * intensity, -14 * intensity],
        {
          extrapolateLeft: "clamp",
          extrapolateRight: "clamp",
          easing: Easing.out(Easing.cubic),
        }
      );
      rotateX = interpolate(
        motionFrame,
        [0, safeDur],
        [3.6 * intensity, -1.6 * intensity],
        { extrapolateLeft: "clamp", extrapolateRight: "clamp" }
      );
      rotateZ = interpolate(
        motionFrame,
        [0, safeDur],
        [direction * -0.45 * intensity, direction * 0.45 * intensity],
        { extrapolateLeft: "clamp", extrapolateRight: "clamp" }
      );
      break;
    }

    case "stop-motion": {
      // Archival 15fps stepped collage cadence (tactile Vox/Arte magazine feel)
      const stepIdx = Math.floor(frame / stopMotionStep);
      const microWobble = ((stepIdx % 3) - 1) * 0.42 * intensity;
      deltaScale = interpolate(
        motionFrame,
        [0, safeDur],
        [1 - 0.035 * intensity, 1 + 0.075 * intensity],
        { extrapolateLeft: "clamp", extrapolateRight: "clamp" }
      );
      rotateZ = direction * 0.55 * intensity + microWobble;
      rotateY = interpolate(
        motionFrame,
        [0, safeDur],
        [direction * 1.8 * intensity, direction * -1.4 * intensity],
        { extrapolateLeft: "clamp", extrapolateRight: "clamp" }
      );
      translateY = ((stepIdx % 2 === 0 ? -1 : 1) * 2.5) * intensity;
      break;
    }
  }

  // Smooth Stabilo highlighter sweep matched to spoken phrase duration
  const highlightStartFrame = Math.max(0, highlightDelayFrames);
  const minHlFrames = Math.max(4, Math.round(fps * 0.13));
  const maxDefaultHlFrames = Math.max(9, Math.round(fps * 0.3));
  const availableFrames = Math.max(
    minHlFrames,
    durationInFrames - highlightStartFrame
  );
  const highlightDuration = highlightSweepFrames
    ? Math.max(minHlFrames, Math.min(availableFrames, highlightSweepFrames))
    : Math.min(
        Math.max(minHlFrames, Math.round(availableFrames * 0.42)),
        maxDefaultHlFrames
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

  // Secondary underline / second pass for "double-pass" highlighter style
  const secondPassLag = Math.max(2, Math.round(fps * 0.065));
  const secondPassProgress = interpolate(
    frame,
    [
      highlightStartFrame + secondPassLag,
      highlightStartFrame +
        secondPassLag +
        Math.max(minHlFrames, Math.round(highlightDuration * 0.85)),
    ],
    [0, 1],
    {
      extrapolateLeft: "clamp",
      extrapolateRight: "clamp",
      easing: Easing.bezier(0.16, 1, 0.3, 1),
    }
  );

  // Spring pop for "ink-stamp" highlighter style
  const stampSpring =
    highlight === "ink-stamp"
      ? spring({
          fps,
          frame: Math.max(0, frame - highlightStartFrame),
          config: { damping: 13, stiffness: 220, mass: 0.5 },
        })
      : 1;

  // Short cut-entry TikTok transition effect (FPS-aware for 30 & 60 fps, deterministic)
  const transitionStyle = settings.transitionStyle ?? "flash";
  let transScale = 1;
  let transX = 0;
  let transY = 0;
  let transRotZ = 0;
  let cutFlashOpacity = 0;

  if (transitionStyle === "flash") {
    const flashFrames = Math.max(2, Math.round(fps * 0.075));
    cutFlashOpacity = interpolate(frame, [0, flashFrames], [0.34, 0], {
      extrapolateLeft: "clamp",
      extrapolateRight: "clamp",
      easing: Easing.out(Easing.cubic),
    });
  } else if (transitionStyle === "punch") {
    const punchSpring = spring({
      fps,
      frame,
      config: { damping: 14, stiffness: 260, mass: 0.55 },
    });
    transScale = interpolate(punchSpring, [0, 1], [1.18, 1]);
    const flashFrames = Math.max(2, Math.round(fps * 0.06));
    cutFlashOpacity = interpolate(frame, [0, flashFrames], [0.18, 0], {
      extrapolateLeft: "clamp",
      extrapolateRight: "clamp",
    });
  } else if (transitionStyle === "shake") {
    const shakeFrames = Math.max(4, Math.round(fps * 0.18));
    const decay = interpolate(frame, [0, shakeFrames], [1, 0], {
      extrapolateLeft: "clamp",
      extrapolateRight: "clamp",
      easing: Easing.out(Easing.cubic),
    });
    const t = (frame / fps) * 60;
    transX = Math.sin(t * 2.4 + clipIndex * 1.7) * 26 * decay;
    transY = Math.cos(t * 3.1 + clipIndex * 2.3) * 18 * decay;
    transRotZ = Math.sin(t * 2.8 + clipIndex) * 2.2 * decay;
    transScale = 1 + 0.05 * decay;
  } else if (transitionStyle === "whip") {
    const whipFrames = Math.max(4, Math.round(fps * 0.14));
    const whipProgress = interpolate(frame, [0, whipFrames], [0, 1], {
      extrapolateLeft: "clamp",
      extrapolateRight: "clamp",
      easing: Easing.bezier(0.16, 1, 0.3, 1),
    });
    const whipDir = clipIndex % 2 === 0 ? 1 : -1;
    transX = (1 - whipProgress) * whipDir * 150;
    transRotZ = (1 - whipProgress) * whipDir * -1.4;
    cutFlashOpacity = (1 - whipProgress) * 0.1;
  }

  const finalScale = deltaScale * transScale;
  const finalTranslateX = translateX + transX;
  const finalTranslateY = translateY + transY;
  const finalRotateZ = rotateZ + transRotZ;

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

  const markerSkew = clipIndex % 2 === 0 ? -0.7 : 0.65;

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
      {/* Seamless blurred paper extension when an edge-near headline (e.g. top <h1>) doesn't cover all 4 edges */}
      {needsPaperBackdrop && (
        <AbsoluteFill style={{ overflow: "hidden", pointerEvents: "none" }}>
          <Img
            src={imgSrc}
            style={{
              width: "100%",
              height: "100%",
              objectFit: "cover",
              transform: "scale(1.14)",
              filter: [paperFilter, "blur(24px)", "brightness(0.94)"]
                .filter(Boolean)
                .join(" "),
            }}
          />
        </AbsoluteFill>
      )}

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
            left: paperLeft,
            top: paperTop,
            transformOrigin: `${layoutCenterX}px ${layoutCenterY}px`,
            transform: `translate3d(${finalTranslateX}px, ${finalTranslateY}px, 0) scale(${finalScale}) rotateX(${rotateX}deg) rotateY(${rotateY}deg) rotateZ(${finalRotateZ}deg)`,
          }}
        >
          {/* Ultra-Sharp HiDPI Captured Article Screenshot */}
          <Img
            src={imgSrc}
            style={{
              width: layoutW,
              height: layoutH,
              display: "block",
              filter: paperFilter,
            }}
          />

          {/* Organic Stabilo SVG Highlight Stroke (3 varied styles) */}
          <div
            style={{
              position: "absolute",
              left: hlX,
              top: hlY,
              width: hlW,
              height: hlH,
              transform:
                highlight === "ink-stamp"
                  ? `rotate(${markerSkew}deg) scale(${0.86 + 0.14 * stampSpring})`
                  : `rotate(${markerSkew}deg)`,
              transformOrigin:
                highlight === "ink-stamp" ? "center center" : "left center",
              mixBlendMode: highlightBlendMode,
              pointerEvents: "none",
              clipPath:
                highlight === "ink-stamp"
                  ? `inset(-10px ${(1 - Math.min(1, stampSpring)) * 100}% -10px -8px)`
                  : `inset(-10px ${(1 - highlightProgress) * 100}% -10px -8px)`,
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
                fillOpacity={
                  paperLook === "night"
                    ? Math.min(0.68, settings.highlighterOpacity * 0.82)
                    : settings.highlighterOpacity
                }
              />
              <path
                d="M 1.5 6.2 C 30 5.0, 70 5.5, 98.2 4.6 L 97.6 26.8 C 68 27.6, 30 26.6, 1.2 27.4 Z"
                fill={settings.highlighterColor}
                fillOpacity={Math.min(0.45, settings.highlighterOpacity * 0.52)}
              />
            </svg>
          </div>

          {/* Crisp editorial underline accent for "double-pass" highlighter choreography */}
          {highlight === "double-pass" && secondPassProgress > 0.01 && (
            <div
              style={{
                position: "absolute",
                left: hlX,
                top: hlY + hlH - Math.max(3, hlH * 0.08),
                width: hlW,
                height: Math.max(4, hlH * 0.11),
                transform: `rotate(${markerSkew * 0.6}deg)`,
                transformOrigin: "left center",
                mixBlendMode: highlightBlendMode,
                pointerEvents: "none",
                clipPath: `inset(0 ${(1 - secondPassProgress) * 100}% 0 0)`,
              }}
            >
              <div
                style={{
                  width: "100%",
                  height: "100%",
                  borderRadius: 999,
                  backgroundColor: settings.highlighterColor,
                  opacity: Math.min(0.95, settings.highlighterOpacity + 0.14),
                }}
              />
            </div>
          )}
        </div>
      </div>

      {/* Editorial Vignette + subtle archival warmth (viewport-sized so Chromium never blends offscreen pixels) */}
      <AbsoluteFill
        style={{
          pointerEvents: "none",
          background:
            "linear-gradient(135deg, rgba(247, 241, 227, 0.06) 0%, rgba(220, 210, 190, 0.03) 100%), radial-gradient(ellipse 68% 62% at 50% 50%, rgba(10,10,12,0) 34%, rgba(10,10,12,0.28) 76%, rgba(8,8,10,0.62) 100%)",
        }}
      />

      {/* Subtle 2-frame paper cut flash on impact cuts */}
      {cutFlashOpacity > 0.005 && (
        <AbsoluteFill
          style={{
            backgroundColor: "#f8f4e8",
            opacity: cutFlashOpacity,
            pointerEvents: "none",
          }}
        />
      )}

      {/* Optional subtle documentary source badge (never shown on synthetic fallback cards) */}
      {settings.showSourceBadge &&
        capture.sourceDomain &&
        !capture.isSyntheticFallback &&
        capture.sourceDomain !== "archive.presse" && (
        <div
          style={{
            position: "absolute",
            bottom:
              isVertical && settings.tiktokFraming !== false
                ? 480
                : isVertical
                  ? 96
                  : 42,
            left: isVertical ? 44 : 52,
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
              top: `${baseFocalYRatio * 100}%`,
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
              top: `${baseFocalYRatio * 100}%`,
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
