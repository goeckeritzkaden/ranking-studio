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
import { assetPath, cloudDelete, cloudGet, cloudList, cloudPut, cloudUpload, getCloud, isAssetKey } from "./cloud";
import * as db from "./idb";
import { makeImages, MediaError, probe } from "./media";
import { CLOUD_LIMIT, compressAudio, compressVideo } from "./transcode";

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
  let blob = await db.get<Blob>("blobs", key);
  if (!blob && isAssetKey(key)) {
    // Durable copy: fetch once, then cache on this device.
    const res = await fetch(assetPath(key)).catch(() => null);
    if (!res?.ok) return null;
    blob = await res.blob();
    void db.put("blobs", key, blob);
  }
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

/* Projects: this tab's copy is the working state; every change is written to
 * the durable store (db) and to this device (IndexedDB). */
const projects = new Map<string, Stored>();
const pkey = (id: string) => `p_${id}`;

async function load(id: string): Promise<Stored> {
  const hit = projects.get(id);
  if (hit) return hit;
  let s = (await cloudGet<Stored>(pkey(id)).catch(() => null)) ?? undefined;
  if (!s) s = await db.get<Stored>("projects", id);
  if (!s) throw new HttpErr(404, "This project couldn't be found.");
  projects.set(id, s);
  return s;
}
async function store(s: Stored) {
  projects.set(s.doc.id, s);
  await db.put("projects", s.doc.id, s);
  try {
    await cloudPut(pkey(s.doc.id), "project", s);
  } catch (e) {
    console.error("cloud save failed", e);
    throw new HttpErr(503, "Couldn't save to your account. Check your connection; we'll keep trying.");
  }
}
async function listStored(): Promise<Stored[]> {
  const fromCloud = await cloudList<Stored>("project").catch(() => null);
  const list = fromCloud ?? (await db.all<Stored>("projects"));
  for (const s of list) if (!projects.has(s.doc.id)) projects.set(s.doc.id, s);
  return [...projects.values()];
}
const activeIngests = new Set<string>();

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
  const s = await load(projectId).catch(() => null);
  if (!s) return;
  const c = s.doc.clips.find((x) => x.id === clipId);
  if (!c) return;
  Object.assign(c, patch);
  await store(s).catch((e) => console.error(e));
}

/* ------------------------------ ingest ------------------------------ */

async function saveImage(blob: Blob, clipId: string, kind: string): Promise<string> {
  const cloudKey = await cloudUpload(blob, "image/jpeg").catch(() => null);
  if (cloudKey) {
    await db.put("blobs", cloudKey, blob);
    return cloudKey;
  }
  const k = `local/${clipId}/${nanoid(8)}-${kind}.jpg`;
  await db.put("blobs", k, blob);
  return k;
}

/** Reject if `p` takes longer than `ms` (a stalled decoder must never hang a clip). */
function within<T>(p: Promise<T>, ms: number, what: string): Promise<T> {
  let t: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([p, new Promise<never>((_, rej) => (t = setTimeout(() => rej(new Error(`${what} timed out`)), ms)))]).finally(() => clearTimeout(t));
}

/** Live progress lives in this tab's copy only; it isn't worth a save per tick. */
function setProgress(projectId: string, clipId: string, progress: number) {
  const c = projects.get(projectId)?.doc.clips.find((x) => x.id === clipId);
  if (c && c.status === "processing") c.progress = progress;
}

/* Clips are processed one at a time: phones only handle a few video
 * encoders/decoders at once, and parallel work stalls the later clips. */
let ingestQueue: Promise<void> = Promise.resolve();
function enqueueIngest(projectId: string, clipId: string, key: string) {
  activeIngests.add(clipId);
  setProgress(projectId, clipId, -1);
  ingestQueue = ingestQueue.then(() => ingest(projectId, clipId, key)).catch(() => undefined);
}

async function ingest(projectId: string, clipId: string, key: string) {
  const prog = (p: number) => setProgress(projectId, clipId, Math.max(0, Math.min(0.99, p)));
  try {
    prog(0);
    const blob = await db.get<Blob>("blobs", key);
    if (!blob) throw new MediaError("The upload didn't finish. Please try again.");
    const info = await within(probe(blob), 45_000, "reading the video").catch((e) => {
      throw e instanceof MediaError ? e : new MediaError("Reading this video took too long. Try a shorter clip or an H.264 MP4.");
    });
    prog(0.05);
    let mediaKey = key;
    let backedUp = false;
    if ((await getCloud())?.assets) {
      // Make a compact copy that fits durable storage, then keep that one.
      const budget = Math.max(90_000, info.duration * 20_000);
      let small = await compressVideo(blob, info.duration, (p) => prog(0.05 + p * 0.75), budget).catch((e) => {
        console.error("compress failed", e);
        return null;
      });
      // Already small enough? Store the original as-is.
      if (!small && blob.size <= CLOUD_LIMIT && /mp4|webm/.test(blob.type || key)) small = blob;
      if (small) {
        prog(0.82);
        const k = await within(cloudUpload(small, "video/mp4"), 5 * 60_000, "saving").catch((e) => {
          console.error("upload failed", e);
          return null;
        });
        if (k) {
          await db.put("blobs", k, small);
          if (small !== blob) await db.del("blobs", key);
          mediaKey = k;
          backedUp = true;
        }
      }
    }
    prog(0.9);
    const url = (await urlFor(mediaKey))!;
    let thumbKey: string | null = null;
    let stripKey: string | null = null;
    try {
      const { thumb, strip } = await within(makeImages(url, info.duration), 45_000, "thumbnails");
      [thumbKey, stripKey] = await Promise.all([saveImage(thumb, clipId, "thumb"), saveImage(strip, clipId, "strip")]);
    } catch (e) {
      console.warn("thumbnails skipped", e); // the clip still works without them
    }
    await patchClip(projectId, clipId, {
      mediaKey,
      proxyKey: mediaKey,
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
      progress: null,
      captions: {
        enabled: true,
        status: "unavailable",
        words: [],
        error: info.hasAudio ? "Type this clip's captions below. They're timed evenly across the trimmed clip." : "This clip has no audio. You can still type captions below.",
      },
    });
    if (!backedUp && (await getCloud())) notifyLocalOnly();
  } catch (e) {
    console.error(e);
    await patchClip(projectId, clipId, { status: "failed", progress: null, error: e instanceof MediaError ? e.message : "We couldn't process this video. Try an H.264 MP4." });
  } finally {
    activeIngests.delete(clipId);
  }
}

let warnedLocal = false;
function notifyLocalOnly() {
  if (warnedLocal) return;
  warnedLocal = true;
  (globalThis as unknown as { __RS_NOTIFY?: (t: string, d: string) => void }).__RS_NOTIFY?.(
    "A clip is saved on this device only",
    "It's too long to back up (about 4 minutes max). Trim it shorter in another app if you need it saved to your account.",
  );
}

/** A clip left "processing" by a closed app can't resume: ask for a re-upload. */
function recoverInterrupted(s: Stored): boolean {
  let changed = false;
  for (const c of s.doc.clips) {
    if ((c.status === "processing" || c.status === "uploading") && !activeIngests.has(c.id)) {
      Object.assign(c, { status: "failed", progress: null, error: "Processing stopped because the app was closed. Upload this clip again." });
      changed = true;
    }
  }
  return changed;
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
    await preflight(props);
    const durationInFrames = computeTimeline(props.clips, "countdown", props.fps).durationInFrames;
    const [{ renderMediaOnWeb }, { RankingVideo }] = await Promise.all([import("@remotion/web-renderer"), import("@/remotion/RankingVideo")]);
    let last = 0;
    const result = await renderMediaOnWeb({
      composition: { component: RankingVideo, id: "RankingVideo", width: 1080, height: 1920, fps: 30, durationInFrames, defaultProps: props },
      inputProps: props,
      container: "mp4",
      videoCodec: "h264",
      audioCodec: "aac",
      // TikTok / Shorts / Reels: 1080×1920, 30 fps, H.264 ~12 Mbps, AAC 48 kHz.
      videoBitrate: 12_000_000,
      audioBitrate: 192_000,
      sampleRate: 48000,
      keyframeIntervalInSeconds: 1,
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
      error:
        e instanceof RenderInputError
          ? e.message
          : `Rendering failed in your browser: ${e instanceof Error ? e.message.slice(0, 200) : String(e)}. Try again; if it keeps failing, use Chrome or Edge on a computer.`,
      completedAt: new Date().toISOString(),
    });
  }
  await save();
}

class RenderInputError extends Error {}

/** Make sure every file the export needs can be read, and name the one that can't. */
async function preflight(props: ReturnType<typeof buildComposition>) {
  const check = async (url: string | null | undefined, what: string) => {
    if (!url) throw new RenderInputError(`${what} is missing. Upload it again, then generate.`);
    const ok = await fetch(url).then((r) => r.ok, () => false);
    if (!ok) throw new RenderInputError(`${what} couldn't be loaded. Upload it again, then generate.`);
  };
  for (const c of props.clips) await check(c.src, `The video for clip #${c.rank}${c.title ? ` ("${c.title}")` : ""}`);
  if (props.music.enabled) await check(props.music.src, "The background music");
  const sfx = props.style.sfx;
  if (sfx.enabled) {
    const assets = (globalThis as unknown as { __RS_ASSETS?: Record<string, string> }).__RS_ASSETS ?? {};
    for (const id of new Set([sfx.rankReveal, sfx.transition])) if (id !== "none") await check(assets[`sfx/${id}.wav`], "A sound effect");
  }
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
    const list = (await listStored()).sort((a, z) => z.updatedAt.localeCompare(a.updatedAt));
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
      if (method === "GET") {
        if (recoverInterrupted(s)) await store(s).catch(() => undefined);
        return ok({ project: s.doc, mediaUrls: await urlsFor(projectKeys(s.doc)) });
      }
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
        projects.delete(id);
        await db.del("projects", id);
        await cloudDelete(pkey(id));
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
        enqueueIngest(id, clipId, key);
        return ok({ ok: true, status: "processing" });
      }
      if (action === "transcribe") throw new HttpErr(400, "Automatic captions aren't available in the browser version. Type captions manually instead.");
    }
  }

  if (path === "/api/assets/upload-url" && method === "GET") {
    const list = ((await cloudList<MusicAsset>("music").catch(() => null)) ?? (await db.all<MusicAsset>("assets"))).sort((a, z) => z.createdAt.localeCompare(a.createdAt));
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
    let key = String(b.key || "");
    const raw = await db.get<Blob>("blobs", key);
    if (!raw) throw new HttpErr(400, "The upload didn't finish. Please try again.");
    if ((await getCloud())?.assets) {
      const small = await compressAudio(raw).catch(() => null);
      const k = small ? await cloudUpload(small, "video/mp4").catch(() => null) : null;
      if (k && small) {
        await db.put("blobs", k, small);
        await db.del("blobs", key);
        key = k;
      }
    }
    const asset: MusicAsset = { id: String(b.assetId), name: String(b.name || "Music").slice(0, 200), storageKey: key, metadata: { duration: Number(b.duration) || 0 }, createdAt: new Date().toISOString() };
    await db.put("assets", asset.id, asset);
    await cloudPut(`m_${asset.id}`, "music", asset).catch(() => undefined);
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
    // With account storage the compressed copy is what gets kept, so the
    // original only needs to live in memory (copying big phone videos into
    // browser storage is slow). Without it, this device is the only copy.
    if (await getCloud()) db.putMemory("blobs", key, file);
    else await db.put("blobs", key, file);
    onProgress(1);
  };
}
