import type { CaptionMode, CaptionWord, ClipDoc, Ordering } from "./types";

export interface TimelineSegment {
  index: number;
  clipId: string;
  rank: number;
  startFrame: number;
  durationInFrames: number;
}

export const MIN_CLIP_SECONDS = 0.5;
export const LONG_CLIP_SECONDS = 10;
export const MIN_CLIPS = 2;
export const MAX_CLIPS = 10;

/** Rank of the clip at playback position `index`. */
export function rankFor(index: number, count: number, ordering: Ordering): number {
  return ordering === "countdown" ? count - index : index + 1;
}

export function clipSeconds(c: Pick<ClipDoc, "trimStart" | "trimEnd">): number {
  return Math.max(0, c.trimEnd - c.trimStart);
}

export function clipFrames(c: Pick<ClipDoc, "trimStart" | "trimEnd">, fps: number): number {
  return Math.max(1, Math.round(clipSeconds(c) * fps));
}

/**
 * Lay clips back to back. Transitions are rendered as effects at the head of
 * each incoming clip (no overlap), so total duration is exactly the sum of
 * trimmed durations — what the creator sees in the clip list is what they get.
 */
export function computeTimeline(
  clips: Pick<ClipDoc, "id" | "trimStart" | "trimEnd">[],
  ordering: Ordering,
  fps: number,
): { segments: TimelineSegment[]; durationInFrames: number } {
  let cursor = 0;
  const segments = clips.map((c, index) => {
    const durationInFrames = clipFrames(c, fps);
    const seg: TimelineSegment = {
      index,
      clipId: c.id,
      rank: rankFor(index, clips.length, ordering),
      startFrame: cursor,
      durationInFrames,
    };
    cursor += durationInFrames;
    return seg;
  });
  return { segments, durationInFrames: Math.max(1, cursor) };
}

export function segmentAtFrame(segments: TimelineSegment[], frame: number): TimelineSegment | null {
  for (const s of segments) if (frame >= s.startFrame && frame < s.startFrame + s.durationInFrames) return s;
  return segments.length ? segments[segments.length - 1] : null;
}

export function totalSeconds(clips: Pick<ClipDoc, "trimStart" | "trimEnd">[]): number {
  return clips.reduce((a, c) => a + clipSeconds(c), 0);
}

/** Clamp and sanitize a trim range against the source duration. */
export function clampTrim(start: number, end: number, sourceDuration: number): { trimStart: number; trimEnd: number } {
  const dur = Math.max(sourceDuration, MIN_CLIP_SECONDS);
  let s = Math.min(Math.max(0, start), dur - MIN_CLIP_SECONDS);
  let e = Math.min(Math.max(end, s + MIN_CLIP_SECONDS), dur);
  s = Math.round(s * 100) / 100;
  e = Math.round(e * 100) / 100;
  return { trimStart: s, trimEnd: e };
}

/* ------------------------------ captions ------------------------------ */

export interface CaptionGroup {
  words: CaptionWord[];
  start: number;
  end: number;
}

/** Words that fall within the trimmed window, in source-time. */
export function wordsInRange(words: CaptionWord[], trimStart: number, trimEnd: number): CaptionWord[] {
  return words.filter((w) => w.end > trimStart && w.start < trimEnd && w.word.trim());
}

/**
 * Group words for display according to the caption mode:
 *  - word: one word at a time
 *  - phrase: 2–5 words, broken at pauses/punctuation
 *  - subtitle: up to ~8 words (rendered as one or two lines)
 */
export function groupCaptions(words: CaptionWord[], mode: CaptionMode): CaptionGroup[] {
  if (!words.length) return [];
  if (mode === "word") return words.map((w) => ({ words: [w], start: w.start, end: w.end }));
  const max = mode === "phrase" ? 4 : 8;
  const min = mode === "phrase" ? 2 : 4;
  const groups: CaptionGroup[] = [];
  let cur: CaptionWord[] = [];
  const flush = () => {
    if (cur.length) groups.push({ words: cur, start: cur[0].start, end: cur[cur.length - 1].end });
    cur = [];
  };
  words.forEach((w, i) => {
    cur.push(w);
    const next = words[i + 1];
    const pause = next ? next.start - w.end > 0.45 : true;
    const punct = /[.!?,;:]$/.test(w.word);
    if (cur.length >= max || (cur.length >= min && (pause || punct)) || (pause && next && next.start - w.end > 1)) flush();
  });
  flush();
  // Hold each group on screen until the next one starts (avoids flicker in gaps < 0.6s).
  for (let i = 0; i < groups.length - 1; i++) {
    const gap = groups[i + 1].start - groups[i].end;
    if (gap > 0 && gap < 0.6) groups[i].end = groups[i + 1].start;
  }
  return groups;
}

/** Active group and active word at a source-time `t`. */
export function captionAt(groups: CaptionGroup[], t: number): { group: CaptionGroup; wordIndex: number } | null {
  const group = groups.find((g) => t >= g.start && t < g.end);
  if (!group) return null;
  let wordIndex = group.words.findIndex((w) => t >= w.start && t < w.end);
  if (wordIndex < 0) {
    // between words inside a group: highlight the last spoken word
    wordIndex = 0;
    group.words.forEach((w, i) => {
      if (w.start <= t) wordIndex = i;
    });
  }
  return { group, wordIndex };
}

/** Manual captions: spread typed text evenly across the trimmed range. */
export function wordsFromText(text: string, trimStart: number, trimEnd: number): CaptionWord[] {
  const words = text.split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const span = Math.max(0.1, trimEnd - trimStart);
  const step = span / words.length;
  return words.map((word, i) => ({
    word,
    start: +(trimStart + i * step).toFixed(3),
    end: +(trimStart + (i + 1) * step).toFixed(3),
  }));
}

export function formatTime(seconds: number, withCs = true): string {
  const s = Math.max(0, seconds);
  const m = Math.floor(s / 60);
  const rest = s - m * 60;
  const whole = Math.floor(rest);
  const cs = Math.floor((rest - whole) * 100);
  return `${String(m).padStart(2, "0")}:${String(whole).padStart(2, "0")}${withCs ? "." + String(cs).padStart(2, "0") : ""}`;
}

export function parseTime(input: string): number | null {
  const t = input.trim();
  if (!t) return null;
  const m = /^(?:(\d+):)?(\d+(?:\.\d+)?)$/.exec(t);
  if (!m) return null;
  return (m[1] ? parseInt(m[1], 10) * 60 : 0) + parseFloat(m[2]);
}
