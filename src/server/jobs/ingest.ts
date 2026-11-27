import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { nanoid } from "nanoid";
import type { Repo } from "../db/types";
import { env } from "../env";
import { findProvider, ImportError } from "../import/providers";
import { extractAudio, filmstrip, makeProxy, normalize, probe, thumbnail } from "../media/ffmpeg";
import type { ObjectStorage } from "../storage/types";
import { getTranscriber } from "../transcribe";
import type { JobRow } from "../db/types";

/** Turn a raw upload (or URL import) into render-ready media for a clip. */
export async function runIngest(job: JobRow, repo: Repo, storage: ObjectStorage) {
  const clipId = job.clipId!;
  const clip = await repo.workerGetClip(clipId);
  if (!clip) return; // clip deleted meanwhile
  const tmp = await fs.promises.mkdtemp(path.join(os.tmpdir(), "rs-ingest-"));
  const prefix = `u/${job.ownerId}/clips/${clipId}/${nanoid(10)}`;
  try {
    await repo.workerUpdateClip(clipId, { status: "processing", error: null });
    const input = path.join(tmp, "source");
    const payload = job.payload as { sourceKey?: string; url?: string };
    if (payload.url) {
      const found = findProvider(payload.url);
      if ("error" in found) throw new ImportError(found.error);
      await found.provider.import(found.url, input);
    } else if (payload.sourceKey) {
      if (!payload.sourceKey.startsWith(`u/${job.ownerId}/`)) throw new Error("forbidden source");
      await storage.download(payload.sourceKey, input);
    } else throw new Error("Nothing to ingest");

    const info = await probe(input).catch(() => {
      throw new ImportError("This file couldn't be read as a video. It may be corrupted or in an unsupported format.");
    });
    if (!info.hasVideo) throw new ImportError("This file has no video track.");
    if (info.duration <= 0.2) throw new ImportError("This video is too short.");
    if (info.duration > env.maxClipSeconds)
      throw new ImportError(`This video is ${Math.round(info.duration)}s long. The maximum is ${env.maxClipSeconds}s. Trim it before uploading.`);

    const master = path.join(tmp, "master.mp4");
    const proxy = path.join(tmp, "proxy.mp4");
    const thumb = path.join(tmp, "thumb.jpg");
    const strip = path.join(tmp, "strip.jpg");
    const audio = path.join(tmp, "audio.mp3");
    await normalize(input, master, info.hasAudio);
    const m = await probe(master);
    await Promise.all([makeProxy(master, proxy, m.hasAudio), thumbnail(master, thumb, m.duration), filmstrip(master, strip, m.duration)]);
    if (m.hasAudio) await extractAudio(master, audio);

    const keys = {
      mediaKey: `${prefix}-master.mp4`,
      proxyKey: `${prefix}-proxy.mp4`,
      thumbnailKey: `${prefix}-thumb.jpg`,
      filmstripKey: `${prefix}-strip.jpg`,
      audioKey: m.hasAudio ? `${prefix}-audio.mp3` : null,
    };
    await storage.putFile(keys.mediaKey, master, "video/mp4");
    await storage.putFile(keys.proxyKey, proxy, "video/mp4");
    await storage.putFile(keys.thumbnailKey, thumb, "image/jpeg");
    await storage.putFile(keys.filmstripKey, strip, "image/jpeg");
    if (keys.audioKey) await storage.putFile(keys.audioKey, audio, "audio/mpeg");

    // Make sure the clip still exists before pointing it at the new media.
    if (!(await repo.workerGetClip(clipId))) return;
    const duration = Math.floor(m.duration * 100) / 100;
    await repo.workerUpdateClip(clipId, {
      ...keys,
      sourceDuration: duration,
      width: m.width,
      height: m.height,
      hasAudio: m.hasAudio,
      trimStart: 0,
      trimEnd: duration,
      status: "ready",
      error: null,
    });
    await repo.setProjectThumbnail(clip.projectId, keys.thumbnailKey);
    if (payload.sourceKey) await storage.delete([payload.sourceKey]).catch(() => undefined);

    // Captions
    if (!m.hasAudio) {
      await repo.workerUpdateCaptions(clipId, { status: "unavailable", error: "This clip has no audio to transcribe.", words: [] });
    } else if (!getTranscriber()) {
      await repo.workerUpdateCaptions(clipId, { status: "unavailable", error: "Automatic captions aren't configured on this server. You can type captions manually.", words: [] });
    } else {
      const since = new Date(Date.now() - 3600_000).toISOString();
      if ((await repo.countRecentJobs(job.ownerId, "transcribe", since)) >= env.transcriptionsPerHour) {
        await repo.workerUpdateCaptions(clipId, { status: "failed", error: "Hourly transcription limit reached. Try again later or type captions manually." });
      } else {
        await repo.workerUpdateCaptions(clipId, { status: "pending" });
        await repo.enqueueJob({ ownerId: job.ownerId, projectId: clip.projectId, clipId, type: "transcribe", payload: { audioKey: keys.audioKey } });
      }
    }
  } catch (e) {
    const msg = e instanceof ImportError ? e.message : "We couldn't process this video. Try re-exporting it as MP4 (H.264) and uploading again.";
    console.error("[ingest]", clipId, e);
    await repo.workerUpdateClip(clipId, { status: "failed", error: msg });
    throw e;
  } finally {
    await fs.promises.rm(tmp, { recursive: true, force: true });
  }
}

export async function runTranscribe(job: JobRow, repo: Repo, storage: ObjectStorage) {
  const clipId = job.clipId!;
  const t = getTranscriber();
  const audioKey = (job.payload as { audioKey?: string }).audioKey;
  if (!t || !audioKey) {
    await repo.workerUpdateCaptions(clipId, { status: "unavailable", error: "Automatic captions aren't configured on this server." });
    return;
  }
  const tmp = await fs.promises.mkdtemp(path.join(os.tmpdir(), "rs-stt-"));
  try {
    const file = path.join(tmp, "audio.mp3");
    await storage.download(audioKey, file);
    const words = await t.transcribe(file);
    await repo.workerUpdateCaptions(clipId, { status: "ready", words, error: words.length ? null : "No speech was detected in this clip." });
  } catch (e) {
    console.error("[transcribe]", clipId, e);
    await repo.workerUpdateCaptions(clipId, { status: "failed", error: "Transcription failed. You can retry or type captions manually." });
    throw e;
  } finally {
    await fs.promises.rm(tmp, { recursive: true, force: true });
  }
}
