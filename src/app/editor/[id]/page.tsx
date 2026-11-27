"use client";

import { AlertTriangle } from "lucide-react";
import Link from "next/link";
import { use, useEffect, useState } from "react";
import { RankingEditor } from "@/components/editor/RankingEditor";
import { Button, ConfirmProvider, Skeleton } from "@/components/ui";
import type { ProjectDoc } from "@/lib/composition/types";
import { api, ApiError } from "@/lib/editor/api";
import { useEditor } from "@/lib/editor/store";

export default function EditorPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const loaded = useEditor((s) => s.project?.id === id);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setError(null);
    api<{ project: ProjectDoc; mediaUrls: Record<string, string> }>(`/api/projects/${id}`)
      .then((r) => !cancelled && useEditor.getState().load(r.project, r.mediaUrls))
      .catch((e) => {
        if (cancelled) return;
        if (e instanceof ApiError && e.status === 401) window.location.href = `/login?next=/editor/${id}`;
        else setError(e instanceof Error ? e.message : "Could not load the project.");
      });
    return () => {
      cancelled = true;
    };
  }, [id]);

  if (error)
    return (
      <div className="flex h-dvh flex-col items-center justify-center gap-4 p-6 text-center">
        <AlertTriangle className="text-warn" />
        <div>
          <div className="font-semibold">We couldn&apos;t open this project</div>
          <div className="mt-1 text-sm text-muted">{error}</div>
        </div>
        <div className="flex gap-2">
          <Button onClick={() => location.reload()}>Try again</Button>
          <Link href="/">
            <Button variant="primary">Back to projects</Button>
          </Link>
        </div>
      </div>
    );

  if (!loaded)
    return (
      <div className="flex h-dvh flex-col">
        <div className="h-14 border-b border-line bg-panel" />
        <div className="flex flex-1">
          <div className="hidden w-[300px] space-y-2 border-r border-line bg-panel p-3 lg:block">
            {Array.from({ length: 5 }).map((_, i) => (
              <Skeleton key={i} className="h-[72px]" />
            ))}
          </div>
          <div className="flex flex-1 items-center justify-center p-6">
            <Skeleton className="aspect-[9/16] h-[80%]" />
          </div>
          <div className="hidden w-[360px] space-y-3 border-l border-line bg-panel p-4 lg:block">
            <Skeleton className="h-10" />
            <Skeleton className="h-24" />
            <Skeleton className="h-40" />
          </div>
        </div>
      </div>
    );

  return (
    <ConfirmProvider>
      <RankingEditor />
    </ConfirmProvider>
  );
}
