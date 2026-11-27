# Ranking Studio

Turn a handful of clips into a polished **1080×1920 ranking / countdown video** for YouTube Shorts, TikTok and Instagram Reels, without a traditional video editor.

```
Create project → type title → color words → drop in 5 clips → trim → name each moment
→ reorder #5…#1 → captions on → drag title/captions → preview → Generate → Download MP4
```

## Quick start (local dev mode, no accounts or keys needed)

```bash
npm install            # also copies fonts and generates the built-in sound effects
npm run seed           # optional: demo project "Ranking Incredible Sports Moments"
npm run dev:all        # web app on :3000 + background worker
```

Open http://localhost:3000. With no Supabase settings, the app runs in **local dev mode**: a SQLite database and media files under `./data`, and one built-in user who is signed in automatically.

Requirements: Node 20+, `ffmpeg`/`ffprobe` on PATH. The worker uses Chrome Headless Shell for rendering. Set `REMOTION_BROWSER_EXECUTABLE` to an existing binary, or leave it empty and Remotion downloads one.

> Stop the app before deleting `./data`. The running server keeps the old SQLite file open.

## Architecture

```
Browser (Next.js editor)                         Worker (separate container)
 ├─ @remotion/player preview  ◄── same ──►        ├─ Remotion renderMedia → H.264/AAC MP4
 │   (src/remotion/RankingVideo.tsx)  composition  ├─ FFmpeg: normalize, proxy, thumbnail,
 ├─ Zustand store (undo/redo, autosave)            │   filmstrip, audio extract, faststart
 └─ direct upload ──► object storage ◄──────────── ├─ transcription (OpenAI Whisper, word timestamps)
                         ▲                         └─ polls DB queue (jobs, render_jobs)
Next.js API routes ──────┴── DB (Supabase Postgres / SQLite) ──┘
```

- **One composition, two consumers.** `buildComposition()` (`src/lib/composition/build.ts`) turns the project document into Remotion props. The editor plays it with low-res proxies, and the worker renders it with the full-quality masters. Fonts are self-hosted (`public/fonts`), so text metrics match exactly.
- **Normalized coordinates.** Title, ranks and captions store `x/y` as 0–1 fractions of the canvas. Sizes are in 1080-wide canvas pixels.
- **Async everything.** Uploads go straight to storage (signed URL), and the API only queues work. Ingest, transcription and render run in the worker. The UI polls status and is never blocked.
- **Server-owned media fields.** Autosave only writes user-editable fields. The worker owns media keys, durations and status, so a stale browser tab can't overwrite processing results.
- **Render snapshots.** "Generate" saves first, then the server snapshots the project *from the database* (never from the request body) into `render_jobs`.

Key folders:

| Path | What |
|---|---|
| `src/lib/composition/` | Document types, timeline math, title tokens, templates, layout. Pure and unit-tested. |
| `src/remotion/` | The video composition (preview + render) |
| `src/components/editor/` | `RankingEditor`, `VideoCanvas`, `ClipList`, `TrimEditor`, inspectors, `RenderPanel` |
| `src/server/db/` | `Repo` interface with SQLite (dev) and Supabase (prod) implementations |
| `src/server/storage/` | `ObjectStorage` interface: local filesystem and Supabase Storage (S3/R2 adapter = same 8 methods) |
| `src/server/import/providers.ts` | `VideoImportProvider` adapters (direct links now, platforms later) |
| `src/server/transcribe/` | `TranscriptionProvider` (OpenAI Whisper) |
| `src/server/jobs/` | Ingest and render pipelines (worker only) |
| `worker/index.ts` | Worker entry point |
| `supabase/migrations/` | Postgres schema, RLS policies, queue-claim functions, storage bucket |

## Credentials / services

See `.env.example` for every value.

| Service | Needed for | Without it |
|---|---|---|
| Supabase (`NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`) | Google + magic-link auth, Postgres, storage | Local dev mode (single user, SQLite, filesystem) |
| `OPENAI_API_KEY` | Automatic word-level captions | Captions can be typed manually per clip, and the UI says so |
| `APP_SIGNING_SECRET` | Local upload URL signing | Insecure default, fine for local only |

## Production deployment

1. **Supabase:** create a project and run `supabase/migrations/*.sql` (`supabase db push`). This creates the tables, RLS policies, the `claim_job` / `claim_render_job` functions and the private `media` bucket. Enable the Google provider and email magic links in Auth settings, and add `https://<your-app>/auth/callback` as a redirect URL.
2. **Web app → Vercel:** set the Supabase env vars and `APP_URL`. The web app never renders video.
3. **Worker → Railway / Render / Fly.io:** build `Dockerfile.worker` with the same env vars, including `SUPABASE_SERVICE_ROLE_KEY` and `OPENAI_API_KEY`. Give it ≥2 vCPU / 4 GB RAM. Run more instances to scale, since queue claims use `FOR UPDATE SKIP LOCKED`.

## Testing

```bash
npm test              # unit tests: timeline, ranking, captions, title colors, validation, merge rules
npm run typecheck
npm run e2e           # full acceptance flow in a real browser (needs `npm run dev:all` running)
```

`npm run e2e` runs the acceptance test from the spec. It creates a project, enters a multi-line title, colors words, uploads 5 videos, trims and titles each, reorders and checks renumbering, adds and edits captions, previews, generates, checks that the MP4 is 1080×1920 H.264/AAC at 30 fps, downloads it, refreshes, and confirms the project is still editable, including undo/redo. Screenshots and the exported MP4 land in `data/e2e/`.

## Status

Working: auth (dev mode + Supabase), dashboard (open/duplicate/rename/delete), 9:16 live preview with draggable title, ranks and captions, safe-zone overlay, rich multi-color title with auto-highlight and presets, upload (drag & drop, multi-file), direct-link import, ingest pipeline, trimming (handles + numeric), per-clip titles, Fill/Fit/Crop framing, drag reorder with automatic renumbering and reverse ranking, hook indicator, 3 rank layouts, 5 templates, word/phrase/subtitle captions with editing, transitions, background music with ducking and fades, sound effects, autosave, undo/redo, keyboard shortcuts, async render queue with progress, MP4 download, mobile layout.

Coming soon (shown as such in the UI): YouTube / TikTok / Instagram link import. These need authorized platform API integrations, and no scraping is used.

Notes:
- The Supabase backend is implemented against the migration schema, but the automated tests here ran against the local backend.
- Remotion is free for individuals and companies with up to 3 employees. Larger companies need a [Remotion company license](https://www.remotion.dev/license).
- Creators must have the rights to the clips and music they upload. The app asks for this acknowledgment before a first upload.
