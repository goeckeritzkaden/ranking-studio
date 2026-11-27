import { emptyClip } from "@/lib/composition/templates";
import { HttpError, requireUser } from "@/server/auth";
import { getRepo } from "@/server/db";
import { env } from "@/server/env";
import { handle, json } from "@/server/http";
import { findProvider } from "@/server/import/providers";
import { rateLimit } from "@/server/ratelimit";
import { loadOwnedProject } from "@/server/services/projects";
import { getStorage } from "@/server/storage";

export const runtime = "nodejs";

/** Step 2: the file is in storage (or a URL was given) → queue processing. */
export const POST = handle(async (req: Request, { params }: { params: Promise<{ id: string; clipId: string }> }) => {
  const user = await requireUser();
  rateLimit(`ingest:${user.id}`, 60, 60_000);
  const { id, clipId } = await params;
  if (!/^[A-Za-z0-9_-]{4,64}$/.test(clipId)) throw new HttpError(400, "Invalid clip id.");
  const project = await loadOwnedProject(user.id, id);
  const body = (await req.json().catch(() => ({}))) as { key?: string; url?: string; size?: number; sortOrder?: number; rightsConfirmed?: boolean };
  if (!body.rightsConfirmed) throw new HttpError(400, "Please confirm you have the rights to use this video.", "rights");
  const repo = await getRepo();
  const exists = project.clips.find((c) => c.id === clipId);
  if (!exists && project.clips.length >= 10) throw new HttpError(400, "A ranking can have at most 10 clips.");
  const clip = exists ?? emptyClip(clipId);

  let payload: Record<string, unknown>;
  if (body.url) {
    const found = findProvider(body.url);
    if ("error" in found) throw new HttpError(400, found.error, "unsupported_url");
    clip.sourceType = "url";
    clip.sourceUrl = found.url.toString();
    payload = { url: found.url.toString() };
  } else if (body.key) {
    if (!body.key.startsWith(`u/${user.id}/uploads/`)) throw new HttpError(403, "That upload doesn't belong to you.");
    const storage = await getStorage();
    const size = await storage.size(body.key);
    if (size === null) throw new HttpError(400, "The upload didn't finish. Please try again.", "missing_upload");
    if (body.size && size !== Number(body.size)) {
      await storage.delete([body.key]);
      throw new HttpError(400, "The upload was incomplete. Please try uploading this file again.", "incomplete_upload");
    }
    if (size > env.maxUploadBytes) {
      await storage.delete([body.key]);
      throw new HttpError(400, "File is too large.");
    }
    clip.sourceType = "upload";
    clip.sourceUrl = null;
    payload = { sourceKey: body.key };
  } else throw new HttpError(400, "Nothing to import.");

  await repo.upsertClipForIngest(user.id, id, clip, Number.isFinite(body.sortOrder) ? Number(body.sortOrder) : project.clips.length);
  await repo.enqueueJob({ ownerId: user.id, projectId: id, clipId, type: "ingest", payload });
  return json({ ok: true, status: "processing" });
});
