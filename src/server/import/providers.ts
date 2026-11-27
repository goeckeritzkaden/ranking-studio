import dns from "node:dns/promises";
import fs from "node:fs";
import net from "node:net";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { env } from "../env";

export interface ImportedVideo {
  filePath: string;
  contentType: string;
  fileName: string;
  sourceUrl: string;
}

/**
 * A source that can bring a video into a project. New platforms are added by
 * implementing this interface (e.g. via an official API with the creator's
 * own OAuth grant) and registering it in PROVIDERS below.
 */
export interface VideoImportProvider {
  id: string;
  label: string;
  /** False → shown in the UI as "Coming soon" and rejected with `reason`. */
  enabled: boolean;
  reason?: string;
  canHandle(url: URL): boolean;
  import(url: URL, destPath: string): Promise<ImportedVideo>;
}

export class ImportError extends Error {}

/* ---------------- SSRF protection for server-side fetches ---------------- */

function isPrivateIp(ip: string): boolean {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split(".").map(Number);
    return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224;
  }
  const v = ip.toLowerCase();
  return v === "::1" || v === "::" || v.startsWith("fc") || v.startsWith("fd") || v.startsWith("fe80") || v.startsWith("::ffff:");
}

export async function assertPublicHost(url: URL) {
  if (url.protocol !== "https:") throw new ImportError("Only https:// links are supported.");
  if (url.username || url.password) throw new ImportError("Links with credentials are not supported.");
  const host = url.hostname;
  const addrs = net.isIP(host) ? [{ address: host }] : await dns.lookup(host, { all: true }).catch(() => []);
  if (!addrs.length) throw new ImportError("Could not resolve that link's host.");
  if (addrs.some((a) => isPrivateIp(a.address))) throw new ImportError("That address is not allowed.");
}

/* ---------------- providers ---------------- */

/** Direct links to a video file (e.g. https://cdn.example.com/clip.mp4) that you have rights to use. */
export const directFileProvider: VideoImportProvider = {
  id: "direct",
  label: "Direct video file link",
  enabled: env.urlImportEnabled,
  reason: "Direct link import is disabled on this server.",
  canHandle: (u) => /\.(mp4|m4v|mov|webm)$/i.test(u.pathname),
  async import(url, destPath) {
    await assertPublicHost(url);
    const res = await fetch(url, { redirect: "manual", signal: AbortSignal.timeout(120_000) });
    if (res.status >= 300 && res.status < 400) throw new ImportError("That link redirects. Please paste the final direct file link.");
    if (!res.ok || !res.body) throw new ImportError(`The server returned ${res.status} for that link.`);
    const type = (res.headers.get("content-type") || "").split(";")[0].trim();
    if (type && !type.startsWith("video/") && type !== "application/octet-stream") throw new ImportError("That link does not point to a video file.");
    const len = Number(res.headers.get("content-length") || 0);
    if (len > env.maxUploadBytes) throw new ImportError("That video is larger than the upload limit.");
    let total = 0;
    const limited = Readable.fromWeb(res.body as import("node:stream/web").ReadableStream).on("data", (c: Buffer) => {
      total += c.length;
      if (total > env.maxUploadBytes) limited.destroy(new ImportError("That video is larger than the upload limit."));
    });
    await pipeline(limited, fs.createWriteStream(destPath));
    const name = decodeURIComponent(url.pathname.split("/").pop() || "video.mp4");
    return { filePath: destPath, contentType: type || "video/mp4", fileName: name, sourceUrl: url.toString() };
  },
};

function platform(id: string, label: string, hosts: RegExp): VideoImportProvider {
  return {
    id,
    label,
    enabled: false,
    reason: `${label} import isn't available yet. It needs an authorized ${label} API integration. For now, download your own video and upload the file.`,
    canHandle: (u) => hosts.test(u.hostname),
    async import() {
      throw new ImportError(this.reason!);
    },
  };
}

export const PROVIDERS: VideoImportProvider[] = [
  platform("youtube", "YouTube", /(^|\.)(youtube\.com|youtu\.be)$/i),
  platform("tiktok", "TikTok", /(^|\.)tiktok\.com$/i),
  platform("instagram", "Instagram", /(^|\.)instagram\.com$/i),
  directFileProvider,
];

export function findProvider(raw: string): { provider: VideoImportProvider; url: URL } | { error: string } {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    return { error: "That doesn't look like a valid link." };
  }
  const provider = PROVIDERS.find((p) => p.canHandle(url));
  if (!provider) return { error: "Unsupported link. Paste a direct link to an .mp4, .mov or .webm file, or upload the file." };
  if (!provider.enabled) return { error: provider.reason ?? "This source is not supported yet." };
  return { provider, url };
}
