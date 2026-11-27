export interface UploadTarget {
  method: "PUT";
  url: string;
  headers: Record<string, string>;
}

/**
 * Object storage abstraction. Keys always start with `u/<ownerId>/` so
 * ownership can be checked from the key alone. Implementations: local
 * filesystem (dev) and Supabase Storage. An S3/R2 adapter only needs these
 * methods (presigned PUT + presigned GET).
 */
export interface ObjectStorage {
  kind: "local" | "supabase";
  /** Where the browser should PUT the raw file bytes. */
  createUploadTarget(key: string, contentType: string, maxBytes: number): Promise<UploadTarget>;
  /** URL the browser (or renderer) can GET. */
  getUrl(key: string, expiresInSeconds?: number): Promise<string>;
  getUrls(keys: string[], expiresInSeconds?: number): Promise<Record<string, string>>;
  /** Worker: upload a local file. */
  putFile(key: string, filePath: string, contentType: string): Promise<void>;
  /** Worker: download to a local file. */
  download(key: string, filePath: string): Promise<void>;
  exists(key: string): Promise<boolean>;
  size(key: string): Promise<number | null>;
  delete(keys: string[]): Promise<void>;
}

export function ownerFromKey(key: string): string | null {
  const m = /^u\/([^/]+)\//.exec(key);
  return m ? m[1] : null;
}

export function isSafeKey(key: string): boolean {
  return /^u\/[A-Za-z0-9-]+\/[A-Za-z0-9/_.-]+$/.test(key) && !key.includes("..");
}
