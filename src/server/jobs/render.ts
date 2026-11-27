import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { bundle } from "@remotion/bundler";
import { renderMedia, selectComposition } from "@remotion/renderer";
import { buildComposition } from "@/lib/composition/build";
import { COMPOSITION_ID } from "@/remotion/Root";
import type { RenderJobRow, Repo } from "../db/types";
import { env } from "../env";
import { faststart } from "../media/ffmpeg";
import type { ObjectStorage } from "../storage/types";

let bundlePromise: Promise<string> | null = null;

/** Bundle the Remotion composition once per worker process. */
export function getBundle(): Promise<string> {
  if (!bundlePromise) {
    const root = process.cwd();
    bundlePromise = bundle({
      entryPoint: path.join(root, "src/remotion/index.ts"),
      publicDir: path.join(root, "public"),
      webpackOverride: (config) => ({
        ...config,
        resolve: { ...config.resolve, alias: { ...(config.resolve?.alias ?? {}), "@": path.join(root, "src") } },
      }),
    }).catch((e) => {
      bundlePromise = null;
      throw e;
    });
  }
  return bundlePromise;
}

/**
 * Render a project snapshot to an H.264/AAC 1080×1920 MP4.
 * `mediaBase` resolves storage keys to URLs the headless browser can fetch.
 */
export async function runRender(
  job: RenderJobRow,
  repo: Repo,
  storage: ObjectStorage,
  resolveMedia: (keys: string[]) => Promise<(key: string) => string>,
) {
  const tmp = await fs.promises.mkdtemp(path.join(os.tmpdir(), "rs-render-"));
  let lastWrite = 0;
  try {
    const project = job.snapshot;
    const keys = project.clips.flatMap((c) => (c.mediaKey ? [c.mediaKey] : []));
    if (project.music.mediaKey) keys.push(project.music.mediaKey);
    const resolve = await resolveMedia(keys);
    const inputProps = buildComposition(project, resolve, "full");
    if (!inputProps.clips.length) throw new Error("This project has no ready clips to render.");

    const serveUrl = await getBundle();
    await repo.updateRenderJob(job.id, { progress: 0.02 });
    const browserExecutable = env.browserExecutable || undefined;
    const composition = await selectComposition({ serveUrl, id: COMPOSITION_ID, inputProps, browserExecutable });
    const raw = path.join(tmp, "raw.mp4");
    await renderMedia({
      composition,
      serveUrl,
      codec: "h264",
      audioCodec: "aac",
      pixelFormat: "yuv420p",
      colorSpace: "bt709",
      crf: 18,
      outputLocation: raw,
      inputProps,
      browserExecutable,
      concurrency: env.renderConcurrency ?? undefined,
      chromiumOptions: { gl: "swangle" },
      onProgress: ({ progress }) => {
        const t = Date.now();
        if (t - lastWrite > 1000) {
          lastWrite = t;
          void repo.updateRenderJob(job.id, { progress: Math.min(0.97, 0.02 + progress * 0.93) }).catch(() => undefined);
        }
      },
    });
    const final = path.join(tmp, "final.mp4");
    await faststart(raw, final);
    const outputKey = `u/${job.ownerId}/renders/${job.id}.mp4`;
    await storage.putFile(outputKey, final, "video/mp4");
    await repo.updateRenderJob(job.id, { status: "completed", progress: 1, outputKey, completedAt: new Date().toISOString() });
  } catch (e) {
    console.error("[render]", job.id, e);
    const message = e instanceof Error ? e.message : String(e);
    await repo.updateRenderJob(job.id, {
      status: "failed",
      error: message.includes("no ready clips") ? message : `Rendering failed: ${message.slice(0, 300)}`,
      completedAt: new Date().toISOString(),
    });
  } finally {
    await fs.promises.rm(tmp, { recursive: true, force: true });
  }
}
