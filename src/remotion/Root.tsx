import React from "react";
import { Composition } from "remotion";
import {
  DEFAULT_SETTINGS,
  getProjectFps,
  getTotalDurationInFrames,
  VIDEO_DIMENSIONS,
  VIDEO_FPS,
  type MatchCutCompositionProps,
} from "@/types/project";
import { MatchCutComposition } from "./MatchCutComposition";

const defaultProps: MatchCutCompositionProps = {
  words: [],
  settings: DEFAULT_SETTINGS,
};

export const RemotionRoot: React.FC = () => {
  return (
    <>
      <Composition
        id="MatchCutVideo"
        component={MatchCutComposition}
        durationInFrames={VIDEO_FPS * 5}
        fps={VIDEO_FPS}
        width={VIDEO_DIMENSIONS["16:9"].width}
        height={VIDEO_DIMENSIONS["16:9"].height}
        defaultProps={defaultProps}
        calculateMetadata={({ props }) => {
          const format = props.settings?.format ?? "16:9";
          const dims = VIDEO_DIMENSIONS[format] ?? VIDEO_DIMENSIONS["16:9"];
          const fps = getProjectFps(props.settings);
          const durationInFrames = getTotalDurationInFrames(
            props.words ?? [],
            props.settings ?? DEFAULT_SETTINGS,
            props.mode ?? "text",
            props.audio
          );
          return {
            durationInFrames,
            fps,
            width: dims.width,
            height: dims.height,
          };
        }}
      />
    </>
  );
};
