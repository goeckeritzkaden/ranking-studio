import { requireUser } from "@/server/auth";
import { handle, json } from "@/server/http";
import { PROVIDERS } from "@/server/import/providers";

export const runtime = "nodejs";

export const GET = handle(async () => {
  await requireUser();
  return json({ providers: PROVIDERS.map((p) => ({ id: p.id, label: p.label, enabled: p.enabled, reason: p.enabled ? null : p.reason })) });
});
