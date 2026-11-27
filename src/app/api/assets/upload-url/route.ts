import { nanoid } from "nanoid";
import { HttpError, requireUser } from "@/server/auth";
import { getRepo } from "@/server/db";
import { env } from "@/server/env";
import { handle, json } from "@/server/http";
import { rateLimit } from "@/server/ratelimit";
import { getStorage } from "@/server/storage";
import { validateUpload } from "@/server/validation";

export const runtime = "nodejs";

export const GET = handle(async () => {
  const user = await requireUser();
  const repo = await getRepo();
  const assets = await repo.listAssets(user.id, "music");
  const urls = await (await getStorage()).getUrls(assets.map((a) => a.storageKey));
  return json({ assets: assets.map((a) => ({ id: a.id, name: a.name, storageKey: a.storageKey, url: urls[a.storageKey], metadata: a.metadata })) });
});

/** Background music upload (step 1). */
export const POST = handle(async (req: Request) => {
  const user = await requireUser();
  rateLimit(`upload:${user.id}`, 60, 60_000);
  const body = (await req.json().catch(() => ({}))) as { fileName?: string; mime?: string; size?: number };
  const v = validateUpload("audio", body.fileName ?? "", body.mime ?? "", Number(body.size), env.maxMusicBytes);
  if (!v.ok) throw new HttpError(400, v.error);
  const assetId = nanoid(12);
  const key = `u/${user.id}/music/${nanoid(16)}${v.ext}`;
  const target = await (await getStorage()).createUploadTarget(key, body.mime || "application/octet-stream", env.maxMusicBytes);
  return json({ assetId, key, target });
});
