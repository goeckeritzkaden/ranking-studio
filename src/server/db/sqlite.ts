import Database from "better-sqlite3";
import fs from "node:fs";
import path from "node:path";
import { nanoid } from "nanoid";
import type { ClipDoc, ProjectDoc } from "@/lib/composition/types";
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
 * Local development backend. Mirrors the Postgres schema in
 * supabase/migrations so behaviour is identical; JSON columns are TEXT.
 */
const SCHEMA = `
CREATE TABLE IF NOT EXISTS projects (
  id TEXT PRIMARY KEY, owner_id TEXT NOT NULL, name TEXT NOT NULL, ordering TEXT NOT NULL DEFAULT 'countdown',
  title_config TEXT NOT NULL, global_style TEXT NOT NULL, music_config TEXT NOT NULL,
  aspect_ratio TEXT NOT NULL DEFAULT '9:16', thumbnail_key TEXT, duration REAL NOT NULL DEFAULT 0, clip_count INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS projects_owner ON projects(owner_id, updated_at);
CREATE TABLE IF NOT EXISTS clips (
  id TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE, owner_id TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0, rank INTEGER NOT NULL DEFAULT 0, source_type TEXT NOT NULL DEFAULT 'upload', source_url TEXT,
  storage_key TEXT, proxy_key TEXT, thumbnail_key TEXT, filmstrip_key TEXT, audio_key TEXT,
  source_duration REAL NOT NULL DEFAULT 0, width INTEGER NOT NULL DEFAULT 0, height INTEGER NOT NULL DEFAULT 0, has_audio INTEGER NOT NULL DEFAULT 0,
  trim_start REAL NOT NULL DEFAULT 0, trim_end REAL NOT NULL DEFAULT 0, clip_title TEXT NOT NULL DEFAULT '', title_color TEXT,
  crop_config TEXT NOT NULL DEFAULT '{}', style_config TEXT NOT NULL DEFAULT '{}', audio_config TEXT NOT NULL DEFAULT '{}',
  status TEXT NOT NULL DEFAULT 'ready', error TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS clips_project ON clips(project_id, sort_order);
CREATE TABLE IF NOT EXISTS captions (
  id TEXT PRIMARY KEY, clip_id TEXT NOT NULL UNIQUE REFERENCES clips(id) ON DELETE CASCADE, owner_id TEXT NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 1, status TEXT NOT NULL DEFAULT 'none', error TEXT, text TEXT NOT NULL DEFAULT '',
  words_json TEXT NOT NULL DEFAULT '[]', style_config TEXT NOT NULL DEFAULT '{}', updated_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS jobs (
  id TEXT PRIMARY KEY, owner_id TEXT NOT NULL, project_id TEXT, clip_id TEXT, type TEXT NOT NULL, status TEXT NOT NULL,
  payload TEXT NOT NULL DEFAULT '{}', attempts INTEGER NOT NULL DEFAULT 0, error TEXT,
  created_at TEXT NOT NULL, started_at TEXT, completed_at TEXT);
CREATE INDEX IF NOT EXISTS jobs_queue ON jobs(status, created_at);
CREATE TABLE IF NOT EXISTS render_jobs (
  id TEXT PRIMARY KEY, owner_id TEXT NOT NULL, project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  status TEXT NOT NULL, progress REAL NOT NULL DEFAULT 0, snapshot TEXT NOT NULL, output_key TEXT, error TEXT,
  created_at TEXT NOT NULL, started_at TEXT, completed_at TEXT);
CREATE INDEX IF NOT EXISTS render_jobs_project ON render_jobs(project_id, created_at);
CREATE TABLE IF NOT EXISTS assets (
  id TEXT PRIMARY KEY, owner_id TEXT NOT NULL, asset_type TEXT NOT NULL, storage_key TEXT NOT NULL, name TEXT NOT NULL,
  metadata TEXT NOT NULL DEFAULT '{}', created_at TEXT NOT NULL);
`;

const now = () => new Date().toISOString();
const j = (v: unknown) => JSON.stringify(v ?? null);
const pj = <T>(v: unknown, d: T): T => {
  if (typeof v !== "string") return d;
  try {
    return JSON.parse(v) as T;
  } catch {
    return d;
  }
};

type Row = Record<string, unknown>;

function projectRow(r: Row): ProjectRowData {
  return {
    ...(r as unknown as ProjectRowData),
    title_config: pj(r.title_config, {} as ProjectRowData["title_config"]),
    global_style: pj(r.global_style, {} as ProjectRowData["global_style"]),
    music_config: pj(r.music_config, {} as ProjectRowData["music_config"]),
  };
}
function clipRow(r: Row): ClipRowData {
  return {
    ...(r as unknown as ClipRowData),
    has_audio: !!r.has_audio,
    crop_config: pj(r.crop_config, {} as ClipRowData["crop_config"]),
    audio_config: pj(r.audio_config, { volume: 1 }),
  };
}
function captionRow(r: Row): CaptionRowData {
  return { ...(r as unknown as CaptionRowData), enabled: !!r.enabled, words_json: pj(r.words_json, []) };
}
function jobRow(r: Row): JobRow {
  return {
    id: r.id as string,
    ownerId: r.owner_id as string,
    projectId: (r.project_id as string) ?? null,
    clipId: (r.clip_id as string) ?? null,
    type: r.type as JobType,
    status: r.status as JobRow["status"],
    payload: pj(r.payload, {}),
    attempts: r.attempts as number,
    error: (r.error as string) ?? null,
    createdAt: r.created_at as string,
  };
}
function renderRow(r: Row): RenderJobRow {
  return {
    id: r.id as string,
    ownerId: r.owner_id as string,
    projectId: r.project_id as string,
    status: r.status as RenderJobRow["status"],
    progress: r.progress as number,
    snapshot: pj(r.snapshot, {} as ProjectDoc),
    outputKey: (r.output_key as string) ?? null,
    error: (r.error as string) ?? null,
    createdAt: r.created_at as string,
    startedAt: (r.started_at as string) ?? null,
    completedAt: (r.completed_at as string) ?? null,
  };
}

export class SqliteRepo implements Repo {
  db: Database.Database;

  constructor(file = path.join(env.dataDir, "ranking-studio.db")) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    this.db = new Database(file);
    this.db.pragma("journal_mode = WAL");
    this.db.pragma("busy_timeout = 5000");
    this.db.pragma("foreign_keys = ON");
    this.db.exec(SCHEMA);
  }

  async listProjects(ownerId: string): Promise<ProjectSummary[]> {
    const rows = this.db
      .prepare(
        `SELECT p.*, (SELECT status FROM render_jobs r WHERE r.project_id = p.id ORDER BY created_at DESC LIMIT 1) AS render_status
         FROM projects p WHERE owner_id = ? ORDER BY updated_at DESC`,
      )
      .all(ownerId) as Row[];
    return rows.map((r) => ({
      id: r.id as string,
      name: r.name as string,
      updatedAt: r.updated_at as string,
      createdAt: r.created_at as string,
      clipCount: r.clip_count as number,
      duration: r.duration as number,
      thumbnailKey: (r.thumbnail_key as string) ?? null,
      status:
        r.render_status === "completed" ? "rendered" : r.render_status === "failed" ? "failed" : r.render_status ? "rendering" : "draft",
    }));
  }

  async getProject(ownerId: string, id: string): Promise<ProjectDoc | null> {
    const p = this.db.prepare(`SELECT * FROM projects WHERE id = ? AND owner_id = ?`).get(id, ownerId) as Row | undefined;
    if (!p) return null;
    const clips = (this.db.prepare(`SELECT * FROM clips WHERE project_id = ? ORDER BY sort_order`).all(id) as Row[]).map(clipRow);
    const caps = (
      this.db.prepare(`SELECT c.* FROM captions c JOIN clips k ON k.id = c.clip_id WHERE k.project_id = ?`).all(id) as Row[]
    ).map(captionRow);
    return projectFromRows(projectRow(p), clips, caps);
  }

  async createProject(ownerId: string, doc: ProjectDoc): Promise<void> {
    const t = now();
    const r = projectToRow(ownerId, doc);
    const tx = this.db.transaction(() => {
      this.db
        .prepare(
          `INSERT INTO projects (id, owner_id, name, ordering, title_config, global_style, music_config, aspect_ratio, thumbnail_key, duration, clip_count, created_at, updated_at)
           VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        )
        .run(r.id, ownerId, r.name, r.ordering, j(r.title_config), j(r.global_style), j(r.music_config), r.aspect_ratio, r.thumbnail_key, r.duration, r.clip_count, t, t);
      doc.clips.forEach((c, i) => this.insertClip(ownerId, doc.id, c, i, doc.clips.length, doc.ordering, true));
    });
    tx();
  }

  /** Insert a full clip (used for create/duplicate/seed, where media fields are trusted). */
  private insertClip(ownerId: string, projectId: string, c: ClipDoc, i: number, n: number, ordering: string, withMedia: boolean) {
    const t = now();
    const e = editableClipFields(c, i, n, ordering);
    this.db
      .prepare(
        `INSERT INTO clips (id, project_id, owner_id, sort_order, rank, source_type, source_url, storage_key, proxy_key, thumbnail_key, filmstrip_key,
          source_duration, width, height, has_audio, trim_start, trim_end, clip_title, title_color, crop_config, audio_config, status, error, created_at, updated_at)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      )
      .run(
        c.id, projectId, ownerId, e.sort_order, e.rank, c.sourceType, c.sourceUrl,
        withMedia ? c.mediaKey : null, withMedia ? c.proxyKey : null, withMedia ? c.thumbnailKey : null, withMedia ? c.filmstripKey : null,
        withMedia ? c.sourceDuration : 0, withMedia ? c.width : 0, withMedia ? c.height : 0, withMedia && c.hasAudio ? 1 : 0,
        e.trim_start, e.trim_end, e.clip_title, e.title_color, j(e.crop_config), j(e.audio_config),
        withMedia ? c.status : "ready", withMedia ? c.error : null, t, t,
      );
    this.db
      .prepare(`INSERT INTO captions (id, clip_id, owner_id, enabled, status, error, text, words_json, updated_at) VALUES (?,?,?,?,?,?,?,?,?)`)
      .run(nanoid(), c.id, ownerId, c.captions.enabled ? 1 : 0, withMedia ? c.captions.status : "none", c.captions.error, c.captions.words.map((w) => w.word).join(" "), j(withMedia ? c.captions.words : []), t);
  }

  async saveProject(ownerId: string, doc: ProjectDoc): Promise<{ updatedAt: string }> {
    const t = now();
    const r = projectToRow(ownerId, doc);
    const tx = this.db.transaction(() => {
      const res = this.db
        .prepare(`UPDATE projects SET name=?, ordering=?, title_config=?, global_style=?, music_config=?, updated_at=? WHERE id=? AND owner_id=?`)
        .run(r.name, r.ordering, j(r.title_config), j(r.global_style), j(r.music_config), t, doc.id, ownerId);
      if (res.changes === 0) throw new Error("not_found");
      const existing = new Map(
        (this.db.prepare(`SELECT * FROM clips WHERE project_id = ?`).all(doc.id) as Row[]).map((x) => [x.id as string, clipRow(x)]),
      );
      const keep = new Set(doc.clips.map((c) => c.id));
      for (const id of existing.keys()) if (!keep.has(id)) this.db.prepare(`DELETE FROM clips WHERE id = ?`).run(id);
      doc.clips.forEach((c, i) => {
        const ex = existing.get(c.id);
        if (!ex) return this.insertClip(ownerId, doc.id, c, i, doc.clips.length, doc.ordering, false);
        const e = editableClipFields(c, i, doc.clips.length, doc.ordering);
        // A client that has not yet seen the processed duration must not clobber the server trim.
        const trimStart = e.trim_end > 0 ? e.trim_start : ex.trim_start;
        const trimEnd = e.trim_end > 0 ? Math.min(e.trim_end, ex.source_duration || e.trim_end) : ex.trim_end;
        this.db
          .prepare(`UPDATE clips SET sort_order=?, rank=?, clip_title=?, title_color=?, trim_start=?, trim_end=?, crop_config=?, audio_config=?, updated_at=? WHERE id=?`)
          .run(e.sort_order, e.rank, e.clip_title, e.title_color, trimStart, trimEnd, j(e.crop_config), j(e.audio_config), t, c.id);
        if (clientOwnsCaptionWords(c)) {
          this.db
            .prepare(`UPDATE captions SET enabled=?, status='ready', error=NULL, words_json=?, text=?, updated_at=? WHERE clip_id=?`)
            .run(c.captions.enabled ? 1 : 0, j(c.captions.words), c.captions.words.map((w) => w.word).join(" "), t, c.id);
        } else {
          this.db.prepare(`UPDATE captions SET enabled=?, updated_at=? WHERE clip_id=?`).run(c.captions.enabled ? 1 : 0, t, c.id);
        }
      });
      const rows = (this.db.prepare(`SELECT * FROM clips WHERE project_id = ? ORDER BY sort_order`).all(doc.id) as Row[]).map(clipRow);
      const ready = rows.filter((x) => x.storage_key);
      this.db
        .prepare(`UPDATE projects SET thumbnail_key=?, duration=?, clip_count=? WHERE id=?`)
        .run(ready[0]?.thumbnail_key ?? null, ready.reduce((a, x) => a + Math.max(0, x.trim_end - x.trim_start), 0), rows.length, doc.id);
    });
    tx();
    return { updatedAt: t };
  }

  async renameProject(ownerId: string, id: string, name: string) {
    return this.db.prepare(`UPDATE projects SET name=?, updated_at=? WHERE id=? AND owner_id=?`).run(name.slice(0, 200), now(), id, ownerId).changes > 0;
  }

  async deleteProject(ownerId: string, id: string) {
    return this.db.prepare(`DELETE FROM projects WHERE id=? AND owner_id=?`).run(id, ownerId).changes > 0;
  }

  async setProjectThumbnail(projectId: string, key: string | null) {
    this.db.prepare(`UPDATE projects SET thumbnail_key = COALESCE(thumbnail_key, ?) WHERE id=?`).run(key, projectId);
  }

  async upsertClipForIngest(ownerId: string, projectId: string, clip: ClipDoc, sortOrder: number) {
    const p = this.db.prepare(`SELECT ordering FROM projects WHERE id=? AND owner_id=?`).get(projectId, ownerId) as Row | undefined;
    if (!p) throw new Error("not_found");
    const ex = this.db.prepare(`SELECT owner_id, project_id FROM clips WHERE id=?`).get(clip.id) as Row | undefined;
    if (ex && (ex.owner_id !== ownerId || ex.project_id !== projectId)) throw new Error("forbidden");
    const t = now();
    if (!ex) {
      const n = (this.db.prepare(`SELECT COUNT(*) AS n FROM clips WHERE project_id=?`).get(projectId) as { n: number }).n + 1;
      this.insertClip(ownerId, projectId, clip, sortOrder, n, p.ordering as string, false);
    }
    this.db
      .prepare(
        `UPDATE clips SET source_type=?, source_url=?, status='processing', error=NULL, storage_key=NULL, proxy_key=NULL, thumbnail_key=NULL, filmstrip_key=NULL,
          trim_start=0, trim_end=0, source_duration=0, updated_at=? WHERE id=?`,
      )
      .run(clip.sourceType, clip.sourceUrl, t, clip.id);
    this.db.prepare(`UPDATE captions SET status='none', words_json='[]', error=NULL WHERE clip_id=?`).run(clip.id);
  }

  async getClipOwner(clipId: string) {
    const r = this.db.prepare(`SELECT owner_id, project_id FROM clips WHERE id=?`).get(clipId) as Row | undefined;
    return r ? { ownerId: r.owner_id as string, projectId: r.project_id as string } : null;
  }

  async workerGetClip(clipId: string) {
    const r = this.db.prepare(`SELECT * FROM clips WHERE id=?`).get(clipId) as Row | undefined;
    if (!r) return null;
    const cap = this.db.prepare(`SELECT * FROM captions WHERE clip_id=?`).get(clipId) as Row | undefined;
    const p = projectFromRows(
      { id: r.project_id, owner_id: r.owner_id, name: "", ordering: "countdown" } as unknown as ProjectRowData,
      [clipRow(r)],
      cap ? [captionRow(cap)] : [],
    );
    return { ...p.clips[0], audioKey: (r.audio_key as string) ?? null, projectId: r.project_id as string, ownerId: r.owner_id as string };
  }

  async workerUpdateClip(clipId: string, patch: ClipMediaPatch) {
    const map: Record<string, string> = {
      mediaKey: "storage_key", proxyKey: "proxy_key", thumbnailKey: "thumbnail_key", filmstripKey: "filmstrip_key", audioKey: "audio_key",
      sourceDuration: "source_duration", width: "width", height: "height", hasAudio: "has_audio", status: "status", error: "error",
      trimStart: "trim_start", trimEnd: "trim_end",
    };
    const sets: string[] = [];
    const vals: unknown[] = [];
    for (const [k, v] of Object.entries(patch)) {
      if (!(k in map)) continue;
      sets.push(`${map[k]} = ?`);
      vals.push(typeof v === "boolean" ? (v ? 1 : 0) : v);
    }
    if (!sets.length) return;
    this.db.prepare(`UPDATE clips SET ${sets.join(", ")}, updated_at = ? WHERE id = ?`).run(...vals, now(), clipId);
  }

  async workerUpdateCaptions(clipId: string, patch: CaptionPatch) {
    const t = now();
    if (patch.words) {
      this.db
        .prepare(`UPDATE captions SET status=?, error=?, words_json=?, text=?, updated_at=? WHERE clip_id=?`)
        .run(patch.status, patch.error ?? null, j(patch.words), patch.words.map((w) => w.word).join(" "), t, clipId);
    } else {
      this.db.prepare(`UPDATE captions SET status=?, error=?, updated_at=? WHERE clip_id=?`).run(patch.status, patch.error ?? null, t, clipId);
    }
  }

  async enqueueJob(job: Omit<JobRow, "id" | "status" | "attempts" | "error" | "createdAt">) {
    const id = nanoid();
    this.db
      .prepare(`INSERT INTO jobs (id, owner_id, project_id, clip_id, type, status, payload, created_at) VALUES (?,?,?,?,?, 'queued', ?, ?)`)
      .run(id, job.ownerId, job.projectId, job.clipId, job.type, j(job.payload), now());
    return id;
  }

  async claimJob(types: JobType[]) {
    const ph = types.map(() => "?").join(",");
    const r = this.db
      .prepare(
        `UPDATE jobs SET status='processing', attempts = attempts + 1, started_at = ?
         WHERE id = (SELECT id FROM jobs WHERE status='queued' AND type IN (${ph}) ORDER BY created_at LIMIT 1) RETURNING *`,
      )
      .get(now(), ...types) as Row | undefined;
    return r ? jobRow(r) : null;
  }

  async finishJob(id: string, status: "completed" | "failed", error: string | null = null) {
    this.db.prepare(`UPDATE jobs SET status=?, error=?, completed_at=? WHERE id=?`).run(status, error, now(), id);
  }

  async countRecentJobs(ownerId: string, type: JobType, sinceIso: string) {
    return (this.db.prepare(`SELECT COUNT(*) n FROM jobs WHERE owner_id=? AND type=? AND created_at >= ?`).get(ownerId, type, sinceIso) as { n: number }).n;
  }

  async createRenderJob(ownerId: string, projectId: string, snapshot: ProjectDoc) {
    const id = nanoid();
    this.db
      .prepare(`INSERT INTO render_jobs (id, owner_id, project_id, status, progress, snapshot, created_at) VALUES (?,?,?, 'queued', 0, ?, ?)`)
      .run(id, ownerId, projectId, j(snapshot), now());
    return id;
  }

  async getRenderJob(ownerId: string, id: string) {
    const r = this.db.prepare(`SELECT * FROM render_jobs WHERE id=? AND owner_id=?`).get(id, ownerId) as Row | undefined;
    return r ? renderRow(r) : null;
  }

  async latestRenderJob(ownerId: string, projectId: string) {
    const r = this.db
      .prepare(`SELECT * FROM render_jobs WHERE project_id=? AND owner_id=? ORDER BY created_at DESC LIMIT 1`)
      .get(projectId, ownerId) as Row | undefined;
    return r ? renderRow(r) : null;
  }

  async countActiveRenders(ownerId: string) {
    return (this.db.prepare(`SELECT COUNT(*) n FROM render_jobs WHERE owner_id=? AND status IN ('queued','processing')`).get(ownerId) as { n: number }).n;
  }

  async countRecentRenders(ownerId: string, sinceIso: string) {
    return (this.db.prepare(`SELECT COUNT(*) n FROM render_jobs WHERE owner_id=? AND created_at >= ?`).get(ownerId, sinceIso) as { n: number }).n;
  }

  async claimRenderJob() {
    const r = this.db
      .prepare(
        `UPDATE render_jobs SET status='processing', started_at=?
         WHERE id = (SELECT id FROM render_jobs WHERE status='queued' ORDER BY created_at LIMIT 1) RETURNING *`,
      )
      .get(now()) as Row | undefined;
    return r ? renderRow(r) : null;
  }

  async updateRenderJob(id: string, patch: Partial<Pick<RenderJobRow, "status" | "progress" | "outputKey" | "error" | "completedAt">>) {
    const map: Record<string, string> = { status: "status", progress: "progress", outputKey: "output_key", error: "error", completedAt: "completed_at" };
    const sets: string[] = [];
    const vals: unknown[] = [];
    for (const [k, v] of Object.entries(patch)) {
      sets.push(`${map[k]} = ?`);
      vals.push(v);
    }
    if (sets.length) this.db.prepare(`UPDATE render_jobs SET ${sets.join(", ")} WHERE id = ?`).run(...vals, id);
  }

  async failStaleJobs() {
    this.db.prepare(`UPDATE render_jobs SET status='failed', error='The render worker restarted. Please press Generate again.' WHERE status='processing'`).run();
    this.db.prepare(`UPDATE jobs SET status='queued' WHERE status='processing' AND attempts < 3`).run();
    this.db.prepare(`UPDATE jobs SET status='failed', error='Too many attempts' WHERE status='processing'`).run();
  }

  async createAsset(a: Omit<AssetRow, "createdAt">) {
    this.db
      .prepare(`INSERT INTO assets (id, owner_id, asset_type, storage_key, name, metadata, created_at) VALUES (?,?,?,?,?,?,?)`)
      .run(a.id, a.ownerId, a.assetType, a.storageKey, a.name, j(a.metadata), now());
  }

  async getAsset(ownerId: string, id: string) {
    const r = this.db.prepare(`SELECT * FROM assets WHERE id=? AND owner_id=?`).get(id, ownerId) as Row | undefined;
    return r ? assetRow(r) : null;
  }

  async listAssets(ownerId: string, type: AssetRow["assetType"]) {
    return (this.db.prepare(`SELECT * FROM assets WHERE owner_id=? AND asset_type=? ORDER BY created_at DESC`).all(ownerId, type) as Row[]).map(assetRow);
  }
}

function assetRow(r: Row): AssetRow {
  return {
    id: r.id as string,
    ownerId: r.owner_id as string,
    assetType: r.asset_type as AssetRow["assetType"],
    storageKey: r.storage_key as string,
    name: r.name as string,
    metadata: pj(r.metadata, {}),
    createdAt: r.created_at as string,
  };
}
