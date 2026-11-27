// Generates safe synthetic sample clips (no third-party footage) for demos and tests.
// Usage: node scripts/make-sample-clips.mjs [outDir]
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const out = path.resolve(process.argv[2] || "data/samples");
fs.mkdirSync(out, { recursive: true });

const CLIPS = [
  ["moment-1-landscape.mp4", "testsrc2=size=1920x1080:rate=30:duration=6", "sine=f=330:d=6"],
  ["moment-2-vertical.mp4", "mandelbrot=size=1080x1920:rate=30,trim=duration=7", "sine=f=440:d=7"],
  ["moment-3-square.mp4", "life=size=720x720:rate=30:mold=10:ratio=0.5:death_color=#1b1f3a:life_color=#35d07f,scale=1080:1080:flags=neighbor,trim=duration=5", "sine=f=550:d=5"],
  ["moment-4-hd.mp4", "smptehdbars=size=1280x720:rate=30:duration=8", "sine=f=660:d=8"],
  ["moment-5-cellauto.mp4", "cellauto=size=640x1136:rate=30:rule=110,scale=1080:1916:flags=neighbor,trim=duration=6", "sine=f=880:d=6"],
];

for (const [name, video, audio] of CLIPS) {
  const file = path.join(out, name);
  if (fs.existsSync(file)) continue;
  execFileSync("ffmpeg", [
    "-y", "-f", "lavfi", "-i", video, "-f", "lavfi", "-i", audio,
    "-shortest", "-c:v", "libx264", "-preset", "veryfast", "-pix_fmt", "yuv420p", "-c:a", "aac", file,
  ], { stdio: "ignore" });
  console.log("made", file);
}
console.log(out);
