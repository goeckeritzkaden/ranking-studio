import fs from "node:fs";
import path from "node:path";
import { pipeline } from "node:stream/promises";
import { env } from "../env";
import { signToken } from "../sign";
import { isSafeKey, type ObjectStorage } from "./types";

export const localRoot = () => path.join(env.dataDir, "storage");

export function localPathFor(key: string): string {
  if (!isSafeKey(key)) throw new Error("invalid storage key");
  const p = path.join(localRoot(), key);
  if (!p.startsWith(localRoot() + path.sep)) throw new Error("invalid storage key");
  return p;
}

export class LocalStorage implements ObjectStorage {
  kind = "local" as const;

  async createUploadTarget(key: string, contentType: string, maxBytes: number) {
    const token = signToken({ key, maxBytes, contentType }, 60 * 60);
    return { method: "PUT" as const, url: `/api/upload?token=${encodeURIComponent(token)}`, headers: { "Content-Type": contentType } };
  }

  async getUrl(key: string) {
    return `/api/media/${key}`;
  }

  async getUrls(keys: string[]) {
    return Object.fromEntries(keys.map((k) => [k, `/api/media/${k}`]));
  }

  async putFile(key: string, filePath: string) {
    const dest = localPathFor(key);
    await fs.promises.mkdir(path.dirname(dest), { recursive: true });
    if (path.resolve(filePath) !== dest) await pipeline(fs.createReadStream(filePath), fs.createWriteStream(dest));
  }

  async download(key: string, filePath: string) {
    await pipeline(fs.createReadStream(localPathFor(key)), fs.createWriteStream(filePath));
  }

  async exists(key: string) {
    return fs.existsSync(localPathFor(key));
  }

  async size(key: string) {
    try {
      return (await fs.promises.stat(localPathFor(key))).size;
    } catch {
      return null;
    }
  }

  async delete(keys: string[]) {
    for (const k of keys) await fs.promises.rm(localPathFor(k), { force: true });
  }
}
