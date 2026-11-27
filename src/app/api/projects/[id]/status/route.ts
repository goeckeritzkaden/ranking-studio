import { requireUser } from "@/server/auth";
import { handle, json } from "@/server/http";
import { loadOwnedProject, mediaUrlsFor, projectKeys } from "@/server/services/projects";

export const runtime = "nodejs";

/** Server-owned clip state, polled by the editor while clips are processing. */
export const GET = handle(async (_req: Request, { params }: { params: Promise<{ id: string }> }) => {
  const user = await requireUser();
  const { id } = await params;
  const p = await loadOwnedProject(user.id, id);
  const clips = p.clips.map((c) => ({
    id: c.id,
    mediaKey: c.mediaKey,
    proxyKey: c.proxyKey,
    thumbnailKey: c.thumbnailKey,
    filmstripKey: c.filmstripKey,
    sourceDuration: c.sourceDuration,
    width: c.width,
    height: c.height,
    hasAudio: c.hasAudio,
    status: c.status,
    error: c.error,
    trimStart: c.trimStart,
    trimEnd: c.trimEnd,
    captions: c.captions,
  }));
  return json({ clips, mediaUrls: await mediaUrlsFor(projectKeys(p)) });
});
