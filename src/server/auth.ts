import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { DEV_USER, env, isDevAuth } from "./env";

export interface AppUser {
  id: string;
  email: string | null;
}

export async function supabaseServerClient() {
  const store = await cookies();
  return createServerClient(env.supabaseUrl, env.supabaseAnon, {
    cookies: {
      getAll: () => store.getAll(),
      setAll: (list) => {
        try {
          list.forEach(({ name, value, options }) => store.set(name, value, options));
        } catch {
          // called from a Server Component: middleware refreshes the session instead
        }
      },
    },
  });
}

/** Current user, or null. In local dev mode there is a single built-in user. */
export async function getUser(): Promise<AppUser | null> {
  if (isDevAuth) return DEV_USER;
  const sb = await supabaseServerClient();
  const { data } = await sb.auth.getUser();
  return data.user ? { id: data.user.id, email: data.user.email ?? null } : null;
}

export class HttpError extends Error {
  constructor(public status: number, message: string, public code?: string) {
    super(message);
  }
}

export async function requireUser(): Promise<AppUser> {
  const u = await getUser();
  if (!u) throw new HttpError(401, "Please sign in to continue.", "unauthorized");
  return u;
}
