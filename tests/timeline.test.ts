import { describe, expect, it } from "vitest";
import { buildComposition } from "@/lib/composition/build";
import { emptyClip, newProjectDoc } from "@/lib/composition/templates";
import {
  captionAt,
  clampTrim,
  computeTimeline,
  formatTime,
  groupCaptions,
  parseTime,
  rankFor,
  segmentAtFrame,
  totalSeconds,
  wordsFromText,
  wordsInRange,
} from "@/lib/composition/timeline";

const clip = (id: string, s: number, e: number) => ({ id, trimStart: s, trimEnd: e });

describe("ranking", () => {
  it("counts down by default and up when reversed", () => {
    expect([0, 1, 2, 3, 4].map((i) => rankFor(i, 5, "countdown"))).toEqual([5, 4, 3, 2, 1]);
    expect([0, 1, 2].map((i) => rankFor(i, 3, "countup"))).toEqual([1, 2, 3]);
  });

  it("renumbers after reorder (rank is derived from position)", () => {
    const p = newProjectDoc("p1", "x");
    p.clips = ["a", "b", "c"].map((id) => ({ ...emptyClip(id), mediaKey: `k/${id}`, trimEnd: 2, sourceDuration: 2 }));
    const before = buildComposition(p, (k) => k, "full").clips.map((c) => [c.id, c.rank]);
    expect(before).toEqual([["a", 3], ["b", 2], ["c", 1]]);
    p.clips = [p.clips[2], p.clips[0], p.clips[1]];
    const after = buildComposition(p, (k) => k, "full").clips.map((c) => [c.id, c.rank]);
    expect(after).toEqual([["c", 3], ["a", 2], ["b", 1]]);
  });

  it("skips empty and failed slots when building the composition", () => {
    const p = newProjectDoc("p1", "x");
    p.clips = [
      { ...emptyClip("a"), mediaKey: "k/a", trimEnd: 2 },
      emptyClip("empty"),
      { ...emptyClip("f"), mediaKey: "k/f", trimEnd: 2, status: "failed" },
      { ...emptyClip("b"), mediaKey: "k/b", proxyKey: "k/b-proxy", trimEnd: 3 },
    ];
    const comp = buildComposition(p, (k) => "url:" + k, "proxy");
    expect(comp.clips.map((c) => [c.id, c.rank, c.src])).toEqual([
      ["a", 2, "url:k/a"],
      ["b", 1, "url:k/b-proxy"],
    ]);
    expect(buildComposition(p, (k) => "url:" + k, "full").clips[1].src).toBe("url:k/b");
  });
});

describe("timeline", () => {
  it("lays clips back to back at 30fps", () => {
    const { segments, durationInFrames } = computeTimeline([clip("a", 0, 2), clip("b", 1, 2.5), clip("c", 0, 1)], "countdown", 30);
    expect(segments.map((s) => [s.startFrame, s.durationInFrames, s.rank])).toEqual([
      [0, 60, 3],
      [60, 45, 2],
      [105, 30, 1],
    ]);
    expect(durationInFrames).toBe(135);
    expect(segmentAtFrame(segments, 70)?.clipId).toBe("b");
    expect(segmentAtFrame(segments, 9999)?.clipId).toBe("c");
  });

  it("total seconds matches the sum of trims", () => {
    expect(totalSeconds([clip("a", 1, 3.5), clip("b", 0, 4)])).toBeCloseTo(6.5);
  });

  it("clamps trims to the source and a minimum length", () => {
    expect(clampTrim(-1, 99, 10)).toEqual({ trimStart: 0, trimEnd: 10 });
    expect(clampTrim(5, 5.1, 10)).toEqual({ trimStart: 5, trimEnd: 5.5 });
    expect(clampTrim(9.9, 10, 10)).toEqual({ trimStart: 9.5, trimEnd: 10 });
  });

  it("formats and parses times", () => {
    expect(formatTime(2.1)).toBe("00:02.10");
    expect(formatTime(65.75)).toBe("01:05.75");
    expect(parseTime("00:02.10")).toBeCloseTo(2.1);
    expect(parseTime("6.75")).toBeCloseTo(6.75);
    expect(parseTime("1:05")).toBe(65);
    expect(parseTime("abc")).toBeNull();
  });
});

describe("captions", () => {
  const words = [
    { word: "He", start: 0.0, end: 0.2 },
    { word: "just", start: 0.2, end: 0.4 },
    { word: "hit", start: 0.4, end: 0.6 },
    { word: "the", start: 0.6, end: 0.7 },
    { word: "craziest", start: 0.7, end: 1.1 },
    { word: "shot!", start: 1.1, end: 1.5 },
    { word: "Wow", start: 3.0, end: 3.4 },
  ];

  it("word mode shows one word at a time with the active word", () => {
    const g = groupCaptions(words, "word");
    expect(g).toHaveLength(7);
    expect(captionAt(g, 0.45)?.group.words[0].word).toBe("hit");
    expect(captionAt(g, 2.5)).toBeNull();
  });

  it("phrase mode groups 2-4 words and breaks at punctuation / pauses", () => {
    const g = groupCaptions(words, "phrase");
    for (const grp of g.slice(0, -1)) expect(grp.words.length).toBeGreaterThanOrEqual(2);
    for (const grp of g) expect(grp.words.length).toBeLessThanOrEqual(4);
    expect(g[g.length - 1].words.map((w) => w.word)).toEqual(["Wow"]);
    const hit = captionAt(g, 0.75)!;
    expect(hit.group.words[hit.wordIndex].word).toBe("craziest");
  });

  it("filters words to the trimmed range", () => {
    expect(wordsInRange(words, 0.5, 1.2).map((w) => w.word)).toEqual(["hit", "the", "craziest", "shot!"]);
  });

  it("spreads manual captions evenly across the trim", () => {
    const w = wordsFromText("one two three four", 2, 4);
    expect(w.map((x) => x.start)).toEqual([2, 2.5, 3, 3.5]);
    expect(w[3].end).toBe(4);
  });
});
