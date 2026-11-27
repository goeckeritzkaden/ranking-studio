import { useSyncExternalStore } from "react";

/** In-page routing (artifact frames only pass plain #names, so no URL paths). */
let path = "/";
const subs = new Set<() => void>();
export function navigate(p: string) {
  path = p;
  subs.forEach((f) => f());
  window.scrollTo(0, 0);
}
export function usePath() {
  return useSyncExternalStore(
    (f) => (subs.add(f), () => subs.delete(f)),
    () => path,
    () => path,
  );
}
