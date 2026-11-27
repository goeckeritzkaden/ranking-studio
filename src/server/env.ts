import path from "node:path";

/** Server-only configuration. Never import from client components. */
function bool(v: string | undefined, d = false) {
  if (v === undefined || v === "") return d;
  return ["1", "true", "yes", "on"].includes(v.toLowerCase());
}

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || "";
const supabaseAnon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "";
const supabaseService = process.env.SUPABASE_SERVICE_ROLE_KEY || "";
const supabaseConfigured = !!(supabaseUrl && supabaseAnon);

export const env = {
  /** "local" = SQLite + filesystem + single dev user. "supabase" = production. */
  backend: (process.env.DATA_BACKEND || (supabaseConfigured ? "supabase" : "local")) as "local" | "supabase",
  storageBackend: (process.env.STORAGE_BACKEND || (supabaseConfigured ? "supabase" : "local")) as "local" | "supabase",
  supabaseUrl,
  supabaseAnon,
  supabaseService,
  storageBucket: process.env.SUPABASE_STORAGE_BUCKET || "media",
  dataDir: path.resolve(process.env.LOCAL_DATA_DIR || "./data"),
  appUrl: process.env.APP_URL || "http://localhost:3000",
  signingSecret: process.env.APP_SIGNING_SECRET || "dev-insecure-signing-secret-change-me",
  openaiKey: process.env.OPENAI_API_KEY || "",
  transcriptionProvider: (process.env.TRANSCRIPTION_PROVIDER || (process.env.OPENAI_API_KEY ? "openai" : "none")) as "openai" | "none",
  transcriptionModel: process.env.TRANSCRIPTION_MODEL || "whisper-1",
  maxUploadBytes: Number(process.env.MAX_UPLOAD_MB || 500) * 1024 * 1024,
  maxMusicBytes: Number(process.env.MAX_MUSIC_MB || 50) * 1024 * 1024,
  maxClipSeconds: Number(process.env.MAX_CLIP_SECONDS || 600),
  maxActiveRenders: Number(process.env.MAX_ACTIVE_RENDERS_PER_USER || 2),
  rendersPerHour: Number(process.env.RENDERS_PER_HOUR || 20),
  transcriptionsPerHour: Number(process.env.TRANSCRIPTIONS_PER_HOUR || 100),
  urlImportEnabled: bool(process.env.URL_IMPORT_DIRECT_ENABLED, true),
  browserExecutable: process.env.REMOTION_BROWSER_EXECUTABLE || "",
  renderConcurrency: process.env.RENDER_CONCURRENCY ? Number(process.env.RENDER_CONCURRENCY) : null,
};

export const isDevAuth = env.backend === "local";

export const DEV_USER = { id: "00000000-0000-4000-8000-000000000001", email: "dev@localhost" };
