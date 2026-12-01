import { retokenize } from "./title";
import type { ClipDoc, GlobalStyle, MusicConfig, ProjectDoc, TemplateId, TitleConfig } from "./types";

export const FONT_FAMILIES = ["Montserrat", "Anton", "Bebas Neue", "Oswald", "Inter", "Bangers", "Poppins"] as const;

export const COLOR_SWATCHES = [
  "#FFFFFF", "#FF2D2D", "#FFD400", "#2EE86B", "#2FA8FF", "#FF7A00", "#C04BFF", "#FF4FB8", "#000000",
];

export const TITLE_PRESETS: { id: string; label: string; base: string; accent: string; stroke: string }[] = [
  { id: "white-red", label: "White + Red", base: "#FFFFFF", accent: "#FF2D2D", stroke: "#000000" },
  { id: "white-yellow", label: "White + Yellow", base: "#FFFFFF", accent: "#FFD400", stroke: "#000000" },
  { id: "white-green", label: "White + Green", base: "#FFFFFF", accent: "#2EE86B", stroke: "#000000" },
  { id: "white-blue", label: "White + Blue", base: "#FFFFFF", accent: "#2FA8FF", stroke: "#000000" },
  { id: "black-yellow", label: "Black + Yellow", base: "#111111", accent: "#FFD400", stroke: "#FFFFFF" },
];

export const CAPTION_PRESETS: {
  id: string;
  label: string;
  patch: Partial<GlobalStyle["captions"]>;
}[] = [
  { id: "classic", label: "Classic White", patch: { color: "#FFFFFF", activeColor: "#FFFFFF", strokeColor: "#000000", strokeWidth: 8, shadow: true, fontFamily: "Montserrat", fontWeight: 800 } },
  { id: "yellow", label: "White + Yellow Active", patch: { color: "#FFFFFF", activeColor: "#FFD400", strokeColor: "#000000", strokeWidth: 10, shadow: true, fontFamily: "Montserrat", fontWeight: 900 } },
  { id: "green", label: "White + Green Active", patch: { color: "#FFFFFF", activeColor: "#2EE86B", strokeColor: "#000000", strokeWidth: 10, shadow: true, fontFamily: "Montserrat", fontWeight: 900 } },
  { id: "red", label: "White + Red Active", patch: { color: "#FFFFFF", activeColor: "#FF2D2D", strokeColor: "#000000", strokeWidth: 10, shadow: true, fontFamily: "Montserrat", fontWeight: 900 } },
  { id: "bold-bw", label: "Bold Black/White", patch: { color: "#000000", activeColor: "#000000", strokeColor: "#FFFFFF", strokeWidth: 12, shadow: false, fontFamily: "Anton", fontWeight: 400 } },
  { id: "minimal", label: "Minimal", patch: { color: "#FFFFFF", activeColor: "#FFFFFF", strokeColor: "#000000", strokeWidth: 0, shadow: true, fontFamily: "Inter", fontWeight: 600 } },
];

const RANK_GOLD: [string, string, string, string] = ["#FFC81E", "#D9DDE3", "#E5892B", "#FFFFFF"];

export const DEFAULT_STYLE: GlobalStyle = {
  templateId: "viral-red",
  frame: { mode: "bars", topBarHeight: 0.17, bottomBarHeight: 0.075, barColor: "#000000", videoDim: 0 },
  rankLayout: "list",
  clipTitle: {
    fontFamily: "Montserrat",
    fontWeight: 800,
    fontSize: 56,
    rankFontSize: 104,
    color: "#FFFFFF",
    rankColors: RANK_GOLD,
    uppercase: false,
    animation: "pop",
    strokeWidth: 10,
    strokeColor: "#000000",
    shadow: true,
    x: 0.06,
    y: 0.235,
    listSpacing: 0.075,
  },
  captions: {
    enabled: true,
    mode: "word",
    fontFamily: "Montserrat",
    fontWeight: 900,
    fontSize: 92,
    color: "#FFFFFF",
    activeColor: "#FFD400",
    uppercase: true,
    animation: "pop",
    strokeWidth: 10,
    strokeColor: "#000000",
    shadow: true,
    x: 0.5,
    y: 0.68,
  },
  watermark: {
    enabled: true,
    text: "@yourhandle",
    fontFamily: "Montserrat",
    fontSize: 64,
    color: "#FF2D2D",
    strokeWidth: 6,
    strokeColor: "#FFFFFF",
    shadow: false,
    y: 0.962,
  },
  transition: { type: "cut", durationMs: 200 },
  sfx: { enabled: true, rankReveal: "pop", transition: "none", volume: 0.6 },
};

export const DEFAULT_TITLE_TEXT = "Ranking the Most\nTERRIFYING Cliff Jumps";

export function defaultTitle(text = DEFAULT_TITLE_TEXT): TitleConfig {
  const tokens = retokenize(text, []);
  // Reference look: second line accent colors.
  const colored = tokens.map((t) =>
    t.text === "TERRIFYING" ? { ...t, color: "#FF3B1F" } : t.text === "Cliff" || t.text === "Jumps" ? { ...t, color: "#FFE600" } : t,
  );
  return {
    text,
    tokens: colored,
    fontFamily: "Montserrat",
    fontSize: 74,
    fontWeight: 800,
    align: "center",
    lineHeight: 1.12,
    letterSpacing: 0,
    uppercase: false,
    baseColor: "#FFFFFF",
    accentColor: "#FF2D2D",
    shadow: true,
    strokeWidth: 0,
    strokeColor: "#000000",
    x: 0.5,
    y: 0.06,
    maxWidth: 0.94,
  };
}

/**
 * Where TikTok, YouTube Shorts and Instagram Reels draw their own buttons and
 * text over a 9:16 video (normalized). Defaults keep the title, ranks and
 * captions out of these areas.
 */
export const PLATFORM_UI = { top: 0.08, bottom: 0.2, right: 0.15, rightFrom: 0.4 } as const;

/** Positions that keep every important element clear of platform UI. */
export const SAFE_LAYOUT = {
  titleY: 0.06,
  topBarHeight: 0.17,
  ranks: { list: { x: 0.06, y: 0.235, listSpacing: 0.075 }, badge: { x: 0.5, y: 0.34 }, inline: { x: 0.5, y: 0.26 } },
  captionsY: 0.68,
} as const;

export const DEFAULT_MUSIC: MusicConfig = {
  enabled: false,
  assetId: null,
  mediaKey: null,
  name: null,
  duration: 0,
  volume: 0.2,
  duckTo: 0.08,
  fadeIn: 1,
  fadeOut: 1.5,
};

export function emptyClip(id: string): ClipDoc {
  return {
    id,
    title: "",
    titleColor: null,
    sourceType: "upload",
    sourceUrl: null,
    mediaKey: null,
    proxyKey: null,
    thumbnailKey: null,
    filmstripKey: null,
    sourceDuration: 0,
    width: 0,
    height: 0,
    hasAudio: false,
    trimStart: 0,
    trimEnd: 0,
    crop: { mode: "fill", scale: 1, x: 0, y: 0 },
    volume: 1,
    status: "ready",
    error: null,
    captions: { enabled: true, status: "none", words: [], error: null },
  };
}

/** A clip slot with no media yet. */
export function isEmptySlot(c: ClipDoc): boolean {
  return !c.mediaKey && c.status === "ready";
}

export function newProjectDoc(id: string, name: string): ProjectDoc {
  return {
    id,
    name,
    ordering: "countdown",
    title: defaultTitle("Ranking the Most\nINSANE Moments"),
    style: structuredClone(DEFAULT_STYLE),
    music: { ...DEFAULT_MUSIC },
    clips: [],
  };
}

/* ------------------------------ templates ------------------------------ */

export interface Template {
  id: Exclude<TemplateId, "custom">;
  label: string;
  description: string;
  swatch: string[];
  apply: (style: GlobalStyle, title: TitleConfig) => { style: GlobalStyle; title: TitleConfig };
}

function base(): GlobalStyle {
  return structuredClone(DEFAULT_STYLE);
}

/** Recolor accent words: any token with an explicit color gets the new accent. */
function recolorAccents(title: TitleConfig, accent: string, second?: string): TitleConfig {
  let n = 0;
  return {
    ...title,
    accentColor: accent,
    tokens: title.tokens.map((t) => {
      if (!t.color) return t;
      const c = second && n++ > 0 ? second : accent;
      return { ...t, color: c };
    }),
  };
}

export const TEMPLATES: Template[] = [
  {
    id: "viral-red",
    label: "Viral Red",
    description: "White title, red accents, bold word captions, gold/silver/bronze ranks",
    swatch: ["#000000", "#FFFFFF", "#FF2D2D", "#FFC81E"],
    apply: (_s, title) => {
      const style = base();
      style.watermark.text = _s.watermark.text;
      style.watermark.enabled = _s.watermark.enabled;
      return { style, title: { ...recolorAccents(title, "#FF2D2D"), fontFamily: "Montserrat", fontWeight: 800, baseColor: "#FFFFFF", uppercase: false, strokeWidth: 0, shadow: true } };
    },
  },
  {
    id: "sports",
    label: "Sports",
    description: "Condensed bold type, white/yellow accents",
    swatch: ["#0B0F1A", "#FFFFFF", "#FFD400", "#2FA8FF"],
    apply: (s, title) => {
      const style = base();
      style.templateId = "sports";
      style.watermark.text = s.watermark.text;
      style.watermark.enabled = s.watermark.enabled;
      style.frame.barColor = "#0B0F1A";
      style.clipTitle = { ...style.clipTitle, fontFamily: "Anton", fontWeight: 400, fontSize: 62, rankFontSize: 116, uppercase: true, rankColors: ["#FFD400", "#FFFFFF", "#FFFFFF", "#FFFFFF"] };
      style.captions = { ...style.captions, fontFamily: "Anton", fontWeight: 400, fontSize: 104, activeColor: "#FFD400" };
      style.watermark = { ...style.watermark, fontFamily: "Anton", color: "#FFD400", strokeColor: "#000000" };
      style.transition = { type: "swipe", durationMs: 250 };
      style.sfx.transition = "whoosh";
      return { style, title: { ...recolorAccents(title, "#FFD400"), fontFamily: "Anton", fontWeight: 400, uppercase: true, baseColor: "#FFFFFF", fontSize: 82 } };
    },
  },
  {
    id: "clean",
    label: "Clean",
    description: "White typography, subtle shadow, minimal motion",
    swatch: ["#111111", "#FFFFFF", "#DADADA", "#8A8A8A"],
    apply: (s, title) => {
      const style = base();
      style.templateId = "clean";
      style.watermark.text = s.watermark.text;
      style.watermark.enabled = s.watermark.enabled;
      style.frame.barColor = "#111111";
      style.clipTitle = { ...style.clipTitle, fontFamily: "Inter", fontWeight: 700, strokeWidth: 0, shadow: true, animation: "fade", rankColors: ["#FFFFFF", "#FFFFFF", "#FFFFFF", "#FFFFFF"] };
      style.captions = { ...style.captions, fontFamily: "Inter", fontWeight: 700, fontSize: 76, strokeWidth: 0, activeColor: "#FFFFFF", animation: "fade", mode: "phrase", uppercase: false };
      style.watermark = { ...style.watermark, fontFamily: "Inter", color: "#FFFFFF", strokeWidth: 0, fontSize: 48 };
      style.transition = { type: "fade", durationMs: 300 };
      style.sfx = { ...style.sfx, rankReveal: "none" };
      return { style, title: { ...recolorAccents(title, "#BDBDBD"), fontFamily: "Inter", fontWeight: 800, baseColor: "#FFFFFF", strokeWidth: 0 } };
    },
  },
  {
    id: "meme",
    label: "Meme",
    description: "Huge outlined type, punchy animations",
    swatch: ["#FFFFFF", "#000000", "#FFD400", "#FF2D2D"],
    apply: (s, title) => {
      const style = base();
      style.templateId = "meme";
      style.watermark.text = s.watermark.text;
      style.watermark.enabled = s.watermark.enabled;
      style.frame.barColor = "#FFFFFF";
      style.rankLayout = "badge";
      style.clipTitle = { ...style.clipTitle, fontFamily: "Bangers", fontWeight: 400, fontSize: 92, rankFontSize: 180, strokeWidth: 14, animation: "bounce", uppercase: true, x: 0.5, y: 0.34 };
      style.captions = { ...style.captions, fontFamily: "Bangers", fontWeight: 400, fontSize: 120, strokeWidth: 14, activeColor: "#FFD400", animation: "bounce" };
      style.watermark = { ...style.watermark, fontFamily: "Bangers", color: "#000000", strokeWidth: 0 };
      style.transition = { type: "zoom", durationMs: 250 };
      style.sfx.rankReveal = "hit";
      return { style, title: { ...recolorAccents(title, "#FF2D2D"), fontFamily: "Bangers", fontWeight: 400, baseColor: "#000000", fontSize: 92, uppercase: true, shadow: false } };
    },
  },
  {
    id: "neon",
    label: "Neon",
    description: "White text, bright accent, dark overlay",
    swatch: ["#07060D", "#FFFFFF", "#00F0FF", "#FF2BD6"],
    apply: (s, title) => {
      const style = base();
      style.templateId = "neon";
      style.watermark.text = s.watermark.text;
      style.watermark.enabled = s.watermark.enabled;
      style.frame.barColor = "#07060D";
      style.frame.videoDim = 0.25;
      style.clipTitle = { ...style.clipTitle, fontFamily: "Poppins", fontWeight: 800, strokeWidth: 0, shadow: true, rankColors: ["#00F0FF", "#FF2BD6", "#B6FF3B", "#FFFFFF"] };
      style.captions = { ...style.captions, fontFamily: "Poppins", fontWeight: 800, strokeWidth: 0, activeColor: "#00F0FF" };
      style.watermark = { ...style.watermark, fontFamily: "Poppins", color: "#00F0FF", strokeWidth: 0, shadow: true };
      style.transition = { type: "flash", durationMs: 180 };
      style.sfx.transition = "whoosh";
      return { style, title: { ...recolorAccents(title, "#00F0FF", "#FF2BD6"), fontFamily: "Poppins", fontWeight: 800, baseColor: "#FFFFFF", strokeWidth: 0 } };
    },
  },
];
