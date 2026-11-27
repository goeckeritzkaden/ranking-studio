import { HttpError, requireUser } from "@/server/auth";
import { getRepo } from "@/server/db";
import { handle, json } from "@/server/http";
import { renderJobView } from "@/server/services/renders";

export const runtime = "nodejs";

export const GET = handle(async (_req: Request, { params }: { params: Promise<{ id: string }> }) => {
  const user = await requireUser();
  const { id } = await params;
  const job = await (await getRepo()).getRenderJob(user.id, id);
  if (!job) throw new HttpError(404, "Render not found.");
  return json({ job: await renderJobView(job) });
});
