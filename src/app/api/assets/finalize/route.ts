import { HttpError, requireUser } from "@/server/auth";
import { getRepo } from "@/server/db";
import { env } from "@/server/env";
import { handle, json } from "@/server/http";
import { getStorage } from "@/server/storage";

export const runtime = "nodejs";

/** Background music upload (step 2): register the stored file as an asset. */
export const POST = handle(async (req: Request) => {
  const user = await requireUser();
  const body = (await req.json().catch(() => ({}))) as { assetId?: string; key?: string; name?: string; duration?: number };
  if (!body.assetId || !/^[A-Za-z0-9_-]{6,32}$/.test(body.assetId)) throw new HttpError(400, "Invalid asset.");
  if (!body.key || !body.key.startsWith(`u/${user.id}/music/`)) throw new HttpError(403, "Forbidden");
  const storage = await getStorage();
  const size = await storage.size(body.key);
  if (size === null) throw new HttpError(400, "The upload didn't finish. Please try again.");
  if (size > env.maxMusicBytes) {
    await storage.delete([body.key]);
    throw new HttpError(400, "File is too large.");
  }
  const repo = await getRepo();
  const name = (body.name || "Music").slice(0, 200);
  const duration = Math.max(0, Math.min(3600, Number(body.duration) || 0));
  await repo.createAsset({ id: body.assetId, ownerId: user.id, assetType: "music", storageKey: body.key, name, metadata: { duration, size } });
  return json({ asset: { id: body.assetId, name, storageKey: body.key, url: await storage.getUrl(body.key), metadata: { duration } } });
});
