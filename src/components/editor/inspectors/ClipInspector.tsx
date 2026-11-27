"use client";

import { Loader2, RotateCcw, Upload } from "lucide-react";
import React, { useRef } from "react";
import { toast } from "sonner";
import { FONT_FAMILIES, isEmptySlot } from "@/lib/composition/templates";
import { rankFor } from "@/lib/composition/timeline";
import type { ClipDoc, ClipTitleStyle, FontFamilyId, RankLayout, TextAnimation } from "@/lib/composition/types";
import { uploadIntoClip } from "@/lib/editor/api";
import { selectedClip, useEditor } from "@/lib/editor/store";
import { TrimEditor } from "../TrimEditor";
import { Button, ColorInput, Field, Input, Section, Segmented, Select, SliderField, Toggle } from "@/components/ui";

export const ANIMATIONS: { value: TextAnimation; label: string }[] = [
  { value: "none", label: "None" },
  { value: "pop", label: "Pop" },
  { value: "bounce", label: "Bounce" },
  { value: "fade", label: "Fade" },
  { value: "slideUp", label: "Slide Up" },
  { value: "scaleIn", label: "Scale In" },
];

export function ClipInspector() {
  const clip = useEditor(selectedClip);
  const project = useEditor((s) => s.project!);
  const update = useEditor((s) => s.update);
  const fileRef = useRef<HTMLInputElement>(null);

  if (!clip) {
    return (
      <>
        <div className="px-4 py-6 text-center text-sm text-muted">Select a clip on the left to edit it.</div>
        <RankStyleSection />
      </>
    );
  }
  const index = project.clips.findIndex((c) => c.id === clip.id);
  const rank = rankFor(index, project.clips.length, project.ordering);
  const setClip = (patch: Partial<ClipDoc>, coalesce?: string) =>
    update((d) => {
      const c = d.clips.find((x) => x.id === clip.id);
      if (c) Object.assign(c, patch);
    }, { coalesce });
  const empty = isEmptySlot(clip);

  return (
    <>
      <Section title={`Clip #${rank}`}>
        <Field label="Clip title" hint="Short and punchy works best, e.g. “Bro forgot how to walk”.">
          <Input value={clip.title} maxLength={80} placeholder="Name this moment…" onChange={(e) => setClip({ title: e.target.value }, "clip-title-" + clip.id)} data-testid="clip-title-input" />
        </Field>
        <Field label="Title color" right={clip.titleColor ? <button className="text-[11px] text-muted hover:text-fg" onClick={() => setClip({ titleColor: null })}>Use default</button> : null}>
          <ColorInput value={clip.titleColor ?? project.style.clipTitle.color} onChange={(v) => setClip({ titleColor: v }, "clip-color-" + clip.id)} />
        </Field>
      </Section>

      {empty || clip.status === "failed" ? (
        <Section title="Video">
          {clip.status === "failed" ? <p className="rounded-lg bg-danger/10 p-2.5 text-xs text-danger">{clip.error}</p> : null}
          <Button variant="primary" className="w-full" onClick={() => fileRef.current?.click()}>
            <Upload size={15} /> {clip.status === "failed" ? "Upload a different file" : "Upload a video for this slot"}
          </Button>
          <input
            ref={fileRef}
            type="file"
            hidden
            accept="video/mp4,video/quicktime,video/webm,.mp4,.mov,.webm,.m4v"
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              if (f) uploadIntoClip(f, clip.id).catch((err) => toast.error("Upload failed", { description: err.message }));
            }}
          />
        </Section>
      ) : clip.status !== "ready" ? (
        <Section title="Video">
          <div className="flex items-center gap-2 text-sm text-muted">
            <Loader2 size={15} className="animate-spin" /> {clip.status === "uploading" ? "Uploading…" : "Processing video…"} You can keep editing.
          </div>
        </Section>
      ) : (
        <>
          <Section title="Trim">
            <TrimEditor clip={clip} />
          </Section>
          <Section
            title="Framing"
            action={
              <button className="flex items-center gap-1 text-[11px] text-muted hover:text-fg" onClick={() => setClip({ crop: { mode: clip.crop.mode, scale: 1, x: 0, y: 0 } })}>
                <RotateCcw size={11} /> Reset
              </button>
            }
          >
            <Segmented
              value={clip.crop.mode}
              onChange={(v) => setClip({ crop: { ...clip.crop, mode: v } })}
              options={[
                { value: "fill", label: "Fill", title: "Fill the frame (crops edges)" },
                { value: "fit", label: "Fit", title: "Show the whole video with a blurred background" },
                { value: "crop", label: "Crop", title: "Zoom in and reposition" },
              ]}
            />
            {clip.crop.mode !== "fit" ? (
              <SliderField label="Zoom" value={clip.crop.scale} min={1} max={3} step={0.05} onChange={(v) => setClip({ crop: { ...clip.crop, scale: v, mode: v > 1 ? "crop" : clip.crop.mode } }, "crop-s-" + clip.id)} format={(v) => `${v.toFixed(2)}×`} />
            ) : null}
            <div className="grid grid-cols-2 gap-3">
              <SliderField label="Horizontal" value={clip.crop.x} min={-1} max={1} step={0.02} onChange={(v) => setClip({ crop: { ...clip.crop, x: v } }, "crop-x-" + clip.id)} format={(v) => v.toFixed(2)} />
              <SliderField label="Vertical" value={clip.crop.y} min={-1} max={1} step={0.02} onChange={(v) => setClip({ crop: { ...clip.crop, y: v } }, "crop-y-" + clip.id)} format={(v) => v.toFixed(2)} />
            </div>
            <p className="text-[11px] text-subtle">
              Source: {clip.width}×{clip.height}
              {clip.hasAudio ? "" : " · no audio"}
            </p>
          </Section>
          <Section title="Clip audio">
            {clip.hasAudio ? (
              <SliderField label="Original volume" value={Math.round(clip.volume * 100)} min={0} max={100} onChange={(v) => setClip({ volume: v / 100 }, "vol-" + clip.id)} format={(v) => `${v}%`} />
            ) : (
              <p className="text-xs text-subtle">This clip has no audio track.</p>
            )}
          </Section>
        </>
      )}
      <RankStyleSection />
    </>
  );
}

/** Rank + clip-title style shared by all clips (keeps the countdown consistent). */
export function RankStyleSection() {
  const style = useEditor((s) => s.project!.style);
  const update = useEditor((s) => s.update);
  const ct = style.clipTitle;
  const set = (patch: Partial<ClipTitleStyle>, coalesce?: string) =>
    update((d) => {
      Object.assign(d.style.clipTitle, patch);
      d.style.templateId = "custom";
    }, { coalesce });
  const setLayout = (layout: RankLayout) =>
    update((d) => {
      d.style.rankLayout = layout;
      // Sensible anchors per layout.
      if (layout === "list") Object.assign(d.style.clipTitle, { x: 0.06, y: 0.17 });
      else Object.assign(d.style.clipTitle, { x: 0.5, y: layout === "badge" ? 0.3 : 0.2 });
    });
  const rc = ct.rankColors;
  return (
    <Section title="Rank & title style · all clips">
      <Field label="Layout">
        <Segmented
          value={style.rankLayout}
          onChange={setLayout}
          options={[
            { value: "list", label: "Ranking list", title: "All ranks listed; titles appear as each clip plays" },
            { value: "badge", label: "Big #", title: "One big rank number with the title below" },
            { value: "inline", label: "#N Title", title: "Rank and title on one line" },
          ]}
        />
      </Field>
      <div className="grid grid-cols-2 gap-2">
        <Field label="Font">
          <Select value={ct.fontFamily} onChange={(v) => set({ fontFamily: v as FontFamilyId })} options={FONT_FAMILIES} />
        </Field>
        <Field label="Animation">
          <Select value={ct.animation} onChange={(v) => set({ animation: v })} options={ANIMATIONS} />
        </Field>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <SliderField label="Title size" value={ct.fontSize} min={28} max={120} onChange={(v) => set({ fontSize: v }, "ct-size")} />
        <SliderField label="Rank size" value={ct.rankFontSize} min={40} max={220} onChange={(v) => set({ rankFontSize: v }, "ct-rsize")} />
      </div>
      {style.rankLayout === "list" ? (
        <SliderField label="Row spacing" value={Math.round(ct.listSpacing * 1000)} min={40} max={140} onChange={(v) => set({ listSpacing: v / 1000 }, "ct-sp")} />
      ) : null}
      <Field label="Title color">
        <ColorInput value={ct.color} onChange={(v) => set({ color: v }, "ct-color")} />
      </Field>
      <Field label="Rank colors (#1, #2, #3, others)">
        <div className="grid grid-cols-4 gap-1.5">
          {rc.map((c, i) => (
            <label key={i} className="flex h-9 cursor-pointer items-center justify-center rounded-lg border border-line bg-panel-2 text-sm font-black" style={{ color: c }}>
              {i < 3 ? `#${i + 1}` : "#4+"}
              <input
                type="color"
                className="sr-only"
                value={c}
                onChange={(e) => {
                  const next = [...rc] as typeof rc;
                  next[i] = e.target.value.toUpperCase();
                  set({ rankColors: next }, "ct-rc" + i);
                }}
              />
            </label>
          ))}
        </div>
      </Field>
      <Toggle label="UPPERCASE titles" checked={ct.uppercase} onChange={(v) => set({ uppercase: v })} />
      <Toggle label="Shadow" checked={ct.shadow} onChange={(v) => set({ shadow: v })} />
      <SliderField label="Outline" value={ct.strokeWidth} min={0} max={16} onChange={(v) => set({ strokeWidth: v }, "ct-stroke")} format={(v) => (v ? `${v}px` : "Off")} />
      {ct.strokeWidth > 0 ? (
        <Field label="Outline color">
          <ColorInput value={ct.strokeColor} onChange={(v) => set({ strokeColor: v }, "ct-sc")} />
        </Field>
      ) : null}
      <p className="text-[11px] text-subtle">Tip: drag the ranks directly in the preview to reposition them.</p>
    </Section>
  );
}
