"use client";

import type { PlayerRef } from "@remotion/player";
import { AudioLines, Check, Save, ChevronLeft, Clapperboard, CloudOff, Download, Film, Loader2, Palette, Redo2, Settings2, Sparkles, Subtitles, Type, Undo2, X } from "lucide-react";
import Link from "next/link";
import React, { useEffect, useRef, useState } from "react";
import { isEmptySlot } from "@/lib/composition/templates";
import { totalSeconds } from "@/lib/composition/timeline";
import { isInteractiveTarget, isTypingTarget, saveNow, useAutosave, useProcessingPoll } from "@/lib/editor/hooks";
import { toast } from "sonner";
import { useEditor, type InspectorTab } from "@/lib/editor/store";
import { ClipList } from "./ClipList";
import { AudioInspector } from "./inspectors/AudioInspector";
import { CaptionsInspector } from "./inspectors/CaptionsInspector";
import { ClipInspector } from "./inspectors/ClipInspector";
import { StyleInspector } from "./inspectors/StyleInspector";
import { TitleInspector } from "./inspectors/TitleInspector";
import { PlaybackControls } from "./PlaybackControls";
import { ExportInspector, RenderDialog, useRender } from "./RenderPanel";
import { VideoCanvas } from "./VideoCanvas";
import { Button, cn, Tip, useConfirm } from "@/components/ui";

const TABS: { id: InspectorTab; label: string; icon: React.ElementType }[] = [
  { id: "title", label: "Title", icon: Type },
  { id: "clip", label: "Clip", icon: Film },
  { id: "captions", label: "Captions", icon: Subtitles },
  { id: "style", label: "Style", icon: Palette },
  { id: "audio", label: "Audio", icon: AudioLines },
  { id: "export", label: "Export", icon: Download },
];

export function RankingEditor() {
  const tab = useEditor((s) => s.tab);
  const setTab = useEditor((s) => s.setTab);
  const playerRef = useRef<PlayerRef>(null);
  const render = useRender();
  const [renderOpen, setRenderOpen] = useState(false);
  const [mobilePane, setMobilePane] = useState<"preview" | "clips" | "settings">("preview");
  const confirm = useConfirm();

  useAutosave();
  useProcessingPoll();

  // Keyboard shortcuts
  useEffect(() => {
    const onKey = async (e: KeyboardEvent) => {
      if (isTypingTarget(e.target)) return;
      const mod = e.metaKey || e.ctrlKey;
      if (e.code === "Space") {
        if (isInteractiveTarget(e.target)) return;
        e.preventDefault();
        const p = playerRef.current;
        if (p) {
          if (p.isPlaying()) p.pause();
          else p.play();
        }
      } else if (mod && e.key.toLowerCase() === "z") {
        e.preventDefault();
        if (e.shiftKey) useEditor.getState().redo();
        else useEditor.getState().undo();
      } else if (mod && e.key.toLowerCase() === "y") {
        e.preventDefault();
        useEditor.getState().redo();
      } else if ((e.key === "Delete" || e.key === "Backspace") && !mod && !isInteractiveTarget(e.target)) {
        const st = useEditor.getState();
        const clip = st.project?.clips.find((c) => c.id === st.selectedClipId);
        if (!clip || (st.tab !== "clip" && st.tab !== "captions" && st.tab !== "audio")) return;
        e.preventDefault();
        if (!isEmptySlot(clip) && !(await confirm({ title: "Delete this clip?", description: "You can undo this with Ctrl/Cmd+Z.", confirmLabel: "Delete", danger: true }))) return;
        st.update((d) => {
          d.clips = d.clips.filter((c) => c.id !== clip.id);
        });
        st.selectClip(useEditor.getState().project!.clips[0]?.id ?? null);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [confirm]);

  const openRender = () => setRenderOpen(true);

  return (
    <div className="fixed inset-0 flex flex-col overflow-hidden">
      <Header onGenerate={openRender} rendering={render.job?.status === "queued" || render.job?.status === "processing"} />
      <div className="flex min-h-0 flex-1">
        {/* LEFT: clips */}
        <aside className={cn("w-full shrink-0 border-r border-line bg-panel lg:flex lg:w-[300px] lg:flex-col", mobilePane === "clips" ? "flex flex-col" : "hidden")}>
          <FirstRunChecklist />
          <div className="min-h-0 flex-1">
            <ClipList />
          </div>
        </aside>

        {/* CENTER: preview */}
        <main className={cn("min-w-0 flex-1 flex-col items-center bg-bg px-4 py-4 lg:flex", mobilePane === "preview" ? "flex" : "hidden")}>
          <div className="flex min-h-0 w-full flex-1 items-center justify-center">
            <VideoCanvas ref={playerRef} />
          </div>
          <div className="mt-3 w-full max-w-[460px]">
            <PlaybackControls playerRef={playerRef} />
          </div>
        </main>

        {/* RIGHT: inspector */}
        <aside className={cn("w-full shrink-0 flex-col border-l border-line bg-panel lg:flex lg:w-[360px]", mobilePane === "settings" ? "flex" : "hidden")}>
          <nav className="grid grid-cols-6 border-b border-line" role="tablist">
            {TABS.map((t) => (
              <button
                key={t.id}
                role="tab"
                aria-selected={tab === t.id}
                onClick={() => setTab(t.id)}
                className={cn(
                  "flex flex-col items-center gap-1 border-b-2 py-2.5 text-[10px] font-medium transition-colors",
                  tab === t.id ? "border-accent text-fg" : "border-transparent text-muted hover:text-fg",
                )}
              >
                <t.icon size={16} />
                {t.label}
              </button>
            ))}
          </nav>
          <div className="min-h-0 flex-1 overflow-y-auto" key={tab}>
            {tab === "title" && <TitleInspector />}
            {tab === "clip" && <ClipInspector />}
            {tab === "captions" && <CaptionsInspector />}
            {tab === "style" && <StyleInspector />}
            {tab === "audio" && <AudioInspector />}
            {tab === "export" && <ExportInspector render={render} onOpenDialog={openRender} />}
          </div>
        </aside>
      </div>

      {/* Mobile pane switcher */}
      <nav className="grid grid-cols-3 border-t border-line bg-panel lg:hidden">
        {(
          [
            ["clips", "Clips", Clapperboard],
            ["preview", "Preview", Film],
            ["settings", "Settings", Settings2],
          ] as const
        ).map(([id, label, Icon]) => (
          <button key={id} onClick={() => setMobilePane(id)} className={cn("flex flex-col items-center gap-0.5 py-2 text-[11px]", mobilePane === id ? "text-accent" : "text-muted")}>
            <Icon size={18} />
            {label}
          </button>
        ))}
      </nav>
      <RenderDialog open={renderOpen} onOpenChange={setRenderOpen} render={render} />
    </div>
  );
}

function Header({ onGenerate, rendering }: { onGenerate: () => void; rendering: boolean }) {
  const project = useEditor((s) => s.project)!;
  const update = useEditor((s) => s.update);
  const saveState = useEditor((s) => s.saveState);
  const saveError = useEditor((s) => s.saveError);
  const canUndo = useEditor((s) => s.past.length > 0);
  const canRedo = useEditor((s) => s.future.length > 0);
  const total = totalSeconds(project.clips.filter((c) => c.mediaKey));
  return (
    <header className="flex h-14 shrink-0 items-center gap-2 border-b border-line bg-panel px-3">
      <Tip content="All projects">
        <Link href="/" className="rounded-lg p-1.5 text-muted hover:bg-panel-3 hover:text-fg" aria-label="Back to dashboard">
          <ChevronLeft size={18} />
        </Link>
      </Tip>
      <div className="mr-1 hidden h-6 w-6 items-center justify-center rounded-md bg-accent text-[11px] font-black text-white sm:flex">#1</div>
      <input
        value={project.name}
        onChange={(e) => update((d) => void (d.name = e.target.value), { coalesce: "name" })}
        className="min-w-0 max-w-[280px] flex-1 truncate rounded-md bg-transparent px-1.5 py-1 text-sm font-semibold hover:bg-panel-3 focus:bg-panel-3 focus:outline-none"
        aria-label="Project name"
      />
      <SaveIndicator state={saveState} error={saveError} />
      <div className="ml-auto flex items-center gap-1">
        <div className="mr-2 hidden items-center gap-1.5 rounded-lg bg-panel-2 px-2.5 py-1 text-xs md:flex">
          <span className="text-muted">Length</span>
          <span className={cn("font-mono font-semibold tabular-nums", total > 180 && "text-warn")} data-testid="total-duration">
            {total.toFixed(1)}s
          </span>
        </div>
        <Tip content="Undo (Ctrl/Cmd+Z)">
          <Button size="icon-sm" variant="ghost" onClick={() => useEditor.getState().undo()} disabled={!canUndo} aria-label="Undo">
            <Undo2 size={15} />
          </Button>
        </Tip>
        <Tip content="Redo (Ctrl/Cmd+Shift+Z)">
          <Button size="icon-sm" variant="ghost" onClick={() => useEditor.getState().redo()} disabled={!canRedo} aria-label="Redo">
            <Redo2 size={15} />
          </Button>
        </Tip>
        <SaveDraftButton />
        <Button variant="primary" className="ml-1" onClick={onGenerate} data-testid="generate">
          {rendering ? <Loader2 size={15} className="animate-spin" /> : <Sparkles size={15} />}
          <span className="hidden sm:inline">{rendering ? "Rendering…" : "Generate"}</span>
        </Button>
      </div>
    </header>
  );
}

function SaveDraftButton() {
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    const ok = await saveNow();
    setBusy(false);
    if (ok) toast.success("Draft saved", { description: "Find it any time under Your projects." });
  };
  return (
    <Tip content="Save your progress now (also saves automatically)">
      <Button variant="secondary" className="ml-2" onClick={save} disabled={busy} data-testid="save-draft">
        {busy ? <Loader2 size={15} className="animate-spin" /> : <Save size={15} />}
        <span className="hidden sm:inline">Save draft</span>
      </Button>
    </Tip>
  );
}

function SaveIndicator({ state, error }: { state: string; error: string | null }) {
  return (
    <div className="flex items-center gap-1 text-[11px] text-subtle" data-testid="save-state" aria-live="polite">
      {state === "saving" || state === "dirty" ? (
        <>
          <Loader2 size={11} className="animate-spin" /> Saving…
        </>
      ) : state === "error" ? (
        <span className="flex items-center gap-1 text-warn" title={error ?? undefined}>
          <CloudOff size={11} /> Not saved, retrying
        </span>
      ) : (
        <>
          <Check size={11} /> Saved
        </>
      )}
    </div>
  );
}

/** Short, dismissible first-run guide that ticks itself off as you work. */
function FirstRunChecklist() {
  const project = useEditor((s) => s.project)!;
  const [hidden, setHidden] = useState(true);
  useEffect(() => {
    try {
      setHidden(localStorage.getItem("rs.checklist.dismissed") === "1");
    } catch {
      setHidden(false);
    }
  }, []);
  if (hidden) return null;
  const media = project.clips.filter((c) => c.mediaKey);
  const steps = [
    { label: "Add your title", done: project.title.text.trim().length > 0 && !/^Ranking the Most\nINSANE Moments$/.test(project.title.text) },
    { label: "Add 4–7 clips", done: media.length >= 4 },
    { label: "Trim clips", done: media.length > 0 && media.some((c) => c.trimStart > 0 || c.trimEnd < c.sourceDuration) },
    { label: "Add titles / captions", done: media.length > 0 && media.every((c) => c.title.trim()) },
    { label: "Preview", done: false },
    { label: "Generate", done: false },
  ];
  const dismiss = () => {
    try {
      localStorage.setItem("rs.checklist.dismissed", "1");
    } catch {}
    setHidden(true);
  };
  return (
    <div className="m-3 mb-0 rounded-xl border border-line bg-panel-2 p-3">
      <div className="mb-2 flex items-center justify-between">
        <span className="text-xs font-semibold">Getting started</span>
        <button onClick={dismiss} className="rounded p-0.5 text-subtle hover:text-fg" aria-label="Dismiss checklist">
          <X size={13} />
        </button>
      </div>
      <ol className="space-y-1">
        {steps.map((s, i) => (
          <li key={s.label} className={cn("flex items-center gap-2 text-xs", s.done ? "text-subtle line-through" : "text-muted")}>
            <span className={cn("flex h-4 w-4 items-center justify-center rounded-full text-[9px] font-bold", s.done ? "bg-ok/20 text-ok" : "bg-panel-3 text-muted")}>{s.done ? "✓" : i + 1}</span>
            {s.label}
          </li>
        ))}
      </ol>
    </div>
  );
}
