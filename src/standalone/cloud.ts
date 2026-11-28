/**
 * Durable storage through the artifact runtime: project documents in the
 * viewer's private `db` subtree, media files as artifact `assets`. Survives
 * closing the app, unlike browser storage on mobile. Resolves null when the
 * page runs outside claude.ai (local testing), and the app falls back to
 * IndexedDB.
 */
type Snap = { id: string; exists: boolean; data(): Record<string, unknown> | undefined };
type DocRef = { get(): Promise<Snap>; set(d: Record<string, unknown>): Promise<void>; delete(): Promise<void> };
type Query = { where(f: string, op: string, v: unknown): Query; get(): Promise<{ docs: Snap[] }> };
type Coll = Query & { doc(id: string): DocRef };
type DB = { collection(p: string): Coll };
type Assets = { upload(b: Blob, o?: { type?: string }): Promise<{ id: string; url: string }> };
type User = { id(): Promise<string | null> };
type Runtime = { use(name: string): Promise<unknown> };

export interface Cloud {
  col: Coll;
  assets: Assets | null;
}

let cloudP: Promise<Cloud | null> | null = null;

export function getCloud(): Promise<Cloud | null> {
  if (cloudP) return cloudP;
  cloudP = (async () => {
    const rt = (window as unknown as { claude?: Runtime }).claude;
    if (!rt) return null;
    const [db, user, assets] = (await Promise.all([rt.use("db"), rt.use("user"), rt.use("assets")].map((p) => p.catch(() => null)))) as [DB | null, User | null, Assets | null];
    const uid = await user?.id().catch(() => null);
    if (!db || !uid) return null;
    return { col: db.collection(`data/users/${uid}`), assets };
  })().catch(() => null);
  return cloudP;
}

/** Retry once on a transient error, as the store asks. */
async function once<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (e) {
    if ((e as { code?: string })?.code !== "unavailable" && (e as { code?: string })?.code !== "store_unavailable") throw e;
    await new Promise((r) => setTimeout(r, 400 + Math.random() * 600));
    return fn();
  }
}

export async function cloudList<T>(kind: string): Promise<T[] | null> {
  const c = await getCloud();
  if (!c) return null;
  const snap = await once(() => c.col.where("kind", "==", kind).get());
  // Snapshots are frozen by the platform: hand out editable copies.
  return snap.docs.map((d) => d.data()?.value).filter(Boolean).map((v) => structuredClone(v) as T);
}

export async function cloudGet<T>(id: string): Promise<T | undefined | null> {
  const c = await getCloud();
  if (!c) return null;
  const s = await once(() => c.col.doc(id).get());
  return s.exists ? (structuredClone(s.data()?.value) as T) : undefined;
}

/** Writes are serialized per document (the store wants one write at a time). */
const chains = new Map<string, Promise<unknown>>();
export async function cloudPut(id: string, kind: string, value: unknown): Promise<boolean> {
  const c = await getCloud();
  if (!c) return false;
  const prev = chains.get(id) ?? Promise.resolve();
  const next = prev.catch(() => undefined).then(() => once(() => c.col.doc(id).set({ kind, value: JSON.parse(JSON.stringify(value)) })));
  chains.set(id, next);
  await next;
  return true;
}

export async function cloudDelete(id: string) {
  const c = await getCloud();
  if (c) await once(() => c.col.doc(id).delete());
}

/** Store a file durably; returns its storage key ("asset:<id>") or null when assets aren't available. */
export async function cloudUpload(blob: Blob, type: string): Promise<string | null> {
  const c = await getCloud();
  if (!c?.assets) return null;
  const r = await once(() => c.assets!.upload(blob, { type }));
  return `asset:${r.id}`;
}

export const isAssetKey = (k: string) => k.startsWith("asset:");
export const assetPath = (k: string) => `/_blob/${k.slice("asset:".length)}`;
