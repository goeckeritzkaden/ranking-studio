"use client";

import { AlertTriangle, CheckCircle2, Circle, Copy, Download, Loader2, Plus, Sparkles } from "lucide-react";
import { useRouter } from "next/navigation";
import React, { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { isEmptySlot } from "@/lib/composition/templates";
import { totalSeconds } from "@/lib/composition/timeline";
import { api } from "@/lib/editor/api";
import { useEditor } from "@/lib/editor/store";
import { Button, cn, Dialog, Section } from "@/components/ui";

/** Browser-only build saves exports through the host's download capability. */
function onDownloadClick(e: React.MouseEvent, url: string | null) {
  const hook = (globalThis as unknown as { __RS_SAVE_FILE?: (u: string) => void }).__RS_SAVE_FILE;
  if (hook && url) {
    e.preventDefault();
    hook(url);
  }
}

export interface RenderJobView {
  id: string;
  status: "queued" | "processing" | "completed" | "failed";
  progress: number;
  error: string | null;
  outputUrl: string | null;
  downloadUrl: string | null;
  createdAt: string;
}

/** Shared render state: one hook instance lives in the editor shell. */
export function useRender() {
  const project = useEditor((s) => s.project)!;
  const [job, setJob] = useState<RenderJobView | null>(null);
  const [starting, setStarting] = useState(false);
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const poll = useCallback((id: string) => {
    if (pollRef.current) clearInterval(pollRef.current);
    pollRef.current = setInterval(async () => {
      try {
        const r = await api<{ job: RenderJobView }>(`/api/renders/${id}`);
        setJob(r.job);
        if (r.job.status === "completed" || r.job.status === "failed") {
          clearInterval(pollRef.current!);
          pollRef.current = null;
          if (r.job.status === "completed") toast.success("Your video is ready!");
          else toast.error("Render failed", { description: r.job.error ?? undefined });
        }
      } catch {
        /* retry next tick */
      }
    }, 1500);
  }, []);

  useEffect(() => {
    api<{ job: RenderJobView | null }>(`/api/projects/${project.id}/render`)
      .then((r) => {
        setJob(r.job);
        if (r.job && (r.job.status === "queued" || r.job.status === "processing")) poll(r.job.id);
      })
      .catch(() => undefined);
    return () => {
      if (pollRef.current) clearInterval(pollRef.current);
    };
  }, [project.id, poll]);

  const start = async () => {
    setStarting(true);
    try {
      // Persist the very latest edits so the render matches the preview.
      await api(`/api/projects/${project.id}`, { method: "PUT", json: useEditor.getState().project });
      useEditor.getState().setSaveState("saved");
      const r = await api<{ jobId: string }>(`/api/projects/${project.id}/render`, { method: "POST" });
      setJob({ id: r.jobId, status: "queued", progress: 0, error: null, outputUrl: null, downloadUrl: null, createdAt: new Date().toISOString() });
      poll(r.jobId);
      return true;
    } catch (e) {
      toast.error("Couldn't start rendering", { description: e instanceof Error ? e.message : undefined });
      return false;
    } finally {
      setStarting(false);
    }
  };

  return { job, start, starting };
}

export type RenderApi = ReturnType<typeof useRender>;

export function readiness(project: NonNullable<ReturnType<typeof useEditor.getState>["project"]>) {
  const withMedia = project.clips.filter((c) => !isEmptySlot(c));
  const ready = project.clips.filter((c) => c.mediaKey && c.status === "ready");
  return {
    title: project.title.text.trim().length > 0,
    clips: ready.length >= 2,
    processing: withMedia.some((c) => c.status === "uploading" || c.status === "processing"),
    titled: ready.length > 0 && ready.every((c) => c.title.trim()),
    failed: withMedia.filter((c) => c.status === "failed").length,
    empty: project.clips.filter(isEmptySlot).length,
    ready,
  };
}

export function ExportInspector({ render, onOpenDialog }: { render: RenderApi; onOpenDialog: () => void }) {
  const project = useEditor((s) => s.project)!;
  const r = readiness(project);
  const total = totalSeconds(r.ready);
  const items = [
    { ok: r.title, label: "Ranking title added" },
    { ok: r.clips, label: `At least 2 ready clips (${r.ready.length} ready)` },
    { ok: r.titled, label: "Every clip has a title" },
    { ok: !r.processing, label: "All clips finished processing" },
  ];
  return (
    <>
      <Section title="Export">
        <div className="rounded-xl border border-line bg-panel-2 p-3">
          <div className="flex items-baseline justify-between">
            <span className="text-xs text-muted">Total video length</span>
            <span className={cn("font-mono text-lg font-bold tabular-nums", total > 180 && "text-warn")}>{total.toFixed(1)} sec</span>
          </div>
          <div className="mt-1 text-[11px] text-subtle">1080 × 1920 · 30 fps · H.264 MP4 + AAC audio</div>
        </div>
        <ul className="space-y-1.5">
          {items.map((it) => (
            <li key={it.label} className={cn("flex items-center gap-2 text-sm", it.ok ? "text-fg" : "text-muted")}>
              {it.ok ? <CheckCircle2 size={15} className="text-ok" /> : <Circle size={15} className="text-subtle" />} {it.label}
            </li>
          ))}
        </ul>
        {r.empty > 0 ? <p className="text-[11px] text-subtle">{r.empty} empty slot{r.empty > 1 ? "s" : ""} will be skipped.</p> : null}
        {r.failed > 0 ? <p className="text-[11px] text-warn">{r.failed} failed clip{r.failed > 1 ? "s" : ""} will be skipped.</p> : null}
        <Button variant="primary" size="lg" className="w-full" onClick={onOpenDialog} disabled={render.starting || r.processing || r.ready.length === 0} data-testid="generate-export">
          <Sparkles size={16} /> Generate video
        </Button>
      </Section>
      {render.job ? (
        <Section title="Latest export">
          <JobStatus job={render.job} />
        </Section>
      ) : null}
    </>
  );
}

function JobStatus({ job }: { job: RenderJobView }) {
  if (job.status === "completed" && job.outputUrl)
    return (
      <div className="space-y-2">
        <video src={job.outputUrl} controls playsInline className="aspect-[9/16] w-full rounded-lg bg-black" />
        <a href={job.downloadUrl ?? job.outputUrl} download className="block" onClick={(e) => onDownloadClick(e, job.downloadUrl)}>
          <Button variant="secondary" className="w-full">
            <Download size={15} /> Download MP4
          </Button>
        </a>
      </div>
    );
  if (job.status === "failed")
    return (
      <div className="flex gap-2 rounded-lg bg-danger/10 p-2.5 text-xs text-danger">
        <AlertTriangle size={14} className="shrink-0" /> {job.error}
      </div>
    );
  return <Progress job={job} />;
}

function Progress({ job }: { job: RenderJobView }) {
  const pct = Math.round(job.progress * 100);
  return (
    <div className="space-y-2" data-testid="render-progress">
      <div className="flex items-center justify-between text-sm">
        <span className="flex items-center gap-2 text-muted">
          <Loader2 size={14} className="animate-spin" /> {job.status === "queued" ? "Waiting in queue…" : "Rendering your video…"}
        </span>
        <span className="font-mono tabular-nums">{pct}%</span>
      </div>
      <div className="h-2 overflow-hidden rounded-full bg-panel-3">
        <div className="h-full rounded-full bg-accent transition-[width] duration-500" style={{ width: `${Math.max(3, pct)}%` }} />
      </div>
      <p className="text-[11px] text-subtle">You can keep editing. Changes made now won&apos;t be in this export.</p>
    </div>
  );
}

export function RenderDialog({ open, onOpenChange, render }: { open: boolean; onOpenChange: (v: boolean) => void; render: RenderApi }) {
  const router = useRouter();
  const project = useEditor((s) => s.project)!;
  const [startedHere, setStartedHere] = useState(false);
  const job = startedHere ? render.job : null;
  const r = readiness(project);

  useEffect(() => {
    if (!open) setStartedHere(false);
  }, [open]);

  const duplicate = async () => {
    try {
      const { id } = await api<{ id: string }>(`/api/projects/${project.id}/duplicate`, { method: "POST" });
      toast.success("Project duplicated");
      router.push(`/editor/${id}`);
    } catch (e) {
      toast.error("Couldn't duplicate", { description: e instanceof Error ? e.message : undefined });
    }
  };
  const createAnother = async () => {
    try {
      const { id } = await api<{ id: string }>(`/api/projects`, { method: "POST", json: {} });
      router.push(`/editor/${id}`);
    } catch (e) {
      toast.error("Couldn't create project", { description: e instanceof Error ? e.message : undefined });
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange} title={job?.status === "completed" ? "Video complete" : "Generate video"} className="max-w-sm">
      {!job ? (
        <div className="space-y-4">
          <div className="rounded-xl border border-line bg-panel-2 p-3 text-sm">
            <div className="flex justify-between">
              <span className="text-muted">Clips</span>
              <span>{r.ready.length}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted">Length</span>
              <span className="font-mono">{totalSeconds(r.ready).toFixed(1)} sec</span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted">Format</span>
              <span>1080×1920 MP4</span>
            </div>
          </div>
          {!r.titled && r.ready.length ? <p className="text-xs text-warn">Some clips don&apos;t have a title yet. They&apos;ll show only their rank number.</p> : null}
          <Button
            variant="primary"
            size="lg"
            className="w-full"
            disabled={render.starting || r.processing || r.ready.length === 0}
            onClick={async () => {
              if (await render.start()) setStartedHere(true);
            }}
            data-testid="start-render"
          >
            {render.starting ? <Loader2 size={16} className="animate-spin" /> : <Sparkles size={16} />} Generate
          </Button>
        </div>
      ) : job.status === "completed" ? (
        <div className="space-y-3" data-testid="render-complete">
          {job.outputUrl ? <video src={job.outputUrl} controls autoPlay playsInline className="mx-auto aspect-[9/16] max-h-[52vh] rounded-lg bg-black" data-testid="render-video" /> : null}
          <a href={job.downloadUrl ?? job.outputUrl ?? "#"} download className="block" onClick={(e) => onDownloadClick(e, job.downloadUrl)}>
            <Button variant="primary" size="lg" className="w-full" data-testid="download-mp4">
              <Download size={16} /> Download MP4
            </Button>
          </a>
          <div className="grid grid-cols-2 gap-2">
            <Button variant="outline" onClick={createAnother}>
              <Plus size={14} /> Create another
            </Button>
            <Button variant="outline" onClick={duplicate}>
              <Copy size={14} /> Duplicate project
            </Button>
          </div>
        </div>
      ) : job.status === "failed" ? (
        <div className="space-y-3">
          <div className="flex gap-2 rounded-lg bg-danger/10 p-3 text-sm text-danger">
            <AlertTriangle size={16} className="shrink-0" /> {job.error ?? "Rendering failed."}
          </div>
          <Button variant="primary" className="w-full" onClick={() => render.start()}>
            Try again
          </Button>
        </div>
      ) : (
        <Progress job={job} />
      )}
    </Dialog>
  );
}
