import { AlertTriangle } from "lucide-react";
import React, { useEffect, useState } from "react";
import { Dashboard } from "@/components/dashboard/Dashboard";
import { RankingEditor } from "@/components/editor/RankingEditor";
import { Button, ConfirmProvider, Skeleton } from "@/components/ui";
import type { ProjectDoc } from "@/lib/composition/types";
import { api } from "@/lib/editor/api";
import { useEditor } from "@/lib/editor/store";
import { navigate, usePath } from "./router";

function EditorScreen({ id }: { id: string }) {
  const loaded = useEditor((s) => s.project?.id === id);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let cancelled = false;
    api<{ project: ProjectDoc; mediaUrls: Record<string, string> }>(`/api/projects/${id}`)
      .then((r) => !cancelled && useEditor.getState().load(r.project, r.mediaUrls))
      .catch((e) => !cancelled && setError(e instanceof Error ? e.message : "Could not open the project."));
    return () => {
      cancelled = true;
    };
  }, [id]);
  if (error)
    return (
      <div className="flex h-dvh flex-col items-center justify-center gap-4 p-6 text-center">
        <AlertTriangle className="text-warn" />
        <div className="text-sm text-muted">{error}</div>
        <Button variant="primary" onClick={() => navigate("/")}>
          Back to projects
        </Button>
      </div>
    );
  if (!loaded)
    return (
      <div className="flex h-dvh items-center justify-center p-6">
        <Skeleton className="aspect-[9/16] h-[80%]" />
      </div>
    );
  return <RankingEditor />;
}

export function App() {
  const path = usePath();
  const m = /^\/editor\/([^/]+)/.exec(path);
  return <ConfirmProvider>{m ? <EditorScreen key={m[1]} id={m[1]} /> : <Dashboard />}</ConfirmProvider>;
}
