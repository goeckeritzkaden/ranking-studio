"use client";

import { Loader2, RefreshCw } from "lucide-react";
import React, { useState } from "react";
import { toast } from "sonner";
import { CAPTION_PRESETS, FONT_FAMILIES } from "@/lib/composition/templates";
import { rankFor, wordsFromText, wordsInRange } from "@/lib/composition/timeline";
import type { CaptionStyle, ClipDoc, FontFamilyId } from "@/lib/composition/types";
import { api } from "@/lib/editor/api";
import { selectedClip, useEditor } from "@/lib/editor/store";
import { outlineShadows } from "@/remotion/text";
import { ANIMATIONS } from "./ClipInspector";
import { Badge, Button, cn, ColorInput, Field, Section, Segmented, Select, SliderField, Textarea, Toggle } from "@/components/ui";

export function CaptionsInspector() {
  const cs = useEditor((s) => s.project!.style.captions);
  const update = useEditor((s) => s.update);
  const clip = useEditor(selectedClip);
  const set = (patch: Partial<CaptionStyle>, coalesce?: string) =>
    update((d) => {
      Object.assign(d.style.captions, patch);
    }, { coalesce });

  return (
    <>
      <Section title="Captions">
        <Toggle label="Show captions" hint="Automatic word-by-word captions from each clip's audio." checked={cs.enabled} onChange={(v) => set({ enabled: v })} />
        <Field label="Style">
          <Segmented
            value={cs.mode}
            onChange={(v) => set({ mode: v })}
            options={[
              { value: "word", label: "Word at a time" },
              { value: "phrase", label: "Phrases" },
              { value: "subtitle", label: "Subtitles" },
            ]}
          />
        </Field>
        <Field label="Presets">
          <div className="grid grid-cols-2 gap-1.5">
            {CAPTION_PRESETS.map((p) => (
              <button
                key={p.id}
                onClick={() => set(p.patch)}
                className="rounded-lg border border-line bg-black/70 px-2 py-2 text-center text-[13px] font-black uppercase leading-none hover:border-line-2"
                style={{
                  fontFamily: p.patch.fontFamily,
                  color: p.patch.color,
                  textShadow: outlineShadows(Math.min(2.5, (p.patch.strokeWidth ?? 0) / 4), p.patch.strokeColor ?? "#000").join(", ") || undefined,
                }}
              >
                Wow <span style={{ color: p.patch.activeColor }}>this</span>
                <div className="mt-1 text-[10px] font-medium normal-case tracking-normal text-muted" style={{ textShadow: "none", fontFamily: "Inter" }}>
                  {p.label}
                </div>
              </button>
            ))}
          </div>
        </Field>
      </Section>

      {clip ? <CaptionEditor clip={clip} /> : null}

      <Section title="Caption look">
        <div className="grid grid-cols-2 gap-2">
          <Field label="Font">
            <Select value={cs.fontFamily} onChange={(v) => set({ fontFamily: v as FontFamilyId })} options={FONT_FAMILIES} />
          </Field>
          <Field label="Animation">
            <Select value={cs.animation} onChange={(v) => set({ animation: v })} options={ANIMATIONS} />
          </Field>
        </div>
        <SliderField label="Size" value={cs.fontSize} min={36} max={160} onChange={(v) => set({ fontSize: v }, "cs-size")} />
        <div className="flex gap-4">
          <Toggle label="Bold" checked={cs.fontWeight >= 700} onChange={(v) => set({ fontWeight: v ? 900 : 500 })} />
          <Toggle label="UPPERCASE" checked={cs.uppercase} onChange={(v) => set({ uppercase: v })} />
        </div>
        <div className="grid grid-cols-2 gap-2">
          <Field label="Text color">
            <ColorInput value={cs.color} onChange={(v) => set({ color: v }, "cs-c")} />
          </Field>
          <Field label="Active word">
            <ColorInput value={cs.activeColor} onChange={(v) => set({ activeColor: v }, "cs-a")} />
          </Field>
        </div>
        <SliderField label="Outline" value={cs.strokeWidth} min={0} max={18} onChange={(v) => set({ strokeWidth: v }, "cs-stroke")} format={(v) => (v ? `${v}px` : "Off")} />
        {cs.strokeWidth > 0 ? (
          <Field label="Outline color">
            <ColorInput value={cs.strokeColor} onChange={(v) => set({ strokeColor: v }, "cs-sc")} />
          </Field>
        ) : null}
        <Toggle label="Shadow" checked={cs.shadow} onChange={(v) => set({ shadow: v })} />
        <div className="grid grid-cols-2 gap-3">
          <SliderField label="X" value={Math.round(cs.x * 100)} min={0} max={100} onChange={(v) => set({ x: v / 100 }, "cs-x")} format={(v) => `${v}%`} />
          <SliderField label="Y" value={Math.round(cs.y * 100)} min={0} max={100} onChange={(v) => set({ y: v / 100 }, "cs-y")} format={(v) => `${v}%`} />
        </div>
        <p className="text-[11px] text-subtle">Tip: drag captions directly in the preview.</p>
      </Section>
    </>
  );
}

/** Per-clip transcript: click a word to fix it (timing is preserved). */
function CaptionEditor({ clip }: { clip: ClipDoc }) {
  const project = useEditor((s) => s.project!);
  const update = useEditor((s) => s.update);
  const [editing, setEditing] = useState<number | null>(null);
  const [draft, setDraft] = useState("");
  const [manual, setManual] = useState("");
  const [busy, setBusy] = useState(false);
  const index = project.clips.findIndex((c) => c.id === clip.id);
  const rank = rankFor(index, project.clips.length, project.ordering);
  const cap = clip.captions;
  const visible = new Set(wordsInRange(cap.words, clip.trimStart, clip.trimEnd));

  const setCaptions = (patch: Partial<ClipDoc["captions"]>) =>
    update((d) => {
      const c = d.clips.find((x) => x.id === clip.id);
      if (c) c.captions = { ...c.captions, ...patch };
    });

  const commitWord = (i: number) => {
    const text = draft.trim();
    const words = [...cap.words];
    if (!text) words.splice(i, 1);
    else {
      // Typing several words splits the original timing evenly.
      const parts = text.split(/\s+/);
      const w = words[i];
      const step = (w.end - w.start) / parts.length;
      words.splice(i, 1, ...parts.map((p, k) => ({ word: p, start: +(w.start + k * step).toFixed(3), end: +(w.start + (k + 1) * step).toFixed(3) })));
    }
    setCaptions({ words, status: "ready" });
    setEditing(null);
  };

  const retry = async () => {
    setBusy(true);
    try {
      await api(`/api/projects/${project.id}/clips/${clip.id}/transcribe`, { method: "POST" });
      useEditor.getState().patchClipLocal(clip.id, { captions: { ...cap, status: "pending", error: null } });
      toast.success("Transcription started");
    } catch (e) {
      toast.error("Couldn't start transcription", { description: e instanceof Error ? e.message : undefined });
    } finally {
      setBusy(false);
    }
  };

  const status =
    cap.status === "pending" ? <Badge tone="warn">Transcribing…</Badge> : cap.status === "ready" ? <Badge tone="ok">Ready</Badge> : cap.status === "failed" ? <Badge tone="danger">Failed</Badge> : cap.status === "unavailable" ? <Badge>Manual</Badge> : <Badge>None</Badge>;

  return (
    <Section title={`Transcript · clip #${rank}`} action={status}>
      {!clip.mediaKey ? (
        <p className="text-xs text-subtle">Upload a video to this clip to get captions.</p>
      ) : (
        <>
          <Toggle label="Captions on this clip" checked={cap.enabled} onChange={(v) => setCaptions({ enabled: v })} />
          {cap.status === "pending" ? (
            <div className="flex items-center gap-2 text-xs text-muted">
              <Loader2 size={13} className="animate-spin" /> Generating captions from the clip&apos;s audio…
            </div>
          ) : null}
          {cap.error && cap.status !== "ready" ? <p className="text-xs leading-snug text-muted">{cap.error}</p> : null}
          {cap.words.length ? (
            <div className="flex max-h-52 flex-wrap gap-1 overflow-y-auto rounded-lg border border-line bg-panel-2 p-2" data-testid="transcript">
              {cap.words.map((w, i) =>
                editing === i ? (
                  <input
                    key={i}
                    autoFocus
                    value={draft}
                    onChange={(e) => setDraft(e.target.value)}
                    onBlur={() => commitWord(i)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") commitWord(i);
                      if (e.key === "Escape") setEditing(null);
                    }}
                    className="w-24 rounded bg-black px-1 text-xs text-fg outline-none ring-1 ring-accent"
                    aria-label="Edit word"
                  />
                ) : (
                  <button
                    key={i}
                    onClick={() => {
                      setEditing(i);
                      setDraft(w.word);
                    }}
                    title={`${w.start.toFixed(2)}s – ${w.end.toFixed(2)}s`}
                    className={cn("rounded px-1 py-0.5 text-xs hover:bg-panel-3", visible.has(w) ? "text-fg" : "text-subtle line-through decoration-subtle/40")}
                  >
                    {w.word}
                  </button>
                ),
              )}
            </div>
          ) : null}
          {cap.words.length ? <p className="text-[11px] text-subtle">Click a word to correct it. Struck-through words are outside the trimmed range.</p> : null}
          {(cap.status === "failed" || cap.status === "ready") && clip.hasAudio ? (
            <Button size="sm" variant="outline" onClick={retry} disabled={busy}>
              <RefreshCw size={13} /> {cap.status === "ready" ? "Re-transcribe" : "Retry transcription"}
            </Button>
          ) : null}
          {!cap.words.length && cap.status !== "pending" ? (
            <Field label="Type captions manually" hint="Words are spread evenly across the trimmed clip.">
              <Textarea rows={2} value={manual} onChange={(e) => setManual(e.target.value)} placeholder="He just hit the craziest shot" />
              <Button
                size="sm"
                variant="secondary"
                disabled={!manual.trim()}
                onClick={() => {
                  setCaptions({ words: wordsFromText(manual, clip.trimStart, clip.trimEnd), status: "ready", error: null, enabled: true });
                  setManual("");
                }}
              >
                Add captions
              </Button>
            </Field>
          ) : null}
          {cap.words.length ? (
            <button className="text-[11px] text-muted hover:text-danger" onClick={() => setCaptions({ words: [], status: "ready" })}>
              Clear transcript
            </button>
          ) : null}
        </>
      )}
    </Section>
  );
}
