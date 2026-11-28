"use client";

import { closestCenter, DndContext, KeyboardSensor, PointerSensor, useSensor, useSensors, type DragEndEvent } from "@dnd-kit/core";
import { arrayMove, SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { AlertTriangle, ArrowDownUp, Copy, GripVertical, Link2, Loader2, Plus, Star, Trash2, Upload } from "lucide-react";
import React, { useRef, useState } from "react";
import { toast } from "sonner";
import { emptyClip, isEmptySlot } from "@/lib/composition/templates";
import { clipSeconds, LONG_CLIP_SECONDS, MAX_CLIPS, rankFor, totalSeconds } from "@/lib/composition/timeline";
import type { ClipDoc } from "@/lib/composition/types";
import { importUrlIntoClip, newClipId, uploadIntoClip } from "@/lib/editor/api";
import { useEditor } from "@/lib/editor/store";
import { Badge, Button, cn, Dialog, Input, Tip, useConfirm } from "@/components/ui";

const RANK_TONES = ["text-[#FFC81E]", "text-[#D9DDE3]", "text-[#E5892B]"];

export function ClipList() {
  const project = useEditor((s) => s.project)!;
  const update = useEditor((s) => s.update);
  const selectClip = useEditor((s) => s.selectClip);
  const selectedId = useEditor((s) => s.selectedClipId);
  const fileRef = useRef<HTMLInputElement>(null);
  const [dragOver, setDragOver] = useState(false);
  const [urlOpen, setUrlOpen] = useState(false);
  const confirm = useConfirm();
  const standalone = typeof window !== "undefined" && !!(window as unknown as { __RS_STANDALONE?: boolean }).__RS_STANDALONE;
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 4 } }), useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }));
  const clips = project.clips;
  const n = clips.length;
  const total = totalSeconds(clips.filter((c) => c.mediaKey));

  const onDragEnd = (e: DragEndEvent) => {
    if (!e.over || e.active.id === e.over.id) return;
    update((d) => {
      const from = d.clips.findIndex((c) => c.id === e.active.id);
      const to = d.clips.findIndex((c) => c.id === e.over!.id);
      d.clips = arrayMove(d.clips, from, to);
    });
  };

  /** Fill empty slots first, then append new clips. */
  const addFiles = async (files: File[], intoClipId?: string) => {
    if (!files.length) return;
    if (!(await ensureRightsAck(confirm))) return;
    const vids = files.filter((f) => /\.(mp4|m4v|mov|webm)$/i.test(f.name));
    if (vids.length < files.length) toast.error("Some files were skipped", { description: "Only MP4, MOV and WebM videos are supported." });
    const empties = useEditor.getState().project!.clips.filter((c) => isEmptySlot(c) && !c.error).map((c) => c.id);
    const targets = intoClipId ? [intoClipId, ...empties.filter((x) => x !== intoClipId)] : empties;
    await Promise.all(
      vids.map(async (f, i) => {
        try {
          await uploadIntoClip(f, targets[i] ?? null);
        } catch (e) {
          toast.error(`Couldn't upload ${f.name}`, { description: e instanceof Error ? e.message : undefined });
        }
      }),
    );
  };

  const addSlot = () => {
    if (n >= MAX_CLIPS) return toast.error(`A ranking can have at most ${MAX_CLIPS} clips.`);
    const id = newClipId();
    update((d) => {
      d.clips.push(emptyClip(id));
    });
    selectClip(id, "clip");
  };

  return (
    <div
      className={cn("flex h-full flex-col", dragOver && "ring-2 ring-inset ring-accent/60")}
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes("Files")) {
          e.preventDefault();
          setDragOver(true);
        }
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setDragOver(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        setDragOver(false);
        void addFiles(Array.from(e.dataTransfer.files));
      }}
    >
      <div className="flex items-center justify-between px-4 pb-2 pt-4">
        <div>
          <h2 className="text-[11px] font-semibold uppercase tracking-wider text-subtle">Clips</h2>
          <p className="mt-0.5 text-[11px] text-subtle">
            {n} clip{n === 1 ? "" : "s"} · 4–7 recommended
          </p>
        </div>
        <Tip content={project.ordering === "countdown" ? "Playing #N → #1. Click to play #1 first." : "Playing #1 first. Click for countdown."}>
          <Button
            size="sm"
            variant="ghost"
            onClick={() =>
              update((d) => {
                d.ordering = d.ordering === "countdown" ? "countup" : "countdown";
              })
            }
          >
            <ArrowDownUp size={13} />
            {project.ordering === "countdown" ? `#${n || 5}→#1` : `#1→#${n || 5}`}
          </Button>
        </Tip>
      </div>

      <div className="min-h-0 flex-1 space-y-1.5 overflow-y-auto px-3 pb-3">
        <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
          <SortableContext items={clips.map((c) => c.id)} strategy={verticalListSortingStrategy}>
            {clips.map((c, i) => (
              <ClipCard
                key={c.id}
                clip={c}
                rank={rankFor(i, n, project.ordering)}
                isHook={i === 0}
                selected={selectedId === c.id}
                onSelect={() => selectClip(c.id, "clip")}
                onFiles={(files) => addFiles(files, c.id)}
              />
            ))}
          </SortableContext>
        </DndContext>
        {n === 0 ? (
          <button
            onClick={() => fileRef.current?.click()}
            className="flex w-full flex-col items-center gap-2 rounded-xl border border-dashed border-line-2 px-4 py-10 text-center text-sm text-muted hover:border-accent/60 hover:text-fg"
          >
            <Upload size={20} />
            Drop videos here or click to upload
            <span className="text-[11px] text-subtle">MP4, MOV, WebM</span>
          </button>
        ) : null}
      </div>

      <div className="space-y-2 border-t border-line p-3">
        <div className="flex gap-2">
          <Button className="flex-1" variant="primary" onClick={() => fileRef.current?.click()}>
            <Upload size={15} /> Upload clips
          </Button>
          <Tip content="Add an empty clip slot">
            <Button variant="secondary" size="icon" onClick={addSlot} aria-label="Add Clip" disabled={n >= MAX_CLIPS}>
              <Plus size={16} />
            </Button>
          </Tip>
          {standalone ? null : <Tip content="Import from a link">
            <Button variant="secondary" size="icon" onClick={() => setUrlOpen(true)} aria-label="Import from URL" disabled={n >= MAX_CLIPS}>
              <Link2 size={16} />
            </Button>
          </Tip>}
        </div>
        <div className="flex items-center justify-between text-xs">
          <span className="text-subtle">Total video length</span>
          <span className={cn("font-mono font-semibold tabular-nums", total > 60 ? "text-warn" : "text-fg")}>{total.toFixed(1)} sec</span>
        </div>
        {total > 60 ? <p className="text-[11px] leading-snug text-warn">Over 60s. Some platforms treat longer videos differently from Shorts.</p> : null}
        <p className="text-[10px] leading-snug text-subtle">Only upload videos you own or have permission to use.</p>
        <input
          ref={fileRef}
          type="file"
          accept="video/mp4,video/quicktime,video/webm,.mp4,.mov,.webm,.m4v"
          multiple
          hidden
          onChange={(e) => {
            void addFiles(Array.from(e.target.files ?? []));
            e.target.value = "";
          }}
        />
      </div>
      <UrlImportDialog open={urlOpen} onOpenChange={setUrlOpen} />
    </div>
  );
}

const RIGHTS_KEY = "rs.rights.ack";

/** One-time acknowledgment that the creator has the rights to what they upload. */
async function ensureRightsAck(confirm: ReturnType<typeof useConfirm>) {
  try {
    if (localStorage.getItem(RIGHTS_KEY) === "1") return true;
  } catch {}
  const ok = await confirm({
    title: "Do you have the rights to these videos?",
    description: "Only upload videos you created or have permission to use. You're responsible for the content in your rankings.",
    confirmLabel: "Yes, I have the rights",
  });
  if (ok) {
    try {
      localStorage.setItem(RIGHTS_KEY, "1");
    } catch {}
  }
  return ok;
}

function ClipCard({
  clip,
  rank,
  isHook,
  selected,
  onSelect,
  onFiles,
}: {
  clip: ClipDoc;
  rank: number;
  isHook: boolean;
  selected: boolean;
  onSelect: () => void;
  onFiles: (f: File[]) => void;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: clip.id });
  const update = useEditor((s) => s.update);
  const selectClip = useEditor((s) => s.selectClip);
  const upload = useEditor((s) => s.uploads[clip.id]);
  const thumb = useEditor((s) => (clip.thumbnailKey ? s.mediaUrls[clip.thumbnailKey] : null));
  const confirm = useConfirm();
  const fileRef = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const empty = isEmptySlot(clip);
  const secs = clipSeconds(clip);

  const remove = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!empty && !(await confirm({ title: `Delete clip #${rank}?`, description: "You can undo this with Ctrl/Cmd+Z.", confirmLabel: "Delete", danger: true }))) return;
    update((d) => {
      d.clips = d.clips.filter((c) => c.id !== clip.id);
    });
    const left = useEditor.getState().project!.clips;
    selectClip(left[0]?.id ?? null);
  };

  const duplicate = (e: React.MouseEvent) => {
    e.stopPropagation();
    const st = useEditor.getState();
    if (st.project!.clips.length >= MAX_CLIPS) return toast.error(`A ranking can have at most ${MAX_CLIPS} clips.`);
    const id = newClipId();
    update((d) => {
      const i = d.clips.findIndex((c) => c.id === clip.id);
      d.clips.splice(i + 1, 0, { ...structuredClone(clip), id });
    });
    selectClip(id, "clip");
  };

  return (
    <div
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={cn(
        "group relative flex items-center gap-2 rounded-xl border bg-panel-2 p-1.5 pr-2 transition-colors",
        selected ? "border-accent/70 bg-panel-3" : "border-line hover:border-line-2",
        isDragging && "z-10 opacity-90 shadow-2xl",
        over && "border-accent",
      )}
      onClick={onSelect}
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes("Files")) {
          e.preventDefault();
          e.stopPropagation();
          setOver(true);
        }
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        e.stopPropagation();
        setOver(false);
        onFiles(Array.from(e.dataTransfer.files));
      }}
      data-testid="clip-card"
    >
      <button {...attributes} {...listeners} className="cursor-grab touch-none text-subtle hover:text-fg active:cursor-grabbing" aria-label={`Reorder clip #${rank}`} onClick={(e) => e.stopPropagation()}>
        <GripVertical size={15} />
      </button>
      <div className={cn("w-7 shrink-0 text-center text-lg font-black tabular-nums", RANK_TONES[rank - 1] ?? "text-fg")} data-testid="clip-rank">
        #{rank}
      </div>
      {/* Thumbnail / drop slot */}
      <div
        className={cn("relative h-[60px] w-[34px] shrink-0 overflow-hidden rounded-md bg-black", empty && "border border-dashed border-line-2 bg-panel")}
        onClick={(e) => {
          if (empty) {
            e.stopPropagation();
            fileRef.current?.click();
          }
        }}
      >
        {thumb ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={thumb} alt="" loading="lazy" className="h-full w-full object-cover" />
        ) : empty ? (
          <div className="flex h-full items-center justify-center text-subtle">
            <Upload size={13} />
          </div>
        ) : null}
        {clip.status === "uploading" || clip.status === "processing" ? (
          <div className="absolute inset-0 flex items-center justify-center bg-black/60">
            <Loader2 size={14} className="animate-spin text-white" />
          </div>
        ) : null}
        <input ref={fileRef} type="file" hidden accept="video/mp4,video/quicktime,video/webm,.mp4,.mov,.webm,.m4v" onChange={(e) => { onFiles(Array.from(e.target.files ?? [])); e.target.value = ""; }} />
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1">
          {isHook ? (
            <Tip content="Your first clip is the viewer's visual hook. Consider placing one of your most attention-grabbing clips here.">
              <Star size={12} className="shrink-0 fill-warn text-warn" aria-label="Hook clip" />
            </Tip>
          ) : null}
          <div className={cn("truncate text-[13px] font-medium", !clip.title && "text-subtle")}>{clip.title || (empty ? "Empty slot" : "Untitled moment")}</div>
        </div>
        <div className="mt-0.5 flex items-center gap-1.5 text-[11px] text-muted">
          <StatusLine clip={clip} upload={upload} secs={secs} empty={empty} />
        </div>
      </div>
      <div className="flex flex-col opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100">
        <Tip content="Duplicate">
          <button className="rounded p-1 text-subtle hover:bg-panel-3 hover:text-fg" onClick={duplicate} aria-label="Duplicate clip">
            <Copy size={12} />
          </button>
        </Tip>
        <Tip content="Delete">
          <button className="rounded p-1 text-subtle hover:bg-danger/20 hover:text-danger" onClick={remove} aria-label="Delete clip">
            <Trash2 size={12} />
          </button>
        </Tip>
      </div>
    </div>
  );
}

function StatusLine({ clip, upload, secs, empty }: { clip: ClipDoc; upload?: { progress: number }; secs: number; empty: boolean }) {
  if (clip.status === "uploading") return <Badge tone="accent">Uploading {upload ? Math.round(upload.progress * 100) : 0}%</Badge>;
  if (clip.status === "processing")
    return <Badge tone="warn">{clip.progress === -1 ? "Waiting…" : typeof clip.progress === "number" ? `Processing ${Math.round(clip.progress * 100)}%` : "Processing"}</Badge>;
  if (clip.status === "failed")
    return (
      <Tip content={clip.error ?? "Failed"}>
        <span className="flex items-center gap-1 text-danger">
          <AlertTriangle size={11} /> Failed
        </span>
      </Tip>
    );
  if (empty) return <span className="text-subtle">Drop a video here</span>;
  return (
    <>
      <span className={cn("font-mono tabular-nums", secs > LONG_CLIP_SECONDS && "text-warn")}>{secs.toFixed(1)}s</span>
      {clip.captions.status === "pending" ? <Badge tone="neutral">Transcribing</Badge> : null}
      {clip.captions.status === "ready" && clip.captions.words.length ? <Badge tone="ok">CC</Badge> : null}
    </>
  );
}

function UrlImportDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (v: boolean) => void }) {
  const [url, setUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [rights, setRights] = useState(false);
  const selectClip = useEditor((s) => s.selectClip);
  const submit = async () => {
    setBusy(true);
    try {
      const empties = useEditor.getState().project!.clips.filter((c) => isEmptySlot(c));
      const id = await importUrlIntoClip(url, empties[0]?.id ?? null);
      selectClip(id, "clip");
      toast.success("Import started", { description: "The clip will be ready in a moment." });
      setUrl("");
      onOpenChange(false);
    } catch (e) {
      toast.error("Couldn't import that link", { description: e instanceof Error ? e.message : undefined });
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog open={open} onOpenChange={onOpenChange} title="Import from a link" description="Paste a direct link to a video file (.mp4, .mov, .webm).">
      <div className="space-y-3">
        <Input placeholder="https://example.com/my-clip.mp4" value={url} onChange={(e) => setUrl(e.target.value)} autoFocus />
        <div className="rounded-lg border border-line bg-panel-2 p-3 text-xs leading-relaxed text-muted">
          <div className="mb-1 font-medium text-fg">Supported sources</div>
          <div>✓ Direct video file links</div>
          <div className="text-subtle">YouTube, TikTok, and Instagram: coming soon (needs authorized platform APIs). For now, download your own video and upload the file.</div>
        </div>
        <label className="flex items-start gap-2 text-xs text-muted">
          <input type="checkbox" checked={rights} onChange={(e) => setRights(e.target.checked)} className="mt-0.5 accent-[#ff4a3d]" />I own this video or have permission to use it.
        </label>
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button variant="primary" onClick={submit} disabled={!url.trim() || !rights || busy}>
            {busy ? <Loader2 size={14} className="animate-spin" /> : null} Import
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
