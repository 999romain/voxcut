import React from "react";
import { AbsoluteFill, Audio, Sequence, Series, useVideoConfig } from "remotion";
import {
  getWordDurationInFrames,
  type MatchCutCompositionProps,
} from "@/types/project";
import { PaperGrainOverlay } from "./PaperGrainOverlay";
import { WordHighlightSequence } from "./WordHighlightSequence";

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
 * Full documentary match-cut composition supporting two timeline engines:
 *  1. Classic BPM Mode ("text"): chains WordHighlightSequence clips in a tight BPM-synced Series.
 *  2. Audio Sync Mode ("audio"): places each captured word strictly at its Whisper
 *     startTime (+ global syncOffsetMs - highlightAnticipationMs), cleanly respects
 *     instrumental intros, pauses, and outros (breathing to dark archival paper texture
 *     when a real vocal silence exceeds silenceThresholdSec), and embeds <Audio>.
 */
export const MatchCutComposition: React.FC<MatchCutCompositionProps> = ({
  words,
  settings,
  mode = "text",
  audio,
  assetBaseUrl,
  showCrosshair = false,
}) => {
  const { fps, durationInFrames: totalDurationInFrames } = useVideoConfig();

  const readyWords = words.filter(
    (w) => w.status === "ready" && Boolean(w.imageUrl) && Boolean(w.bbox)
  );

  const isAudioSynced = mode === "audio" && Boolean(audio?.trimmedUrl);
  const trimmedAudioSrc =
    isAudioSynced && audio?.trimmedUrl
      ? resolveAssetUrl(audio.trimmedUrl, assetBaseUrl)
      : "";

  if (readyWords.length === 0) {
    return (
      <AbsoluteFill
        style={{
          backgroundColor: "#0c0c0f",
          alignItems: "center",
          justifyContent: "center",
          flexDirection: "column",
          gap: 16,
          fontFamily: "system-ui, -apple-system, sans-serif",
          color: "#a1a1aa",
        }}
      >
        {trimmedAudioSrc && (
          <Audio src={trimmedAudioSrc} volume={audio?.volume ?? 1} />
        )}
        <div
          style={{
            padding: "8px 18px",
            borderRadius: 999,
            border: "1px solid rgba(255,255,255,0.12)",
            fontSize: 22,
            letterSpacing: "0.08em",
            textTransform: "uppercase",
            color: settings.highlighterColor,
          }}
        >
          VOXCUT STUDIO
        </div>
        <div style={{ fontSize: 30, color: "#e4e4e7", fontWeight: 500 }}>
          {isAudioSynced
            ? "Sélectionnez vos mots et lancez les captures presse"
            : "Entrez une phrase pour générer votre montage match-cut"}
        </div>
      </AbsoluteFill>
    );
  }

  // Audio-Synchronized Timeline with exact vocal silence/gap handling
  if (isAudioSynced) {
    const syncOffsetSec = (audio?.syncOffsetMs ?? 0) / 1000;
    const anticipationSec = Math.max(
      0,
      Math.min(0.25, (audio?.highlightAnticipationMs ?? 120) / 1000)
    );
    const anticipationFrames = Math.round(anticipationSec * fps);
    const silenceMode = audio?.silenceMode ?? "fade";
    const silenceThresholdSec = Math.max(
      0.2,
      Math.min(2.0, audio?.silenceThresholdSec ?? 0.45)
    );
    const totalSec = totalDurationInFrames / fps;

    // Compute exact vocal start/end seconds and monotonic cut entry frames
    const timing = readyWords.map((w) => {
      const startSec = Math.max(0, (w.startTimeSec ?? 0) + syncOffsetSec);
      const rawEnd =
        w.endTimeSec !== undefined
          ? w.endTimeSec + syncOffsetSec
          : startSec + 0.45;
      const endSec = Math.max(startSec + 0.14, Math.min(totalSec, rawEnd));
      return { startSec, endSec };
    });

    const minCutGapFrames = Math.max(2, Math.round(fps / 15));
    const cutFrames: number[] = [];
    for (let i = 0; i < timing.length; i++) {
      const desired = Math.max(
        0,
        Math.round(timing[i].startSec * fps) - anticipationFrames
      );
      if (i === 0) {
        cutFrames.push(desired);
      } else {
        cutFrames.push(Math.max(cutFrames[i - 1] + minCutGapFrames, desired));
      }
    }

    const hasInstrumentalIntro =
      silenceMode === "fade" && timing[0].startSec >= silenceThresholdSec;

    return (
      <AbsoluteFill
        style={{
          backgroundColor: "#0e0e11",
          backgroundImage:
            "radial-gradient(ellipse 75% 65% at 50% 50%, #19181a 0%, #0b0b0d 100%)",
        }}
      >
        {trimmedAudioSrc && (
          <Audio src={trimmedAudioSrc} volume={audio?.volume ?? 1} />
        )}

        {readyWords.map((capture, idx) => {
          const isFirst = idx === 0;
          const isLast = idx === readyWords.length - 1;

          // If there's a real instrumental intro before the first vocal, let the dark textured canvas breathe until cutFrames[0]
          const from =
            isFirst && !hasInstrumentalIntro ? 0 : cutFrames[idx];
          const highlightDelayFrames =
            isFirst && !hasInstrumentalIntro ? Math.max(0, cutFrames[0]) : 0;

          const curEndSec = timing[idx].endSec;
          const nextStartSec = !isLast ? timing[idx + 1].startSec : totalSec;
          const gapAfterWordSec = nextStartSec - curEndSec;

          const hardNextFrame = !isLast
            ? Math.min(totalDurationInFrames, cutFrames[idx + 1])
            : totalDurationInFrames;

          let clipEndFrame = hardNextFrame;
          let fadeOutFrames = 0;

          if (silenceMode === "fade" && gapAfterWordSec >= silenceThresholdSec) {
            // Brief natural reading tail (180ms mid-song, 280ms on outro) then smooth fade into dark paper breather
            const tailSec = isLast ? 0.28 : 0.18;
            const desiredFadeFrames = Math.max(
              4,
              Math.round((isLast ? 0.23 : 0.15) * fps)
            );
            const endWithTailFrame = Math.min(
              hardNextFrame,
              Math.round((curEndSec + tailSec) * fps) + desiredFadeFrames
            );
            if (endWithTailFrame - from >= Math.max(5, Math.round(fps * 0.16))) {
              clipEndFrame = endWithTailFrame;
              fadeOutFrames = Math.min(
                desiredFadeFrames,
                Math.floor((clipEndFrame - from) * 0.4)
              );
            }
          }

          const clipFrames = Math.max(minCutGapFrames, clipEndFrame - from);
          const spokenFrames = Math.round(
            Math.max(0.15, curEndSec - timing[idx].startSec) * fps
          );
          // Punchy highlighter sweep synced to vocal delivery (~130ms..400ms across 30fps & 60fps)
          const minSweepFrames = Math.max(4, Math.round(fps * 0.13));
          const maxSweepFrames = Math.max(10, Math.round(fps * 0.4));
          const highlightSweepFrames = Math.max(
            minSweepFrames,
            Math.min(maxSweepFrames, Math.round(spokenFrames * 0.5))
          );

          return (
            <Sequence
              key={capture.id}
              from={from}
              durationInFrames={clipFrames}
              name={`Sync ${idx + 1} - ${capture.word}`}
            >
              <WordHighlightSequence
                capture={capture}
                clipIndex={idx}
                durationInFrames={clipFrames}
                settings={settings}
                assetBaseUrl={assetBaseUrl}
                showCrosshair={showCrosshair}
                highlightDelayFrames={highlightDelayFrames}
                highlightSweepFrames={highlightSweepFrames}
                fadeOutFrames={fadeOutFrames}
              />
            </Sequence>
          );
        })}

        <PaperGrainOverlay
          enabled={settings.paperGrain}
          assetBaseUrl={assetBaseUrl}
        />
      </AbsoluteFill>
    );
  }

  // Classic BPM Timeline
  return (
    <AbsoluteFill style={{ backgroundColor: "#111113" }}>
      <Series>
        {readyWords.map((capture, idx) => {
          const clipFrames = getWordDurationInFrames(
            settings.bpm,
            capture.durationOverrideSec,
            fps === 30 ? 30 : 60
          );
          return (
            <Series.Sequence
              key={capture.id}
              durationInFrames={clipFrames}
              name={`Cut ${idx + 1} - ${capture.word}`}
            >
              <WordHighlightSequence
                capture={capture}
                clipIndex={idx}
                durationInFrames={clipFrames}
                settings={settings}
                assetBaseUrl={assetBaseUrl}
                showCrosshair={showCrosshair}
              />
            </Series.Sequence>
          );
        })}
      </Series>

      <PaperGrainOverlay
        enabled={settings.paperGrain}
        assetBaseUrl={assetBaseUrl}
      />
    </AbsoluteFill>
  );
};
