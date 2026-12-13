import React from "react";
import { AbsoluteFill, useCurrentFrame, useVideoConfig } from "remotion";

interface PaperGrainOverlayProps {
  enabled: boolean;
  assetBaseUrl?: string;
  opacity?: number;
}

/**
 * GPU-composited stop-motion paper grain texture (steps at ~12fps on both 30fps and 60fps timelines).
 * Uses a pre-baked 256x256 tileable PNG shifted via translate3d instead of CPU feTurbulence
 * so both the Remotion Player and headless MP4 export stay fast.
 */
export const PaperGrainOverlay: React.FC<PaperGrainOverlayProps> = ({
  enabled,
  assetBaseUrl,
  opacity = 0.12,
}) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  if (!enabled) return null;

  const grainStepFrames = Math.max(1, Math.round(fps / 12));
  const step = Math.floor(frame / grainStepFrames);
  const shiftX = -((step * 47) % 192);
  const shiftY = -((step * 71) % 192);

  const textureUrl = assetBaseUrl
    ? `${assetBaseUrl.replace(/\/$/, "")}/textures/paper-grain.png`
    : "/textures/paper-grain.png";

  return (
    <AbsoluteFill
      style={{
        pointerEvents: "none",
        overflow: "hidden",
        mixBlendMode: "overlay",
        opacity,
      }}
    >
      <div
        style={{
          position: "absolute",
          inset: -256,
          backgroundImage: `url(${textureUrl})`,
          backgroundRepeat: "repeat",
          backgroundSize: "256px 256px",
          transform: `translate3d(${shiftX}px, ${shiftY}px, 0)`,
          willChange: "transform",
        }}
      />
    </AbsoluteFill>
  );
};
