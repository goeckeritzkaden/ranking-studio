import type { RenderJobRow } from "../db/types";
import { getStorage } from "../storage";

export async function renderJobView(job: RenderJobRow) {
  let outputUrl: string | null = null;
  let downloadUrl: string | null = null;
  if (job.status === "completed" && job.outputKey) {
    const storage = await getStorage();
    outputUrl = await storage.getUrl(job.outputKey, 24 * 3600);
    const name = `${(job.snapshot.name || "ranking").replace(/[^A-Za-z0-9 _-]/g, "").trim() || "ranking"}.mp4`;
    downloadUrl =
      storage.kind === "local"
        ? `${outputUrl}?download=1&name=${encodeURIComponent(name)}`
        : `${outputUrl}${outputUrl.includes("?") ? "&" : "?"}download=${encodeURIComponent(name)}`;
  }
  return {
    id: job.id,
    projectId: job.projectId,
    status: job.status,
    progress: job.progress,
    error: job.error,
    createdAt: job.createdAt,
    completedAt: job.completedAt,
    outputUrl,
    downloadUrl,
  };
}
