import fs from "node:fs";
import { Readable } from "node:stream";
import { HttpError, requireUser } from "@/server/auth";
import { env } from "@/server/env";
import { handle } from "@/server/http";
import { localPathFor } from "@/server/storage/local";
import { isSafeKey, ownerFromKey } from "@/server/storage/types";

export const runtime = "nodejs";

const TYPES: Record<string, string> = { mp4: "video/mp4", jpg: "image/jpeg", mp3: "audio/mpeg", m4a: "audio/mp4", wav: "audio/wav", aac: "audio/aac", ogg: "audio/ogg" };

/** Local-storage media serving with HTTP Range support (needed for video seeking). */
export const GET = handle(async (req: Request, { params }: { params: Promise<{ key: string[] }> }) => {
  if (env.storageBackend !== "local") throw new HttpError(404, "Not found");
  const user = await requireUser();
  const key = (await params).key.map(decodeURIComponent).join("/");
  if (!isSafeKey(key) || ownerFromKey(key) !== user.id) throw new HttpError(404, "Not found");
  const file = localPathFor(key);
  let stat: fs.Stats;
  try {
    stat = await fs.promises.stat(file);
  } catch {
    throw new HttpError(404, "Not found");
  }
  const ext = key.split(".").pop() || "";
  const headers: Record<string, string> = {
    "Content-Type": TYPES[ext] ?? "application/octet-stream",
    "Accept-Ranges": "bytes",
    "Cache-Control": "private, max-age=31536000, immutable",
  };
  const url = new URL(req.url);
  if (url.searchParams.get("download")) {
    const name = (url.searchParams.get("name") || "ranking-video.mp4").replace(/[^A-Za-z0-9 ._-]/g, "");
    headers["Content-Disposition"] = `attachment; filename="${name}"`;
  }
  const range = /bytes=(\d*)-(\d*)/.exec(req.headers.get("range") || "");
  if (range) {
    const start = range[1] ? Number(range[1]) : Math.max(0, stat.size - Number(range[2]));
    const end = range[1] && range[2] ? Math.min(Number(range[2]), stat.size - 1) : stat.size - 1;
    if (start >= stat.size || start > end) return new Response(null, { status: 416, headers: { "Content-Range": `bytes */${stat.size}` } });
    const stream = Readable.toWeb(fs.createReadStream(file, { start, end })) as ReadableStream;
    return new Response(stream, { status: 206, headers: { ...headers, "Content-Range": `bytes ${start}-${end}/${stat.size}`, "Content-Length": String(end - start + 1) } });
  }
  const stream = Readable.toWeb(fs.createReadStream(file)) as ReadableStream;
  return new Response(stream, { status: 200, headers: { ...headers, "Content-Length": String(stat.size) } });
});
