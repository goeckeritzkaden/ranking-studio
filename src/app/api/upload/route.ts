import fs from "node:fs";
import path from "node:path";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { HttpError, requireUser } from "@/server/auth";
import { env } from "@/server/env";
import { handle, json } from "@/server/http";
import { verifyToken } from "@/server/sign";
import { localPathFor } from "@/server/storage/local";
import { ownerFromKey } from "@/server/storage/types";

export const runtime = "nodejs";

/** Local-storage upload target (Supabase uploads go straight to Supabase via signed URL). */
export const PUT = handle(async (req: Request) => {
  if (env.storageBackend !== "local") throw new HttpError(404, "Not found");
  const user = await requireUser();
  const token = new URL(req.url).searchParams.get("token") || "";
  const data = verifyToken<{ key: string; maxBytes: number }>(token);
  if (!data) throw new HttpError(403, "This upload link has expired. Please try again.");
  if (ownerFromKey(data.key) !== user.id) throw new HttpError(403, "Forbidden");
  if (!req.body) throw new HttpError(400, "Empty upload.");
  const dest = localPathFor(data.key);
  await fs.promises.mkdir(path.dirname(dest), { recursive: true });
  let total = 0;
  const limiter = new Transform({
    transform(chunk: Buffer, _enc, cb) {
      total += chunk.length;
      if (total > data.maxBytes) cb(new HttpError(413, "File is too large."));
      else cb(null, chunk);
    },
  });
  try {
    await pipeline(Readable.fromWeb(req.body as import("node:stream/web").ReadableStream), limiter, fs.createWriteStream(dest));
  } catch (e) {
    await fs.promises.rm(dest, { force: true });
    throw e instanceof HttpError ? e : new HttpError(400, "The upload was interrupted. Please try again.");
  }
  const declared = Number(req.headers.get("content-length") || 0);
  if (declared && declared !== total) {
    await fs.promises.rm(dest, { force: true });
    throw new HttpError(400, "The upload was incomplete. Please try again.");
  }
  return json({ ok: true, size: total });
});
