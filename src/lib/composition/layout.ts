import { tokensToLines } from "./title";
import type { GlobalStyle, TitleConfig } from "./types";
import { VIDEO_HEIGHT as H, VIDEO_WIDTH as W } from "./types";

/** Approximate rendered title height in canvas px (explicit lines only). */
export function titleHeightPx(title: TitleConfig): number {
  const lines = Math.max(1, tokensToLines(title.tokens).length);
  return lines * title.fontSize * title.lineHeight;
}

/**
 * Resolved layout shared by the composition and the editor's drag handles.
 * In "bars" mode the top bar grows to contain a title placed inside it, and
 * a ranking list below the bar is pushed down by the same amount.
 */
export function resolveLayout(style: GlobalStyle, title: TitleConfig) {
  const th = titleHeightPx(title);
  const titleTop = title.y * H;
  const titleBottom = titleTop + th;
  let top = 0;
  let bottom = 0;
  if (style.frame.mode === "bars") {
    top = Math.round(style.frame.topBarHeight * H);
    if (top > 0 && titleTop < top) top = Math.max(top, Math.round(titleBottom + 0.012 * H));
    bottom = Math.round(style.frame.bottomBarHeight * H);
  }
  const barGrowth = style.frame.mode === "bars" ? top - Math.round(style.frame.topBarHeight * H) : 0;
  return {
    video: { top, width: W, height: H - top - bottom },
    titleHeight: th,
    /** Normalized offset to apply to the rank list. */
    rankShift: barGrowth / H,
  };
}
