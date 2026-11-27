/**
 * Seeds "Ranking Incredible Sports Moments" with synthetic placeholder footage.
 * Clips go through the real ingest pipeline, so start the worker afterwards
 * (or have it running) to process them.
 *
 *   npm run seed                   # local dev backend
 *   SEED_OWNER_ID=<uuid> npm run seed   # Supabase backend
 */
import { execFileSync } from "node:child_process";
import path from "node:path";
import { nanoid } from "nanoid";
import { emptyClip, newProjectDoc } from "@/lib/composition/templates";
import { retokenize, colorTokens } from "@/lib/composition/title";
import { getRepo } from "@/server/db";
import { DEV_USER, env } from "@/server/env";
import { getStorage } from "@/server/storage";

const TITLES = ["Bro forgot how to walk", "Coldest celebration ever", "Half court at the buzzer", "Posterized in 4K", "Nobody expected this"];

async function main() {
  const owner = process.env.SEED_OWNER_ID || (env.backend === "local" ? DEV_USER.id : "");
  if (!owner) throw new Error("Set SEED_OWNER_ID to the auth user id that should own the demo project.");
  const samples = path.resolve("data/samples");
  execFileSync("node", ["scripts/make-sample-clips.mjs", samples], { stdio: "inherit" });
  const files = ["moment-1-landscape.mp4", "moment-2-vertical.mp4", "moment-3-square.mp4", "moment-4-hd.mp4", "moment-5-cellauto.mp4"];

  const repo = await getRepo();
  const storage = await getStorage();
  const doc = newProjectDoc(nanoid(12), "Ranking Incredible Sports Moments");
  const text = "RANKING\nINCREDIBLE SPORTS\nMOMENTS";
  doc.title.text = text;
  doc.title.tokens = colorTokens(retokenize(text, []), [2], "#FFD400");
  doc.style.watermark.text = "@rankingstudio";
  doc.clips = files.map((_, i) => ({ ...emptyClip(nanoid(12)), title: TITLES[i], sourceType: "demo" as const }));
  await repo.createProject(owner, doc);

  for (const [i, f] of files.entries()) {
    const key = `u/${owner}/uploads/${nanoid(16)}.mp4`;
    await storage.putFile(key, path.join(samples, f), "video/mp4");
    await repo.upsertClipForIngest(owner, doc.id, { ...doc.clips[i], sourceType: "demo" }, i);
    await repo.enqueueJob({ ownerId: owner, projectId: doc.id, clipId: doc.clips[i].id, type: "ingest", payload: { sourceKey: key } });
  }
  console.log(`Seeded demo project ${doc.id}. Run the worker (npm run worker) to process the clips.`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
