import React from "react";
import { createRoot } from "react-dom/client";
import { Toaster, toast } from "sonner";
import { App } from "./App";
import { installLocalApi, saveRender } from "./localApi";
import { ASSETS } from "./assets.generated";
import { loadAllFonts } from "@/remotion/fonts";

/** Audio is read with fetch(), which claude.ai's page policy refuses for data: URLs; blob: URLs are allowed. */
function toBlobUrl(dataUrl: string): string {
  const [head, b64] = dataUrl.split(",");
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return URL.createObjectURL(new Blob([bytes], { type: head.slice(5).split(";")[0] }));
}
// Fonts stay data: URLs (loaded through FontFace, which the policy allows).
(globalThis as unknown as { __RS_ASSETS: Record<string, string> }).__RS_ASSETS = Object.fromEntries(
  Object.entries(ASSETS).map(([k, v]) => [k, k.startsWith("sfx/") ? toBlobUrl(v) : v]),
);
installLocalApi();

/* Lock zoom on phones: the editor is an app surface, not a page to pinch. */
(() => {
  const content = "width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no, viewport-fit=cover";
  let meta = document.querySelector('meta[name="viewport"]');
  if (!meta) {
    meta = document.createElement("meta");
    meta.setAttribute("name", "viewport");
    document.head.appendChild(meta);
  }
  meta.setAttribute("content", content);
  // iOS ignores user-scalable=no; block its pinch gestures directly.
  const stop = (e: Event) => e.preventDefault();
  for (const ev of ["gesturestart", "gesturechange", "gestureend"]) document.addEventListener(ev, stop, { passive: false });
  // Two-finger pinch on browsers without gesture events.
  document.addEventListener("touchmove", (e) => e.touches.length > 1 && e.preventDefault(), { passive: false });
})();
(globalThis as unknown as { __RS_NOTIFY: (t: string, d: string) => void }).__RS_NOTIFY = (t, d) => toast.warning(t, { description: d, duration: 10000 });
void loadAllFonts();

type Downloads = { save(r: { filename: string; data: Blob }): Promise<{ status: string }> };
type ClaudeRuntime = { use(name: string): Promise<unknown> };

// Exports are saved through the viewer's download capability (pages can't start downloads themselves).
(globalThis as unknown as { __RS_SAVE_FILE: (u: string) => void }).__RS_SAVE_FILE = async (url: string) => {
  const claude = (window as unknown as { claude?: ClaudeRuntime }).claude;
  const downloads = (await claude?.use("downloads").catch(() => null)) as Downloads | null;
  if (!downloads) {
    toast.error("Saving files isn't available in this view", { description: "Open this page in claude.ai in a desktop browser to save the MP4." });
    return;
  }
  try {
    const { blob, name } = await saveRender(url.replace(/^local-download:/, ""));
    await downloads.save({ filename: name, data: blob });
    toast.success("Video saved");
  } catch (e) {
    const code = (e as { code?: string })?.code;
    if (code === "declined") return;
    toast.error("Couldn't save the video", { description: (e as Error)?.message });
  }
};

const isPhone = window.matchMedia("(max-width: 1023px)").matches;

createRoot(document.getElementById("root")!).render(
  <>
    <App />
    <Toaster theme="dark" position={isPhone ? "top-center" : "bottom-right"} toastOptions={{ style: { background: "#1c1f26", border: "1px solid #2a2e37", color: "#eceef3" } }} />
  </>,
);
