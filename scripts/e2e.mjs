// End-to-end acceptance test (the primary workflow from the spec).
// Requires the web app and worker to be running:  npm run dev:all
// Usage: node scripts/e2e.mjs [baseUrl]
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright");
const BASE = process.argv[2] || "http://localhost:3000";
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const shots = path.join(root, "data/e2e");
fs.mkdirSync(shots, { recursive: true });

execFileSync("node", [path.join(root, "scripts/make-sample-clips.mjs"), path.join(root, "data/samples")], { stdio: "ignore" });
const samples = fs.readdirSync(path.join(root, "data/samples")).filter((f) => f.endsWith(".mp4")).sort().map((f) => path.join(root, "data/samples", f));

const step = (n, msg) => console.log(`\n[${n}] ${msg}`);
const ok = (msg) => console.log(`    ✓ ${msg}`);
function assert(cond, msg) {
  if (!cond) throw new Error("ASSERTION FAILED: " + msg);
  ok(msg);
}

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
const page = await ctx.newPage();
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
page.on("console", (m) => m.type() === "error" && !/Failed to load resource/.test(m.text()) && errors.push(m.text()));

try {
  step(1, "Sign in (local dev mode signs in automatically)");
  await page.goto(BASE + "/", { waitUntil: "networkidle" });
  assert(await page.getByText("Ranking Studio").first().isVisible(), "dashboard visible");

  step(2, "Create ranking project");
  await page.getByTestId("new-project").click();
  await page.waitForURL(/\/editor\//);
  await page.waitForSelector('[data-testid="clip-card"]');
  const projectUrl = page.url();
  assert((await page.getByTestId("clip-card").count()) === 5, "new project starts with 5 clip slots");

  step(3, "Enter title on multiple lines");
  const title = page.getByTestId("title-input");
  await title.fill("Ranking\nLegendary Basketball\nMoments");
  await page.waitForTimeout(300);
  const chips = page.getByTestId("word-chips");
  assert((await chips.locator("> div").count()) === 3, "title has 3 lines");

  step(4, "Color selected words with the accent color");
  await chips.getByRole("button", { name: "Legendary" }).click();
  await chips.getByRole("button", { name: "Basketball" }).click({ modifiers: ["Shift"] });
  await page.getByRole("button", { name: "Color selected words #FF2D2D" }).click();
  const legendaryColor = await chips.getByRole("button", { name: "Legendary" }).evaluate((el) => getComputedStyle(el).color);
  const rankingColor = await chips.getByRole("button", { name: "Ranking" }).evaluate((el) => getComputedStyle(el).color);
  assert(legendaryColor === "rgb(255, 45, 45)", `LEGENDARY is red (${legendaryColor})`);
  assert(rankingColor === "rgb(255, 255, 255)", "RANKING stays white");

  step(5, "Upload five videos");
  const input = page.locator('input[type=file][multiple]');
  await input.setInputFiles(samples.slice(0, 5));
  await page.getByRole("button", { name: "Yes, I have the rights" }).click();
  await page.waitForFunction(() => document.querySelectorAll('[data-testid="clip-card"] .animate-spin').length === 0 && [...document.querySelectorAll('[data-testid="clip-card"]')].every((c) => !/Uploading|Processing|Empty slot/.test(c.textContent)), null, { timeout: 240_000 });
  const cards = page.getByTestId("clip-card");
  assert((await cards.count()) === 5, "five clips, filled into the five slots");
  assert((await page.locator('[data-testid="clip-card"] img').count()) === 5, "every clip has a thumbnail");
  await page.screenshot({ path: path.join(shots, "after-upload.png") });

  step(6, "Trim each clip and give it a title");
  const names = ["Bro forgot how to walk", "Coldest celebration ever", "Half court at the buzzer", "Posterized in 4K", "Nobody expected this"];
  for (let i = 0; i < 5; i++) {
    await cards.nth(i).click();
    await page.getByTestId("clip-title-input").fill(names[i]);
    const start = page.getByLabel("Start time");
    const end = page.getByLabel("End time");
    await start.fill("00:00.50");
    await start.press("Enter");
    await end.fill("00:03.00");
    await end.press("Enter");
    await page.waitForTimeout(150);
    const d = await page.getByTestId("trim-duration").textContent();
    assert(d.includes("2.50"), `clip ${i + 1} trimmed to 2.50s and titled "${names[i]}"`);
  }
  const total = await page.getByTestId("total-duration").textContent();
  assert(total === "12.5s", `total length shows ${total}`);

  step(7, "Reorder clips (move the first clip to the end)");
  const ranksBefore = await page.getByTestId("clip-rank").allTextContents();
  const handle = page.getByRole("button", { name: "Reorder clip #5" });
  await handle.focus();
  await page.keyboard.press("Space");
  await page.waitForTimeout(250);
  for (let i = 0; i < 4; i++) {
    await page.keyboard.press("ArrowDown");
    await page.waitForTimeout(250);
  }
  await page.keyboard.press("Space");
  await page.waitForTimeout(400);
  const ranksAfter = await page.getByTestId("clip-rank").allTextContents();
  const lastTitle = await cards.nth(4).textContent();
  assert(JSON.stringify(ranksBefore) === JSON.stringify(["#5", "#4", "#3", "#2", "#1"]), "ranks before: #5..#1");
  assert(JSON.stringify(ranksAfter) === JSON.stringify(["#5", "#4", "#3", "#2", "#1"]), "rank numbers re-derived after reorder");
  assert(lastTitle.includes(names[0]), `"${names[0]}" is now #1`);

  step(8, "Enable captions (manual captions, since no STT key is configured)");
  await cards.nth(0).click();
  await page.getByRole("tab", { name: "Captions" }).click();
  const manual = page.getByPlaceholder("He just hit the craziest shot");
  if (await manual.isVisible()) {
    await manual.fill("He just hit the craziest shot");
    await page.getByRole("button", { name: "Add captions" }).click();
  }
  assert(await page.getByTestId("transcript").isVisible(), "transcript visible and editable");
  await page.getByTestId("transcript").getByRole("button", { name: "craziest" }).click();
  await page.getByLabel("Edit word").fill("CRAZIEST");
  await page.getByLabel("Edit word").press("Enter");
  assert(await page.getByTestId("transcript").getByRole("button", { name: "CRAZIEST" }).isVisible(), "edited a caption word");

  step(9, "Preview the complete countdown");
  await page.evaluate(() => document.activeElement && document.activeElement.blur());
  await page.keyboard.press("Space");
  await page.waitForTimeout(2500);
  await page.keyboard.press("Space");
  const t = await page.locator("text=/\\d\\d:\\d\\d\\.\\d\\d \\/ 00:12\\.50/").textContent();
  assert(!t.startsWith("00:00.00"), `playback advanced (${t.trim()})`);
  await page.screenshot({ path: path.join(shots, "preview.png") });

  step(10, "Generate the video");
  await page.waitForFunction(() => document.querySelector('[data-testid="save-state"]')?.textContent?.includes("Saved"), null, { timeout: 20_000 });
  await page.getByTestId("generate").click();
  await page.getByTestId("start-render").click();
  await page.getByTestId("render-progress").waitFor({ timeout: 20_000 });
  ok("render queued, progress showing");
  await page.getByTestId("render-complete").waitFor({ timeout: 600_000 });
  ok("rendering completed");

  step(11, "Play the exported MP4");
  const video = page.getByTestId("render-video");
  await page.waitForFunction(() => {
    const v = document.querySelector('[data-testid="render-video"]');
    return v && v.readyState >= 2 && v.duration > 0;
  }, null, { timeout: 30_000 });
  const dur = await video.evaluate((v) => v.duration);
  assert(Math.abs(dur - 12.5) < 0.2, `exported video plays in the browser, duration ${dur.toFixed(2)}s`);
  await page.screenshot({ path: path.join(shots, "render-complete.png") });

  step(12, "Download it");
  const [download] = await Promise.all([page.waitForEvent("download"), page.getByTestId("download-mp4").click()]);
  const file = path.join(os.tmpdir(), "rs-e2e-" + Date.now() + ".mp4");
  await download.saveAs(file);
  const probe = JSON.parse(execFileSync("ffprobe", ["-v", "error", "-print_format", "json", "-show_streams", "-show_format", file]).toString());
  const v = probe.streams.find((s) => s.codec_type === "video");
  const a = probe.streams.find((s) => s.codec_type === "audio");
  assert(download.suggestedFilename().endsWith(".mp4"), `downloaded ${download.suggestedFilename()}`);
  assert(v.width === 1080 && v.height === 1920, "1080×1920");
  assert(v.codec_name === "h264" && v.pix_fmt === "yuv420p", "H.264 yuv420p");
  assert(v.r_frame_rate === "30/1", "30 fps");
  assert(a && a.codec_name === "aac", "AAC audio");
  // Extract frames for a visual check.
  execFileSync("ffmpeg", ["-y", "-ss", "1.2", "-i", file, "-frames:v", "1", "-vf", "scale=540:-2", path.join(shots, "export-frame-1.jpg")], { stdio: "ignore" });
  execFileSync("ffmpeg", ["-y", "-ss", "11.5", "-i", file, "-frames:v", "1", "-vf", "scale=540:-2", path.join(shots, "export-frame-5.jpg")], { stdio: "ignore" });
  fs.copyFileSync(file, path.join(shots, "export.mp4"));

  step(13, "Refresh and confirm the project is still editable");
  await page.keyboard.press("Escape");
  await page.goto(projectUrl, { waitUntil: "networkidle" });
  await page.waitForSelector('[data-testid="clip-card"]');
  assert((await page.getByTestId("title-input").inputValue()) === "Ranking\nLegendary Basketball\nMoments", "title persisted");
  const c2 = page.getByTestId("word-chips").getByRole("button", { name: "Basketball" });
  assert((await c2.evaluate((el) => getComputedStyle(el).color)) === "rgb(255, 45, 45)", "word colors persisted");
  const persisted = await page.getByTestId("clip-card").allTextContents();
  assert(persisted[4].includes(names[0]) && persisted[0].includes(names[1]), "clip order and titles persisted");
  assert(persisted.every((x) => x.includes("2.5s")), "trims persisted");
  await page.getByTestId("clip-card").nth(2).click();
  await page.getByTestId("clip-title-input").fill("Edited after refresh");
  await page.waitForFunction(() => document.querySelector('[data-testid="save-state"]')?.textContent?.includes("Saved"), null, { timeout: 20_000 });
  await page.reload({ waitUntil: "networkidle" });
  await page.waitForSelector('[data-testid="clip-card"]');
  assert((await page.getByTestId("clip-card").nth(2).textContent()).includes("Edited after refresh"), "edit after refresh saved");

  step(14, "Undo / redo");
  await page.getByTestId("clip-card").nth(2).click();
  await page.getByTestId("clip-title-input").fill("Temp");
  await page.evaluate(() => document.activeElement && document.activeElement.blur());
  await page.keyboard.press("Control+z");
  assert((await page.getByTestId("clip-title-input").inputValue()) === "Edited after refresh", "undo restored the previous title");
  await page.keyboard.press("Control+Shift+z");
  assert((await page.getByTestId("clip-title-input").inputValue()) === "Temp", "redo re-applied it");

  if (errors.length) console.log("\nBrowser errors:\n  " + errors.join("\n  "));
  console.log("\nE2E PASSED. Screenshots/export in", shots);
} catch (e) {
  await page.screenshot({ path: path.join(shots, "failure.png") }).catch(() => {});
  console.error("\nE2E FAILED:", e.message);
  if (errors.length) console.log("Browser errors:\n  " + errors.join("\n  "));
  process.exitCode = 1;
} finally {
  await browser.close();
}
