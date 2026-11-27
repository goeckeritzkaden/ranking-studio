import { spawn } from "node:child_process";

/** Thin promise wrappers around the ffmpeg/ffprobe binaries (worker only). */

const FFMPEG = process.env.FFMPEG_PATH || "ffmpeg";
const FFPROBE = process.env.FFPROBE_PATH || "ffprobe";

function run(bin: string, args: string[], timeoutMs = 15 * 60_000): Promise<{ stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    const p = spawn(bin, args, { stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    const timer = setTimeout(() => p.kill("SIGKILL"), timeoutMs);
    p.stdout.on("data", (d) => (stdout += d));
    p.stderr.on("data", (d) => {
      stderr += d;
      if (stderr.length > 20000) stderr = stderr.slice(-10000);
    });
    p.on("error", (e) => {
      clearTimeout(timer);
      reject(e);
    });
    p.on("close", (code) => {
      clearTimeout(timer);
      if (code === 0) resolve({ stdout, stderr });
      else reject(new Error(`${bin} exited with ${code}: ${stderr.split("\n").filter(Boolean).slice(-3).join(" | ")}`));
    });
  });
}

export interface ProbeResult {
  duration: number;
  width: number;
  height: number;
  hasVideo: boolean;
  hasAudio: boolean;
  videoCodec: string | null;
}

export async function probe(file: string): Promise<ProbeResult> {
  const { stdout } = await run(FFPROBE, ["-v", "error", "-print_format", "json", "-show_streams", "-show_format", file], 60_000);
  const data = JSON.parse(stdout) as {
    streams?: { codec_type: string; codec_name?: string; width?: number; height?: number; duration?: string; tags?: { rotate?: string }; side_data_list?: { rotation?: number }[] }[];
    format?: { duration?: string };
  };
  const v = data.streams?.find((s) => s.codec_type === "video");
  const a = data.streams?.find((s) => s.codec_type === "audio");
  let width = v?.width ?? 0;
  let height = v?.height ?? 0;
  const rot = Math.abs(Number(v?.tags?.rotate ?? v?.side_data_list?.find((d) => d.rotation !== undefined)?.rotation ?? 0)) % 180;
  if (rot === 90) [width, height] = [height, width];
  const duration = Number(data.format?.duration ?? v?.duration ?? 0);
  return { duration: Number.isFinite(duration) ? duration : 0, width, height, hasVideo: !!v, hasAudio: !!a, videoCodec: v?.codec_name ?? null };
}

const evenScale = (max: number) => `scale=w='min(iw,${max})':h='min(ih,${max})':force_original_aspect_ratio=decrease:force_divisible_by=2`;

/** Render-quality master: H.264/AAC, 30fps CFR, long side ≤ 1920. */
export async function normalize(input: string, output: string, hasAudio: boolean) {
  await run(FFMPEG, [
    "-y", "-i", input,
    "-map", "0:v:0", ...(hasAudio ? ["-map", "0:a:0"] : []),
    "-vf", `${evenScale(1920)},fps=30,format=yuv420p`,
    "-c:v", "libx264", "-preset", "veryfast", "-crf", "19", "-g", "30",
    ...(hasAudio ? ["-c:a", "aac", "-b:a", "192k", "-ar", "48000", "-ac", "2"] : []),
    "-movflags", "+faststart", output,
  ]);
}

/** Small, seek-friendly proxy for the editor preview. */
export async function makeProxy(input: string, output: string, hasAudio: boolean) {
  await run(FFMPEG, [
    "-y", "-i", input,
    "-map", "0:v:0", ...(hasAudio ? ["-map", "0:a:0"] : []),
    "-vf", `${evenScale(720)},fps=30,format=yuv420p`,
    "-c:v", "libx264", "-preset", "veryfast", "-crf", "27", "-g", "10", "-keyint_min", "10",
    ...(hasAudio ? ["-c:a", "aac", "-b:a", "96k", "-ac", "2"] : []),
    "-movflags", "+faststart", output,
  ]);
}

export async function thumbnail(input: string, output: string, duration: number) {
  const at = Math.min(1, duration * 0.3).toFixed(2);
  await run(FFMPEG, ["-y", "-ss", at, "-i", input, "-frames:v", "1", "-vf", "scale=360:-2", "-q:v", "4", output]);
}

/** A horizontal strip of N frames used as the trim timeline background. */
export async function filmstrip(input: string, output: string, duration: number, frames = 10) {
  const rate = (frames / Math.max(0.1, duration)) * 1.02;
  await run(FFMPEG, ["-y", "-i", input, "-vf", `fps=${rate.toFixed(4)},scale=-2:120,tile=${frames}x1`, "-frames:v", "1", "-q:v", "5", output]);
}

/** Mono 16 kHz MP3 for speech-to-text (keeps uploads to the STT API small). */
export async function extractAudio(input: string, output: string) {
  await run(FFMPEG, ["-y", "-i", input, "-vn", "-ac", "1", "-ar", "16000", "-b:a", "48k", output]);
}

/** Move the moov atom to the front so the export streams instantly. */
export async function faststart(input: string, output: string) {
  await run(FFMPEG, ["-y", "-i", input, "-c", "copy", "-movflags", "+faststart", output]);
}

export async function probeAudioDuration(file: string): Promise<number> {
  const p = await probe(file);
  if (!p.hasAudio) throw new Error("That file has no audio track.");
  return p.duration;
}
