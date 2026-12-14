"use client";

import React, { useEffect, useImperativeHandle, useMemo, useRef } from "react";
import { Player, type PlayerRef } from "@remotion/player";
import { MatchCutComposition } from "@/remotion/MatchCutComposition";
import {
  getProjectFps,
  getTotalDurationInFrames,
  VIDEO_DIMENSIONS,
  type AudioTrackConfig,
  type MatchCutCompositionProps,
  type ProjectMode,
  type ProjectSettings,
  type WordCapture,
} from "@/types/project";

export interface RemotionPreviewHandle {
  seekToFrame: (frame: number) => void;
  togglePlay: () => void;
}

interface RemotionPreviewProps {
  words: WordCapture[];
  settings: ProjectSettings;
  mode?: ProjectMode;
  audio?: AudioTrackConfig;
  showCrosshair: boolean;
  showTiktokSafeZone?: boolean;
  onFrameChange?: (frame: number) => void;
}

export const RemotionPreview = React.memo(
  React.forwardRef<RemotionPreviewHandle, RemotionPreviewProps>(
    function RemotionPreview(
      {
        words,
        settings,
        mode = "text",
        audio,
        showCrosshair,
        showTiktokSafeZone = false,
        onFrameChange,
      },
      ref
    ) {
      const playerRef = useRef<PlayerRef>(null);

      const dims = VIDEO_DIMENSIONS[settings.format];
      const projectFps = getProjectFps(settings);
      const durationInFrames = useMemo(
        () => getTotalDurationInFrames(words, settings, mode, audio),
        [words, settings, mode, audio]
      );

      const inputProps: MatchCutCompositionProps = useMemo(
        () => ({
          words,
          settings,
          mode,
          audio,
          showCrosshair,
          showTiktokSafeZone,
        }),
        [words, settings, mode, audio, showCrosshair, showTiktokSafeZone]
      );

      useImperativeHandle(ref, () => ({
        seekToFrame(frame: number) {
          playerRef.current?.seekTo(frame);
        },
        togglePlay() {
          playerRef.current?.toggle();
        },
      }));

      useEffect(() => {
        const player = playerRef.current;
        if (!player || !onFrameChange) return;
        const handler = () => {
          onFrameChange(player.getCurrentFrame());
        };
        player.addEventListener("frameupdate", handler);
        return () => {
          player.removeEventListener("frameupdate", handler);
        };
      }, [onFrameChange]);

      const isPortrait = settings.format === "9:16";

      return (
        <div className="relative flex w-full items-center justify-center">
          <div
            className={`relative overflow-hidden rounded-xl border border-[#efe9de]/[0.1] bg-[#0e0d0c] ${
              isPortrait ? "w-full max-w-[330px]" : "w-full max-w-[920px]"
            }`}
            style={{
              aspectRatio: isPortrait ? "9 / 16" : "16 / 9",
            }}
          >
            <Player
              ref={playerRef}
              component={MatchCutComposition}
              inputProps={inputProps}
              durationInFrames={durationInFrames}
              compositionWidth={dims.width}
              compositionHeight={dims.height}
              fps={projectFps}
              controls
              loop
              clickToPlay
              acknowledgeRemotionLicense
              style={{
                width: "100%",
                height: "100%",
              }}
            />
          </div>
        </div>
      );
    }
  )
);
