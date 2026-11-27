import { describe, expect, it } from "vitest";
import { emptyClip, newProjectDoc, TEMPLATES } from "@/lib/composition/templates";
import { applyServerClip } from "@/lib/editor/store";
import { findProvider } from "@/server/import/providers";
import { verifyToken, signToken } from "@/server/sign";
import { isSafeKey, ownerFromKey } from "@/server/storage/types";
import { projectDocSchema, validateUpload } from "@/server/validation";

describe("upload validation", () => {
  const MB = 1024 * 1024;
  it("accepts mp4/mov/webm", () => {
    expect(validateUpload("video", "clip.mp4", "video/mp4", 10 * MB, 500 * MB).ok).toBe(true);
    expect(validateUpload("video", "clip.MOV", "video/quicktime", 10 * MB, 500 * MB).ok).toBe(true);
    expect(validateUpload("video", "clip.webm", "video/webm", 10 * MB, 500 * MB).ok).toBe(true);
  });
  it("rejects wrong types, mismatches, empty and oversized files", () => {
    expect(validateUpload("video", "virus.exe", "application/x-msdownload", 10, 500 * MB).ok).toBe(false);
    expect(validateUpload("video", "clip.webm", "video/mp4", 10, 500 * MB).ok).toBe(false);
    expect(validateUpload("video", "clip.mp4", "video/mp4", 0, 500 * MB).ok).toBe(false);
    expect(validateUpload("video", "clip.mp4", "video/mp4", 600 * MB, 500 * MB).ok).toBe(false);
    expect(validateUpload("video", "clip.mp4", "text/html", 10, 500 * MB).ok).toBe(false);
  });
});

describe("storage keys", () => {
  it("extracts owner and rejects traversal", () => {
    expect(ownerFromKey("u/abc-123/clips/x.mp4")).toBe("abc-123");
    expect(isSafeKey("u/abc/clips/x.mp4")).toBe(true);
    expect(isSafeKey("u/abc/../other/x.mp4")).toBe(false);
    expect(isSafeKey("/etc/passwd")).toBe(false);
  });
  it("signs and verifies tokens, rejecting tampering", () => {
    const t = signToken({ key: "u/a/x" }, 60);
    expect(verifyToken<{ key: string }>(t)?.key).toBe("u/a/x");
    expect(verifyToken(t.slice(0, -2) + "xx")).toBeNull();
    expect(verifyToken(signToken({ key: "k" }, -10))).toBeNull();
  });
});

describe("project schema", () => {
  it("accepts a fresh project and all templates", () => {
    const p = newProjectDoc("abcdef123456", "Test");
    p.clips = [emptyClip("clip000001")];
    expect(projectDocSchema.safeParse(p).success).toBe(true);
    for (const t of TEMPLATES) {
      const r = t.apply(p.style, p.title);
      expect(projectDocSchema.safeParse({ ...p, style: r.style, title: r.title }).success, t.id).toBe(true);
    }
  });
  it("rejects bad values", () => {
    const p = newProjectDoc("abcdef123456", "Test");
    expect(projectDocSchema.safeParse({ ...p, title: { ...p.title, baseColor: "red; background:url(x)" } }).success).toBe(false);
    expect(projectDocSchema.safeParse({ ...p, clips: Array.from({ length: 11 }, (_, i) => emptyClip("clip00000" + i)) }).success).toBe(false);
  });
});

describe("url import providers", () => {
  it("routes platform links to disabled providers with a clear reason", () => {
    const r = findProvider("https://www.youtube.com/watch?v=abc");
    expect("error" in r && r.error).toMatch(/YouTube import isn't available yet/);
    expect("error" in findProvider("https://www.tiktok.com/@x/video/1") && true).toBe(true);
  });
  it("accepts direct file links and rejects junk", () => {
    const r = findProvider("https://cdn.example.com/clip.mp4");
    expect("provider" in r && r.provider.id).toBe("direct");
    expect("error" in findProvider("not a url")).toBe(true);
    expect("error" in findProvider("https://example.com/page.html")).toBe(true);
  });
});

describe("server merge", () => {
  it("adopts processed media and default trim without clobbering edits", () => {
    const local = { ...emptyClip("c1"), title: "My title", status: "processing" as const };
    const merged = applyServerClip(local, {
      ...emptyClip("c1"),
      mediaKey: "u/x/m.mp4",
      proxyKey: "u/x/p.mp4",
      thumbnailKey: "u/x/t.jpg",
      filmstripKey: "u/x/s.jpg",
      sourceDuration: 8,
      trimStart: 0,
      trimEnd: 8,
      status: "ready",
      captions: { enabled: true, status: "pending", words: [], error: null },
    });
    expect(merged.title).toBe("My title");
    expect(merged.trimEnd).toBe(8);
    expect(merged.status).toBe("ready");
    expect(merged.captions.status).toBe("pending");
  });
  it("is a no-op (same object) when nothing changed", () => {
    const c = { ...emptyClip("c1") };
    expect(applyServerClip(c, { ...c })).toBe(c);
  });
});
