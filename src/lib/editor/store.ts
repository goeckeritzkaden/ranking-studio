"use client";

import { create } from "zustand";
import type { ClipDoc, ProjectDoc } from "@/lib/composition/types";

export type InspectorTab = "title" | "clip" | "captions" | "style" | "audio" | "export";
export type SaveState = "saved" | "saving" | "dirty" | "error";

export interface UploadProgress {
  fileName: string;
  progress: number; // 0..1
}

/** Server-owned clip fields returned by /status polling. */
export type ServerClip = Pick<
  ClipDoc,
  "id" | "mediaKey" | "proxyKey" | "thumbnailKey" | "filmstripKey" | "sourceDuration" | "width" | "height" | "hasAudio" | "status" | "error" | "trimStart" | "trimEnd" | "captions" | "progress"
>;

interface EditorState {
  project: ProjectDoc | null;
  mediaUrls: Record<string, string>;
  tab: InspectorTab;
  selectedClipId: string | null;
  past: ProjectDoc[];
  future: ProjectDoc[];
  lastKey: string | null;
  lastAt: number;
  saveState: SaveState;
  saveError: string | null;
  /** Incremented on every local edit; used to know if a save is stale. */
  version: number;
  uploads: Record<string, UploadProgress>;
  showSafeZone: boolean;

  load(project: ProjectDoc, mediaUrls: Record<string, string>): void;
  /**
   * Apply an edit. Edits sharing a `coalesce` key within 1s form a single
   * undo step (sliders, drags, typing).
   */
  update(fn: (draft: ProjectDoc) => void, opts?: { coalesce?: string; history?: boolean }): void;
  undo(): void;
  redo(): void;
  setTab(tab: InspectorTab): void;
  selectClip(id: string | null, tab?: InspectorTab): void;
  setSaveState(s: SaveState, error?: string | null): void;
  mergeServer(clips: ServerClip[], mediaUrls: Record<string, string>): void;
  setUpload(clipId: string, p: UploadProgress | null): void;
  patchClipLocal(clipId: string, patch: Partial<ClipDoc>): void;
  addMediaUrls(urls: Record<string, string>): void;
  setShowSafeZone(v: boolean): void;
}

const HISTORY_LIMIT = 100;

export const useEditor = create<EditorState>((set, get) => ({
  project: null,
  mediaUrls: {},
  tab: "title",
  selectedClipId: null,
  past: [],
  future: [],
  lastKey: null,
  lastAt: 0,
  saveState: "saved",
  saveError: null,
  version: 0,
  uploads: {},
  showSafeZone: false,

  load(project, mediaUrls) {
    set({
      project,
      mediaUrls,
      past: [],
      future: [],
      saveState: "saved",
      version: 0,
      selectedClipId: project.clips[0]?.id ?? null,
    });
  },

  update(fn, opts = {}) {
    const { project, past, lastKey, lastAt } = get();
    if (!project) return;
    const next = structuredClone(project);
    fn(next);
    const now = Date.now();
    const coalesced = !!opts.coalesce && opts.coalesce === lastKey && now - lastAt < 1000;
    const record = opts.history !== false && !coalesced;
    set((s) => ({
      project: next,
      past: record ? [...past, project].slice(-HISTORY_LIMIT) : past,
      future: opts.history === false ? s.future : [],
      lastKey: opts.coalesce ?? null,
      lastAt: now,
      saveState: "dirty",
      version: s.version + 1,
    }));
  },

  undo() {
    const { past, project, future } = get();
    if (!past.length || !project) return;
    const prev = mergeMedia(past[past.length - 1], project);
    set((s) => ({ project: prev, past: past.slice(0, -1), future: [project, ...future], lastKey: null, saveState: "dirty", version: s.version + 1 }));
  },

  redo() {
    const { past, project, future } = get();
    if (!future.length || !project) return;
    const next = mergeMedia(future[0], project);
    set((s) => ({ project: next, past: [...past, project], future: future.slice(1), lastKey: null, saveState: "dirty", version: s.version + 1 }));
  },

  setTab(tab) {
    set({ tab });
  },

  selectClip(id, tab) {
    set((s) => ({ selectedClipId: id, tab: tab ?? s.tab }));
  },

  setSaveState(saveState, saveError = null) {
    set({ saveState, saveError });
  },

  mergeServer(clips, mediaUrls) {
    const { project } = get();
    if (!project) return;
    const map = new Map(clips.map((c) => [c.id, c]));
    let changed = false;
    const nextClips = project.clips.map((c) => {
      const s = map.get(c.id);
      if (!s) return c;
      const merged = applyServerClip(c, s);
      if (merged !== c) changed = true;
      return merged;
    });
    set((st) => ({
      project: changed ? { ...project, clips: nextClips } : project,
      mediaUrls: { ...st.mediaUrls, ...mediaUrls },
      // Server changes should not be undoable steps, but keep history consistent.
      past: changed ? st.past.map((p) => mergeMedia(p, { ...project, clips: nextClips })) : st.past,
    }));
  },

  setUpload(clipId, p) {
    set((s) => {
      const uploads = { ...s.uploads };
      if (p) uploads[clipId] = p;
      else delete uploads[clipId];
      return { uploads };
    });
  },

  patchClipLocal(clipId, patch) {
    const { project } = get();
    if (!project) return;
    set({ project: { ...project, clips: project.clips.map((c) => (c.id === clipId ? { ...c, ...patch } : c)) } });
  },

  addMediaUrls(urls) {
    set((s) => ({ mediaUrls: { ...s.mediaUrls, ...urls } }));
  },

  setShowSafeZone(v) {
    set({ showSafeZone: v });
  },
}));

/** Apply server-owned fields onto a local clip; returns the same object if nothing changed. */
export function applyServerClip(c: ClipDoc, s: ServerClip): ClipDoc {
  const mediaChanged =
    c.mediaKey !== s.mediaKey ||
    c.proxyKey !== s.proxyKey ||
    c.thumbnailKey !== s.thumbnailKey ||
    c.filmstripKey !== s.filmstripKey ||
    c.status !== s.status ||
    c.error !== s.error ||
    c.sourceDuration !== s.sourceDuration ||
    c.hasAudio !== s.hasAudio ||
    (c.progress ?? null) !== (s.progress ?? null);
  const capChanged = c.captions.status !== s.captions.status && !(c.captions.status === "ready" && s.captions.status !== "ready");
  if (!mediaChanged && !capChanged) return c;
  const next: ClipDoc = { ...c };
  if (mediaChanged) {
    Object.assign(next, {
      mediaKey: s.mediaKey,
      proxyKey: s.proxyKey,
      thumbnailKey: s.thumbnailKey,
      filmstripKey: s.filmstripKey,
      sourceDuration: s.sourceDuration,
      width: s.width,
      height: s.height,
      hasAudio: s.hasAudio,
      status: s.status,
      error: s.error,
      progress: s.progress ?? null,
    });
    // Freshly processed media: adopt the server's default trim.
    if (c.mediaKey !== s.mediaKey || c.trimEnd <= 0) {
      next.trimStart = s.trimStart;
      next.trimEnd = s.trimEnd;
    }
  }
  if (capChanged) next.captions = { ...s.captions, enabled: c.captions.enabled };
  return next;
}

/**
 * When restoring a history snapshot, keep the latest server-owned media state
 * (undo should revert edits, not "un-process" a video).
 */
function mergeMedia(snapshot: ProjectDoc, current: ProjectDoc): ProjectDoc {
  const cur = new Map(current.clips.map((c) => [c.id, c]));
  return {
    ...snapshot,
    clips: snapshot.clips.map((c) => {
      const now = cur.get(c.id);
      if (!now) return c;
      return {
        ...c,
        mediaKey: now.mediaKey,
        proxyKey: now.proxyKey,
        thumbnailKey: now.thumbnailKey,
        filmstripKey: now.filmstripKey,
        sourceDuration: now.sourceDuration,
        width: now.width,
        height: now.height,
        hasAudio: now.hasAudio,
        status: now.status,
        error: now.error,
        trimEnd: c.trimEnd > 0 ? c.trimEnd : now.trimEnd,
        captions: c.captions.status === "ready" && now.captions.status === "ready" ? c.captions : { ...now.captions, enabled: c.captions.enabled },
      };
    }),
  };
}

export const selectedClip = (s: EditorState) => s.project?.clips.find((c) => c.id === s.selectedClipId) ?? null;
