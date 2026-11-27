import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import fs from "node:fs";
import { env } from "../env";
import type { ObjectStorage } from "./types";

export class SupabaseStorage implements ObjectStorage {
  kind = "supabase" as const;
  sb: SupabaseClient;

  constructor() {
    this.sb = createClient(env.supabaseUrl, env.supabaseService, { auth: { persistSession: false } });
  }

  private bucket() {
    return this.sb.storage.from(env.storageBucket);
  }

  async createUploadTarget(key: string, contentType: string) {
    const { data, error } = await this.bucket().createSignedUploadUrl(key, { upsert: true });
    if (error || !data) throw new Error(error?.message ?? "Could not create upload URL");
    return { method: "PUT" as const, url: data.signedUrl, headers: { "Content-Type": contentType, "x-upsert": "true" } };
  }

  async getUrl(key: string, expiresInSeconds = 6 * 3600) {
    const { data, error } = await this.bucket().createSignedUrl(key, expiresInSeconds);
    if (error || !data) throw new Error(error?.message ?? "Could not sign URL");
    return data.signedUrl;
  }

  async getUrls(keys: string[], expiresInSeconds = 6 * 3600) {
    if (!keys.length) return {};
    const { data, error } = await this.bucket().createSignedUrls(keys, expiresInSeconds);
    if (error || !data) throw new Error(error?.message ?? "Could not sign URLs");
    return Object.fromEntries(data.filter((d) => d.signedUrl && d.path).map((d) => [d.path as string, d.signedUrl as string]));
  }

  async putFile(key: string, filePath: string, contentType: string) {
    const body = await fs.promises.readFile(filePath);
    const { error } = await this.bucket().upload(key, body, { contentType, upsert: true });
    if (error) throw new Error(error.message);
  }

  async download(key: string, filePath: string) {
    const { data, error } = await this.bucket().download(key);
    if (error || !data) throw new Error(error?.message ?? "download failed");
    await fs.promises.writeFile(filePath, Buffer.from(await data.arrayBuffer()));
  }

  async exists(key: string) {
    return (await this.size(key)) !== null;
  }

  async size(key: string) {
    const dir = key.split("/").slice(0, -1).join("/");
    const name = key.split("/").pop()!;
    const { data } = await this.bucket().list(dir, { search: name, limit: 1 });
    const f = data?.find((d) => d.name === name);
    return f ? Number((f.metadata as { size?: number } | null)?.size ?? 0) : null;
  }

  async delete(keys: string[]) {
    if (keys.length) await this.bucket().remove(keys);
  }
}
