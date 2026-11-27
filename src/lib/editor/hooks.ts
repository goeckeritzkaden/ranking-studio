"use client";

import { useEffect, useRef } from "react";
import { toast } from "sonner";
import { api, ApiError } from "./api";
import { useEditor, type ServerClip } from "./store";

/** Debounced auto-save of the whole project document. */
export function useAutosave(delay = 800) {
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const inflight = useRef(false);
  const errorShown = useRef(false);

  useEffect(() => {
    const save = async () => {
      const st = useEditor.getState();
      if (!st.project || st.saveState !== "dirty") return;
      if (inflight.current) {
        timer.current = setTimeout(save, 300);
        return;
      }
      inflight.current = true;
      const version = st.version;
      st.setSaveState("saving");
      try {
        await api(`/api/projects/${st.project.id}`, { method: "PUT", json: st.project });
        errorShown.current = false;
        const now = useEditor.getState();
        now.setSaveState(now.version === version ? "saved" : "dirty");
        if (now.version !== version) timer.current = setTimeout(save, delay);
      } catch (e) {
        const msg = e instanceof ApiError ? e.message : "Could not save";
        useEditor.getState().setSaveState("error", msg);
        if (!errorShown.current) {
          toast.error(`Changes not saved: ${msg}`, { description: "We'll keep retrying automatically." });
          errorShown.current = true;
        }
        timer.current = setTimeout(() => {
          useEditor.getState().setSaveState("dirty");
          void save();
        }, 4000);
      } finally {
        inflight.current = false;
      }
    };
    const unsub = useEditor.subscribe((s, prev) => {
      if (s.version !== prev.version && s.saveState === "dirty") {
        if (timer.current) clearTimeout(timer.current);
        timer.current = setTimeout(save, delay);
      }
    });
    const beforeUnload = (e: BeforeUnloadEvent) => {
      const s = useEditor.getState().saveState;
      if (s === "dirty" || s === "saving" || Object.keys(useEditor.getState().uploads).length) {
        e.preventDefault();
      }
    };
    window.addEventListener("beforeunload", beforeUnload);
    return () => {
      unsub();
      window.removeEventListener("beforeunload", beforeUnload);
      if (timer.current) clearTimeout(timer.current);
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
