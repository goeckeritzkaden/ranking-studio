import { HttpError, requireUser } from "@/server/auth";
import { getRepo } from "@/server/db";
import { env } from "@/server/env";
import { handle, json } from "@/server/http";
import { rateLimit } from "@/server/ratelimit";
import { getTranscriber } from "@/server/transcribe";

export const runtime = "nodejs";

/** Retry automatic captions for one clip. */
export const POST = handle(async (_req: Request, { params }: { params: Promise<{ id: string; clipId: string }> }) => {
  const user = await requireUser();
  rateLimit(`stt:${user.id}`, 10, 60_000);
  const { id, clipId } = await params;
  const repo = await getRepo();
  const owner = await repo.getClipOwner(clipId);
  if (!owner || owner.ownerId !== user.id || owner.projectId !== id) throw new HttpError(404, "Clip not found.");
  if (!getTranscriber()) throw new HttpError(400, "Automatic captions aren't configured on this server. Add an OPENAI_API_KEY or type captions manually.", "stt_unavailable");
  const since = new Date(Date.now() - 3600_000).toISOString();
  if ((await repo.countRecentJobs(user.id, "transcribe", since)) >= env.transcriptionsPerHour)
    throw new HttpError(429, "Hourly transcription limit reached. Try again later.");
  const clip = await repo.workerGetClip(clipId);
  if (!clip?.audioKey) throw new HttpError(400, "This clip has no audio to transcribe.");
  await repo.workerUpdateCaptions(clipId, { status: "pending", error: null });
  await repo.enqueueJob({ ownerId: user.id, projectId: id, clipId, type: "transcribe", payload: { audioKey: clip.audioKey } });
  return json({ ok: true });
});
