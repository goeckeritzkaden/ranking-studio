export const supabaseEnabled = false;
export function supabaseBrowser(): never {
  throw new Error("Sign-in is not used in the browser version.");
}
