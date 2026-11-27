"use client";

import { AlignCenter, AlignLeft, AlignRight, Crosshair, RotateCcw, Sparkles } from "lucide-react";
import React, { useState } from "react";
import { COLOR_SWATCHES, defaultTitle, FONT_FAMILIES, TITLE_PRESETS } from "@/lib/composition/templates";
import { colorTokens, retokenize, suggestHighlights, tokensToLines } from "@/lib/composition/title";
import type { FontFamilyId, TitleConfig } from "@/lib/composition/types";
import { useEditor } from "@/lib/editor/store";
import { Button, cn, ColorInput, Field, Section, Segmented, Select, SliderField, Textarea, Toggle } from "@/components/ui";

export function TitleInspector() {
  const title = useEditor((s) => s.project!.title);
  const update = useEditor((s) => s.update);
  const [selected, setSelected] = useState<number[]>([]);
  const [anchor, setAnchor] = useState<number | null>(null);

  const set = (patch: Partial<TitleConfig>, coalesce?: string) =>
    update((d) => {
      Object.assign(d.title, patch);
    }, { coalesce });

  const onText = (text: string) => {
    update((d) => {
      d.title.text = text;
      d.title.tokens = retokenize(text, d.title.tokens);
    }, { coalesce: "title-text" });
    setSelected([]);
  };

  const clickWord = (i: number, e: React.MouseEvent) => {
    if (e.shiftKey && anchor !== null) {
      const [a, b] = [Math.min(anchor, i), Math.max(anchor, i)];
      setSelected(title.tokens.map((_, k) => k).filter((k) => k >= a && k <= b && title.tokens[k].text !== "\n"));
    } else if (e.metaKey || e.ctrlKey) {
      setSelected((s) => (s.includes(i) ? s.filter((x) => x !== i) : [...s, i]));
      setAnchor(i);
    } else {
      setSelected((s) => (s.length === 1 && s[0] === i ? [] : [i]));
      setAnchor(i);
    }
  };

  const applyColor = (color: string | null) => {
    if (!selected.length) return;
    update((d) => {
      d.title.tokens = colorTokens(d.title.tokens, selected, color);
    });
  };

  const highlight = () => {
    const idx = suggestHighlights(title.tokens);
    update((d) => {
      d.title.tokens = colorTokens(d.title.tokens.map((t) => ({ ...t, color: null })), idx, d.title.accentColor);
    });
    setSelected(idx);
  };

  const applyPreset = (p: (typeof TITLE_PRESETS)[number]) =>
    update((d) => {
      d.title.baseColor = p.base;
      d.title.accentColor = p.accent;
      d.title.strokeColor = p.stroke;
      d.title.tokens = d.title.tokens.map((t) => (t.color ? { ...t, color: p.accent } : t));
    });

  // flat index → line layout
  let k = -1;
  const lines = tokensToLines(title.tokens).map((line) =>
    line.map((t) => {
      k = title.tokens.indexOf(t, k + 1);
      return { ...t, index: k };
    }),
  );

  return (
    <>
      <Section title="Ranking title">
        <Field label="Title text" hint="Press Enter for a new line.">
          <Textarea rows={3} value={title.text} onChange={(e) => onText(e.target.value)} placeholder={"RANKING\nLEGENDARY BASKETBALL\nMOMENTS"} data-testid="title-input" />
        </Field>

        <Field
          label="Word colors"
          hint="Click a word to select it (Shift-click for a range), then pick a color."
          right={
            <Button size="sm" variant="ghost" onClick={highlight} title="Automatically pick the important words">
              <Sparkles size={13} /> Highlight important words
            </Button>
          }
        >
          <div className="space-y-1 rounded-lg border border-line bg-black/60 p-2.5" data-testid="word-chips">
            {lines.map((line, li) => (
              <div key={li} className="flex min-h-7 flex-wrap justify-center gap-1">
                {line.map((t) => (
                  <button
                    key={t.index}
                    onClick={(e) => clickWord(t.index, e)}
                    className={cn(
                      "rounded-md px-1.5 py-0.5 text-sm font-extrabold transition-shadow",
                      selected.includes(t.index) ? "ring-2 ring-accent" : "hover:ring-1 hover:ring-white/40",
                    )}
                    style={{ color: t.color ?? title.baseColor, fontFamily: title.fontFamily, textTransform: title.uppercase ? "uppercase" : "none" }}
                  >
                    {t.text}
                  </button>
                ))}
              </div>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-1.5 pt-1">
            {COLOR_SWATCHES.map((c) => (
              <button
                key={c}
                disabled={!selected.length}
                onClick={() => applyColor(c)}
                className="h-6 w-6 rounded-md border border-white/20 transition-transform hover:scale-110 disabled:opacity-30 disabled:hover:scale-100"
                style={{ background: c }}
                aria-label={`Color selected words ${c}`}
              />
            ))}
            <label className={cn("relative h-6 w-6 cursor-pointer overflow-hidden rounded-md border border-white/20 bg-[conic-gradient(red,yellow,lime,cyan,blue,magenta,red)]", !selected.length && "pointer-events-none opacity-30")}>
              <input type="color" className="absolute inset-0 opacity-0" onChange={(e) => applyColor(e.target.value.toUpperCase())} aria-label="Custom color" />
            </label>
            <Button size="sm" variant="ghost" disabled={!selected.length} onClick={() => applyColor(null)}>
              Reset
            </Button>
          </div>
        </Field>

        <Field label="Quick color presets">
          <div className="grid grid-cols-2 gap-1.5">
            {TITLE_PRESETS.map((p) => (
              <button key={p.id} onClick={() => applyPreset(p)} className="flex items-center gap-2 rounded-lg border border-line bg-panel-2 px-2 py-1.5 text-xs hover:border-line-2">
                <span className="flex">
                  <span className="h-4 w-4 rounded-l border border-white/20" style={{ background: p.base }} />
                  <span className="h-4 w-4 rounded-r border border-white/20" style={{ background: p.accent }} />
                </span>
                {p.label}
              </button>
            ))}
          </div>
        </Field>
      </Section>

      <Section title="Typography">
        <div className="grid grid-cols-2 gap-2">
          <Field label="Font">
            <Select value={title.fontFamily} onChange={(v) => set({ fontFamily: v as FontFamilyId })} options={FONT_FAMILIES} />
          </Field>
          <Field label="Weight">
            <Select value={String(title.fontWeight)} onChange={(v) => set({ fontWeight: Number(v) })} options={["400", "600", "700", "800", "900"]} />
          </Field>
        </div>
        <SliderField label="Size" value={title.fontSize} min={30} max={160} onChange={(v) => set({ fontSize: v }, "t-size")} />
        <div className="grid grid-cols-2 gap-3">
          <SliderField label="Line height" value={title.lineHeight} min={0.8} max={1.8} step={0.02} onChange={(v) => set({ lineHeight: v }, "t-lh")} format={(v) => v.toFixed(2)} />
          <SliderField label="Letter spacing" value={title.letterSpacing} min={-0.1} max={0.3} step={0.01} onChange={(v) => set({ letterSpacing: v }, "t-ls")} format={(v) => v.toFixed(2)} />
        </div>
        <Field label="Alignment">
          <Segmented
            value={title.align}
            onChange={(v) => set({ align: v })}
            options={[
              { value: "left", label: <AlignLeft size={14} />, title: "Left" },
              { value: "center", label: <AlignCenter size={14} />, title: "Center" },
              { value: "right", label: <AlignRight size={14} />, title: "Right" },
            ]}
          />
        </Field>
        <Toggle label="UPPERCASE" checked={title.uppercase} onChange={(v) => set({ uppercase: v })} />
        <div className="grid grid-cols-2 gap-2">
          <Field label="Base color">
            <ColorInput value={title.baseColor} onChange={(v) => set({ baseColor: v }, "t-base")} />
          </Field>
          <Field label="Accent color">
            <ColorInput value={title.accentColor} onChange={(v) => set({ accentColor: v }, "t-acc")} />
          </Field>
        </div>
      </Section>

      <Section title="Effects">
        <Toggle label="Text shadow" checked={title.shadow} onChange={(v) => set({ shadow: v })} />
        <SliderField label="Outline" value={title.strokeWidth} min={0} max={16} onChange={(v) => set({ strokeWidth: v }, "t-stroke")} format={(v) => (v ? `${v}px` : "Off")} />
        {title.strokeWidth > 0 ? (
          <Field label="Outline color">
            <ColorInput value={title.strokeColor} onChange={(v) => set({ strokeColor: v }, "t-sc")} />
          </Field>
        ) : null}
      </Section>

      <Section title="Position">
        <p className="text-[11px] text-subtle">Tip: drag the title directly in the preview.</p>
        <SliderField label="Max width" value={Math.round(title.maxWidth * 100)} min={30} max={100} onChange={(v) => set({ maxWidth: v / 100 }, "t-mw")} format={(v) => `${v}%`} />
        <div className="grid grid-cols-2 gap-3">
          <SliderField label="X" value={Math.round(title.x * 100)} min={0} max={100} onChange={(v) => set({ x: v / 100 }, "t-x")} format={(v) => `${v}%`} />
          <SliderField label="Y" value={Math.round(title.y * 100)} min={0} max={100} onChange={(v) => set({ y: v / 100 }, "t-y")} format={(v) => `${v}%`} />
        </div>
        <div className="flex gap-2">
          <Button size="sm" variant="outline" onClick={() => set({ x: 0.5 })}>
            <Crosshair size={13} /> Center horizontally
          </Button>
          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              const d = defaultTitle();
              set({ x: d.x, y: d.y, maxWidth: d.maxWidth });
            }}
          >
            <RotateCcw size={13} /> Reset position
          </Button>
        </div>
      </Section>
    </>
  );
}
