import { HttpError, requireUser } from "@/server/auth";
import { getRepo } from "@/server/db";
import { env } from "@/server/env";
import { handle, json } from "@/server/http";
import { rateLimit } from "@/server/ratelimit";
import { loadOwnedProject } from "@/server/services/projects";
import { renderJobView } from "@/server/services/renders";

export const runtime = "nodejs";
type Ctx = { params: Promise<{ id: string }> };

/** Queue a render. The snapshot is read from the database, never from the request body. */
export const POST = handle(async (_req: Request, { params }: Ctx) => {
  const user = await requireUser();
  rateLimit(`render:${user.id}`, 5, 60_000);
  const { id } = await params;
  const repo = await getRepo();
  const project = await loadOwnedProject(user.id, id);
  const ready = project.clips.filter((c) => c.mediaKey && c.status === "ready" && c.trimEnd > c.trimStart);
  if (!ready.length) throw new HttpError(400, "Add at least one clip before generating your video.", "no_clips");
  const processing = project.clips.filter((c) => c.status === "uploading" || c.status === "processing");
  if (processing.length) throw new HttpError(400, "Some clips are still processing. Wait until they're ready, then generate.", "processing");
  if ((await repo.countActiveRenders(user.id)) >= env.maxActiveRenders)
    throw new HttpError(429, "You already have a render in progress. Wait for it to finish.", "busy");
  if ((await repo.countRecentRenders(user.id, new Date(Date.now() - 3600_000).toISOString())) >= env.rendersPerHour)
    throw new HttpError(429, "Hourly render limit reached. Please try again later.", "limit");
  const jobId = await repo.createRenderJob(user.id, id, project);
  return json({ jobId }, { status: 202 });
});

export const GET = handle(async (_req: Request, { params }: Ctx) => {
  const user = await requireUser();
  const { id } = await params;
  const job = await (await getRepo()).latestRenderJob(user.id, id);
  return json({ job: job ? await renderJobView(job) : null });
});
