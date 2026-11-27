// Copies self-hosted fonts into /public/fonts and synthesizes the built-in
// sound effects into /public/sfx (generated with ffmpeg, so no third-party audio).
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const fontsDir = path.join(root, "public/fonts");
fs.mkdirSync(fontsDir, { recursive: true });

const FONTS = {
  Montserrat: ["montserrat", [400, 600, 700, 800, 900]],
  Anton: ["anton", [400]],
  "Bebas Neue": ["bebas-neue", [400]],
  Oswald: ["oswald", [500, 700]],
  Inter: ["inter", [400, 600, 700, 800]],
  Bangers: ["bangers", [400]],
  Poppins: ["poppins", [600, 700, 800]],
};
for (const [family, [pkg, weights]] of Object.entries(FONTS)) {
  for (const w of weights) {
    const src = path.join(root, "node_modules/@fontsource", pkg, "files", `${pkg}-latin-${w}-normal.woff2`);
    const dest = path.join(fontsDir, `${family.toLowerCase().replace(/\s+/g, "-")}-${w}.woff2`);
    if (!fs.existsSync(src)) {
      console.warn("missing font", src);
      continue;
    }
    fs.copyFileSync(src, dest);
  }
}

const sfxDir = path.join(root, "public/sfx");
fs.mkdirSync(sfxDir, { recursive: true });
const SFX = {
  pop: "sine=f=520:d=0.12,volume=0.9,afade=t=out:st=0.03:d=0.09,aformat=sample_rates=48000",
  ding: "sine=f=1320:d=0.6,volume=0.6,afade=t=out:st=0.05:d=0.55,aformat=sample_rates=48000",
  whoosh: "anoisesrc=d=0.45:c=pink:a=0.5,bandpass=f=1800:w=1400,afade=t=in:d=0.2,afade=t=out:st=0.2:d=0.25,aformat=sample_rates=48000",
  hit: "anoisesrc=d=0.25:c=brown:a=0.9,lowpass=f=300,afade=t=out:st=0.02:d=0.23,volume=2,aformat=sample_rates=48000",
};
let haveFfmpeg = true;
try {
  execFileSync("ffmpeg", ["-version"], { stdio: "ignore" });
} catch {
  haveFfmpeg = false;
  console.warn("ffmpeg not found: skipping sound effect generation");
}
if (haveFfmpeg) {
  for (const [name, graph] of Object.entries(SFX)) {
    const out = path.join(sfxDir, `${name}.wav`);
    if (fs.existsSync(out)) continue;
    execFileSync("ffmpeg", ["-y", "-f", "lavfi", "-i", graph, "-ac", "2", out], { stdio: "ignore" });
  }
}
console.log("assets ready");
