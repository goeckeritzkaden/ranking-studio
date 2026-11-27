import { staticFile } from "remotion";

/**
 * Resolve a bundled asset (fonts/…, sfx/…). The standalone browser build
 * registers inlined data URLs on globalThis.__RS_ASSETS; everywhere else the
 * files are served from /public via Remotion's staticFile().
 */
export function assetUrl(path: string): string {
  const map = (globalThis as unknown as { __RS_ASSETS?: Record<string, string> }).__RS_ASSETS;
  return map?.[path] ?? staticFile(path);
}
