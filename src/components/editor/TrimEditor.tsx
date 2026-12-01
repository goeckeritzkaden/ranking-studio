"use client";

import { AlertTriangle, Minus, Pause, Play, Plus } from "lucide-react";
import React, { useEffect, useRef, useState } from "react";
import { clampTrim, formatTime, LONG_CLIP_SECONDS, MIN_CLIP_SECONDS, parseTime } from "@/lib/composition/timeline";
import type { ClipDoc } from "@/lib/composition/types";
import { useEditor } from "@/lib/editor/store";
import { Button, cn, Input } from "@/components/ui";

type Drag = "start" | "end" | "scrub" | null;

/** Finger-sized hit area around each handle, in px. */
const GRAB_PX = 28;

/**
 * Touch-first trimmer:
 *  - drag the big handles on the filmstrip (anywhere near them counts),
 *  - or scrub/play to the exact moment and tap "Start here" / "End here",
 *  - or nudge by 0.1 s, type a time, or pick a quick length.
 */
export function TrimEditor({ clip }: { clip: ClipDoc }) {
  const update = useEditor((s) => s.update);
  const strip = useEditor((s) => (clip.filmstripKey ? s.mediaUrls[clip.filmstripKey] : null));
  const src = useEditor((s) => (clip.proxyKey ? s.mediaUrls[clip.proxyKey] : null));
  const barRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const [drag, setDrag] = useState<Drag>(null);
  const [playing, setPlaying] = useState(false);
  const [playhead, setPlayhead] = useState(clip.trimStart);
  const dur = clip.sourceDuration || 1;
  const len = clip.trimEnd - clip.trimStart;

  const setTrim = (s: number, e: number) => {
    const t = clampTrim(s, e, dur);
    update((d) => {
      const c = d.clips.find((x) => x.id === clip.id);
      if (c) Object.assign(c, t);
    }, { coalesce: "trim-" + clip.id });
    return t;
  };

  const seek = (t: number) => {
    const v = Math.min(dur, Math.max(0, t));
    if (videoRef.current) videoRef.current.currentTime = v;
    setPlayhead(v);
  };

  const timeAt = (clientX: number) => {
    const r = barRef.current!.getBoundingClientRect();
    return Math.min(dur, Math.max(0, ((clientX - r.left) / r.width) * dur));
  };

  const onDown = (e: React.PointerEvent) => {
    e.preventDefault();
    const r = barRef.current!.getBoundingClientRect();
    const x = e.clientX - r.left;
    const sx = (clip.trimStart / dur) * r.width;
    const ex = (clip.trimEnd / dur) * r.width;
    const ds = Math.abs(x - sx);
    const de = Math.abs(x - ex);
    let which: Drag = "scrub";
    if (Math.min(ds, de) <= GRAB_PX) which = ds < de || (ds === de && x < sx) ? "start" : "end";
    barRef.current!.setPointerCapture(e.pointerId);
    videoRef.current?.pause();
    setDrag(which);
    move(which, e.clientX);
  };

  const move = (which: Drag, clientX: number) => {
    const t = timeAt(clientX);
    if (which === "start") seek(setTrim(Math.min(t, clip.trimEnd - MIN_CLIP_SECONDS), clip.trimEnd).trimStart);
    else if (which === "end") seek(setTrim(clip.trimStart, Math.max(t, clip.trimStart + MIN_CLIP_SECONDS)).trimEnd - 0.04);
    else if (which === "scrub") seek(t);
  };

  // Loop playback inside the trimmed range.
  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    const onTime = () => {
      setPlayhead(v.currentTime);
      if (!v.paused && v.currentTime >= clip.trimEnd) v.currentTime = clip.trimStart;
    };
    v.addEventListener("timeupdate", onTime);
    return () => v.removeEventListener("timeupdate", onTime);
  }, [clip.trimStart, clip.trimEnd]);

  const togglePlay = () => {
    const v = videoRef.current;
    if (!v) return;
    if (v.paused) {
      if (v.currentTime < clip.trimStart || v.currentTime >= clip.trimEnd - 0.05) v.currentTime = clip.trimStart;
      void v.play().catch(() => undefined);
      setPlaying(true);
    } else {
      v.pause();
      setPlaying(false);
    }
  };

  const startHere = () => seek(setTrim(Math.min(playhead, clip.trimEnd - MIN_CLIP_SECONDS), clip.trimEnd).trimStart);
  const endHere = () => setTrim(clip.trimStart, Math.max(playhead, clip.trimStart + MIN_CLIP_SECONDS));
  const pct = (t: number) => `${(t / dur) * 100}%`;
  const quick = [3, 5, 8].filter((n) => n < dur);

  return (
    <div className="space-y-3" data-testid="trim-editor">
      <div className="flex gap-3">
        <div className="relative aspect-[9/16] w-[104px] shrink-0 overflow-hidden rounded-lg bg-black">
          {src ? (
            <video
              ref={videoRef}
              src={src}
              muted
              playsInline
              preload="auto"
              className="h-full w-full object-contain"
              onLoadedMetadata={(e) => (e.currentTarget.currentTime = clip.trimStart)}
              onPause={() => setPlaying(false)}
            />
          ) : null}
          <button onClick={togglePlay} className="absolute inset-0 flex items-center justify-center text-white/90 active:bg-black/30" aria-label={playing ? "Pause clip" : "Play trimmed clip"}>
            {playing ? <Pause size={22} fill="currentColor" /> : <Play size={22} fill="currentColor" />}
          </button>
        </div>
        <div className="flex min-w-0 flex-1 flex-col gap-2">
          <div className="flex items-baseline justify-between rounded-lg bg-panel-2 px-3 py-2">
            <span className="text-[11px] text-muted">Playhead</span>
            <span className="font-mono text-sm font-semibold tabular-nums" data-testid="playhead">
              {formatTime(playhead)}
            </span>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <Button size="md" variant="outline" onClick={startHere} data-testid="start-here" className="px-2">
              ⟦ Start here
            </Button>
            <Button size="md" variant="outline" onClick={endHere} data-testid="end-here" className="px-2">
              End here ⟧
            </Button>
          </div>
          <div className="flex items-center justify-between rounded-lg bg-panel-2 px-3 py-2 text-xs">
            <span className="text-muted">Clip length</span>
            <span className={cn("font-mono font-semibold tabular-nums", len > LONG_CLIP_SECONDS && "text-warn")} data-testid="trim-duration">
              {len.toFixed(2)} sec
            </span>
          </div>
        </div>
      </div>

      {/* Timeline: drag a handle, or drag anywhere else to scrub */}
      <div className="pt-5">
        <div
          ref={barRef}
          className="relative h-16 touch-none select-none rounded-lg bg-panel-3"
          onPointerDown={onDown}
          onPointerMove={(e) => drag && move(drag, e.clientX)}
          onPointerUp={() => setDrag(null)}
          onPointerCancel={() => setDrag(null)}
          data-testid="trim-bar"
        >
          <div className="absolute inset-0 overflow-hidden rounded-lg">
            {strip ? <div className="absolute inset-0 opacity-90" style={{ backgroundImage: `url(${strip})`, backgroundSize: "100% 100%" }} /> : null}
            <div className="absolute inset-y-0 left-0 bg-black/75" style={{ width: pct(clip.trimStart) }} />
            <div className="absolute inset-y-0 right-0 bg-black/75" style={{ left: pct(clip.trimEnd) }} />
            <div className="absolute inset-y-0 border-y-[3px] border-accent" style={{ left: pct(clip.trimStart), width: pct(len) }} />
          </div>
          <Grip left={pct(clip.trimStart)} side="start" active={drag === "start"} time={clip.trimStart} flip={clip.trimStart / dur < 0.15} />
          <Grip left={pct(clip.trimEnd)} side="end" active={drag === "end"} time={clip.trimEnd} flip={clip.trimEnd / dur > 0.85} />
          <div className="pointer-events-none absolute -bottom-1 -top-1 z-20 w-0.5 -translate-x-1/2 rounded bg-white shadow" style={{ left: pct(playhead) }} />
        </div>
        <div className="mt-1 flex justify-between font-mono text-[10px] text-subtle">
          <span>00:00</span>
          <span>{formatTime(dur, false)}</span>
        </div>
        <p className="mt-1 text-[11px] text-subtle">Drag the red handles, or drag the strip to find a moment and tap Start here / End here.</p>
      </div>

      <div className="grid grid-cols-2 gap-2">
        <TimeField label="Start" value={clip.trimStart} onCommit={(v) => seek(setTrim(v, clip.trimEnd).trimStart)} onNudge={(d) => seek(setTrim(clip.trimStart + d, clip.trimEnd).trimStart)} />
        <TimeField label="End" value={clip.trimEnd} onCommit={(v) => seek(setTrim(clip.trimStart, v).trimEnd - 0.04)} onNudge={(d) => seek(setTrim(clip.trimStart, clip.trimEnd + d).trimEnd - 0.04)} />
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        <span className="mr-1 text-[11px] text-muted">Quick length</span>
        {quick.map((n) => (
          <Button key={n} size="sm" variant="secondary" onClick={() => setTrim(clip.trimStart, Math.min(dur, clip.trimStart + n))}>
            {n}s
          </Button>
        ))}
        <Button size="sm" variant="ghost" onClick={() => seek(setTrim(0, dur).trimStart)}>
          Full ({dur.toFixed(1)}s)
        </Button>
      </div>

      {len > LONG_CLIP_SECONDS ? (
        <div className="flex gap-2 rounded-lg border border-warn/30 bg-warn/10 p-2.5 text-xs leading-snug text-warn">
          <AlertTriangle size={14} className="mt-0.5 shrink-0" />
          This clip is {Math.round(len)} seconds. Ranking videos usually perform better with shorter clips.
        </div>
      ) : null}
    </div>
  );
}

function Grip({ left, side, active, time, flip }: { left: string; side: "start" | "end"; active: boolean; time: number; flip: boolean }) {
  // Labels sit on the outer side of each handle, flipped inward near the edges so they never run off screen.
  const alignRight = side === "start" ? !flip : flip;
  return (
    <div className="pointer-events-none absolute inset-y-0 z-10" style={{ left }} aria-hidden>
      <div
        className={cn(
          "absolute inset-y-0 flex w-5 items-center justify-center bg-accent shadow-lg transition-transform",
          side === "start" ? "-translate-x-full rounded-l-lg" : "rounded-r-lg",
          active && "scale-y-110",
        )}
      >
        <div className="h-6 w-1 rounded bg-white/90" />
      </div>
      <div className={cn("absolute -top-5 whitespace-nowrap rounded bg-accent px-1 font-mono text-[10px] font-semibold text-white", alignRight ? "right-0" : "left-0", !active && "opacity-80")}>
        {formatTime(time)}
      </div>
    </div>
  );
}

function TimeField({ label, value, onCommit, onNudge }: { label: string; value: number; onCommit: (v: number) => void; onNudge: (d: number) => void }) {
  const [text, setText] = useState(formatTime(value));
  const [focused, setFocused] = useState(false);
  useEffect(() => {
    if (!focused) setText(formatTime(value));
  }, [value, focused]);
  const commit = () => {
    const v = parseTime(text);
    if (v !== null) onCommit(v);
    else setText(formatTime(value));
  };
  return (
    <div className="space-y-1">
      <span className="text-[11px] font-medium text-muted">{label}</span>
      <div className="flex items-center gap-1">
        <Button size="icon" variant="secondary" onClick={() => onNudge(-0.1)} aria-label={`${label} 0.1 seconds earlier`}>
          <Minus size={14} />
        </Button>
        <Input
          value={text}
          inputMode="decimal"
          className="h-9 min-w-0 px-1 text-center font-mono text-xs"
          onFocus={() => setFocused(true)}
          onBlur={() => {
            setFocused(false);
            commit();
          }}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && (e.currentTarget as HTMLInputElement).blur()}
          aria-label={`${label} time`}
        />
        <Button size="icon" variant="secondary" onClick={() => onNudge(0.1)} aria-label={`${label} 0.1 seconds later`}>
          <Plus size={14} />
        </Button>
      </div>
    </div>
  );
}
