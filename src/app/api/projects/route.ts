import { newProjectDoc } from "@/lib/composition/templates";
import { emptyClip } from "@/lib/composition/templates";
import { requireUser } from "@/server/auth";
import { getRepo } from "@/server/db";
import { handle, json } from "@/server/http";
import { rateLimit } from "@/server/ratelimit";
import { mediaUrlsFor, newId } from "@/server/services/projects";

export const runtime = "nodejs";

export const GET = handle(async () => {
  const user = await requireUser();
  const repo = await getRepo();
  const projects = await repo.listProjects(user.id);
  const urls = await mediaUrlsFor(projects.flatMap((p) => (p.thumbnailKey ? [p.thumbnailKey] : [])));
  return json({ projects: projects.map((p) => ({ ...p, thumbnailUrl: p.thumbnailKey ? urls[p.thumbnailKey] ?? null : null })) });
});

export const POST = handle(async (req: Request) => {
  const user = await requireUser();
  rateLimit(`create:${user.id}`, 30, 60_000);
  const body = (await req.json().catch(() => ({}))) as { name?: string };
  const repo = await getRepo();
  const doc = newProjectDoc(newId(), (body.name || "").trim().slice(0, 200) || "Untitled ranking");
  // Start with 5 empty clip slots.
  doc.clips = Array.from({ length: 5 }, () => emptyClip(newId()));
  await repo.createProject(user.id, doc);
  return json({ id: doc.id }, { status: 201 });
});
