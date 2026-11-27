import { nanoid } from "nanoid";
import { HttpError, requireUser } from "@/server/auth";
import { env } from "@/server/env";
import { handle, json } from "@/server/http";
import { rateLimit } from "@/server/ratelimit";
import { loadOwnedProject } from "@/server/services/projects";
import { getStorage } from "@/server/storage";
import { validateUpload } from "@/server/validation";

export const runtime = "nodejs";

/** Step 1 of an upload: validate metadata and hand out a direct upload target. */
export const POST = handle(async (req: Request, { params }: { params: Promise<{ id: string; clipId: string }> }) => {
  const user = await requireUser();
  rateLimit(`upload:${user.id}`, 60, 60_000);
  const { id, clipId } = await params;
  if (!/^[A-Za-z0-9_-]{4,64}$/.test(clipId)) throw new HttpError(400, "Invalid clip id.");
  await loadOwnedProject(user.id, id);
  const body = (await req.json().catch(() => ({}))) as { fileName?: string; mime?: string; size?: number };
  const v = validateUpload("video", body.fileName ?? "", body.mime ?? "", Number(body.size), env.maxUploadBytes);
  if (!v.ok) throw new HttpError(400, v.error, "invalid_file");
  // Random storage name — never derived from the user's file name.
  const key = `u/${user.id}/uploads/${nanoid(16)}${v.ext}`;
  const storage = await getStorage();
  const target = await storage.createUploadTarget(key, body.mime || "application/octet-stream", env.maxUploadBytes);
  return json({ key, target });
});
