import { requireUser } from "@/server/auth";
import { handle, json } from "@/server/http";
import { rateLimit } from "@/server/ratelimit";
import { duplicateProject } from "@/server/services/projects";

export const runtime = "nodejs";

export const POST = handle(async (_req: Request, { params }: { params: Promise<{ id: string }> }) => {
  const user = await requireUser();
  rateLimit(`create:${user.id}`, 30, 60_000);
  const { id } = await params;
  return json({ id: await duplicateProject(user.id, id) }, { status: 201 });
});
