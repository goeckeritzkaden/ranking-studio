import { continueRender, delayRender } from "remotion";
import { assetUrl } from "./assets";
import type { FontFamilyId } from "@/lib/composition/types";

/**
 * Self-hosted font files (copied from @fontsource packages into
 * /public/fonts by scripts/setup-assets.mjs). Identical files are used by the
 * editor preview and the server renderer, so text metrics match exactly.
 */
export const FONT_FILES: Record<FontFamilyId, number[]> = {
  Montserrat: [400, 600, 700, 800, 900],
  Anton: [400],
  "Bebas Neue": [400],
  Oswald: [500, 700],
  Inter: [400, 600, 700, 800],
  Bangers: [400],
  Poppins: [600, 700, 800],
};

export const fontSlug = (f: string) => f.toLowerCase().replace(/\s+/g, "-");

/** Pick the closest available weight so the browser never synthesizes bold. */
export function closestWeight(family: FontFamilyId, weight: number): number {
  const ws = FONT_FILES[family] ?? [400];
  return ws.reduce((a, b) => (Math.abs(b - weight) < Math.abs(a - weight) ? b : a), ws[0]);
}

export function fontCss(family: FontFamilyId): string {
  return `"${family}", "Montserrat", system-ui, sans-serif`;
}

let loading: Promise<void> | null = null;

export function loadAllFonts(): Promise<void> {
  if (typeof document === "undefined") return Promise.resolve();
  if (loading) return loading;
  const faces: Promise<unknown>[] = [];
  for (const [family, weights] of Object.entries(FONT_FILES)) {
    for (const w of weights) {
      const url = assetUrl(`fonts/${fontSlug(family)}-${w}.woff2`);
      const face = new FontFace(family, `url(${url}) format("woff2")`, { weight: String(w), style: "normal" });
      faces.push(
        face
          .load()
          .then((f) => document.fonts.add(f))
          .catch((e) => console.warn("font failed", family, w, e)),
      );
    }
  }
  loading = Promise.all(faces).then(() => undefined);
  return loading;
}

/** Block rendering (server render) until fonts are available. */
export function useFontsBlocking() {
  if (typeof window === "undefined") return;
  const w = window as unknown as { __rsFontsHandle?: boolean };
  if (w.__rsFontsHandle) return;
  w.__rsFontsHandle = true;
  const handle = delayRender("Loading fonts");
  loadAllFonts().then(() => continueRender(handle));
}
