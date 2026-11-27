import { env } from "../env";
import type { ObjectStorage } from "./types";

const g = globalThis as unknown as { __rsStorage?: ObjectStorage };

export async function getStorage(): Promise<ObjectStorage> {
  if (g.__rsStorage) return g.__rsStorage;
  if (env.storageBackend === "supabase") {
    const { SupabaseStorage } = await import("./supabase");
    g.__rsStorage = new SupabaseStorage();
  } else {
    const { LocalStorage } = await import("./local");
    g.__rsStorage = new LocalStorage();
  }
  return g.__rsStorage;
}

export * from "./types";
