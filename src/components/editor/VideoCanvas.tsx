"use client";

import { Player, type PlayerRef } from "@remotion/player";
import { Film } from "lucide-react";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { buildComposition } from "@/lib/composition/build";
import { computeTimeline } from "@/lib/composition/timeline";
import { resolveLayout } from "@/lib/composition/layout";
import { PLATFORM_UI } from "@/lib/composition/templates";
import type { ProjectDoc } from "@/lib/composition/types";
import { useEditor } from "@/lib/editor/store";
import { cn } from "@/components/ui";
import { loadAllFonts } from "@/remotion/fonts";
import { RankingVideo } from "@/remotion/RankingVideo";

const W = 1080;
const H = 1920;

export const VideoCanvas = React.forwardRef<PlayerRef, { className?: string }>(function VideoCanvas({ className }, ref) {
  const project = useEditor((s) => s.project)!;
  const mediaUrls = useEditor((s) => s.mediaUrls);
  const showSafeZone = useEditor((s) => s.showSafeZone);
  const inputProps = useMemo(() => buildComposition(project, (k) => mediaUrls[k] ?? "", "proxy"), [project, mediaUrls]);
  const duration = useMemo(() => computeTimeline(inputProps.clips, "countdown", inputProps.fps).durationInFrames, [inputProps]);
  const frameRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    void loadAllFonts();
  }, []);

  return (
    <div className={cn("relative flex h-full w-full items-center justify-center", className)}>
      <div ref={frameRef} className="relative aspect-[9/16] h-full max-h-full max-w-full overflow-hidden rounded-xl bg-black shadow-2xl ring-1 ring-line" style={{ containerType: "size" }}>
        <Player
          ref={ref}
          component={RankingVideo}
          inputProps={inputProps}
          durationInFrames={duration}
          compositionWidth={W}
          compositionHeight={H}
          fps={inputProps.fps}
          style={{ width: "100%", height: "100%" }}
          controls={false}
          clickToPlay={false}
          doubleClickToFullscreen={false}
          spaceKeyToPlayOrPause={false}
          acknowledgeRemotionLicense
          bufferStateDelayInMilliseconds={300}
        />
        {inputProps.clips.length === 0 ? <EmptyOverlay /> : null}
        <DragLayer project={project} frameRef={frameRef} />
        {showSafeZone ? <SafeZone /> : null}
      </div>
    </div>
  );
});

function EmptyOverlay() {
  return (
    <div className="pointer-events-none absolute inset-x-0 top-[38%] flex flex-col items-center gap-2 text-center text-white/70">
      <Film className="h-8 w-8" />
      <div className="px-6 text-sm font-medium">Add clips on the left to see your ranking come to life</div>
    </div>
  );
}

/** Approximate TikTok / Shorts / Reels UI overlays. */
function SafeZone() {
  return (
    <div className="pointer-events-none absolute inset-0">
      <div className="absolute inset-x-0 top-0 bg-sky-400/25" style={{ height: `${PLATFORM_UI.top * 100}%` }} />
      <div className="absolute bottom-0 left-0 right-0 bg-sky-400/25" style={{ height: `${PLATFORM_UI.bottom * 100}%` }} />
      <div className="absolute right-0 bg-sky-400/25" style={{ top: `${PLATFORM_UI.rightFrom * 100}%`, bottom: `${PLATFORM_UI.bottom * 100}%`, width: `${PLATFORM_UI.right * 100}%` }} />
      <div className="absolute left-2 top-1 text-[10px] font-semibold uppercase tracking-wide text-sky-100">App buttons cover shaded areas</div>
    </div>
  );
}

/* --------------------------- direct manipulation --------------------------- */

type Target = "title" | "captions" | "ranks";

function DragLayer({ project, frameRef }: { project: ProjectDoc; frameRef: React.RefObject<HTMLDivElement | null> }) {
  const update = useEditor((s) => s.update);
  const setTab = useEditor((s) => s.setTab);
  const tab = useEditor((s) => s.tab);
  const [drag, setDrag] = useState<{ target: Target; dx: number; dy: number } | null>(null);
  const { title, style } = project;

  const boxes = useMemo(() => {
    const layout = resolveLayout(style, title);
    const th = layout.titleHeight / H;
    const b: Record<Target, { x: number; y: number; w: number; h: number; anchor: "center" | "left" | "top" } | null> = {
      title: { x: title.x, y: title.y, w: title.maxWidth, h: th + 0.005, anchor: "top" },
      captions: style.captions.enabled ? { x: style.captions.x, y: style.captions.y, w: 0.8, h: (style.captions.fontSize * 1.3) / H, anchor: "center" } : null,
      ranks: null,
    };
    const ct = style.clipTitle;
    const n = Math.max(1, project.clips.filter((c) => c.mediaKey).length || project.clips.length);
    if (style.rankLayout === "list") {
      const spacing = Math.min(ct.listSpacing, 0.66 / n);
      b.ranks = { x: ct.x, y: ct.y + layout.rankShift - (ct.rankFontSize * 0.6) / H, w: 0.55, h: (n - 1) * spacing + (ct.rankFontSize * 1.2) / H, anchor: "left" };
    } else {
      b.ranks = { x: ct.x, y: ct.y, w: 0.8, h: (ct.rankFontSize * 2.4) / H, anchor: "center" };
    }
    return b;
  }, [title, style, project.clips]);

  const toNorm = useCallback(
    (e: PointerEvent | React.PointerEvent) => {
      const r = frameRef.current!.getBoundingClientRect();
      return { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height };
    },
    [frameRef],
  );

  const getPos = (t: Target) =>
    t === "title" ? { x: title.x, y: title.y } : t === "captions" ? { x: style.captions.x, y: style.captions.y } : { x: style.clipTitle.x, y: style.clipTitle.y };

  const onDown = (t: Target) => (e: React.PointerEvent) => {
    e.preventDefault();
    e.stopPropagation();
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
    const p = toNorm(e);
    const pos = getPos(t);
    setDrag({ target: t, dx: p.x - pos.x, dy: p.y - pos.y });
    setTab(t === "title" ? "title" : t === "captions" ? "captions" : "clip");
  };

  const onMove = (e: React.PointerEvent) => {
    if (!drag) return;
    const p = toNorm(e);
    let x = clamp(p.x - drag.dx, 0, 1);
    let y = clamp(p.y - drag.dy, 0, 1);
    // Snap to horizontal center.
    if (drag.target !== "ranks" || style.rankLayout !== "list") if (Math.abs(x - 0.5) < 0.015) x = 0.5;
    x = Math.round(x * 1000) / 1000;
    y = Math.round(y * 1000) / 1000;
    update(
      (d) => {
        if (drag.target === "title") Object.assign(d.title, { x, y });
        else if (drag.target === "captions") Object.assign(d.style.captions, { x, y });
        else Object.assign(d.style.clipTitle, { x, y });
      },
      { coalesce: "drag-" + drag.target },
    );
  };

  const onUp = () => setDrag(null);
  const activeTarget: Target | null = drag?.target ?? (tab === "title" ? "title" : tab === "captions" ? "captions" : tab === "clip" ? "ranks" : null);

  return (
    <div className="absolute inset-0" onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}>
      {(Object.keys(boxes) as Target[]).map((t) => {
        const b = boxes[t];
        if (!b) return null;
        const left = b.anchor === "left" ? b.x - 0.01 : b.x - b.w / 2;
        const top = b.anchor === "center" ? b.y - b.h / 2 : b.y;
        const active = activeTarget === t;
        return (
          <div
            key={t}
            role="button"
            aria-label={`Drag to move ${t}`}
            onPointerDown={onDown(t)}
            className={cn(
              "group absolute cursor-move touch-none rounded-md border border-dashed transition-colors",
              active ? "border-white/70" : "border-transparent hover:border-white/50",
              drag?.target === t && "border-accent bg-accent/5",
            )}
            style={{ left: `${left * 100}%`, top: `${top * 100}%`, width: `${b.w * 100}%`, height: `${b.h * 100}%` }}
          >
            <span
              className={cn(
                "pointer-events-none absolute left-0 rounded bg-black/70 px-1.5 py-0.5 text-[10px] font-medium text-white opacity-0 transition-opacity group-hover:opacity-100",
                (active || drag?.target === t) && "opacity-100",
                top < 0.03 ? "-bottom-5" : "-top-5",
              )}
            >
              {t === "title" ? "Title" : t === "captions" ? "Captions" : "Ranks"} · drag to move
            </span>
          </div>
        );
      })}
      {drag && Math.abs(getPos(drag.target).x - 0.5) < 0.001 ? <div className="pointer-events-none absolute inset-y-0 left-1/2 w-px bg-accent/80" /> : null}
    </div>
  );
}

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
