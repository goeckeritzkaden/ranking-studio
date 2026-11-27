"use client";

import { nanoid } from "nanoid";
import { emptyClip } from "@/lib/composition/templates";
import { MAX_CLIPS } from "@/lib/composition/timeline";
import { useEditor } from "./store";

export class ApiError extends Error {
  constructor(public status: number, message: string, public code?: string) {
    super(message);
  }
}

export async function api<T>(url: string, init?: RequestInit & { json?: unknown }): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: { ...(init?.json !== undefined ? { "Content-Type": "application/json" } : {}), ...init?.headers },
    body: init?.json !== undefined ? JSON.stringify(init.json) : init?.body,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, (data as { error?: string }).error || `Request failed (${res.status})`, (data as { code?: string }).code);
  return data as T;
}

export const newClipId = () => nanoid(12);

/** PUT a file to a direct-upload target with progress. */
export function putWithProgress(target: { url: string; headers: Record<string, string> }, file: Blob, onProgress: (p: number) => void): Promise<void> {
  // Browser-only build: files are stored locally instead of uploaded.
  const local = (globalThis as unknown as { __RS_LOCAL_UPLOAD?: (k: string, f: Blob, p: (n: number) => void) => Promise<void> }).__RS_LOCAL_UPLOAD;
  if (local && target.url.startsWith("local-upload:")) return local(target.url.slice("local-upload:".length), file, onProgress);
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", target.url);
    for (const [k, v] of Object.entries(target.headers)) xhr.setRequestHeader(k, v);
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(e.loaded / e.total);
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) resolve();
      else {
        let msg = `Upload failed (${xhr.status})`;
        try {
          msg = JSON.parse(xhr.responseText).error || msg;
        } catch {}
        reject(new ApiError(xhr.status, msg));
      }
    };
    xhr.onerror = () => reject(new ApiError(0, "Network error during upload. Check your connection and try again."));
    xhr.send(file);
  });
}

const ACCEPT = /\.(mp4|m4v|mov|webm)$/i;

/** Make sure the project is persisted before uploading media into it. */
async function flushSave() {
  const { project } = useEditor.getState();
  if (!project) return;
  await api(`/api/projects/${project.id}`, { method: "PUT", json: project });
}

/**
 * Upload a video into a clip slot (existing empty slot or a new clip).
 * Steps: upload-url → direct PUT → ingest (server queues processing).
 */
export async function uploadIntoClip(file: File, clipId: string | null): Promise<string> {
  const st = useEditor.getState();
  const project = st.project!;
  if (!ACCEPT.test(file.name)) throw new ApiError(400, `"${file.name}" isn't a supported video. Use MP4, MOV, or WebM.`);
  let id = clipId;
  if (!id) {
    if (project.clips.length >= MAX_CLIPS) throw new ApiError(400, `A ranking can have at most ${MAX_CLIPS} clips.`);
    id = newClipId();
    const newId = id;
    st.update((d) => {
      d.clips.push({ ...emptyClip(newId), status: "uploading" });
    });
  } else {
    st.patchClipLocal(id, { status: "uploading", error: null });
  }
  const cid = id;
  st.setUpload(cid, { fileName: file.name, progress: 0 });
  try {
    await flushSave();
    const { key, target } = await api<{ key: string; target: { url: string; headers: Record<string, string> } }>(
      `/api/projects/${project.id}/clips/${cid}/upload-url`,
      { method: "POST", json: { fileName: file.name, mime: file.type, size: file.size } },
    );
    await putWithProgress(target, file, (p) => useEditor.getState().setUpload(cid, { fileName: file.name, progress: p }));
    const sortOrder = useEditor.getState().project!.clips.findIndex((c) => c.id === cid);
    await api(`/api/projects/${project.id}/clips/${cid}/ingest`, { method: "POST", json: { key, size: file.size, sortOrder, rightsConfirmed: true } });
    useEditor.getState().patchClipLocal(cid, { status: "processing", sourceType: "upload", title: useEditor.getState().project!.clips.find((c) => c.id === cid)?.title || "" });
    return cid;
  } catch (e) {
    useEditor.getState().patchClipLocal(cid, { status: "failed", error: e instanceof Error ? e.message : "Upload failed" });
    throw e;
  } finally {
    useEditor.getState().setUpload(cid, null);
  }
}

export async function importUrlIntoClip(url: string, clipId: string | null): Promise<string> {
  const st = useEditor.getState();
  const project = st.project!;
  let id = clipId;
  if (!id) {
    if (project.clips.length >= MAX_CLIPS) throw new ApiError(400, `A ranking can have at most ${MAX_CLIPS} clips.`);
    id = newClipId();
    const newId = id;
    st.update((d) => {
      d.clips.push({ ...emptyClip(newId), status: "processing", sourceType: "url", sourceUrl: url });
    });
  }
  const cid = id;
  try {
    await flushSave();
    const sortOrder = useEditor.getState().project!.clips.findIndex((c) => c.id === cid);
    await api(`/api/projects/${project.id}/clips/${cid}/ingest`, { method: "POST", json: { url, sortOrder, rightsConfirmed: true } });
    useEditor.getState().patchClipLocal(cid, { status: "processing", sourceType: "url", sourceUrl: url, error: null });
    return cid;
  } catch (e) {
    if (!clipId) {
      // Remove the optimistic clip if the URL was rejected outright.
      useEditor.getState().update((d) => {
        d.clips = d.clips.filter((c) => c.id !== cid);
      }, { history: false });
    }
    throw e;
  }
}
