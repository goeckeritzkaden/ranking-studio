import path from "node:path";
import { z } from "zod";
import { FONT_FAMILIES } from "@/lib/composition/templates";
import { MAX_CLIPS } from "@/lib/composition/timeline";

/* -------------------------- uploads -------------------------- */

export const VIDEO_TYPES: Record<string, string[]> = {
  "video/mp4": [".mp4", ".m4v"],
  "video/quicktime": [".mov"],
  "video/webm": [".webm"],
};
export const AUDIO_TYPES: Record<string, string[]> = {
  "audio/mpeg": [".mp3"],
  "audio/mp4": [".m4a"],
  "audio/x-m4a": [".m4a"],
  "audio/wav": [".wav"],
  "audio/x-wav": [".wav"],
  "audio/aac": [".aac"],
  "audio/ogg": [".ogg"],
};

/** Validate declared MIME type, extension, and size. Content is verified again by ffprobe. */
export function validateUpload(
  kind: "video" | "audio",
  fileName: string,
  mime: string,
  size: number,
  maxBytes: number,
): { ok: true; ext: string } | { ok: false; error: string } {
  const table = kind === "video" ? VIDEO_TYPES : AUDIO_TYPES;
  const ext = path.extname(fileName || "").toLowerCase();
  const allowedExts = Object.values(table).flat();
  if (!allowedExts.includes(ext))
    return { ok: false, error: kind === "video" ? "Unsupported file type. Please upload an MP4, MOV, or WebM video." : "Unsupported audio type. Please upload MP3, M4A, WAV, AAC or OGG." };
  if (mime && table[mime] && !table[mime].includes(ext) && !(mime === "video/mp4" && ext === ".mov"))
    return { ok: false, error: "The file extension does not match its type." };
  if (mime && !table[mime] && mime !== "application/octet-stream")
    return { ok: false, error: `Unsupported file type (${mime}).` };
  if (!Number.isFinite(size) || size <= 0) return { ok: false, error: "The file is empty." };
  if (size > maxBytes) return { ok: false, error: `File is too large. The limit is ${Math.round(maxBytes / 1024 / 1024)} MB.` };
  return { ok: true, ext };
}

/* -------------------------- project document -------------------------- */

const color = z.string().regex(/^#[0-9a-fA-F]{3,8}$/);
const unit = z.number().finite().min(-0.5).max(1.5);
const font = z.enum(FONT_FAMILIES);
const anim = z.enum(["none", "pop", "bounce", "fade", "slideUp", "scaleIn"]);
const effects = { shadow: z.boolean(), strokeWidth: z.number().min(0).max(40), strokeColor: color };
const id = z.string().regex(/^[A-Za-z0-9_-]{4,64}$/);
const key = z.string().max(400).nullable();

const word = z.object({ word: z.string().max(80), start: z.number().min(0).max(36000), end: z.number().min(0).max(36000) });

const clip = z.object({
  id,
  title: z.string().max(200),
  titleColor: color.nullable(),
  sourceType: z.enum(["upload", "url", "demo"]),
  sourceUrl: z.string().max(2000).nullable(),
  mediaKey: key,
  proxyKey: key,
  thumbnailKey: key,
  filmstripKey: key,
  sourceDuration: z.number().min(0),
  width: z.number().min(0),
  height: z.number().min(0),
  hasAudio: z.boolean(),
  trimStart: z.number().min(0).max(36000),
  trimEnd: z.number().min(0).max(36000),
  crop: z.object({ mode: z.enum(["fill", "fit", "crop"]), scale: z.number().min(1).max(4), x: z.number().min(-1).max(1), y: z.number().min(-1).max(1) }),
  volume: z.number().min(0).max(1),
  status: z.enum(["uploading", "processing", "transcribing", "ready", "failed"]),
  error: z.string().max(500).nullable(),
  captions: z.object({
    enabled: z.boolean(),
    status: z.enum(["none", "pending", "ready", "failed", "unavailable"]),
    words: z.array(word).max(3000),
    error: z.string().max(500).nullable(),
  }),
});

export const projectDocSchema = z.object({
  id,
  name: z.string().max(200),
  ordering: z.enum(["countdown", "countup"]),
  title: z.object({
    text: z.string().max(300),
    tokens: z.array(z.object({ text: z.string().max(100), color: color.nullable() })).max(120),
    fontFamily: font,
    fontSize: z.number().min(12).max(240),
    fontWeight: z.number().min(100).max(900),
    align: z.enum(["left", "center", "right"]),
    lineHeight: z.number().min(0.6).max(3),
    letterSpacing: z.number().min(-0.2).max(1),
    uppercase: z.boolean(),
    baseColor: color,
    accentColor: color,
    x: unit,
    y: unit,
    maxWidth: z.number().min(0.2).max(1),
    ...effects,
  }),
  style: z.object({
    templateId: z.enum(["viral-red", "sports", "clean", "meme", "neon", "custom"]),
    frame: z.object({
      mode: z.enum(["bars", "fullbleed"]),
      topBarHeight: z.number().min(0).max(0.4),
      bottomBarHeight: z.number().min(0).max(0.4),
      barColor: color,
      videoDim: z.number().min(0).max(0.8),
    }),
    rankLayout: z.enum(["list", "badge", "inline"]),
    clipTitle: z.object({
      fontFamily: font,
      fontWeight: z.number().min(100).max(900),
      fontSize: z.number().min(12).max(240),
      rankFontSize: z.number().min(12).max(400),
      color,
      rankColors: z.tuple([color, color, color, color]),
      uppercase: z.boolean(),
      animation: anim,
      x: unit,
      y: unit,
      listSpacing: z.number().min(0.02).max(0.3),
      ...effects,
    }),
    captions: z.object({
      enabled: z.boolean(),
      mode: z.enum(["word", "phrase", "subtitle"]),
      fontFamily: font,
      fontWeight: z.number().min(100).max(900),
      fontSize: z.number().min(12).max(240),
      color,
      activeColor: color,
      uppercase: z.boolean(),
      animation: anim,
      x: unit,
      y: unit,
      ...effects,
    }),
    watermark: z.object({
      enabled: z.boolean(),
      text: z.string().max(60),
      fontFamily: font,
      fontSize: z.number().min(12).max(200),
      color,
      y: unit,
      ...effects,
    }),
    transition: z.object({ type: z.enum(["cut", "flash", "zoom", "swipe", "fade"]), durationMs: z.number().min(0).max(1000) }),
    sfx: z.object({
      enabled: z.boolean(),
      rankReveal: z.enum(["pop", "whoosh", "ding", "hit", "none"]),
      transition: z.enum(["pop", "whoosh", "ding", "hit", "none"]),
      volume: z.number().min(0).max(1),
    }),
  }),
  music: z.object({
    enabled: z.boolean(),
    assetId: z.string().max(64).nullable(),
    mediaKey: key,
    name: z.string().max(200).nullable(),
    duration: z.number().min(0),
    volume: z.number().min(0).max(1),
    duckTo: z.number().min(0).max(1),
    fadeIn: z.number().min(0).max(10),
    fadeOut: z.number().min(0).max(10),
  }),
  clips: z.array(clip).max(MAX_CLIPS),
});

export const clipDocSchema = clip;
