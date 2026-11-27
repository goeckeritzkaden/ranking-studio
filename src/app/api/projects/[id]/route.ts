import { requireUser, HttpError } from "@/server/auth";
import { getRepo } from "@/server/db";
import { handle, json } from "@/server/http";
import { loadOwnedProject, mediaUrlsFor, projectKeys } from "@/server/services/projects";
import { projectDocSchema } from "@/server/validation";

export const runtime = "nodejs";
type Ctx = { params: Promise<{ id: string }> };

export const GET = handle(async (_req: Request, { params }: Ctx) => {
  const user = await requireUser();
  const { id } = await params;
  const project = await loadOwnedProject(user.id, id);
  return json({ project, mediaUrls: await mediaUrlsFor(projectKeys(project)) });
});

/** Auto-save. Only user-editable fields are persisted; media fields are server-owned. */
export const PUT = handle(async (req: Request, { params }: Ctx) => {
  const user = await requireUser();
  const { id } = await params;
  const parsed = projectDocSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) throw new HttpError(400, "The project data was invalid and could not be saved.", "invalid");
  if (parsed.data.id !== id) throw new HttpError(400, "Project id mismatch.");
  const repo = await getRepo();
  const res = await repo.saveProject(user.id, parsed.data);
  return json(res);
});

export const PATCH = handle(async (req: Request, { params }: Ctx) => {
  const user = await requireUser();
  const { id } = await params;
  const body = (await req.json().catch(() => ({}))) as { name?: string };
  const name = (body.name || "").trim();
  if (!name) throw new HttpError(400, "Name can't be empty.");
  const ok = await (await getRepo()).renameProject(user.id, id, name);
  if (!ok) throw new HttpError(404, "Project not found.");
  return json({ ok: true });
});

export const DELETE = handle(async (_req: Request, { params }: Ctx) => {
  const user = await requireUser();
  const { id } = await params;
  const ok = await (await getRepo()).deleteProject(user.id, id);
  if (!ok) throw new HttpError(404, "Project not found.");
  return json({ ok: true });
});
