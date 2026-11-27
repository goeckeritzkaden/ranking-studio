import React from "react";
import { Composition } from "remotion";
import { computeTimeline } from "@/lib/composition/timeline";
import type { CompositionProps } from "@/lib/composition/types";
import { VIDEO_FPS, VIDEO_HEIGHT, VIDEO_WIDTH } from "@/lib/composition/types";
import { DEFAULT_STYLE, defaultTitle, DEFAULT_MUSIC } from "@/lib/composition/templates";
import { RankingVideo } from "./RankingVideo";

export const COMPOSITION_ID = "RankingVideo";

const defaultProps: CompositionProps = {
  width: VIDEO_WIDTH,
  height: VIDEO_HEIGHT,
  fps: VIDEO_FPS,
  title: defaultTitle(),
  style: DEFAULT_STYLE,
  music: { ...DEFAULT_MUSIC, src: null },
  clips: [],
};

export const RemotionRoot: React.FC = () => (
  <Composition
    id={COMPOSITION_ID}
    component={RankingVideo}
    width={VIDEO_WIDTH}
    height={VIDEO_HEIGHT}
    fps={VIDEO_FPS}
    durationInFrames={30}
    defaultProps={defaultProps}
    calculateMetadata={({ props }) => ({
      durationInFrames: computeTimeline(props.clips, "countdown", props.fps).durationInFrames,
      props,
    })}
  />
);
