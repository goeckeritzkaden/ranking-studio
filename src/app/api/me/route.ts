import { getUser } from "@/server/auth";
import { env, isDevAuth } from "@/server/env";
import { handle, json } from "@/server/http";
import { getTranscriber } from "@/server/transcribe";

export const runtime = "nodejs";

export const GET = handle(async () => {
  const user = await getUser();
  return json({
    user,
    devMode: isDevAuth,
    features: { transcription: !!getTranscriber(), storage: env.storageBackend, maxUploadMb: Math.round(env.maxUploadBytes / 1024 / 1024) },
  });
});
