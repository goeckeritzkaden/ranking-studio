import { describe, expect, it } from "vitest";
import { colorTokens, retokenize, suggestHighlights, tokenize, tokensToLines } from "@/lib/composition/title";

describe("title tokens", () => {
  it("splits words and preserves line breaks", () => {
    expect(tokenize("RANKING\nLEGENDARY BASKETBALL\nMOMENTS")).toEqual(["RANKING", "\n", "LEGENDARY", "BASKETBALL", "\n", "MOMENTS"]);
    expect(tokenize("  a   b ")).toEqual(["a", "b"]);
  });

  it("keeps colors when text is edited around colored words", () => {
    let t = retokenize("RANKING CRAZIEST FOOTBALL MOMENTS", []);
    t = colorTokens(t, [1], "#FFD400");
    // add a line break and a word before the colored word
    const next = retokenize("RANKING THE\nCRAZIEST FOOTBALL MOMENTS", t);
    expect(next.find((x) => x.text === "CRAZIEST")?.color).toBe("#FFD400");
    expect(next.find((x) => x.text === "THE")?.color).toBeNull();
    expect(tokensToLines(next).map((l) => l.map((x) => x.text).join(" "))).toEqual(["RANKING THE", "CRAZIEST FOOTBALL MOMENTS"]);
  });

  it("never colors line breaks", () => {
    const t = retokenize("A\nB", []);
    expect(colorTokens(t, [0, 1, 2], "#F00").map((x) => x.color)).toEqual(["#F00", null, "#F00"]);
  });

  it("highlights power words first", () => {
    const t = retokenize("Ranking the Most\nTERRIFYING Cliff Jumps", []);
    const idx = suggestHighlights(t);
    expect(idx.map((i) => t[i].text)).toEqual(["TERRIFYING"]);
  });

  it("falls back to subject words, skipping framing words", () => {
    const t = retokenize("RANKING\nLEGENDARY BASKETBALL\nMOMENTS", []);
    expect(suggestHighlights(t).map((i) => t[i].text)).toEqual(["LEGENDARY"]);
    const t2 = retokenize("Ranking Basketball Dunks", []);
    expect(suggestHighlights(t2).map((i) => t2[i].text)).toEqual(["Basketball", "Dunks"]);
  });
});
