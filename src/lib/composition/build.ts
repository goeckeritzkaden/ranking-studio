import { computeTimeline, rankFor, wordsInRange } from "./timeline";
import type { CompositionProps, ProjectDoc } from "./types";
import { VIDEO_FPS, VIDEO_HEIGHT, VIDEO_WIDTH } from "./types";

export type MediaVariant = "proxy" | "full";

/**
 * Convert the editable project document into Remotion input props.
 * `resolve` turns a storage key into a URL reachable by whoever plays it
 * (the browser for preview, the headless renderer for export).
 */
export function buildComposition(
  project: ProjectDoc,
  resolve: (key: string) => string,
  variant: MediaVariant,
): CompositionProps {
  const playable = project.clips.filter((c) => c.mediaKey && c.status !== "failed" && c.trimEnd > c.trimStart);
  const clips = playable.map((c, i) => {
    const key = variant === "proxy" ? c.proxyKey ?? c.mediaKey : c.mediaKey;
    const words = c.captions.enabled && c.captions.words.length ? wordsInRange(c.captions.words, c.trimStart, c.trimEnd) : null;
    return {
      id: c.id,
      rank: rankFor(i, playable.length, project.ordering),
      src: key ? resolve(key) : null,
      trimStart: c.trimStart,
      trimEnd: c.trimEnd,
      title: c.title,
      titleColor: c.titleColor,
      crop: c.crop,
      volume: c.volume,
      hasAudio: c.hasAudio,
      width: c.width,
      height: c.height,
      captions: words,
    };
  });
  return {
    width: VIDEO_WIDTH,
    height: VIDEO_HEIGHT,
    fps: VIDEO_FPS,
    title: project.title,
    style: project.style,
    music: {
      enabled: project.music.enabled && !!project.music.mediaKey,
      src: project.music.mediaKey ? resolve(project.music.mediaKey) : null,
      volume: project.music.volume,
      duckTo: project.music.duckTo,
      fadeIn: project.music.fadeIn,
      fadeOut: project.music.fadeOut,
    },
    clips,
  };
}

export function compositionDuration(props: CompositionProps): number {
  return computeTimeline(props.clips, "countdown", props.fps).durationInFrames;
}
