import { nanoid } from "nanoid";
import type { ProjectDoc } from "@/lib/composition/types";
import { HttpError } from "../auth";
import { getRepo } from "../db";
import { getStorage } from "../storage";

export function newId() {
  return nanoid(12);
}

export async function loadOwnedProject(ownerId: string, id: string): Promise<ProjectDoc> {
  const repo = await getRepo();
  const p = await repo.getProject(ownerId, id);
  if (!p) throw new HttpError(404, "This project doesn't exist or you don't have access to it.", "not_found");
  return p;
}

/** Every storage key the editor needs a URL for. */
export function projectKeys(p: ProjectDoc): string[] {
  const keys = new Set<string>();
  for (const c of p.clips) for (const k of [c.proxyKey, c.thumbnailKey, c.filmstripKey]) if (k) keys.add(k);
  if (p.music.mediaKey) keys.add(p.music.mediaKey);
  return [...keys];
}

export async function mediaUrlsFor(keys: string[]): Promise<Record<string, string>> {
  const storage = await getStorage();
  return storage.getUrls(keys);
}

/** Copy a project. Media files are shared (immutable keys), so this is cheap. */
export async function duplicateProject(ownerId: string, id: string, name?: string): Promise<string> {
  const repo = await getRepo();
  const src = await loadOwnedProject(ownerId, id);
  const copy: ProjectDoc = structuredClone(src);
  copy.id = newId();
  copy.name = name ?? `${src.name} (copy)`;
  copy.clips = copy.clips.map((c) => ({ ...c, id: newId() }));
  await repo.createProject(ownerId, copy);
  return copy.id;
}
