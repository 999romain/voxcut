import React from "react";
import {
  AbsoluteFill,
  Easing,
  interpolate,
  spring,
  useCurrentFrame,
  useVideoConfig,
} from "remotion";

export interface IntroTitleCardProps {
  artist: string;
  trackTitle: string;
  highlighterColor: string;
  durationInFrames: number;
  focalYPercent?: number;
}

/**
 * Editorial magazine title card displayed during instrumental intros
 * so TikTok/Reels viewers immediately see the song instead of an empty black screen.
 */
export const IntroTitleCard: React.FC<IntroTitleCardProps> = ({
  artist,
  trackTitle,
  highlighterColor,
  durationInFrames,
  focalYPercent = 44,
}) => {
  const frame = useCurrentFrame();
  const { fps, width, height } = useVideoConfig();
  const isVertical = height > width;

  const safeDur = Math.max(12, durationInFrames);
  const fadeOutFrames = Math.min(Math.round(fps * 0.28), Math.floor(safeDur * 0.35));

  const enterSpring = spring({
    fps,
    frame,
    config: { damping: 20, stiffness: 120, mass: 0.7 },
  });

  const fadeOut =
    fadeOutFrames > 0
      ? interpolate(
          frame,
          [safeDur - fadeOutFrames, safeDur],
          [1, 0],
          {
            extrapolateLeft: "clamp",
            extrapolateRight: "clamp",
            easing: Easing.in(Easing.cubic),
          }
        )
      : 1;

  const ruleProgress = interpolate(
    frame,
    [0, Math.round(fps * 0.55)],
    [0.24, 1],
    {
      extrapolateLeft: "clamp",
      extrapolateRight: "clamp",
      easing: Easing.out(Easing.cubic),
    }
  );

  const translateY = interpolate(enterSpring, [0, 1], [10, 0]);
  const opacity = interpolate(enterSpring, [0, 1], [0.92, 1]) * fadeOut;

  const cleanArtist = artist.trim();
  const cleanTitle = trackTitle.trim();
  if (!cleanArtist && !cleanTitle) return null;

  return (
    <AbsoluteFill
      style={{
        pointerEvents: "none",
        opacity,
      }}
    >
      <div
        style={{
          position: "absolute",
          left: isVertical ? 84 : 140,
          right: isVertical ? 140 : 140,
          top: `${focalYPercent}%`,
          transform: `translateY(calc(-50% + ${translateY}px))`,
          display: "flex",
          flexDirection: "column",
          alignItems: "flex-start",
          gap: isVertical ? 18 : 14,
          fontFamily:
            '"Instrument Sans", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
        }}
      >
        {cleanArtist && (
          <div
            style={{
              fontFamily:
                '"JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, monospace',
              fontSize: isVertical ? 28 : 22,
              fontWeight: 500,
              letterSpacing: "0.08em",
              textTransform: "uppercase",
              color: "rgba(239, 233, 222, 0.62)",
            }}
          >
            {cleanArtist}
          </div>
        )}

        {cleanTitle && (
          <div
            style={{
              fontSize: isVertical ? 68 : 58,
              fontWeight: 600,
              lineHeight: 1.06,
              letterSpacing: "-0.025em",
              color: "#efe9de",
            }}
          >
            {cleanTitle}
          </div>
        )}

        <div
          style={{
            marginTop: 6,
            width: isVertical ? 180 : 150,
            height: 6,
            borderRadius: 999,
            backgroundColor: "rgba(239, 233, 222, 0.14)",
            overflow: "hidden",
          }}
        >
          <div
            style={{
              width: `${Math.round(ruleProgress * 100)}%`,
              height: "100%",
              backgroundColor: highlighterColor,
            }}
          />
        </div>
      </div>
    </AbsoluteFill>
  );
};
