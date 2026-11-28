import { ALL_FORMATS, BlobSource, BufferTarget, canEncodeAudio, Conversion, Input, Mp4OutputFormat, Output } from "mediabunny";
import { registerAacEncoder } from "@mediabunny/aac-encoder";

/** Stored files are capped at 20 MiB; leave headroom. */
export const CLOUD_LIMIT = 19 * 1024 * 1024;

let aacReady: Promise<void> | null = null;
function ensureAac() {
  aacReady ??= (async () => {
    if (!(await canEncodeAudio("aac").catch(() => false))) registerAacEncoder();
  })();
  return aacReady;
}

/**
 * Re-encode a clip to H.264/AAC MP4, at most 1280px on the long side, with a
 * bitrate chosen so the file fits the storage cap. Returns null when the clip
 * is too long to fit at a watchable quality.
 */
export async function compressVideo(blob: Blob, duration: number, onProgress?: (p: number) => void): Promise<Blob | null> {
  const audioBps = 128_000;
  const videoBps = Math.min(6_000_000, Math.floor((CLOUD_LIMIT * 8 * 0.92) / Math.max(1, duration)) - audioBps);
  if (videoBps < 500_000) return null;
  await ensureAac();
  const input = new Input({ formats: ALL_FORMATS, source: new BlobSource(blob) });
  const v = await input.getPrimaryVideoTrack();
  const landscape = (v?.displayWidth ?? 1) >= (v?.displayHeight ?? 1);
  const output = new Output({ format: new Mp4OutputFormat({ fastStart: "in-memory" }), target: new BufferTarget() });
  const conv = await Conversion.init({
    input,
    output,
    video: { codec: "avc", bitrate: videoBps, frameRate: 30, ...(landscape ? { width: 1280 } : { height: 1280 }), fit: "contain", forceTranscode: true },
    audio: { codec: "aac", bitrate: audioBps, numberOfChannels: 2, sampleRate: 48000 },
    showWarnings: false,
  });
  if (!conv.isValid) throw new Error("This video can't be converted in your browser.");
  if (onProgress) conv.onProgress = onProgress;
  await conv.execute();
  const out = new Blob([output.target.buffer!], { type: "video/mp4" });
  return out.size <= CLOUD_LIMIT ? out : null;
}

/** Music: AAC in an MP4 container (the storage accepts mp4, not mp3/wav). */
export async function compressAudio(blob: Blob): Promise<Blob | null> {
  await ensureAac();
  const input = new Input({ formats: ALL_FORMATS, source: new BlobSource(blob) });
  const output = new Output({ format: new Mp4OutputFormat({ fastStart: "in-memory" }), target: new BufferTarget() });
  const conv = await Conversion.init({ input, output, video: { discard: true }, audio: { codec: "aac", bitrate: 128_000, numberOfChannels: 2, sampleRate: 48000 }, showWarnings: false });
  if (!conv.isValid) return null;
  await conv.execute();
  const out = new Blob([output.target.buffer!], { type: "video/mp4" });
  return out.size <= CLOUD_LIMIT ? out : null;
}
