"use client";

import { AlertTriangle, Pause, Play } from "lucide-react";
import React, { useEffect, useRef, useState } from "react";
import { clampTrim, formatTime, LONG_CLIP_SECONDS, MIN_CLIP_SECONDS, parseTime } from "@/lib/composition/timeline";
import type { ClipDoc } from "@/lib/composition/types";
import { useEditor } from "@/lib/editor/store";
import { Button, cn, Input } from "@/components/ui";

/**
 * Simple two-handle trimmer over a thumbnail filmstrip, with a mini player
 * that follows the handle being dragged.
 */
export function TrimEditor({ clip }: { clip: ClipDoc }) {
  const update = useEditor((s) => s.update);
  const strip = useEditor((s) => (clip.filmstripKey ? s.mediaUrls[clip.filmstripKey] : null));
  const src = useEditor((s) => (clip.proxyKey ? s.mediaUrls[clip.proxyKey] : null));
  const barRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const [drag, setDrag] = useState<"start" | "end" | "range" | null>(null);
  const [grab, setGrab] = useState(0);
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
    if (videoRef.current) videoRef.current.currentTime = t;
    setPlayhead(t);
  };

  const timeAt = (clientX: number) => {
    const r = barRef.current!.getBoundingClientRect();
    return Math.min(dur, Math.max(0, ((clientX - r.left) / r.width) * dur));
  };

  const onDown = (which: "start" | "end" | "range") => (e: React.PointerEvent) => {
    e.preventDefault();
    e.stopPropagation();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    setDrag(which);
    setGrab(timeAt(e.clientX) - clip.trimStart);
    videoRef.current?.pause();
  };

  const onMove = (e: React.PointerEvent) => {
    if (!drag) return;
    const t = timeAt(e.clientX);
    if (drag === "start") {
      const r = setTrim(Math.min(t, clip.trimEnd - MIN_CLIP_SECONDS), clip.trimEnd);
      seek(r.trimStart);
    } else if (drag === "end") {
      const r = setTrim(clip.trimStart, Math.max(t, clip.trimStart + MIN_CLIP_SECONDS));
      seek(r.trimEnd - 0.05);
    } else {
      const start = Math.min(Math.max(0, t - grab), dur - len);
      const r = setTrim(start, start + len);
      seek(r.trimStart);
    }
  };

  // Loop playback inside the trimmed range.
  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    const onTime = () => {
      setPlayhead(v.currentTime);
      if (v.currentTime >= clip.trimEnd) {
        v.currentTime = clip.trimStart;
      }
    };
    v.addEventListener("timeupdate", onTime);
    return () => v.removeEventListener("timeupdate", onTime);
  }, [clip.trimStart, clip.trimEnd]);

  const togglePlay = () => {
    const v = videoRef.current;
    if (!v) return;
    if (v.paused) {
      if (v.currentTime < clip.trimStart || v.currentTime >= clip.trimEnd) v.currentTime = clip.trimStart;
      void v.play();
      setPlaying(true);
    } else {
      v.pause();
      setPlaying(false);
    }
  };

  const pct = (t: number) => `${(t / dur) * 100}%`;

  return (
    <div className="space-y-3" data-testid="trim-editor">
      <div className="flex gap-3">
        <div className="relative aspect-[9/16] w-[88px] shrink-0 overflow-hidden rounded-lg bg-black">
          {src ? (
            <video ref={videoRef} src={src} muted playsInline preload="metadata" className="h-full w-full object-contain" onLoadedMetadata={(e) => (e.currentTarget.currentTime = clip.trimStart)} onPause={() => setPlaying(false)} />
          ) : null}
          <button onClick={togglePlay} className="absolute inset-0 flex items-center justify-center bg-black/0 text-white opacity-80 hover:bg-black/30" aria-label={playing ? "Pause clip" : "Play trimmed clip"}>
            {playing ? <Pause size={18} fill="currentColor" /> : <Play size={18} fill="currentColor" />}
          </button>
        </div>
        <div className="grid flex-1 grid-cols-2 content-start gap-2">
          <TimeField label="Start" value={clip.trimStart} onCommit={(v) => seek(setTrim(v, clip.trimEnd).trimStart)} />
          <TimeField label="End" value={clip.trimEnd} onCommit={(v) => seek(setTrim(clip.trimStart, v).trimEnd - 0.05)} />
          <div className="col-span-2 flex items-center justify-between rounded-lg bg-panel-2 px-3 py-2 text-xs">
            <span className="text-muted">Duration</span>
            <span className={cn("font-mono font-semibold tabular-nums", len > LONG_CLIP_SECONDS && "text-warn")} data-testid="trim-duration">
              {len.toFixed(2)} sec
            </span>
          </div>
          <Button size="sm" variant="ghost" className="col-span-2" onClick={() => setTrim(0, dur)}>
            Use full clip ({dur.toFixed(1)}s)
          </Button>
        </div>
      </div>

      <div
        ref={barRef}
        className="relative h-14 touch-none select-none overflow-hidden rounded-lg bg-panel-3"
        onPointerMove={onMove}
        onPointerUp={() => setDrag(null)}
        onPointerCancel={() => setDrag(null)}
        onPointerDown={(e) => seek(timeAt(e.clientX))}
      >
        {strip ? <div className="absolute inset-0 bg-cover bg-left opacity-90" style={{ backgroundImage: `url(${strip})`, backgroundSize: "100% 100%" }} /> : null}
        <div className="absolute inset-y-0 left-0 bg-black/70" style={{ width: pct(clip.trimStart) }} />
        <div className="absolute inset-y-0 right-0 bg-black/70" style={{ left: pct(clip.trimEnd) }} />
        <div className="absolute inset-y-0 cursor-grab border-y-2 border-accent active:cursor-grabbing" style={{ left: pct(clip.trimStart), width: pct(len) }} onPointerDown={onDown("range")} />
        <Handle left={pct(clip.trimStart)} onPointerDown={onDown("start")} label="Trim start" side="start" value={clip.trimStart} max={dur} onNudge={(d) => seek(setTrim(clip.trimStart + d, clip.trimEnd).trimStart)} />
        <Handle left={pct(clip.trimEnd)} onPointerDown={onDown("end")} label="Trim end" side="end" value={clip.trimEnd} max={dur} onNudge={(d) => seek(setTrim(clip.trimStart, clip.trimEnd + d).trimEnd - 0.05)} />
        <div className="pointer-events-none absolute inset-y-0 w-0.5 bg-white" style={{ left: pct(playhead) }} />
      </div>
      <div className="flex justify-between font-mono text-[10px] text-subtle">
        <span>00:00</span>
        <span>{formatTime(dur, false)}</span>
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

function Handle({
  left,
  onPointerDown,
  label,
  side,
  value,
  max,
  onNudge,
}: {
  left: string;
  onPointerDown: (e: React.PointerEvent) => void;
  label: string;
  side: "start" | "end";
  value: number;
  max: number;
  onNudge: (delta: number) => void;
}) {
  return (
    <div
      role="slider"
      aria-label={label}
      aria-valuenow={value}
      aria-valuemin={0}
      aria-valuemax={max}
      tabIndex={0}
      onPointerDown={onPointerDown}
      onKeyDown={(e) => {
        if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
          e.preventDefault();
          e.stopPropagation();
          onNudge((e.key === "ArrowLeft" ? -1 : 1) * (e.shiftKey ? 1 : 0.1));
        }
      }}
      className={cn("absolute inset-y-0 z-10 flex w-3 cursor-ew-resize items-center justify-center bg-accent", side === "start" ? "-translate-x-full rounded-l-md" : "rounded-r-md")}
      style={{ left }}
    >
      <div className="h-5 w-0.5 rounded bg-white/80" />
    </div>
  );
}

function TimeField({ label, value, onCommit }: { label: string; value: number; onCommit: (v: number) => void }) {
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
    <label className="space-y-1">
      <span className="text-[11px] font-medium text-muted">{label}</span>
      <Input
        value={text}
        className="h-8 font-mono text-xs"
        onFocus={() => setFocused(true)}
        onBlur={() => {
          setFocused(false);
          commit();
        }}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => e.key === "Enter" && (e.currentTarget as HTMLInputElement).blur()}
        aria-label={`${label} time`}
      />
    </label>
  );
}
