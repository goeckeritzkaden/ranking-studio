/**
 * Core document model for a ranking video.
 *
 * The SAME data drives the in-browser preview (@remotion/player) and the
 * server render (@remotion/renderer). All positions are normalized (0–1)
 * relative to the 1080×1920 canvas so layout is resolution independent.
 * All font sizes are expressed in canvas pixels (1080-wide reference).
 */

export type Align = "left" | "center" | "right";

export interface TitleToken {
  /** A single word, or "\n" for a line break. */
  text: string;
  /** Explicit color for this word. null → use the title's base color. */
  color: string | null;
}

export interface TextEffects {
  shadow: boolean;
  strokeWidth: number; // canvas px
  strokeColor: string;
}

export interface TitleConfig extends TextEffects {
  text: string;
  tokens: TitleToken[];
  fontFamily: FontFamilyId;
  fontSize: number;
  fontWeight: number;
  align: Align;
  lineHeight: number;
  letterSpacing: number; // em
  uppercase: boolean;
  baseColor: string;
  accentColor: string;
  /** Normalized center position of the title block. */
  x: number;
  y: number;
  /** Max width as a fraction of canvas width. */
  maxWidth: number;
}

export type FontFamilyId =
  | "Montserrat"
  | "Anton"
  | "Bebas Neue"
  | "Oswald"
  | "Inter"
  | "Bangers"
  | "Poppins";

export type TextAnimation = "none" | "pop" | "bounce" | "fade" | "slideUp" | "scaleIn";

/** How the rank + clip title are displayed. */
export type RankLayout =
  /** Persistent 1..N list on the side; titles stay once revealed (classic). */
  | "list"
  /** One big "#N" badge with the clip title stacked below it. */
  | "badge"
  /** "#N TITLE" on a single line. */
  | "inline";

export interface ClipTitleStyle extends TextEffects {
  fontFamily: FontFamilyId;
  fontWeight: number;
  /** Size of the clip title text. */
  fontSize: number;
  /** Size of the rank numbers. */
  rankFontSize: number;
  color: string;
  /** Rank colors: [#1, #2, #3, everything else]. */
  rankColors: [string, string, string, string];
  uppercase: boolean;
  animation: TextAnimation;
  /** Normalized anchor. For "list": top-left of the list. For others: center. */
  x: number;
  y: number;
  /** Vertical spacing between list rows (normalized). */
  listSpacing: number;
}

export type CaptionMode = "word" | "phrase" | "subtitle";

export interface CaptionStyle extends TextEffects {
  enabled: boolean;
  mode: CaptionMode;
  fontFamily: FontFamilyId;
  fontWeight: number;
  fontSize: number;
  color: string;
  activeColor: string;
  uppercase: boolean;
  animation: TextAnimation;
  x: number;
  y: number;
}

export interface FrameStyle {
  /** "bars": black bars top & bottom (title sits in the top bar). */
  mode: "bars" | "fullbleed";
  topBarHeight: number; // normalized
  bottomBarHeight: number; // normalized
  barColor: string;
  /** Darken the video slightly (used by the Neon template). */
  videoDim: number; // 0..0.8
}

export interface WatermarkStyle extends TextEffects {
  enabled: boolean;
  text: string;
  fontFamily: FontFamilyId;
  fontSize: number;
  color: string;
  y: number;
}

export type TransitionType = "cut" | "flash" | "zoom" | "swipe" | "fade";

export interface GlobalStyle {
  templateId: TemplateId;
  frame: FrameStyle;
  rankLayout: RankLayout;
  clipTitle: ClipTitleStyle;
  captions: CaptionStyle;
  watermark: WatermarkStyle;
  transition: { type: TransitionType; durationMs: number };
  sfx: { enabled: boolean; rankReveal: SfxId | "none"; transition: SfxId | "none"; volume: number };
}

export type SfxId = "pop" | "whoosh" | "ding" | "hit";

export type TemplateId = "viral-red" | "sports" | "clean" | "meme" | "neon" | "custom";

export type Ordering = "countdown" | "countup";

export interface CropConfig {
  mode: "fill" | "fit" | "crop";
  /** Extra zoom on top of the mode's base scale (1 = none). */
  scale: number;
  /** Normalized offset of the video's focal point (-1..1, 0 = centered). */
  x: number;
  y: number;
}

export interface CaptionWord {
  word: string;
  /** Seconds, relative to the SOURCE video (not the trimmed clip). */
  start: number;
  end: number;
}

export type MediaStatus = "uploading" | "processing" | "transcribing" | "ready" | "failed";

export interface ClipDoc {
  id: string;
  title: string;
  /** Optional per-clip override of the clip-title color. */
  titleColor: string | null;
  sourceType: "upload" | "url" | "demo";
  sourceUrl: string | null;
  /** Storage key of the normalized/original media (render quality). */
  mediaKey: string | null;
  /** Storage key of the low-res proxy used by the editor preview. */
  proxyKey: string | null;
  thumbnailKey: string | null;
  /** Thumbnail strip for the trim timeline. */
  filmstripKey: string | null;
  sourceDuration: number;
  width: number;
  height: number;
  hasAudio: boolean;
  trimStart: number;
  trimEnd: number;
  crop: CropConfig;
  volume: number; // 0..1
  status: MediaStatus;
  error: string | null;
  /** Processing progress while status is "processing": 0..1, or -1 = waiting in line. */
  progress?: number | null;
  captions: {
    enabled: boolean;
    status: "none" | "pending" | "ready" | "failed" | "unavailable";
    words: CaptionWord[];
    error: string | null;
  };
}

export interface MusicConfig {
  enabled: boolean;
  assetId: string | null;
  mediaKey: string | null;
  name: string | null;
  duration: number;
  volume: number; // 0..1
  duckTo: number; // volume while speech is present
  fadeIn: number; // seconds
  fadeOut: number; // seconds
}

export interface ProjectDoc {
  id: string;
  name: string;
  ordering: Ordering;
  title: TitleConfig;
  style: GlobalStyle;
  music: MusicConfig;
  clips: ClipDoc[];
}

/* ------------------------------------------------------------------ */
/* Composition input: what Remotion actually receives.                  */
/* ------------------------------------------------------------------ */

export interface CompositionClip {
  id: string;
  rank: number;
  src: string | null;
  trimStart: number;
  trimEnd: number;
  title: string;
  titleColor: string | null;
  crop: CropConfig;
  volume: number;
  hasAudio: boolean;
  width: number;
  height: number;
  captions: CaptionWord[] | null;
}

export interface CompositionProps {
  width: number;
  height: number;
  fps: number;
  title: TitleConfig;
  style: GlobalStyle;
  music: { src: string | null; volume: number; duckTo: number; fadeIn: number; fadeOut: number; enabled: boolean };
  clips: CompositionClip[];
  [key: string]: unknown;
}

export const VIDEO_WIDTH = 1080;
export const VIDEO_HEIGHT = 1920;
export const VIDEO_FPS = 30;
