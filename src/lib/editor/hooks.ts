"use client";

import { useEffect } from "react";
import { toast } from "sonner";
import { api, ApiError } from "./api";
import { useEditor, type ServerClip } from "./store";

/* ------------------------------ saving ------------------------------ */

let saveTimer: ReturnType<typeof setTimeout> | null = null;
let inflight: Promise<boolean> | null = null;
let errorShown = false;

/**
 * Save the project now (cancels any pending debounced save). Resolves true
 * when everything up to this moment is saved.
 */
export async function saveNow(): Promise<boolean> {
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = null;
  if (inflight) await inflight.catch(() => false);
  const st = useEditor.getState();
  if (!st.project) return false;
  if (st.saveState === "saved") return true;
  const version = st.version;
  st.setSaveState("saving");
  inflight = (async () => {
    try {
      await api(`/api/projects/${st.project!.id}`, { method: "PUT", json: st.project });
      errorShown = false;
      const now = useEditor.getState();
      const upToDate = now.version === version;
      now.setSaveState(upToDate ? "saved" : "dirty");
      if (!upToDate) scheduleSave(300);
      return upToDate;
    } catch (e) {
      const msg = e instanceof ApiError ? e.message : "Could not save";
      useEditor.getState().setSaveState("error", msg);
      if (!errorShown) {
        toast.error(`Changes not saved: ${msg}`, { description: "We'll keep retrying automatically." });
        errorShown = true;
      }
      saveTimer = setTimeout(() => {
        useEditor.getState().setSaveState("dirty");
        void saveNow();
      }, 4000);
      return false;
    } finally {
      inflight = null;
    }
  })();
  return inflight;
}

function scheduleSave(delay: number) {
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(() => void saveNow(), delay);
}

/** Debounced auto-save, plus an immediate save when the app goes to the background. */
export function useAutosave(delay = 600) {
  useEffect(() => {
    const unsub = useEditor.subscribe((s, prev) => {
      if (s.version !== prev.version && s.saveState === "dirty") scheduleSave(delay);
    });
    const flush = () => {
      const st = useEditor.getState().saveState;
      if (st === "dirty" || st === "error") void saveNow();
    };
    const onVisibility = () => document.visibilityState === "hidden" && flush();
    const beforeUnload = (e: BeforeUnloadEvent) => {
      flush();
      const s = useEditor.getState().saveState;
      if (s === "dirty" || s === "saving" || Object.keys(useEditor.getState().uploads).length) e.preventDefault();
    };
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pagehide", flush);
    window.addEventListener("blur", flush);
    window.addEventListener("beforeunload", beforeUnload);
    return () => {
      unsub();
      flush();
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pagehide", flush);
      window.removeEventListener("blur", flush);
      window.removeEventListener("beforeunload", beforeUnload);
    };
  }, [delay]);
}

/** Poll server-owned clip state while anything is processing or transcribing. */
export function useProcessingPoll() {
  const project = useEditor((s) => s.project);
  const busy = !!project?.clips.some((c) => c.status === "processing" || c.status === "uploading" || c.captions.status === "pending");
  const id = project?.id;
  useEffect(() => {
    if (!busy || !id) return;
    let stop = false;
    const tick = async () => {
      try {
        const before = new Map(useEditor.getState().project?.clips.map((c) => [c.id, c.status]) ?? []);
        const data = await api<{ clips: ServerClip[]; mediaUrls: Record<string, string> }>(`/api/projects/${id}/status`);
        if (stop) return;
        // Don't overwrite clips that are still uploading locally.
        const uploading = useEditor.getState().uploads;
        useEditor.getState().mergeServer(data.clips.filter((c) => !uploading[c.id] && !(before.get(c.id) === "uploading")), data.mediaUrls);
        for (const c of data.clips) {
          const prev = before.get(c.id);
          if (prev === "processing" && c.status === "ready") toast.success("Clip ready", { description: "Trim it and give it a title." });
          if (prev === "processing" && c.status === "failed") toast.error("A clip failed to process", { description: c.error ?? undefined });
        }
      } catch {
        /* transient; next tick retries */
      }
    };
    const iv = setInterval(tick, 2000);
    void tick();
    return () => {
      stop = true;
      clearInterval(iv);
    };
  }, [busy, id]);
}

export function isTypingTarget(t: EventTarget | null) {
  const el = t as HTMLElement | null;
  if (!el) return false;
  return el.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName);
}

/** Focused controls that handle Space/Delete themselves (buttons, sliders, drag handles). */
export function isInteractiveTarget(t: EventTarget | null) {
  const el = t as HTMLElement | null;
  if (!el || el === document.body) return false;
  return isTypingTarget(el) || ["BUTTON", "A"].includes(el.tagName) || /^(button|slider|tab|radio|switch|checkbox|menuitem)$/.test(el.getAttribute("role") || "");
}
