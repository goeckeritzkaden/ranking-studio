import type { TitleToken } from "./types";

/** Split raw title text into word tokens, keeping line breaks as "\n" tokens. */
export function tokenize(text: string): string[] {
  const out: string[] = [];
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  lines.forEach((line, i) => {
    if (i > 0) out.push("\n");
    for (const w of line.split(/[ \t]+/)) if (w) out.push(w);
  });
  return out;
}

/**
 * Re-tokenize after the user edits the title text while preserving the colors
 * they already assigned. A word keeps its color if it is unchanged at the same
 * position; otherwise it inherits the color of the first unused old token with
 * identical text (handles inserting/removing words before it).
 */
export function retokenize(text: string, previous: TitleToken[]): TitleToken[] {
  const words = tokenize(text);
  const used = new Set<number>();
  return words.map((w, i) => {
    if (w === "\n") return { text: w, color: null };
    const same = previous[i];
    if (same && same.text === w && !used.has(i)) {
      used.add(i);
      return { text: w, color: same.color };
    }
    const j = previous.findIndex((p, k) => !used.has(k) && p.text === w);
    if (j >= 0) {
      used.add(j);
      return { text: w, color: previous[j].color };
    }
    return { text: w, color: null };
  });
}

/** Group tokens into lines for rendering. */
export function tokensToLines(tokens: TitleToken[]): TitleToken[][] {
  const lines: TitleToken[][] = [[]];
  for (const t of tokens) {
    if (t.text === "\n") lines.push([]);
    else lines[lines.length - 1].push(t);
  }
  return lines;
}

const FILLER = new Set([
  "a", "an", "the", "of", "in", "on", "at", "to", "for", "and", "or", "but", "with", "by",
  "from", "is", "are", "was", "were", "be", "my", "your", "our", "their", "his", "her",
  "this", "that", "these", "those", "it", "its", "as", "into", "ever", "all", "time",
]);

const FRAMING = new Set([
  "ranking", "ranked", "rank", "top", "best", "worst", "most", "every", "moments", "moment",
  "videos", "video", "clips", "clip", "times", "things",
]);

/** Superlatives and emotional words that usually carry a ranking title. */
const POWER = /(est|iest)$|^(insane|crazy|craziest|terrifying|legendary|epic|scary|scariest|funniest|wildest|unbelievable|impossible|shocking|deadly|dangerous|viral|insanely|brutal|savage|biggest|fastest|greatest)$/i;

/**
 * Rule-based "Highlight Important Words". Returns token indices that should
 * receive the accent color. Prefers power words/superlatives; otherwise picks
 * the content words of the subject (excluding framing words like "Ranking").
 * Designed so an AI-backed implementation can replace it later.
 */
export function suggestHighlights(tokens: TitleToken[]): number[] {
  const clean = (s: string) => s.toLowerCase().replace(/[^a-z0-9']/g, "");
  const candidates = tokens
    .map((t, i) => ({ i, w: clean(t.text) }))
    .filter(({ w }) => w && w !== "\n");
  const power = candidates.filter(({ w }) => POWER.test(w) && !FRAMING.has(w));
  if (power.length) {
    // Also include the noun right after a power word ("TERRIFYING Cliff").
    const picked = new Set(power.map((p) => p.i));
    return [...picked].sort((a, b) => a - b);
  }
  const content = candidates.filter(({ w }) => !FILLER.has(w) && !FRAMING.has(w));
  return content.slice(0, 2).map((c) => c.i);
}

/** Apply a color to a set of token indices (null clears). */
export function colorTokens(tokens: TitleToken[], indices: number[], color: string | null): TitleToken[] {
  const set = new Set(indices);
  return tokens.map((t, i) => (set.has(i) && t.text !== "\n" ? { ...t, color } : t));
}
