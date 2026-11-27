/**
 * In-browser stand-in for the Next.js API routes. The editor UI is unchanged:
 * it keeps calling fetch("/api/..."), and this module answers from IndexedDB,
 * processes media with WebCodecs/canvas, and renders MP4s with
 * @remotion/web-renderer. Nothing leaves the viewer's computer.
 */
import { nanoid } from "nanoid";
import { buildComposition } from "@/lib/composition/build";
import { emptyClip, newProjectDoc } from "@/lib/composition/templates";
import { computeTimeline, totalSeconds } from "@/lib/composition/timeline";
import type { ClipDoc, ProjectDoc } from "@/lib/composition/types";
import * as db from "./idb";
import { makeImages, MediaError, probe } from "./media";

const MAX_UPLOAD = 2 * 1024 * 1024 * 1024;
const VIDEO_EXT = /\.(mp4|m4v|mov|webm)$/i;
const AUDIO_EXT = /\.(mp3|m4a|wav|aac|ogg)$/i;

interface RenderJob {
  id: string;
  projectId: string;
  status: "queued" | "processing" | "completed" | "failed";
  progress: number;
  error: string | null;
  outputKey: string | null;
  name: string;
  createdAt: string;
  completedAt: string | null;
}
interface Stored {
  doc: ProjectDoc;
  createdAt: string;
  updatedAt: string;
}
interface MusicAsset {
  id: string;
  name: string;
  storageKey: string;
  metadata: { duration: number };
  createdAt: string;
}

/* ------------------------------ blob URLs ------------------------------ */

const urlCache = new Map<string, string>();
async function urlFor(key: string): Promise<string | null> {
  if (urlCache.has(key)) return urlCache.get(key)!;
  const blob = await db.get<Blob>("blobs", key);
  if (!blob) return null;
  const u = URL.createObjectURL(blob);
  urlCache.set(key, u);
  return u;
}
async function urlsFor(keys: (string | null | undefined)[]): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  for (const k of new Set(keys.filter(Boolean) as string[])) {
    const u = await urlFor(k);
    if (u) out[k] = u;
  }
  return out;
}
const projectKeys = (p: ProjectDoc) => [...p.clips.flatMap((c) => [c.proxyKey, c.thumbnailKey, c.filmstripKey]), p.music.mediaKey];

/* ------------------------------ projects ------------------------------ */

async function load(id: string): Promise<Stored> {
  const s = await db.get<Stored>("projects", id);
  if (!s) throw new HttpErr(404, "This project doesn't exist in this browser.");
  return s;
}
async function store(s: Stored) {
  await db.put("projects", s.doc.id, s);
}

/** Keep media fields owned by the "server" (this module), like the real API does. */
function mergeSave(incoming: ProjectDoc, current: ProjectDoc): ProjectDoc {
  const cur = new Map(current.clips.map((c) => [c.id, c]));
  return {
    ...incoming,
    clips: incoming.clips.map((c) => {
      const ex = cur.get(c.id);
      if (!ex) {
        const fresh = emptyClip(c.id);
        return { ...fresh, title: c.title, titleColor: c.titleColor, crop: c.crop, volume: c.volume, captions: { ...fresh.captions, enabled: c.captions.enabled } };
      }
      return {
        ...c,
        sourceType: ex.sourceType,
        sourceUrl: ex.sourceUrl,
        mediaKey: ex.mediaKey,
        proxyKey: ex.proxyKey,
        thumbnailKey: ex.thumbnailKey,
        filmstripKey: ex.filmstripKey,
        sourceDuration: ex.sourceDuration,
        width: ex.width,
        height: ex.height,
        hasAudio: ex.hasAudio,
        status: ex.status,
        error: ex.error,
        trimStart: c.trimEnd > 0 ? c.trimStart : ex.trimStart,
        trimEnd: c.trimEnd > 0 ? Math.min(c.trimEnd, ex.sourceDuration || c.trimEnd) : ex.trimEnd,
        captions: c.captions.status === "ready" ? { ...c.captions, error: null } : { ...ex.captions, enabled: c.captions.enabled },
      };
    }),
  };
}

async function patchClip(projectId: string, clipId: string, patch: Partial<ClipDoc>) {
  const s = await db.get<Stored>("projects", projectId);
  if (!s) return;
  const c = s.doc.clips.find((x) => x.id === clipId);
  if (!c) return;
  Object.assign(c, patch);
  await store(s);
}

/* ------------------------------ ingest ------------------------------ */

async function ingest(projectId: string, clipId: string, key: string) {
  try {
    const blob = await db.get<Blob>("blobs", key);
    if (!blob) throw new MediaError("The upload didn't finish. Please try again.");
    const info = await probe(blob);
    const url = (await urlFor(key))!;
    const { thumb, strip } = await makeImages(url, info.duration);
    const thumbKey = `local/${clipId}/${nanoid(8)}-thumb.jpg`;
    const stripKey = `local/${clipId}/${nanoid(8)}-strip.jpg`;
    await db.put("blobs", thumbKey, thumb);
    await db.put("blobs", stripKey, strip);
    await patchClip(projectId, clipId, {
      mediaKey: key,
      proxyKey: key,
      thumbnailKey: thumbKey,
      filmstripKey: stripKey,
      sourceDuration: info.duration,
      width: info.width,
      height: info.height,
      hasAudio: info.hasAudio,
      trimStart: 0,
      trimEnd: info.duration,
      status: "ready",
      error: null,
      captions: {
        enabled: true,
        status: "unavailable",
        words: [],
        error: info.hasAudio ? "Type this clip's captions below. They're timed evenly across the trimmed clip." : "This clip has no audio. You can still type captions below.",
      },
    });
  } catch (e) {
    console.error(e);
    await patchClip(projectId, clipId, { status: "failed", error: e instanceof MediaError ? e.message : "We couldn't process this video. Try an H.264 MP4." });
  }
}

/* ------------------------------ render ------------------------------ */

const jobs = new Map<string, RenderJob>();

async function runRender(job: RenderJob, project: ProjectDoc) {
  const save = () => db.put("renders", job.id, job);
  try {
    job.status = "processing";
    job.progress = 0.01;
    await save();
    const keys = project.clips.flatMap((c) => (c.mediaKey ? [c.mediaKey] : []));
    if (project.music.mediaKey) keys.push(project.music.mediaKey);
    const urls = await urlsFor(keys);
    const props = buildComposition(project, (k) => urls[k] ?? "", "full");
    const durationInFrames = computeTimeline(props.clips, "countdown", props.fps).durationInFrames;
    const [{ renderMediaOnWeb }, { RankingVideo }] = await Promise.all([import("@remotion/web-renderer"), import("@/remotion/RankingVideo")]);
    let last = 0;
    const result = await renderMediaOnWeb({
      composition: { component: RankingVideo, id: "RankingVideo", width: 1080, height: 1920, fps: 30, durationInFrames, defaultProps: props },
      inputProps: props,
      container: "mp4",
      videoCodec: "h264",
      audioCodec: "aac",
      videoBitrate: "very-high",
      licenseKey: "free-license",
      logLevel: "error",
      onProgress: ({ progress }: { progress: number }) => {
        job.progress = Math.min(0.98, 0.02 + progress * 0.96);
        if (Date.now() - last > 1000) {
          last = Date.now();
          void save();
        }
      },
    } as unknown as Parameters<typeof renderMediaOnWeb>[0]);
    const blob = await result.getBlob();
    const outputKey = `local/renders/${job.id}.mp4`;
    await db.put("blobs", outputKey, new Blob([blob], { type: "video/mp4" }));
    Object.assign(job, { status: "completed", progress: 1, outputKey, completedAt: new Date().toISOString() });
  } catch (e) {
    console.error(e);
    Object.assign(job, {
      status: "failed",
      error: `Rendering failed in your browser: ${e instanceof Error ? e.message.slice(0, 200) : String(e)}. Use a recent Chrome or Edge on a computer.`,
      completedAt: new Date().toISOString(),
    });
  }
  await save();
}

async function jobView(job: RenderJob) {
  const url = job.outputKey ? await urlFor(job.outputKey) : null;
  return { ...job, outputUrl: url, downloadUrl: url ? `local-download:${job.id}` : null };
}

export async function saveRender(jobId: string) {
  const job = jobs.get(jobId) ?? (await db.get<RenderJob>("renders", jobId));
  if (!job?.outputKey) throw new Error("This export is no longer available. Generate it again.");
  const blob = await db.get<Blob>("blobs", job.outputKey);
  if (!blob) throw new Error("This export is no longer available. Generate it again.");
  const name = `${(job.name || "ranking").replace(/[^A-Za-z0-9 _-]/g, "").trim() || "ranking"}.mp4`;
  return { blob, name };
}

/* ------------------------------ router ------------------------------ */

class HttpErr extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}
const ok = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json" } });

async function route(method: string, path: string, body: unknown): Promise<Response> {
  const seg = path.replace(/^\/api\//, "").split("/");
  const b = (body ?? {}) as Record<string, unknown>;

  if (path === "/api/me") return ok({ user: { id: "local", email: null }, devMode: false, features: { transcription: false, storage: "browser" } });

  if (path === "/api/projects" && method === "GET") {
    const list = (await db.all<Stored>("projects")).sort((a, z) => z.updatedAt.localeCompare(a.updatedAt));
    const renders = await db.all<RenderJob>("renders");
    const out = [];
    for (const s of list) {
      const ready = s.doc.clips.filter((c) => c.mediaKey);
      const thumbKey = ready[0]?.thumbnailKey ?? null;
      const r = renders.filter((x) => x.projectId === s.doc.id).sort((a, z) => z.createdAt.localeCompare(a.createdAt))[0];
      out.push({
        id: s.doc.id,
        name: s.doc.name,
        updatedAt: s.updatedAt,
        createdAt: s.createdAt,
        clipCount: s.doc.clips.length,
        duration: totalSeconds(ready),
        thumbnailUrl: thumbKey ? await urlFor(thumbKey) : null,
        status: !r ? "draft" : r.status === "completed" ? "rendered" : r.status === "failed" ? "failed" : "rendering",
      });
    }
    return ok({ projects: out });
  }
  if (path === "/api/projects" && method === "POST") {
    const doc = newProjectDoc(nanoid(12), String(b.name || "Untitled ranking").slice(0, 200));
    doc.clips = Array.from({ length: 5 }, () => emptyClip(nanoid(12)));
    const t = new Date().toISOString();
    await store({ doc, createdAt: t, updatedAt: t });
    return ok({ id: doc.id }, 201);
  }

  if (seg[0] === "projects" && seg[1]) {
    const id = seg[1];
    const s = await load(id);
    const sub = seg[2];
    if (!sub) {
      if (method === "GET") return ok({ project: s.doc, mediaUrls: await urlsFor(projectKeys(s.doc)) });
      if (method === "PUT") {
        s.doc = mergeSave(b as unknown as ProjectDoc, s.doc);
        s.updatedAt = new Date().toISOString();
        await store(s);
        return ok({ updatedAt: s.updatedAt });
      }
      if (method === "PATCH") {
        const name = String(b.name || "").trim();
        if (!name) throw new HttpErr(400, "Name can't be empty.");
        s.doc.name = name.slice(0, 200);
        s.updatedAt = new Date().toISOString();
        await store(s);
        return ok({ ok: true });
      }
      if (method === "DELETE") {
        await db.del("projects", id);
        return ok({ ok: true });
      }
    }
    if (sub === "duplicate") {
      const copy = structuredClone(s.doc);
      copy.id = nanoid(12);
      copy.name = `${s.doc.name} (copy)`;
      copy.clips = copy.clips.map((c) => ({ ...c, id: nanoid(12) }));
      const t = new Date().toISOString();
      await store({ doc: copy, createdAt: t, updatedAt: t });
      return ok({ id: copy.id }, 201);
    }
    if (sub === "status") {
      return ok({ clips: s.doc.clips, mediaUrls: await urlsFor(projectKeys(s.doc)) });
    }
    if (sub === "render" && method === "GET") {
      const r = (await db.all<RenderJob>("renders")).filter((x) => x.projectId === id).sort((a, z) => z.createdAt.localeCompare(a.createdAt))[0];
      const live = r ? jobs.get(r.id) ?? r : null;
      // A render interrupted by closing the tab can't resume.
      if (live && !jobs.has(live.id) && (live.status === "processing" || live.status === "queued")) {
        Object.assign(live, { status: "failed", error: "This render was interrupted because the page was closed. Press Generate again." });
        await db.put("renders", live.id, live);
      }
      return ok({ job: live ? await jobView(live) : null });
    }
    if (sub === "render" && method === "POST") {
      if ([...jobs.values()].some((j) => j.status === "processing" || j.status === "queued")) throw new HttpErr(429, "A render is already running. Wait for it to finish.");
      const ready = s.doc.clips.filter((c) => c.mediaKey && c.status === "ready" && c.trimEnd > c.trimStart);
      if (!ready.length) throw new HttpErr(400, "Add at least one clip before generating your video.");
      if (s.doc.clips.some((c) => c.status === "uploading" || c.status === "processing")) throw new HttpErr(400, "Some clips are still processing. Wait until they're ready, then generate.");
      if (typeof VideoEncoder === "undefined") throw new HttpErr(400, "Your browser can't export video. Use a recent Chrome or Edge on a computer.");
      const job: RenderJob = { id: nanoid(12), projectId: id, status: "queued", progress: 0, error: null, outputKey: null, name: s.doc.name, createdAt: new Date().toISOString(), completedAt: null };
      jobs.set(job.id, job);
      await db.put("renders", job.id, job);
      void runRender(job, structuredClone(s.doc));
      return ok({ jobId: job.id }, 202);
    }
    if (sub === "clips" && seg[3]) {
      const clipId = seg[3];
      const action = seg[4];
      if (action === "upload-url") {
        const name = String(b.fileName || "");
        if (!VIDEO_EXT.test(name)) throw new HttpErr(400, "Unsupported file type. Please upload an MP4, MOV, or WebM video.");
        if (Number(b.size) > MAX_UPLOAD) throw new HttpErr(400, "File is too large (2 GB max).");
        const key = `local/uploads/${nanoid(16)}${name.slice(name.lastIndexOf(".")).toLowerCase()}`;
        return ok({ key, target: { url: `local-upload:${key}`, headers: {} } });
      }
      if (action === "ingest") {
        if (b.url) throw new HttpErr(400, "Link import isn't available in the browser version. Download the video and upload the file instead.");
        const key = String(b.key || "");
        if (!(await db.get<Blob>("blobs", key))) throw new HttpErr(400, "The upload didn't finish. Please try again.");
        let clip = s.doc.clips.find((c) => c.id === clipId);
        if (!clip) {
          if (s.doc.clips.length >= 10) throw new HttpErr(400, "A ranking can have at most 10 clips.");
          clip = emptyClip(clipId);
          s.doc.clips.splice(Number.isFinite(Number(b.sortOrder)) ? Math.min(Number(b.sortOrder), s.doc.clips.length) : s.doc.clips.length, 0, clip);
        }
        Object.assign(clip, { sourceType: "upload", status: "processing", error: null, mediaKey: null, proxyKey: null, thumbnailKey: null, filmstripKey: null, trimStart: 0, trimEnd: 0, sourceDuration: 0 });
        clip.captions = { ...clip.captions, status: "none", words: [], error: null };
        await store(s);
        void ingest(id, clipId, key);
        return ok({ ok: true, status: "processing" });
      }
      if (action === "transcribe") throw new HttpErr(400, "Automatic captions aren't available in the browser version. Type captions manually instead.");
    }
  }

  if (path === "/api/assets/upload-url" && method === "GET") {
    const list = (await db.all<MusicAsset>("assets")).sort((a, z) => z.createdAt.localeCompare(a.createdAt));
    const urls = await urlsFor(list.map((a) => a.storageKey));
    return ok({ assets: list.map((a) => ({ ...a, url: urls[a.storageKey] })) });
  }
  if (path === "/api/assets/upload-url" && method === "POST") {
    const name = String(b.fileName || "");
    if (!AUDIO_EXT.test(name)) throw new HttpErr(400, "Unsupported audio type. Please upload MP3, M4A, WAV, AAC or OGG.");
    const key = `local/music/${nanoid(16)}${name.slice(name.lastIndexOf(".")).toLowerCase()}`;
    return ok({ assetId: nanoid(12), key, target: { url: `local-upload:${key}`, headers: {} } });
  }
  if (path === "/api/assets/finalize") {
    const key = String(b.key || "");
    if (!(await db.get<Blob>("blobs", key))) throw new HttpErr(400, "The upload didn't finish. Please try again.");
    const asset: MusicAsset = { id: String(b.assetId), name: String(b.name || "Music").slice(0, 200), storageKey: key, metadata: { duration: Number(b.duration) || 0 }, createdAt: new Date().toISOString() };
    await db.put("assets", asset.id, asset);
    return ok({ asset: { ...asset, url: await urlFor(key) } });
  }
  if (seg[0] === "renders" && seg[1]) {
    const job = jobs.get(seg[1]) ?? (await db.get<RenderJob>("renders", seg[1]));
    if (!job) throw new HttpErr(404, "Render not found.");
    return ok({ job: await jobView(job) });
  }
  if (path === "/api/import/providers") return ok({ providers: [] });
  throw new HttpErr(404, "Not found");
}

export function installLocalApi() {
  const realFetch = window.fetch.bind(window);
  window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.pathname : input.url;
    if (!url.startsWith("/api/")) return realFetch(input, init);
    const method = (init?.method || "GET").toUpperCase();
    let body: unknown = null;
    if (typeof init?.body === "string") {
      try {
        body = JSON.parse(init.body);
      } catch {}
    }
    try {
      return await route(method, url.split("?")[0], body);
    } catch (e) {
      const status = e instanceof HttpErr ? e.status : 500;
      if (!(e instanceof HttpErr)) console.error(e);
      return ok({ error: e instanceof Error ? e.message : "Something went wrong." }, status);
    }
  };

  const g = globalThis as unknown as Record<string, unknown>;
  g.__RS_STANDALONE = true;
  g.__RS_LOCAL_UPLOAD = async (key: string, file: Blob, onProgress: (p: number) => void) => {
    onProgress(0.3);
    await db.put("blobs", key, file);
    onProgress(1);
  };
}
