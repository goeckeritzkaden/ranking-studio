"use client";

import { Clapperboard, Copy, Film, Loader2, LogOut, MoreHorizontal, Pencil, Plus, Trash2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import React, { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import * as Dropdown from "@radix-ui/react-dropdown-menu";
import { api } from "@/lib/editor/api";
import { supabaseBrowser, supabaseEnabled } from "@/lib/supabase/client";
import { Badge, Button, Dialog, Input, Skeleton, useConfirm } from "@/components/ui";

interface ProjectCard {
  id: string;
  name: string;
  updatedAt: string;
  clipCount: number;
  duration: number;
  thumbnailUrl: string | null;
  status: "draft" | "rendering" | "rendered" | "failed";
}

export function Dashboard() {
  const router = useRouter();
  const confirm = useConfirm();
  const [projects, setProjects] = useState<ProjectCard[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [renaming, setRenaming] = useState<ProjectCard | null>(null);
  const [me, setMe] = useState<{ email: string | null; devMode: boolean } | null>(null);

  const load = useCallback(async () => {
    try {
      const r = await api<{ projects: ProjectCard[] }>("/api/projects");
      setProjects(r.projects);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load projects");
    }
  }, []);

  useEffect(() => {
    void load();
    api<{ user: { email: string | null } | null; devMode: boolean }>("/api/me")
      .then((r) => setMe({ email: r.user?.email ?? null, devMode: r.devMode }))
      .catch(() => undefined);
  }, [load]);

  const create = async () => {
    setCreating(true);
    try {
      const { id } = await api<{ id: string }>("/api/projects", { method: "POST", json: { name: "Untitled ranking" } });
      router.push(`/editor/${id}`);
    } catch (e) {
      toast.error("Couldn't create a project", { description: e instanceof Error ? e.message : undefined });
      setCreating(false);
    }
  };

  const duplicate = async (p: ProjectCard) => {
    try {
      await api(`/api/projects/${p.id}/duplicate`, { method: "POST" });
      toast.success(`Duplicated "${p.name}"`);
      void load();
    } catch (e) {
      toast.error("Couldn't duplicate", { description: e instanceof Error ? e.message : undefined });
    }
  };

  const remove = async (p: ProjectCard) => {
    if (!(await confirm({ title: `Delete "${p.name}"?`, description: "This permanently deletes the project. This can't be undone.", confirmLabel: "Delete", danger: true }))) return;
    try {
      await api(`/api/projects/${p.id}`, { method: "DELETE" });
      setProjects((ps) => ps?.filter((x) => x.id !== p.id) ?? null);
      toast.success("Project deleted");
    } catch (e) {
      toast.error("Couldn't delete", { description: e instanceof Error ? e.message : undefined });
    }
  };

  return (
    <div className="mx-auto max-w-6xl px-4 pb-16 sm:px-6">
      <header className="flex items-center gap-3 py-6">
        <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-accent text-sm font-black text-white">#1</div>
        <h1 className="text-lg font-semibold tracking-tight">Ranking Studio</h1>
        <div className="ml-auto flex items-center gap-2">
          {me?.email ? <span className="hidden text-xs text-muted sm:inline">{me.devMode ? "Local dev mode" : me.email}</span> : null}
          {supabaseEnabled ? (
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="Sign out"
              onClick={async () => {
                await supabaseBrowser().auth.signOut();
                router.push("/login");
              }}
            >
              <LogOut size={15} />
            </Button>
          ) : null}
        </div>
      </header>

      <div className="mb-6 flex flex-col gap-4 rounded-2xl border border-line bg-panel p-5 sm:flex-row sm:items-center">
        <div className="flex-1">
          <h2 className="text-xl font-bold tracking-tight">Make a ranking video</h2>
          <p className="mt-1 text-sm text-muted">Drop in clips, name each moment, and export a 1080×1920 countdown for Shorts, TikTok and Reels.</p>
        </div>
        <Button variant="primary" size="lg" onClick={create} disabled={creating} data-testid="new-project">
          {creating ? <Loader2 size={16} className="animate-spin" /> : <Plus size={16} />} New Ranking Video
        </Button>
      </div>

      <h3 className="mb-3 text-[11px] font-semibold uppercase tracking-wider text-subtle">Your projects</h3>
      {error ? (
        <div className="rounded-xl border border-line bg-panel p-6 text-center text-sm">
          <p className="text-muted">{error}</p>
          <Button className="mt-3" onClick={load}>
            Try again
          </Button>
        </div>
      ) : projects === null ? (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
          {Array.from({ length: 5 }).map((_, i) => (
            <Skeleton key={i} className="aspect-[9/14]" />
          ))}
        </div>
      ) : projects.length === 0 ? (
        <div className="flex flex-col items-center rounded-2xl border border-dashed border-line-2 px-6 py-16 text-center">
          <Clapperboard className="text-subtle" />
          <p className="mt-3 font-medium">No ranking videos yet</p>
          <p className="mt-1 max-w-sm text-sm text-muted">Create your first project. You&apos;ll add a title, upload 4–7 clips, and export in a few minutes.</p>
          <Button variant="primary" className="mt-5" onClick={create} disabled={creating}>
            <Plus size={15} /> New Ranking Video
          </Button>
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5" data-testid="project-grid">
          {projects.map((p) => (
            <div key={p.id} className="group relative overflow-hidden rounded-xl border border-line bg-panel transition-colors hover:border-line-2">
              <Link href={`/editor/${p.id}`} className="block" aria-label={`Open ${p.name}`}>
                <div className="relative aspect-[9/12] bg-black">
                  {p.thumbnailUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={p.thumbnailUrl} alt="" loading="lazy" className="h-full w-full object-cover opacity-90 transition-opacity group-hover:opacity-100" />
                  ) : (
                    <div className="flex h-full items-center justify-center text-subtle">
                      <Film />
                    </div>
                  )}
                  <div className="absolute left-2 top-2">
                    {p.status === "rendered" ? <Badge tone="ok">Exported</Badge> : p.status === "rendering" ? <Badge tone="warn">Rendering</Badge> : p.status === "failed" ? <Badge tone="danger">Failed</Badge> : <Badge>Draft</Badge>}
                  </div>
                </div>
                <div className="p-2.5">
                  <div className="truncate text-sm font-medium">{p.name}</div>
                  <div className="mt-0.5 text-[11px] text-muted">
                    {p.clipCount} clips · {p.duration.toFixed(1)}s · {timeAgo(p.updatedAt)}
                  </div>
                </div>
              </Link>
              <Dropdown.Root>
                <Dropdown.Trigger asChild>
                  <button className="absolute right-2 top-2 rounded-md bg-black/60 p-1 text-white opacity-0 transition-opacity focus:opacity-100 group-hover:opacity-100" aria-label="Project actions">
                    <MoreHorizontal size={15} />
                  </button>
                </Dropdown.Trigger>
                <Dropdown.Portal>
                  <Dropdown.Content align="end" sideOffset={4} className="z-50 min-w-36 rounded-lg border border-line bg-panel-2 p-1 text-sm shadow-xl">
                    <MenuItem onSelect={() => router.push(`/editor/${p.id}`)}>
                      <Film size={13} /> Open
                    </MenuItem>
                    <MenuItem onSelect={() => duplicate(p)}>
                      <Copy size={13} /> Duplicate
                    </MenuItem>
                    <MenuItem onSelect={() => setRenaming(p)}>
                      <Pencil size={13} /> Rename
                    </MenuItem>
                    <MenuItem onSelect={() => remove(p)} danger>
                      <Trash2 size={13} /> Delete
                    </MenuItem>
                  </Dropdown.Content>
                </Dropdown.Portal>
              </Dropdown.Root>
            </div>
          ))}
        </div>
      )}
      <RenameDialog
        project={renaming}
        onClose={() => setRenaming(null)}
        onDone={(name) => setProjects((ps) => ps?.map((x) => (x.id === renaming?.id ? { ...x, name } : x)) ?? null)}
      />
    </div>
  );
}

function MenuItem({ children, onSelect, danger }: { children: React.ReactNode; onSelect: () => void; danger?: boolean }) {
  return (
    <Dropdown.Item onSelect={onSelect} className={`flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 outline-none data-[highlighted]:bg-panel-3 ${danger ? "text-danger" : ""}`}>
      {children}
    </Dropdown.Item>
  );
}

function RenameDialog({ project, onClose, onDone }: { project: ProjectCard | null; onClose: () => void; onDone: (n: string) => void }) {
  const [name, setName] = useState("");
  useEffect(() => setName(project?.name ?? ""), [project]);
  const save = async () => {
    if (!project) return;
    try {
      await api(`/api/projects/${project.id}`, { method: "PATCH", json: { name } });
      onDone(name.trim());
      onClose();
    } catch (e) {
      toast.error("Couldn't rename", { description: e instanceof Error ? e.message : undefined });
    }
  };
  return (
    <Dialog open={!!project} onOpenChange={(o) => !o && onClose()} title="Rename project">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
        className="space-y-3"
      >
        <Input value={name} onChange={(e) => setName(e.target.value)} autoFocus maxLength={200} />
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" disabled={!name.trim()}>
            Save
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

function timeAgo(iso: string) {
  const s = (Date.now() - new Date(iso).getTime()) / 1000;
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return new Date(iso).toLocaleDateString();
}
