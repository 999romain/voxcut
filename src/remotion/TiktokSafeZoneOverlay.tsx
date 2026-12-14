import React from "react";
import { AbsoluteFill } from "remotion";

/**
 * Preview-only TikTok 9:16 Safe Zone guide.
 * Shows where TikTok's top nav, right action rail (Like/Comment/Share),
 * and bottom caption + sound bar sit so the editor can verify lyrics stay clear.
 * Never rendered during MP4 export.
 */
export const TiktokSafeZoneOverlay: React.FC = () => {
  return (
    <AbsoluteFill
      style={{
        pointerEvents: "none",
        fontFamily:
          '"JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, monospace',
      }}
    >
      {/* Top TikTok header area (For You / Following / Search) */}
      <div
        style={{
          position: "absolute",
          top: 0,
          left: 0,
          right: 0,
          height: "11%",
          backgroundColor: "rgba(229, 72, 77, 0.14)",
          borderBottom: "2px dashed rgba(229, 72, 77, 0.6)",
          display: "flex",
          alignItems: "flex-end",
          justifyContent: "center",
          paddingBottom: 14,
          color: "rgba(255, 220, 220, 0.9)",
          fontSize: 22,
          letterSpacing: "0.04em",
        }}
      >
        Zone TikTok haut (aperçu uniquement)
      </div>

      {/* Right TikTok action buttons column */}
      <div
        style={{
          position: "absolute",
          top: "44%",
          right: 0,
          bottom: "24%",
          width: "16%",
          backgroundColor: "rgba(229, 72, 77, 0.14)",
          borderLeft: "2px dashed rgba(229, 72, 77, 0.6)",
          borderTop: "2px dashed rgba(229, 72, 77, 0.6)",
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "center",
          gap: 34,
        }}
      >
        {[0, 1, 2, 3].map((idx) => (
          <div
            key={idx}
            style={{
              width: 66,
              height: 66,
              borderRadius: "9999px",
              border: "2px solid rgba(255, 220, 220, 0.45)",
              backgroundColor: "rgba(18, 17, 15, 0.35)",
            }}
          />
        ))}
      </div>

      {/* Bottom TikTok caption, username & sound bar */}
      <div
        style={{
          position: "absolute",
          left: 0,
          right: 0,
          bottom: 0,
          height: "24%",
          backgroundColor: "rgba(229, 72, 77, 0.16)",
          borderTop: "2px dashed rgba(229, 72, 77, 0.65)",
          padding: "28px 48px",
          display: "flex",
          flexDirection: "column",
          justifyContent: "flex-start",
          gap: 14,
          color: "rgba(255, 220, 220, 0.9)",
          fontSize: 22,
        }}
      >
        <span>Zone légende &amp; audio TikTok</span>
        <div
          style={{
            width: "52%",
            height: 18,
            borderRadius: 6,
            backgroundColor: "rgba(255, 220, 220, 0.22)",
          }}
        />
        <div
          style={{
            width: "70%",
            height: 16,
            borderRadius: 6,
            backgroundColor: "rgba(255, 220, 220, 0.16)",
          }}
        />
      </div>
    </AbsoluteFill>
  );
};
