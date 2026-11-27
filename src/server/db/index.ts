import { env } from "../env";
import type { Repo } from "./types";

const g = globalThis as unknown as { __rsRepo?: Repo };

/** Singleton data repository for the configured backend. */
export async function getRepo(): Promise<Repo> {
  if (g.__rsRepo) return g.__rsRepo;
  if (env.backend === "supabase") {
    const { SupabaseRepo } = await import("./supabase");
    g.__rsRepo = new SupabaseRepo();
  } else {
    const { SqliteRepo } = await import("./sqlite");
    g.__rsRepo = new SqliteRepo();
  }
  return g.__rsRepo;
}

export type { Repo } from "./types";
