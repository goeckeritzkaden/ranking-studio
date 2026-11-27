import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { nanoid } from "nanoid";
import type { ProjectDoc } from "@/lib/composition/types";
import { env } from "../env";
import {
  clientOwnsCaptionWords,
  editableClipFields,
  projectFromRows,
  projectToRow,
  type CaptionRowData,
  type ClipRowData,
  type ProjectRowData,
} from "./mapping";
import type { AssetRow, CaptionPatch, ClipMediaPatch, JobRow, JobType, ProjectSummary, RenderJobRow, Repo } from "./types";

/**
 * Production backend. Uses the service-role key on the server only, so EVERY
 * user-facing query filters by owner_id explicitly (server-side ownership
 * enforcement). RLS policies in the migration are defense in depth.
 */
type Row = Record<string, unknown>;

function check<T>(res: { data: T; error: { message: string } | null }): T {
  if (res.error) throw new Error(res.error.message);
  return res.data;
}

const jobRow = (r: Row): JobRow => ({
  id: r.id as string,
  ownerId: r.owner_id as string,
  projectId: (r.project_id as string) ?? null,
  clipId: (r.clip_id as string) ?? null,
  type: r.type as JobType,
  status: r.status as JobRow["status"],
  payload: (r.payload as Record<string, unknown>) ?? {},
  attempts: r.attempts as number,
  error: (r.error as string) ?? null,
  createdAt: r.created_at as string,
});

const renderRow = (r: Row): RenderJobRow => ({
  id: r.id as string,
  ownerId: r.owner_id as string,
  projectId: r.project_id as string,
  status: r.status as RenderJobRow["status"],
  progress: r.progress as number,
  snapshot: r.snapshot as ProjectDoc,
  outputKey: (r.output_key as string) ?? null,
  error: (r.error as string) ?? null,
  createdAt: r.created_at as string,
  startedAt: (r.started_at as string) ?? null,
  completedAt: (r.completed_at as string) ?? null,
});

const assetRow = (r: Row): AssetRow => ({
  id: r.id as string,
  ownerId: r.owner_id as string,
  assetType: r.asset_type as AssetRow["assetType"],
  storageKey: r.storage_key as string,
  name: r.name as string,
  metadata: (r.metadata as Record<string, unknown>) ?? {},
  createdAt: r.created_at as string,
});

export class SupabaseRepo implements Repo {
  sb: SupabaseClient;

  constructor() {
    if (!env.supabaseService) throw new Error("SUPABASE_SERVICE_ROLE_KEY is required for the Supabase backend");
    this.sb = createClient(env.supabaseUrl, env.supabaseService, { auth: { persistSession: false, autoRefreshToken: false } });
  }

  async listProjects(ownerId: string): Promise<ProjectSummary[]> {
    const rows = check(await this.sb.from("projects").select("*").eq("owner_id", ownerId).order("updated_at", { ascending: false })) as Row[];
    const ids = rows.map((r) => r.id as string);
    const renders = ids.length
      ? (check(await this.sb.from("render_jobs").select("project_id,status,created_at").in("project_id", ids).order("created_at", { ascending: false })) as Row[])
      : [];
    const latest = new Map<string, string>();
    for (const r of renders) if (!latest.has(r.project_id as string)) latest.set(r.project_id as string, r.status as string);
    return rows.map((r) => {
      const s = latest.get(r.id as string);
      return {
        id: r.id as string,
        name: r.name as string,
        updatedAt: r.updated_at as string,
        createdAt: r.created_at as string,
        clipCount: r.clip_count as number,
        duration: r.duration as number,
        thumbnailKey: (r.thumbnail_key as string) ?? null,
        status: s === "completed" ? "rendered" : s === "failed" ? "failed" : s ? "rendering" : "draft",
      };
    });
  }

  async getProject(ownerId: string, id: string) {
    const p = check(await this.sb.from("projects").select("*").eq("id", id).eq("owner_id", ownerId).maybeSingle()) as Row | null;
    if (!p) return null;
    const clips = check(await this.sb.from("clips").select("*").eq("project_id", id).eq("owner_id", ownerId).order("sort_order")) as ClipRowData[];
    const caps = clips.length
      ? (check(await this.sb.from("captions").select("*").in("clip_id", clips.map((c) => c.id)).eq("owner_id", ownerId)) as CaptionRowData[])
      : [];
    return projectFromRows(p as unknown as ProjectRowData, clips, caps);
  }

  private clipInsertRow(ownerId: string, projectId: string, c: ProjectDoc["clips"][number], i: number, n: number, ordering: string, withMedia: boolean) {
    const e = editableClipFields(c, i, n, ordering);
    return {
      id: c.id,
      project_id: projectId,
      owner_id: ownerId,
      ...e,
      source_type: c.sourceType,
      source_url: c.sourceUrl,
      storage_key: withMedia ? c.mediaKey : null,
      proxy_key: withMedia ? c.proxyKey : null,
      thumbnail_key: withMedia ? c.thumbnailKey : null,
      filmstrip_key: withMedia ? c.filmstripKey : null,
      source_duration: withMedia ? c.sourceDuration : 0,
      width: withMedia ? c.width : 0,
      height: withMedia ? c.height : 0,
      has_audio: withMedia ? c.hasAudio : false,
      status: withMedia ? c.status : "ready",
      error: withMedia ? c.error : null,
    };
  }

  private captionInsertRow(ownerId: string, c: ProjectDoc["clips"][number], withMedia: boolean) {
    return {
      clip_id: c.id,
      owner_id: ownerId,
      enabled: c.captions.enabled,
      status: withMedia ? c.captions.status : "none",
      error: c.captions.error,
      text: c.captions.words.map((w) => w.word).join(" "),
      words_json: withMedia ? c.captions.words : [],
    };
  }

  async createProject(ownerId: string, doc: ProjectDoc) {
    const r = projectToRow(ownerId, doc);
    check(await this.sb.from("projects").insert(r));
    if (doc.clips.length) {
      check(await this.sb.from("clips").insert(doc.clips.map((c, i) => this.clipInsertRow(ownerId, doc.id, c, i, doc.clips.length, doc.ordering, true))));
      check(await this.sb.from("captions").insert(doc.clips.map((c) => this.captionInsertRow(ownerId, c, true))));
    }
  }

  async saveProject(ownerId: string, doc: ProjectDoc) {
    const t = new Date().toISOString();
    const r = projectToRow(ownerId, doc);
    const upd = check(
      await this.sb
        .from("projects")
        .update({ name: r.name, ordering: r.ordering, title_config: r.title_config, global_style: r.global_style, music_config: r.music_config, updated_at: t })
        .eq("id", doc.id)
        .eq("owner_id", ownerId)
        .select("id"),
    ) as Row[];
    if (!upd.length) throw new Error("not_found");
    const existing = check(await this.sb.from("clips").select("*").eq("project_id", doc.id).eq("owner_id", ownerId)) as ClipRowData[];
    const exMap = new Map(existing.map((c) => [c.id, c]));
    const keep = new Set(doc.clips.map((c) => c.id));
    const removed = existing.filter((c) => !keep.has(c.id)).map((c) => c.id);
    if (removed.length) check(await this.sb.from("clips").delete().in("id", removed).eq("owner_id", ownerId));
    for (const [i, c] of doc.clips.entries()) {
      const ex = exMap.get(c.id);
      if (!ex) {
        check(await this.sb.from("clips").insert(this.clipInsertRow(ownerId, doc.id, c, i, doc.clips.length, doc.ordering, false)));
        check(await this.sb.from("captions").insert(this.captionInsertRow(ownerId, c, false)));
        continue;
      }
      const e = editableClipFields(c, i, doc.clips.length, doc.ordering);
      const trim_start = e.trim_end > 0 ? e.trim_start : ex.trim_start;
      const trim_end = e.trim_end > 0 ? Math.min(e.trim_end, ex.source_duration || e.trim_end) : ex.trim_end;
      check(await this.sb.from("clips").update({ ...e, trim_start, trim_end, updated_at: t }).eq("id", c.id).eq("owner_id", ownerId));
      const capUpdate = clientOwnsCaptionWords(c)
        ? { enabled: c.captions.enabled, status: "ready", error: null, words_json: c.captions.words, text: c.captions.words.map((w) => w.word).join(" "), updated_at: t }
        : { enabled: c.captions.enabled, updated_at: t };
      check(await this.sb.from("captions").update(capUpdate).eq("clip_id", c.id).eq("owner_id", ownerId));
    }
    const rows = check(await this.sb.from("clips").select("storage_key,thumbnail_key,trim_start,trim_end,sort_order").eq("project_id", doc.id).order("sort_order")) as Row[];
    const ready = rows.filter((x) => x.storage_key);
    check(
      await this.sb
        .from("projects")
        .update({
          thumbnail_key: (ready[0]?.thumbnail_key as string) ?? null,
          duration: ready.reduce((a, x) => a + Math.max(0, (x.trim_end as number) - (x.trim_start as number)), 0),
          clip_count: rows.length,
        })
        .eq("id", doc.id),
    );
    return { updatedAt: t };
  }

  async renameProject(ownerId: string, id: string, name: string) {
    const rows = check(await this.sb.from("projects").update({ name: name.slice(0, 200), updated_at: new Date().toISOString() }).eq("id", id).eq("owner_id", ownerId).select("id")) as Row[];
    return rows.length > 0;
  }

  async deleteProject(ownerId: string, id: string) {
    const rows = check(await this.sb.from("projects").delete().eq("id", id).eq("owner_id", ownerId).select("id")) as Row[];
    return rows.length > 0;
  }

  async setProjectThumbnail(projectId: string, key: string | null) {
    check(await this.sb.from("projects").update({ thumbnail_key: key }).eq("id", projectId).is("thumbnail_key", null));
  }

  async upsertClipForIngest(ownerId: string, projectId: string, clip: ProjectDoc["clips"][number], sortOrder: number) {
    const p = check(await this.sb.from("projects").select("ordering,clip_count").eq("id", projectId).eq("owner_id", ownerId).maybeSingle()) as Row | null;
    if (!p) throw new Error("not_found");
    const ex = check(await this.sb.from("clips").select("owner_id,project_id").eq("id", clip.id).maybeSingle()) as Row | null;
    if (ex && (ex.owner_id !== ownerId || ex.project_id !== projectId)) throw new Error("forbidden");
    if (!ex) {
      check(await this.sb.from("clips").insert(this.clipInsertRow(ownerId, projectId, clip, sortOrder, (p.clip_count as number) + 1, p.ordering as string, false)));
      check(await this.sb.from("captions").insert(this.captionInsertRow(ownerId, clip, false)));
    }
    check(
      await this.sb
        .from("clips")
        .update({
          source_type: clip.sourceType, source_url: clip.sourceUrl, status: "processing", error: null, storage_key: null, proxy_key: null,
          thumbnail_key: null, filmstrip_key: null, trim_start: 0, trim_end: 0, source_duration: 0, updated_at: new Date().toISOString(),
        })
        .eq("id", clip.id),
    );
    check(await this.sb.from("captions").update({ status: "none", words_json: [], error: null }).eq("clip_id", clip.id));
  }

  async getClipOwner(clipId: string) {
    const r = check(await this.sb.from("clips").select("owner_id,project_id").eq("id", clipId).maybeSingle()) as Row | null;
    return r ? { ownerId: r.owner_id as string, projectId: r.project_id as string } : null;
  }

  async workerGetClip(clipId: string) {
    const r = check(await this.sb.from("clips").select("*").eq("id", clipId).maybeSingle()) as ClipRowData | null;
    if (!r) return null;
    const cap = check(await this.sb.from("captions").select("*").eq("clip_id", clipId).maybeSingle()) as CaptionRowData | null;
    const p = projectFromRows({ id: r.project_id, ordering: "countdown" } as unknown as ProjectRowData, [r], cap ? [cap] : []);
    return { ...p.clips[0], audioKey: r.audio_key, projectId: r.project_id, ownerId: r.owner_id };
  }

  async workerUpdateClip(clipId: string, patch: ClipMediaPatch) {
    const map: Record<string, string> = {
      mediaKey: "storage_key", proxyKey: "proxy_key", thumbnailKey: "thumbnail_key", filmstripKey: "filmstrip_key", audioKey: "audio_key",
      sourceDuration: "source_duration", width: "width", height: "height", hasAudio: "has_audio", status: "status", error: "error",
      trimStart: "trim_start", trimEnd: "trim_end",
    };
    const row: Row = { updated_at: new Date().toISOString() };
    for (const [k, v] of Object.entries(patch)) if (k in map) row[map[k]] = v;
    check(await this.sb.from("clips").update(row).eq("id", clipId));
  }

  async workerUpdateCaptions(clipId: string, patch: CaptionPatch) {
    const row: Row = { status: patch.status, error: patch.error ?? null, updated_at: new Date().toISOString() };
    if (patch.words) {
      row.words_json = patch.words;
      row.text = patch.words.map((w) => w.word).join(" ");
    }
    check(await this.sb.from("captions").update(row).eq("clip_id", clipId));
  }

  async enqueueJob(job: Omit<JobRow, "id" | "status" | "attempts" | "error" | "createdAt">) {
    const id = nanoid();
    check(await this.sb.from("jobs").insert({ id, owner_id: job.ownerId, project_id: job.projectId, clip_id: job.clipId, type: job.type, payload: job.payload }));
    return id;
  }

  async claimJob(types: JobType[]) {
    const rows = check(await this.sb.rpc("claim_job", { job_types: types })) as Row[];
    return rows?.[0] ? jobRow(rows[0]) : null;
  }

  async finishJob(id: string, status: "completed" | "failed", error: string | null = null) {
    check(await this.sb.from("jobs").update({ status, error, completed_at: new Date().toISOString() }).eq("id", id));
  }

  async countRecentJobs(ownerId: string, type: JobType, sinceIso: string) {
    const r = await this.sb.from("jobs").select("id", { count: "exact", head: true }).eq("owner_id", ownerId).eq("type", type).gte("created_at", sinceIso);
    if (r.error) throw new Error(r.error.message);
    return r.count ?? 0;
  }

  async createRenderJob(ownerId: string, projectId: string, snapshot: ProjectDoc) {
    const id = nanoid();
    check(await this.sb.from("render_jobs").insert({ id, owner_id: ownerId, project_id: projectId, snapshot }));
    return id;
  }

  async getRenderJob(ownerId: string, id: string) {
    const r = check(await this.sb.from("render_jobs").select("*").eq("id", id).eq("owner_id", ownerId).maybeSingle()) as Row | null;
    return r ? renderRow(r) : null;
  }

  async latestRenderJob(ownerId: string, projectId: string) {
    const r = check(
      await this.sb.from("render_jobs").select("*").eq("project_id", projectId).eq("owner_id", ownerId).order("created_at", { ascending: false }).limit(1).maybeSingle(),
    ) as Row | null;
    return r ? renderRow(r) : null;
  }

  async countActiveRenders(ownerId: string) {
    const r = await this.sb.from("render_jobs").select("id", { count: "exact", head: true }).eq("owner_id", ownerId).in("status", ["queued", "processing"]);
    if (r.error) throw new Error(r.error.message);
    return r.count ?? 0;
  }

  async countRecentRenders(ownerId: string, sinceIso: string) {
    const r = await this.sb.from("render_jobs").select("id", { count: "exact", head: true }).eq("owner_id", ownerId).gte("created_at", sinceIso);
    if (r.error) throw new Error(r.error.message);
    return r.count ?? 0;
  }

  async claimRenderJob() {
    const rows = check(await this.sb.rpc("claim_render_job")) as Row[];
    return rows?.[0] ? renderRow(rows[0]) : null;
  }

  async updateRenderJob(id: string, patch: Partial<Pick<RenderJobRow, "status" | "progress" | "outputKey" | "error" | "completedAt">>) {
    const map: Record<string, string> = { status: "status", progress: "progress", outputKey: "output_key", error: "error", completedAt: "completed_at" };
    const row: Row = {};
    for (const [k, v] of Object.entries(patch)) row[map[k]] = v;
    check(await this.sb.from("render_jobs").update(row).eq("id", id));
  }

  async failStaleJobs() {
    // With several workers, only fail jobs that have been processing for a long time.
    const cutoff = new Date(Date.now() - 30 * 60 * 1000).toISOString();
    check(await this.sb.from("render_jobs").update({ status: "failed", error: "The render timed out. Please press Generate again." }).eq("status", "processing").lt("started_at", cutoff));
    check(await this.sb.from("jobs").update({ status: "queued" }).eq("status", "processing").lt("started_at", cutoff).lt("attempts", 3));
  }

  async createAsset(a: Omit<AssetRow, "createdAt">) {
    check(await this.sb.from("assets").insert({ id: a.id, owner_id: a.ownerId, asset_type: a.assetType, storage_key: a.storageKey, name: a.name, metadata: a.metadata }));
  }

  async getAsset(ownerId: string, id: string) {
    const r = check(await this.sb.from("assets").select("*").eq("id", id).eq("owner_id", ownerId).maybeSingle()) as Row | null;
    return r ? assetRow(r) : null;
  }

  async listAssets(ownerId: string, type: AssetRow["assetType"]) {
    return (check(await this.sb.from("assets").select("*").eq("owner_id", ownerId).eq("asset_type", type).order("created_at", { ascending: false })) as Row[]).map(assetRow);
  }
}
