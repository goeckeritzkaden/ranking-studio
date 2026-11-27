/**
 * Ranking Studio background worker.
 *
 * Runs outside the web app (Railway / Render / Fly.io container, or locally
 * via `npm run worker`). Polls the database queue for:
 *   - ingest jobs      → ffprobe, normalize, proxy, thumbnail, filmstrip, audio
 *   - transcribe jobs  → word-level captions
 *   - render jobs      → Remotion composition → H.264/AAC MP4
 */
import fs from "node:fs";
import http from "node:http";
import { getRepo } from "@/server/db";
import { env } from "@/server/env";
import { runIngest, runTranscribe } from "@/server/jobs/ingest";
import { getBundle, runRender } from "@/server/jobs/render";
import { getStorage } from "@/server/storage";
import { localPathFor } from "@/server/storage/local";

const POLL_MS = 1000;
const INGEST_CONCURRENCY = Number(process.env.INGEST_CONCURRENCY || 2);
let running = true;

/** Local backend only: serve stored media to the headless renderer over HTTP (with Range support). */
function startLocalMediaServer(): Promise<string> {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      try {
        const key = decodeURIComponent((req.url || "").replace(/^\/media\//, "").split("?")[0]);
        const file = localPathFor(key);
        const stat = fs.statSync(file);
        const type = file.endsWith(".mp4") ? "video/mp4" : file.endsWith(".mp3") ? "audio/mpeg" : file.endsWith(".jpg") ? "image/jpeg" : "application/octet-stream";
        const range = /bytes=(\d*)-(\d*)/.exec(req.headers.range || "");
        res.setHeader("Accept-Ranges", "bytes");
        res.setHeader("Access-Control-Allow-Origin", "*");
        res.setHeader("Content-Type", type);
        if (range) {
          const start = range[1] ? Number(range[1]) : 0;
          const end = range[2] ? Math.min(Number(range[2]), stat.size - 1) : stat.size - 1;
          res.writeHead(206, { "Content-Range": `bytes ${start}-${end}/${stat.size}`, "Content-Length": end - start + 1 });
          fs.createReadStream(file, { start, end }).pipe(res);
        } else {
          res.writeHead(200, { "Content-Length": stat.size });
          fs.createReadStream(file).pipe(res);
        }
      } catch {
        res.writeHead(404).end();
      }
    });
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address() as { port: number };
      resolve(`http://127.0.0.1:${addr.port}/media/`);
    });
  });
}

async function main() {
  const repo = await getRepo();
  const storage = await getStorage();
  await repo.failStaleJobs();

  const localBase = storage.kind === "local" ? await startLocalMediaServer() : null;
  const resolveMedia = async (keys: string[]) => {
    if (localBase) return (k: string) => localBase + k.split("/").map(encodeURIComponent).join("/");
    const urls = await storage.getUrls(keys, 24 * 3600);
    return (k: string) => urls[k];
  };

  console.log(`[worker] backend=${env.backend} storage=${storage.kind} transcription=${env.transcriptionProvider}`);
  // Warm the Remotion bundle so the first render starts quickly.
  getBundle().then(
    () => console.log("[worker] remotion bundle ready"),
    (e) => console.error("[worker] bundle failed", e),
  );

  let ingestActive = 0;
  const ingestLoop = async () => {
    while (running) {
      if (ingestActive >= INGEST_CONCURRENCY) {
        await sleep(POLL_MS);
        continue;
      }
      const job = await repo.claimJob(["ingest", "transcribe"]).catch((e) => {
        console.error("[worker] claim failed", e);
        return null;
      });
      if (!job) {
        await sleep(POLL_MS);
        continue;
      }
      ingestActive++;
      console.log(`[worker] ${job.type} ${job.clipId}`);
      const fn = job.type === "ingest" ? runIngest : runTranscribe;
      fn(job, repo, storage)
        .then(() => repo.finishJob(job.id, "completed"))
        .catch((e) => repo.finishJob(job.id, "failed", e instanceof Error ? e.message.slice(0, 500) : String(e)))
        .finally(() => ingestActive--);
    }
  };

  const renderLoop = async () => {
    while (running) {
      const job = await repo.claimRenderJob().catch((e) => {
        console.error("[worker] claim render failed", e);
        return null;
      });
      if (!job) {
        await sleep(POLL_MS);
        continue;
      }
      console.log(`[worker] render ${job.id} (${job.snapshot.clips.length} clips)`);
      const t = Date.now();
      await runRender(job, repo, storage, resolveMedia);
      console.log(`[worker] render ${job.id} finished in ${((Date.now() - t) / 1000).toFixed(1)}s`);
    }
  };

  await Promise.all([ingestLoop(), renderLoop()]);
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

process.on("SIGINT", () => {
  running = false;
  process.exit(0);
});
process.on("SIGTERM", () => {
  running = false;
  process.exit(0);
});

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
