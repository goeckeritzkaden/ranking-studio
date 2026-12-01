"use client";

import { Check, Smartphone } from "lucide-react";
import { toast } from "sonner";
import React from "react";
import { FONT_FAMILIES, SAFE_LAYOUT, TEMPLATES } from "@/lib/composition/templates";
import type { FontFamilyId, GlobalStyle, TransitionType } from "@/lib/composition/types";
import { useEditor } from "@/lib/editor/store";
import { Button, cn, ColorInput, Field, Input, Section, Segmented, Select, SliderField, Toggle } from "@/components/ui";

export function StyleInspector() {
  const style = useEditor((s) => s.project!.style);
  const update = useEditor((s) => s.update);
  const set = (fn: (s: GlobalStyle) => void, coalesce?: string) =>
    update((d) => {
      fn(d.style);
    }, { coalesce });

  return (
    <>
      <Section title="Phone posting">
        <p className="-mt-1 text-[11px] leading-snug text-subtle">
          Exports are 1080×1920 (9:16) MP4, ready for TikTok, YouTube Shorts and Instagram Reels. This button moves the title, ranks and captions out
          of the areas those apps cover with their own buttons and text.
        </p>
        <Button
          variant="outline"
          className="w-full"
          data-testid="safe-layout"
          onClick={() => {
            update((d) => {
              d.title.y = SAFE_LAYOUT.titleY;
              d.style.frame.topBarHeight = SAFE_LAYOUT.topBarHeight;
              Object.assign(d.style.clipTitle, SAFE_LAYOUT.ranks[d.style.rankLayout]);
              d.style.captions.y = SAFE_LAYOUT.captionsY;
              d.style.captions.x = 0.5;
            });
            useEditor.getState().setShowSafeZone(true);
            toast.success("Layout fits TikTok, Shorts and Reels", { description: "Shaded areas in the preview show where those apps draw their buttons." });
          }}
        >
          <Smartphone size={15} /> Fit TikTok / Shorts / Reels
        </Button>
      </Section>

      <Section title="Templates">
        <p className="-mt-1 text-[11px] text-subtle">Changes the look only. Your clips, titles and text stay the same.</p>
        <div className="grid grid-cols-1 gap-1.5">
          {TEMPLATES.map((t) => (
            <button
              key={t.id}
              onClick={() =>
                update((d) => {
                  const r = t.apply(d.style, d.title);
                  d.style = r.style;
                  d.title = { ...r.title, x: d.title.x, y: d.title.y, text: d.title.text };
                })
              }
              className={cn("flex items-center gap-3 rounded-xl border bg-panel-2 p-2.5 text-left transition-colors", style.templateId === t.id ? "border-accent/70" : "border-line hover:border-line-2")}
            >
              <div className="flex h-9 w-9 shrink-0 overflow-hidden rounded-lg ring-1 ring-white/10">
                {t.swatch.map((c) => (
                  <div key={c} className="flex-1" style={{ background: c }} />
                ))}
              </div>
              <div className="min-w-0 flex-1">
                <div className="text-sm font-semibold">{t.label}</div>
                <div className="truncate text-[11px] text-muted">{t.description}</div>
              </div>
              {style.templateId === t.id ? <Check size={15} className="text-accent" /> : null}
            </button>
          ))}
        </div>
      </Section>

      <Section title="Frame">
        <Segmented
          value={style.frame.mode}
          onChange={(v) => set((s) => void (s.frame.mode = v))}
          options={[
            { value: "bars", label: "Title bars", title: "Solid bars at the top and bottom" },
            { value: "fullbleed", label: "Full screen video" },
          ]}
        />
        {style.frame.mode === "bars" ? (
          <>
            <div className="grid grid-cols-2 gap-3">
              <SliderField label="Top bar" value={Math.round(style.frame.topBarHeight * 100)} min={0} max={30} onChange={(v) => set((s) => void (s.frame.topBarHeight = v / 100), "fr-top")} format={(v) => `${v}%`} />
              <SliderField label="Bottom bar" value={Math.round(style.frame.bottomBarHeight * 100)} min={0} max={30} onChange={(v) => set((s) => void (s.frame.bottomBarHeight = v / 100), "fr-bot")} format={(v) => `${v}%`} />
            </div>
            <Field label="Bar color">
              <ColorInput value={style.frame.barColor} onChange={(v) => set((s) => void (s.frame.barColor = v), "fr-c")} />
            </Field>
          </>
        ) : null}
        <SliderField label="Darken video" value={Math.round(style.frame.videoDim * 100)} min={0} max={60} onChange={(v) => set((s) => void (s.frame.videoDim = v / 100), "fr-dim")} format={(v) => `${v}%`} />
      </Section>

      <Section title="Watermark / handle">
        <Toggle label="Show handle" checked={style.watermark.enabled} onChange={(v) => set((s) => void (s.watermark.enabled = v))} />
        {style.watermark.enabled ? (
          <>
            <Input value={style.watermark.text} maxLength={40} onChange={(e) => set((s) => void (s.watermark.text = e.target.value), "wm-text")} placeholder="@yourhandle" />
            <div className="grid grid-cols-2 gap-2">
              <Field label="Font">
                <Select value={style.watermark.fontFamily} onChange={(v) => set((s) => void (s.watermark.fontFamily = v as FontFamilyId))} options={FONT_FAMILIES} />
              </Field>
              <Field label="Color">
                <ColorInput value={style.watermark.color} onChange={(v) => set((s) => void (s.watermark.color = v), "wm-c")} />
              </Field>
            </div>
            <SliderField label="Size" value={style.watermark.fontSize} min={24} max={120} onChange={(v) => set((s) => void (s.watermark.fontSize = v), "wm-size")} />
            <SliderField label="Outline" value={style.watermark.strokeWidth} min={0} max={12} onChange={(v) => set((s) => void (s.watermark.strokeWidth = v), "wm-st")} format={(v) => (v ? `${v}px` : "Off")} />
            <SliderField label="Vertical position" value={Math.round(style.watermark.y * 100)} min={0} max={100} onChange={(v) => set((s) => void (s.watermark.y = v / 100), "wm-y")} format={(v) => `${v}%`} />
          </>
        ) : null}
      </Section>

      <Section title="Transitions">
        <Select
          value={style.transition.type}
          onChange={(v) => set((s) => void (s.transition.type = v as TransitionType))}
          options={[
            { value: "cut", label: "Quick cut" },
            { value: "flash", label: "Flash" },
            { value: "zoom", label: "Zoom" },
            { value: "swipe", label: "Swipe" },
            { value: "fade", label: "Fade" },
          ]}
        />
        {style.transition.type !== "cut" ? (
          <SliderField label="Duration" value={style.transition.durationMs} min={100} max={400} step={10} onChange={(v) => set((s) => void (s.transition.durationMs = v), "tr-d")} format={(v) => `${v}ms`} />
        ) : null}
      </Section>
    </>
  );
}
