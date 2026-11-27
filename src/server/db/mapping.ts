import { DEFAULT_MUSIC, DEFAULT_STYLE, defaultTitle, emptyClip } from "@/lib/composition/templates";
import type { ClipDoc, GlobalStyle, MusicConfig, ProjectDoc, TitleConfig } from "@/lib/composition/types";
import { totalSeconds } from "@/lib/composition/timeline";

/** Plain row shapes shared by the SQLite and Postgres implementations. */
export interface ProjectRowData {
  id: string;
  owner_id: string;
  name: string;
  ordering: string;
  title_config: TitleConfig;
  global_style: GlobalStyle;
  music_config: MusicConfig;
  aspect_ratio: string;
  thumbnail_key: string | null;
  duration: number;
  clip_count: number;
}

export interface ClipRowData {
  id: string;
  project_id: string;
  owner_id: string;
  sort_order: number;
  rank: number;
  source_type: string;
  source_url: string | null;
  storage_key: string | null;
  proxy_key: string | null;
  thumbnail_key: string | null;
  filmstrip_key: string | null;
  audio_key: string | null;
  source_duration: number;
  width: number;
  height: number;
  has_audio: boolean;
  trim_start: number;
  trim_end: number;
  clip_title: string;
  title_color: string | null;
  crop_config: ClipDoc["crop"];
  audio_config: { volume: number };
  status: string;
  error: string | null;
}

export interface CaptionRowData {
  clip_id: string;
  owner_id: string;
  enabled: boolean;
  status: string;
  error: string | null;
  text: string;
  words_json: ClipDoc["captions"]["words"];
}

/** Deep-merge saved style over defaults so newly added style fields get defaults. */
function withDefaults<T extends object>(defaults: T, saved: Partial<T> | null | undefined): T {
  if (!saved) return structuredClone(defaults);
  const out = structuredClone(defaults) as Record<string, unknown>;
  for (const [k, v] of Object.entries(saved)) {
    const d = (defaults as Record<string, unknown>)[k];
    if (d && typeof d === "object" && !Array.isArray(d) && v && typeof v === "object" && !Array.isArray(v)) {
      out[k] = withDefaults(d as object, v as object);
    } else if (v !== undefined) out[k] = v;
  }
  return out as T;
}

export function projectFromRows(p: ProjectRowData, clips: ClipRowData[], captions: CaptionRowData[]): ProjectDoc {
  const capMap = new Map(captions.map((c) => [c.clip_id, c]));
  return {
    id: p.id,
    name: p.name,
    ordering: p.ordering === "countup" ? "countup" : "countdown",
    title: withDefaults(defaultTitle(), p.title_config),
    style: withDefaults(DEFAULT_STYLE, p.global_style),
    music: withDefaults(DEFAULT_MUSIC, p.music_config),
    clips: [...clips].sort((a, b) => a.sort_order - b.sort_order).map((r) => clipFromRow(r, capMap.get(r.id))),
  };
}

export function clipFromRow(r: ClipRowData, cap?: CaptionRowData): ClipDoc {
  const base = emptyClip(r.id);
  return {
    ...base,
    title: r.clip_title ?? "",
    titleColor: r.title_color,
    sourceType: (r.source_type as ClipDoc["sourceType"]) ?? "upload",
    sourceUrl: r.source_url,
    mediaKey: r.storage_key,
    proxyKey: r.proxy_key,
    thumbnailKey: r.thumbnail_key,
    filmstripKey: r.filmstrip_key,
    sourceDuration: Number(r.source_duration) || 0,
    width: r.width || 0,
    height: r.height || 0,
    hasAudio: !!r.has_audio,
    trimStart: Number(r.trim_start) || 0,
    trimEnd: Number(r.trim_end) || 0,
    crop: { ...base.crop, ...(r.crop_config ?? {}) },
    volume: r.audio_config?.volume ?? 1,
    status: (r.status as ClipDoc["status"]) ?? "ready",
    error: r.error,
    captions: cap
      ? { enabled: !!cap.enabled, status: cap.status as ClipDoc["captions"]["status"], words: cap.words_json ?? [], error: cap.error }
      : base.captions,
  };
}

export function projectToRow(ownerId: string, doc: ProjectDoc): ProjectRowData {
  const ready = doc.clips.filter((c) => c.mediaKey);
  return {
    id: doc.id,
    owner_id: ownerId,
    name: doc.name.slice(0, 200) || "Untitled ranking",
    ordering: doc.ordering,
    title_config: doc.title,
    global_style: doc.style,
    music_config: doc.music,
    aspect_ratio: "9:16",
    thumbnail_key: ready[0]?.thumbnailKey ?? null,
    duration: totalSeconds(ready),
    clip_count: doc.clips.length,
  };
}

/**
 * The user-editable subset of a clip row. Media fields (keys, dimensions,
 * status) are owned by the worker and are never taken from the client.
 */
export function editableClipFields(c: ClipDoc, index: number, count: number, ordering: string) {
  return {
    sort_order: index,
    rank: ordering === "countdown" ? count - index : index + 1,
    clip_title: c.title.slice(0, 200),
    title_color: c.titleColor,
    trim_start: c.trimStart,
    trim_end: c.trimEnd,
    crop_config: c.crop,
    audio_config: { volume: c.volume },
  };
}

/** Whether the client's caption state should overwrite the server's words. */
export function clientOwnsCaptionWords(c: ClipDoc) {
  return c.captions.status === "ready";
}
