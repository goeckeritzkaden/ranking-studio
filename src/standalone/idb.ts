/** Tiny IndexedDB key-value store with an in-memory fallback (private windows, blocked storage). */
type StoreName = "projects" | "blobs" | "renders" | "assets";
const STORES: StoreName[] = ["projects", "blobs", "renders", "assets"];

let dbPromise: Promise<IDBDatabase | null> | null = null;
const memory: Record<StoreName, Map<string, unknown>> = { projects: new Map(), blobs: new Map(), renders: new Map(), assets: new Map() };

function open(): Promise<IDBDatabase | null> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve) => {
    try {
      const req = indexedDB.open("ranking-studio", 1);
      req.onupgradeneeded = () => STORES.forEach((s) => req.result.objectStoreNames.contains(s) || req.result.createObjectStore(s));
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  return dbPromise;
}

function tx<T>(store: StoreName, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return open().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        if (!db) return reject(new Error("no-idb"));
        const r = fn(db.transaction(store, mode).objectStore(store));
        r.onsuccess = () => resolve(r.result);
        r.onerror = () => reject(r.error);
      }),
  );
}

export async function get<T>(store: StoreName, key: string): Promise<T | undefined> {
  try {
    return (await tx<T>(store, "readonly", (s) => s.get(key) as IDBRequest<T>)) ?? (memory[store].get(key) as T | undefined);
  } catch {
    return memory[store].get(key) as T | undefined;
  }
}

export async function put(store: StoreName, key: string, value: unknown): Promise<void> {
  memory[store].set(key, value);
  try {
    await tx(store, "readwrite", (s) => s.put(value, key));
  } catch {
    /* memory only */
  }
}

/** Keep a value for this page session only (no disk write). */
export function putMemory(store: StoreName, key: string, value: unknown) {
  memory[store].set(key, value);
}

export async function del(store: StoreName, key: string): Promise<void> {
  memory[store].delete(key);
  try {
    await tx(store, "readwrite", (s) => s.delete(key));
  } catch {}
}

export async function all<T>(store: StoreName): Promise<T[]> {
  try {
    const vals = await tx<T[]>(store, "readonly", (s) => s.getAll() as IDBRequest<T[]>);
    return vals.length ? vals : ([...memory[store].values()] as T[]);
  } catch {
    return [...memory[store].values()] as T[];
  }
}
