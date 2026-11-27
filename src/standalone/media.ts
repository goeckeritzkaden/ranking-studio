import { ALL_FORMATS, BlobSource, Input } from "mediabunny";

export class MediaError extends Error {}

export interface Probe {
  duration: number;
  width: number;
  height: number;
  hasAudio: boolean;
}

/** Read duration, dimensions and audio presence, and check this browser can decode it. */
export async function probe(blob: Blob): Promise<Probe> {
  let input: Input;
  try {
    input = new Input({ formats: ALL_FORMATS, source: new BlobSource(blob) });
  } catch {
    throw new MediaError("This file couldn't be read as a video.");
  }
  try {
    const v = await input.getPrimaryVideoTrack();
    if (!v) throw new MediaError("This file has no video track.");
    if (!(await v.canDecode()))
      throw new MediaError("Your browser can't decode this video's format (often HEVC/H.265). Re-export it as an H.264 MP4 and upload again.");
    const a = await input.getPrimaryAudioTrack();
    const hasAudio = !!a && (await a.canDecode().catch(() => false));
    const duration = await input.computeDuration();
    if (!(duration > 0.2)) throw new MediaError("This video is too short.");
    return { duration: Math.floor(duration * 100) / 100, width: v.displayWidth, height: v.displayHeight, hasAudio };
  } catch (e) {
    if (e instanceof MediaError) throw e;
    throw new MediaError("This file couldn't be read as a video. It may be corrupted or in an unsupported format.");
  } finally {
    input.dispose?.();
  }
}

function loadVideo(url: string): Promise<HTMLVideoElement> {
  return new Promise((resolve, reject) => {
    const v = document.createElement("video");
    v.muted = true;
    v.playsInline = true;
    v.preload = "auto";
    v.onloadeddata = () => resolve(v);
    v.onerror = () => reject(new MediaError("This video couldn't be played in your browser."));
    v.src = url;
  });
}

function seek(v: HTMLVideoElement, t: number): Promise<void> {
  return new Promise((resolve) => {
    const done = () => {
      v.removeEventListener("seeked", done);
      resolve();
    };
    v.addEventListener("seeked", done);
    v.currentTime = Math.max(0, Math.min(t, (v.duration || t) - 0.05));
    setTimeout(done, 3000);
  });
}

const toJpeg = (c: HTMLCanvasElement) => new Promise<Blob>((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error("canvas"))), "image/jpeg", 0.78));

/** Poster thumbnail + a 10-frame strip for the trim timeline. */
export async function makeImages(url: string, duration: number): Promise<{ thumb: Blob; strip: Blob }> {
  const v = await loadVideo(url);
  const ar = (v.videoWidth || 16) / (v.videoHeight || 9);
  const tc = document.createElement("canvas");
  tc.width = 360;
  tc.height = Math.round(360 / ar);
  await seek(v, Math.min(1, duration * 0.3));
  tc.getContext("2d")!.drawImage(v, 0, 0, tc.width, tc.height);
  const thumb = await toJpeg(tc);
  const n = 10;
  const fh = 120;
  const fw = Math.round(fh * ar);
  const sc = document.createElement("canvas");
  sc.width = fw * n;
  sc.height = fh;
  const ctx = sc.getContext("2d")!;
  for (let i = 0; i < n; i++) {
    await seek(v, ((i + 0.5) / n) * duration);
    ctx.drawImage(v, i * fw, 0, fw, fh);
  }
  const strip = await toJpeg(sc);
  v.removeAttribute("src");
  v.load();
  return { thumb, strip };
}
