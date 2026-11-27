"use client";

import type { PlayerRef } from "@remotion/player";
import { Pause, Play, RotateCcw, ScanLine, Volume2, VolumeX } from "lucide-react";
import React, { useEffect, useMemo, useState } from "react";
import { buildComposition } from "@/lib/composition/build";
import { computeTimeline, formatTime } from "@/lib/composition/timeline";
import { useEditor } from "@/lib/editor/store";
import { Button, cn, Slider, Tip } from "@/components/ui";

/**
 * Transport controls. Subscribes to the player's own events so that frame
 * updates re-render only this component, not the whole editor.
 */
export function PlaybackControls({ playerRef }: { playerRef: React.RefObject<PlayerRef | null> }) {
  const project = useEditor((s) => s.project)!;
  const showSafeZone = useEditor((s) => s.showSafeZone);
  const setShowSafeZone = useEditor((s) => s.setShowSafeZone);
  const timeline = useMemo(() => {
    const comp = buildComposition(project, () => "", "proxy");
    return computeTimeline(comp.clips, "countdown", comp.fps);
  }, [project]);
  const fps = 30;
  const [frame, setFrame] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [muted, setMuted] = useState(false);
  const [volume, setVolume] = useState(1);
  const total = timeline.durationInFrames;
  const hasClips = timeline.segments.length > 0;

  useEffect(() => {
    const p = playerRef.current;
    if (!p) return;
    const onFrame = (e: { detail: { frame: number } }) => setFrame(e.detail.frame);
    const onPlay = () => setPlaying(true);
    const onPause = () => setPlaying(false);
    p.addEventListener("frameupdate", onFrame);
    p.addEventListener("play", onPlay);
    p.addEventListener("pause", onPause);
    p.addEventListener("ended", onPause);
    return () => {
      p.removeEventListener("frameupdate", onFrame);
      p.removeEventListener("play", onPlay);
      p.removeEventListener("pause", onPause);
      p.removeEventListener("ended", onPause);
    };
  }, [playerRef, hasClips]);

  useEffect(() => {
    playerRef.current?.setVolume(volume);
  }, [volume, playerRef]);
  useEffect(() => {
    if (muted) playerRef.current?.mute();
    else playerRef.current?.unmute();
  }, [muted, playerRef]);

  const toggle = () => {
    const p = playerRef.current;
    if (!p) return;
    if (p.isPlaying()) p.pause();
    else {
      if (frame >= total - 1) p.seekTo(0);
      p.play();
    }
  };

  return (
    <div className="w-full space-y-2">
      {/* Scrubber with clip boundaries */}
      <div className="relative">
        <Slider value={Math.min(frame, total - 1)} min={0} max={Math.max(1, total - 1)} step={1} onChange={(v) => playerRef.current?.seekTo(v)} aria-label="Scrub" />
        <div className="pointer-events-none absolute inset-x-0 top-full mt-0.5 h-1.5">
          {timeline.segments.slice(1).map((s) => (
            <div key={s.clipId} className="absolute h-1.5 w-px bg-line-2" style={{ left: `${(s.startFrame / total) * 100}%` }} />
          ))}
        </div>
      </div>
      <div className="flex items-center gap-1.5 pt-1">
        <Tip content="Play / Pause (Space)">
          <Button size="icon" variant="primary" onClick={toggle} disabled={!hasClips} aria-label={playing ? "Pause" : "Play"} className="rounded-full">
            {playing ? <Pause size={16} fill="currentColor" /> : <Play size={16} fill="currentColor" className="ml-0.5" />}
          </Button>
        </Tip>
        <Tip content="Restart">
          <Button size="icon-sm" variant="ghost" aria-label="Restart" onClick={() => playerRef.current?.seekTo(0)} disabled={!hasClips}>
            <RotateCcw size={15} />
          </Button>
        </Tip>
        <div className="ml-1 font-mono text-xs tabular-nums text-muted">
          <span className="text-fg">{formatTime(frame / fps)}</span> / {formatTime(total / fps)}
        </div>
        <div className="ml-auto flex items-center gap-1.5">
          <Tip content={showSafeZone ? "Hide platform safe zones" : "Show TikTok / Shorts UI safe zones"}>
            <Button size="icon-sm" variant="ghost" aria-label="Toggle safe zones" onClick={() => setShowSafeZone(!showSafeZone)} className={cn(showSafeZone && "bg-sky-400/15 text-sky-300")}>
              <ScanLine size={15} />
            </Button>
          </Tip>
          <Button size="icon-sm" variant="ghost" aria-label={muted ? "Unmute" : "Mute"} onClick={() => setMuted(!muted)}>
            {muted || volume === 0 ? <VolumeX size={15} /> : <Volume2 size={15} />}
          </Button>
          <div className="w-20">
            <Slider value={muted ? 0 : volume} min={0} max={1} step={0.05} onChange={(v) => { setVolume(v); if (v > 0) setMuted(false); }} aria-label="Volume" />
          </div>
        </div>
      </div>
    </div>
  );
}
