import React, { useMemo } from "react";
import { Audio, Video } from "@remotion/media";
import {
  AbsoluteFill,
  interpolate,
  getRemotionEnvironment,
  Sequence,
  useCurrentFrame,
  useVideoConfig,
} from "remotion";
import { captionAt, computeTimeline, groupCaptions, segmentAtFrame } from "@/lib/composition/timeline";
import { resolveLayout } from "@/lib/composition/layout";
import { tokensToLines } from "@/lib/composition/title";
import type { CompositionClip, CompositionProps, GlobalStyle, TitleConfig } from "@/lib/composition/types";
import { assetUrl } from "./assets";
import { closestWeight, fontCss, useFontsBlocking } from "./fonts";
import { animationStyle, effectStyle } from "./text";

/* ======================================================================
 * RankingVideo — the single composition used for BOTH preview and export.
 * ==================================================================== */

export const RankingVideo: React.FC<CompositionProps> = (props) => {
  useFontsBlocking();
  const { fps } = useVideoConfig();
  const { style, clips } = props;
  const timeline = useMemo(() => computeTimeline(clips, "countdown", fps), [clips, fps]);
  const layout = resolveLayout(style, props.title);
  const area = layout.video;

  return (
    <AbsoluteFill style={{ backgroundColor: style.frame.barColor }}>
      {/* Video layer */}
      <div style={{ position: "absolute", left: 0, top: area.top, width: area.width, height: area.height, overflow: "hidden", backgroundColor: "#000" }}>
        {timeline.segments.map((seg, i) => (
          <Sequence key={clips[i].id} from={seg.startFrame} durationInFrames={seg.durationInFrames} premountFor={fps}>
            <ClipLayer clip={clips[i]} style={style} area={area} index={i} />
          </Sequence>
        ))}
        {style.frame.videoDim > 0 ? <AbsoluteFill style={{ backgroundColor: `rgba(0,0,0,${style.frame.videoDim})` }} /> : null}
      </div>

      {/* Captions (per clip, source-time aligned) */}
      {timeline.segments.map((seg, i) =>
        style.captions.enabled && clips[i].captions?.length ? (
          <Sequence key={"cap" + clips[i].id} from={seg.startFrame} durationInFrames={seg.durationInFrames}>
            <CaptionLayer clip={clips[i]} style={style} />
          </Sequence>
        ) : null,
      )}

      {/* Persistent overlays */}
      <RankLayer props={props} segments={timeline.segments} shift={layout.rankShift} />
      <TitleBlock title={props.title} />
      {style.watermark.enabled && style.watermark.text ? <Watermark style={style} /> : null}
      <TransitionFlash props={props} segments={timeline.segments} />

      {/* Audio */}
      <MusicLayer props={props} segments={timeline.segments} total={timeline.durationInFrames} />
      <SfxLayer props={props} segments={timeline.segments} />
    </AbsoluteFill>
  );
};

/* ------------------------------ geometry ------------------------------ */

/** Size + offset of a video inside the area for the given crop config. */
export function videoBox(clip: Pick<CompositionClip, "crop" | "width" | "height">, area: { width: number; height: number }) {
  const vw = clip.width || 1080;
  const vh = clip.height || 1920;
  const cover = Math.max(area.width / vw, area.height / vh);
  const contain = Math.min(area.width / vw, area.height / vh);
  const base = clip.crop.mode === "fit" ? contain : cover;
  const scale = base * (clip.crop.mode === "fit" ? 1 : Math.max(1, clip.crop.scale));
  const w = vw * scale;
  const h = vh * scale;
  const slackX = Math.max(Math.abs(w - area.width) / 2, clip.crop.mode === "fit" ? area.width * 0.2 : 0);
  const slackY = Math.max(Math.abs(h - area.height) / 2, clip.crop.mode === "fit" ? area.height * 0.2 : 0);
  const left = (area.width - w) / 2 - clip.crop.x * slackX;
  const top = (area.height - h) / 2 - clip.crop.y * slackY;
  return { left, top, width: w, height: h };
}

/* ------------------------------ clip layer ------------------------------ */

const ClipLayer: React.FC<{ clip: CompositionClip; style: GlobalStyle; area: { width: number; height: number }; index: number }> = ({
  clip,
  style,
  area,
  index,
}) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const box = videoBox(clip, area);
  const t = style.transition;
  const d = Math.max(1, Math.round((t.durationMs / 1000) * fps));
  let transform = "";
  let opacity = 1;
  if (index > 0 && frame < d) {
    const p = frame / d;
    if (t.type === "zoom") transform = `scale(${interpolate(p, [0, 1], [1.35, 1])})`;
    if (t.type === "swipe") transform = `translateX(${interpolate(p, [0, 1], [100, 0])}%)`;
    if (t.type === "fade") opacity = p;
  }
  if (!clip.src) return null;
  // In the editor preview a missing/unplayable file must not crash the player;
  // the server render should fail loudly instead.
  const onError = getRemotionEnvironment().isPlayer ? () => "fail" as const : undefined;
  const trimBefore = Math.round(clip.trimStart * fps);
  const trimAfter = Math.round(clip.trimEnd * fps);
  return (
    <AbsoluteFill style={{ transform, opacity }}>
      {clip.crop.mode === "fit" ? (
        <AbsoluteFill style={{ filter: "blur(40px) brightness(0.55)", transform: "scale(1.2)" }}>
          <Video src={clip.src} trimBefore={trimBefore} trimAfter={trimAfter} muted onError={onError} objectFit="cover" style={{ width: "100%", height: "100%" }} />
        </AbsoluteFill>
      ) : null}
      <Video
        src={clip.src}
        objectFit="fill"
        trimBefore={trimBefore}
        trimAfter={trimAfter}
        volume={clip.hasAudio ? clip.volume : 0}
        muted={!clip.hasAudio || clip.volume <= 0}
        onError={onError}
        style={{ position: "absolute", left: box.left, top: box.top, width: box.width, height: box.height, maxWidth: "none" }}
      />
    </AbsoluteFill>
  );
};

/* ------------------------------ title ------------------------------ */

export const TitleBlock: React.FC<{ title: TitleConfig }> = ({ title }) => {
  const lines = tokensToLines(title.tokens);
  return (
    <div
      style={{
        position: "absolute",
        left: title.x * 1080,
        top: title.y * 1920,
        transform: "translateX(-50%)",
        width: title.maxWidth * 1080,
        textAlign: title.align,
        fontFamily: fontCss(title.fontFamily),
        fontWeight: closestWeight(title.fontFamily, title.fontWeight),
        fontSize: title.fontSize,
        lineHeight: title.lineHeight,
        letterSpacing: `${title.letterSpacing}em`,
        textTransform: title.uppercase ? "uppercase" : "none",
        color: title.baseColor,
        ...effectStyle(title),
      }}
    >
      {lines.map((line, i) => (
        <div key={i} style={{ whiteSpace: "pre-wrap" }}>
          {line.length === 0 ? " " : null}
          {line.map((t, j) => (
            <span key={j} style={{ color: t.color ?? title.baseColor }}>
              {t.text}
              {j < line.length - 1 ? " " : ""}
            </span>
          ))}
        </div>
      ))}
    </div>
  );
};

/* ------------------------------ ranks ------------------------------ */

function rankColor(style: GlobalStyle, rank: number) {
  const c = style.clipTitle.rankColors;
  return rank === 1 ? c[0] : rank === 2 ? c[1] : rank === 3 ? c[2] : c[3];
}

const RankLayer: React.FC<{ props: CompositionProps; segments: ReturnType<typeof computeTimeline>["segments"]; shift: number }> = ({ props, segments, shift }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const { style, clips } = props;
  const ct = style.clipTitle;
  const current = segmentAtFrame(segments, frame);
  if (!clips.length || !current) return null;

  const textBase: React.CSSProperties = {
    fontFamily: fontCss(ct.fontFamily),
    fontWeight: closestWeight(ct.fontFamily, ct.fontWeight),
    textTransform: ct.uppercase ? "uppercase" : "none",
    ...effectStyle(ct),
  };

  if (style.rankLayout === "list") {
    const n = clips.length;
    // Keep the list inside the video area for long lists.
    const spacing = Math.min(ct.listSpacing, 0.66 / n);
    const shrink = spacing / ct.listSpacing;
    const rankSize = ct.rankFontSize * Math.max(0.6, shrink);
    const titleSize = ct.fontSize * Math.max(0.7, shrink);
    const ranks = Array.from({ length: n }, (_, i) => i + 1);
    return (
      <AbsoluteFill>
        {ranks.map((rank) => {
          const segIdx = segments.findIndex((s) => s.rank === rank);
          const seg = segments[segIdx];
          const clip = clips[segIdx];
          const revealed = seg && frame >= seg.startFrame;
          const since = seg ? frame - seg.startFrame : -1;
          const y = (ct.y + shift + (rank - 1) * spacing) * 1920;
          return (
            <div key={rank} style={{ position: "absolute", left: ct.x * 1080, top: y, display: "flex", alignItems: "center", gap: 22, transform: "translateY(-50%)", maxWidth: 1080 * (0.96 - ct.x) }}>
              <div style={{ ...textBase, fontSize: rankSize, color: rankColor(style, rank), lineHeight: 1, minWidth: rankSize * 0.95 }}>{rank}.</div>
              {revealed && clip?.title ? (
                <div
                  style={{
                    ...textBase,
                    fontSize: titleSize,
                    lineHeight: 1.05,
                    color: clip.titleColor ?? ct.color,
                    transformOrigin: "left center",
                    ...animationStyle(ct.animation, since, fps),
                  }}
                >
                  {clip.title}
                </div>
              ) : null}
            </div>
          );
        })}
      </AbsoluteFill>
    );
  }

  const clip = clips[current.index];
  const since = frame - current.startFrame;
  const anim = animationStyle(ct.animation, since, fps);
  if (style.rankLayout === "badge") {
    return (
      <div style={{ position: "absolute", left: ct.x * 1080, top: ct.y * 1920, transform: "translate(-50%, -50%)", width: 1000, textAlign: "center" }}>
        <div style={{ ...anim }}>
          <div style={{ ...textBase, fontSize: ct.rankFontSize * 1.5, color: rankColor(style, current.rank), lineHeight: 1 }}>#{current.rank}</div>
          {clip.title ? <div style={{ ...textBase, fontSize: ct.fontSize * 1.15, color: clip.titleColor ?? ct.color, lineHeight: 1.08, marginTop: 10 }}>{clip.title}</div> : null}
        </div>
      </div>
    );
  }
  // inline
  return (
    <div style={{ position: "absolute", left: ct.x * 1080, top: ct.y * 1920, transform: "translate(-50%, -50%)", width: 1000, textAlign: "center" }}>
      <div style={{ ...anim, ...textBase, fontSize: ct.fontSize * 1.2, lineHeight: 1.1 }}>
        <span style={{ color: rankColor(style, current.rank) }}>#{current.rank} </span>
        <span style={{ color: clip.titleColor ?? ct.color }}>{clip.title}</span>
      </div>
    </div>
  );
};

/* ------------------------------ captions ------------------------------ */

const CaptionLayer: React.FC<{ clip: CompositionClip; style: GlobalStyle }> = ({ clip, style }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const cs = style.captions;
  const groups = useMemo(() => groupCaptions(clip.captions ?? [], cs.mode), [clip.captions, cs.mode]);
  const t = clip.trimStart + frame / fps;
  const hit = captionAt(groups, t);
  if (!hit) return null;
  const since = Math.round((t - (cs.mode === "word" ? hit.group.words[hit.wordIndex].start : hit.group.start)) * fps);
  const text: React.CSSProperties = {
    fontFamily: fontCss(cs.fontFamily),
    fontWeight: closestWeight(cs.fontFamily, cs.fontWeight),
    fontSize: cs.mode === "subtitle" ? cs.fontSize * 0.7 : cs.fontSize,
    textTransform: cs.uppercase ? "uppercase" : "none",
    color: cs.color,
    lineHeight: 1.1,
    ...effectStyle(cs),
  };
  return (
    <div style={{ position: "absolute", left: cs.x * 1080, top: cs.y * 1920, transform: "translate(-50%, -50%)", width: 980, textAlign: "center" }}>
      <div style={{ ...text, ...animationStyle(cs.animation, since, fps) }}>
        {hit.group.words.map((w, i) => (
          <span key={i} style={{ color: i === hit.wordIndex && cs.mode !== "subtitle" ? cs.activeColor : cs.color }}>
            {w.word}
            {i < hit.group.words.length - 1 ? " " : ""}
          </span>
        ))}
      </div>
    </div>
  );
};

/* ------------------------------ watermark ------------------------------ */

const Watermark: React.FC<{ style: GlobalStyle }> = ({ style }) => {
  const w = style.watermark;
  return (
    <div
      style={{
        position: "absolute",
        left: 0,
        width: 1080,
        top: w.y * 1920,
        transform: "translateY(-50%)",
        textAlign: "center",
        fontFamily: fontCss(w.fontFamily),
        fontWeight: closestWeight(w.fontFamily, 800),
        fontSize: w.fontSize,
        color: w.color,
        lineHeight: 1,
        ...effectStyle(w),
      }}
    >
      {w.text}
    </div>
  );
};

/* ------------------------------ transitions ------------------------------ */

const TransitionFlash: React.FC<{ props: CompositionProps; segments: ReturnType<typeof computeTimeline>["segments"] }> = ({ props, segments }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  if (props.style.transition.type !== "flash") return null;
  const d = Math.max(1, Math.round((props.style.transition.durationMs / 1000) * fps));
  const seg = segments.find((s, i) => i > 0 && frame >= s.startFrame && frame < s.startFrame + d);
  if (!seg) return null;
  const opacity = interpolate(frame - seg.startFrame, [0, d], [0.95, 0]);
  return <AbsoluteFill style={{ backgroundColor: "#FFFFFF", opacity, pointerEvents: "none" }} />;
};

/* ------------------------------ audio ------------------------------ */

const MusicLayer: React.FC<{ props: CompositionProps; segments: ReturnType<typeof computeTimeline>["segments"]; total: number }> = ({ props, segments, total }) => {
  const { fps } = useVideoConfig();
  const m = props.music;
  // Speech intervals (global frames) from caption words; clips with audio but no
  // transcript are treated as speech so music never drowns them out.
  const speech = useMemo(() => {
    const iv: [number, number][] = [];
    segments.forEach((s, i) => {
      const c = props.clips[i];
      if (!c.hasAudio || c.volume <= 0) return;
      if (c.captions?.length) {
        for (const w of c.captions) {
          const a = s.startFrame + Math.round((w.start - c.trimStart) * fps);
          const b = s.startFrame + Math.round((w.end - c.trimStart) * fps);
          iv.push([Math.max(s.startFrame, a), Math.min(s.startFrame + s.durationInFrames, b)]);
        }
      } else iv.push([s.startFrame, s.startFrame + s.durationInFrames]);
    });
    return iv;
  }, [segments, props.clips, fps]);
  if (!m.enabled || !m.src) return null;
  const ramp = Math.round(fps * 0.2);
  const volumeAt = (f: number) => {
    let duck = 0;
    for (const [a, b] of speech) {
      if (f >= a - ramp && f <= b + ramp) {
        const d = f < a ? 1 - (a - f) / ramp : f > b ? 1 - (f - b) / ramp : 1;
        duck = Math.max(duck, d);
      }
    }
    const v = m.volume + (Math.min(m.duckTo, m.volume) - m.volume) * duck;
    const fin = m.fadeIn > 0 ? Math.min(1, f / (m.fadeIn * fps)) : 1;
    const fout = m.fadeOut > 0 ? Math.min(1, (total - f) / (m.fadeOut * fps)) : 1;
    return Math.max(0, v * fin * fout);
  };
  return <Audio src={m.src} loop volume={volumeAt} />;
};

const SfxLayer: React.FC<{ props: CompositionProps; segments: ReturnType<typeof computeTimeline>["segments"] }> = ({ props, segments }) => {
  const { fps } = useVideoConfig();
  const sfx = props.style.sfx;
  if (!sfx.enabled) return null;
  return (
    <>
      {segments.map((s, i) => (
        <React.Fragment key={s.clipId}>
          {sfx.rankReveal !== "none" ? (
            <Sequence from={s.startFrame} durationInFrames={Math.round(fps * 1.2)}>
              <Audio src={assetUrl(`sfx/${sfx.rankReveal}.wav`)} volume={sfx.volume} />
            </Sequence>
          ) : null}
          {i > 0 && sfx.transition !== "none" ? (
            <Sequence from={Math.max(0, s.startFrame - 3)} durationInFrames={Math.round(fps * 1.2)}>
              <Audio src={assetUrl(`sfx/${sfx.transition}.wav`)} volume={sfx.volume * 0.8} />
            </Sequence>
          ) : null}
        </React.Fragment>
      ))}
    </>
  );
};

