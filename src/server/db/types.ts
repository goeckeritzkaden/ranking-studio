import type { ClipDoc, MusicConfig, ProjectDoc } from "@/lib/composition/types";

export interface ProjectSummary {
  id: string;
  name: string;
  updatedAt: string;
  createdAt: string;
  clipCount: number;
  duration: number;
  thumbnailKey: string | null;
  status: "draft" | "rendering" | "rendered" | "failed";
}

export type JobType = "ingest" | "transcribe";
export type JobStatus = "queued" | "processing" | "completed" | "failed";

export interface JobRow {
  id: string;
  ownerId: string;
  projectId: string | null;
  clipId: string | null;
  type: JobType;
  status: JobStatus;
  payload: Record<string, unknown>;
  attempts: number;
  error: string | null;
  createdAt: string;
}

export interface RenderJobRow {
  id: string;
  ownerId: string;
  projectId: string;
  status: JobStatus;
  progress: number;
  /** Snapshot of the project at the moment the user pressed Generate. */
  snapshot: ProjectDoc;
  outputKey: string | null;
  error: string | null;
  createdAt: string;
  startedAt: string | null;
  completedAt: string | null;
}

export interface AssetRow {
  id: string;
  ownerId: string;
  assetType: "music" | "sfx" | "video";
  storageKey: string;
  name: string;
  metadata: Record<string, unknown>;
  createdAt: string;
}

/** Fields of a clip that only the server/worker may change. */
export type ClipMediaPatch = Partial<
  Pick<ClipDoc, "mediaKey" | "proxyKey" | "thumbnailKey" | "filmstripKey" | "sourceDuration" | "width" | "height" | "hasAudio" | "status" | "error" | "trimStart" | "trimEnd">
> & { audioKey?: string | null };

export interface CaptionPatch {
  status: ClipDoc["captions"]["status"];
  words?: ClipDoc["captions"]["words"];
  error?: string | null;
}

/**
 * Data access. Every user-facing method takes ownerId and MUST scope by it —
 * this is the server-side ownership check. Methods prefixed `worker` are for
 * the trusted background worker only.
 */
export interface Repo {
  listProjects(ownerId: string): Promise<ProjectSummary[]>;
  getProject(ownerId: string, id: string): Promise<ProjectDoc | null>;
  createProject(ownerId: string, doc: ProjectDoc): Promise<void>;
  /** Persist user-editable fields. Server-owned media fields are never overwritten. */
  saveProject(ownerId: string, doc: ProjectDoc): Promise<{ updatedAt: string }>;
  renameProject(ownerId: string, id: string, name: string): Promise<boolean>;
  deleteProject(ownerId: string, id: string): Promise<boolean>;
  setProjectThumbnail(projectId: string, key: string | null): Promise<void>;

  /** Create (or update source info of) a clip row prior to ingest. */
  upsertClipForIngest(ownerId: string, projectId: string, clip: ClipDoc, sortOrder: number): Promise<void>;
  getClipOwner(clipId: string): Promise<{ ownerId: string; projectId: string } | null>;
  workerGetClip(clipId: string): Promise<(ClipDoc & { audioKey: string | null; projectId: string; ownerId: string }) | null>;
  workerUpdateClip(clipId: string, patch: ClipMediaPatch): Promise<void>;
  workerUpdateCaptions(clipId: string, patch: CaptionPatch): Promise<void>;

  enqueueJob(job: Omit<JobRow, "id" | "status" | "attempts" | "error" | "createdAt">): Promise<string>;
  claimJob(types: JobType[]): Promise<JobRow | null>;
  finishJob(id: string, status: "completed" | "failed", error?: string | null): Promise<void>;
  countRecentJobs(ownerId: string, type: JobType, sinceIso: string): Promise<number>;

  createRenderJob(ownerId: string, projectId: string, snapshot: ProjectDoc): Promise<string>;
  getRenderJob(ownerId: string, id: string): Promise<RenderJobRow | null>;
  latestRenderJob(ownerId: string, projectId: string): Promise<RenderJobRow | null>;
  countActiveRenders(ownerId: string): Promise<number>;
  countRecentRenders(ownerId: string, sinceIso: string): Promise<number>;
  claimRenderJob(): Promise<RenderJobRow | null>;
  updateRenderJob(id: string, patch: Partial<Pick<RenderJobRow, "status" | "progress" | "outputKey" | "error" | "completedAt">>): Promise<void>;
  failStaleJobs(): Promise<void>;

  createAsset(asset: Omit<AssetRow, "createdAt">): Promise<void>;
  getAsset(ownerId: string, id: string): Promise<AssetRow | null>;
  listAssets(ownerId: string, type: AssetRow["assetType"]): Promise<AssetRow[]>;
}

export type { MusicConfig };
