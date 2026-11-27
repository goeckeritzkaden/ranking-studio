import React from "react";
import { interpolate, spring } from "remotion";
import type { TextAnimation, TextEffects } from "@/lib/composition/types";

/**
 * Rounded outline built from rings of hard text-shadows. Unlike
 * -webkit-text-stroke this never produces miter spikes at sharp letter joins,
 * and it renders identically in the editor preview and the server render.
 */
export function outlineShadows(width: number, color: string): string[] {
  if (width <= 0) return [];
  const out: string[] = [];
  const rings = width > 4 ? [width, width * 0.55] : [width];
  for (const r of rings) {
    const steps = Math.max(12, Math.min(32, Math.round(r * 2.2)));
    for (let i = 0; i < steps; i++) {
      const a = (i / steps) * Math.PI * 2;
      out.push(`${(Math.cos(a) * r).toFixed(2)}px ${(Math.sin(a) * r).toFixed(2)}px 0 ${color}`);
    }
  }
  return out;
}

/** CSS for outlined + shadowed text. */
export function effectStyle(e: TextEffects, scale = 1): React.CSSProperties {
  const shadows = outlineShadows(e.strokeWidth * scale, e.strokeColor);
  if (e.shadow) {
    const o = e.strokeWidth * scale;
    shadows.push(`0 ${(6 + o * 0.5) * scale}px ${18 * scale}px rgba(0,0,0,0.55)`, `0 ${(2 + o * 0.4) * scale}px ${4 * scale}px rgba(0,0,0,0.6)`);
  }
  return shadows.length ? { textShadow: shadows.join(", ") } : {};
}

/** Entrance animation for overlays. `frame` is frames since the element appeared. */
export function animationStyle(anim: TextAnimation, frame: number, fps: number): React.CSSProperties {
  if (frame < 0) return { opacity: 0 };
  switch (anim) {
    case "none":
      return {};
    case "fade":
      return { opacity: interpolate(frame, [0, fps * 0.25], [0, 1], { extrapolateRight: "clamp" }) };
    case "pop": {
      const s = spring({ frame, fps, config: { damping: 11, stiffness: 220, mass: 0.6 } });
      return { transform: `scale(${interpolate(s, [0, 1], [0.55, 1])})`, opacity: interpolate(frame, [0, 3], [0, 1], { extrapolateRight: "clamp" }) };
    }
    case "scaleIn": {
      const s = spring({ frame, fps, config: { damping: 200 }, durationInFrames: Math.round(fps * 0.3) });
      return { transform: `scale(${interpolate(s, [0, 1], [1.6, 1])})`, opacity: s };
    }
    case "bounce": {
      const s = spring({ frame, fps, config: { damping: 6, stiffness: 180, mass: 0.7 } });
      return { transform: `translateY(${interpolate(s, [0, 1], [-60, 0])}px) scale(${interpolate(s, [0, 1], [0.7, 1])})`, opacity: interpolate(frame, [0, 3], [0, 1], { extrapolateRight: "clamp" }) };
    }
    case "slideUp": {
      const s = spring({ frame, fps, config: { damping: 200 }, durationInFrames: Math.round(fps * 0.3) });
      return { transform: `translateY(${interpolate(s, [0, 1], [60, 0])}px)`, opacity: s };
    }
  }
}
