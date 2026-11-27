"use client";

import { Loader2, Music, Trash2, Upload } from "lucide-react";
import React, { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import type { MusicConfig, SfxId } from "@/lib/composition/types";
import { api, putWithProgress } from "@/lib/editor/api";
import { selectedClip, useEditor } from "@/lib/editor/store";
import { Button, cn, Field, Section, Select, SliderField, Toggle } from "@/components/ui";

interface MusicAsset {
  id: string;
  name: string;
  storageKey: string;
  url: string;
  metadata: { duration?: number };
}

const SFX: { value: SfxId | "none"; label: string }[] = [
  { value: "none", label: "None" },
  { value: "pop", label: "Pop" },
  { value: "ding", label: "Ding" },
  { value: "whoosh", label: "Whoosh" },
  { value: "hit", label: "Hit" },
];

export function AudioInspector() {
  const project = useEditor((s) => s.project!);
  const clip = useEditor(selectedClip);
  const update = useEditor((s) => s.update);
  const addMediaUrls = useEditor((s) => s.addMediaUrls);
  const [assets, setAssets] = useState<MusicAsset[] | null>(null);
  const [uploading, setUploading] = useState<number | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const m = project.music;
  const sfx = project.style.sfx;

  useEffect(() => {
    api<{ assets: MusicAsset[] }>("/api/assets/upload-url")
      .then((r) => {
        setAssets(r.assets);
        addMediaUrls(Object.fromEntries(r.assets.map((a) => [a.storageKey, a.url])));
      })
      .catch(() => setAssets([]));
  }, [addMediaUrls]);

  const setMusic = (patch: Partial<MusicConfig>, coalesce?: string) => update((d) => void Object.assign(d.music, patch), { coalesce });
  const choose = (a: MusicAsset) => {
    addMediaUrls({ [a.storageKey]: a.url });
    setMusic({ enabled: true, assetId: a.id, mediaKey: a.storageKey, name: a.name, duration: a.metadata.duration ?? 0 });
  };

  const upload = async (file: File) => {
    setUploading(0);
    try {
      const duration = await audioDuration(file).catch(() => 0);
      const r = await api<{ assetId: string; key: string; target: { url: string; headers: Record<string, string> } }>("/api/assets/upload-url", {
        method: "POST",
        json: { fileName: file.name, mime: file.type, size: file.size },
      });
      await putWithProgress(r.target, file, setUploading);
      const { asset } = await api<{ asset: MusicAsset }>("/api/assets/finalize", { method: "POST", json: { assetId: r.assetId, key: r.key, name: file.name.replace(/\.[^.]+$/, ""), duration } });
      setAssets((a) => [asset, ...(a ?? [])]);
      choose(asset);
      toast.success("Music added");
    } catch (e) {
      toast.error("Music upload failed", { description: e instanceof Error ? e.message : undefined });
    } finally {
      setUploading(null);
    }
  };

  return (
    <>
      {clip ? (
        <Section title="Selected clip audio">
          {clip.hasAudio ? (
            <SliderField
              label="Original volume"
              value={Math.round(clip.volume * 100)}
              min={0}
              max={100}
              onChange={(v) => update((d) => void Object.assign(d.clips.find((c) => c.id === clip.id)!, { volume: v / 100 }), { coalesce: "vol-" + clip.id })}
              format={(v) => `${v}%`}
            />
          ) : (
            <p className="text-xs text-subtle">{clip.mediaKey ? "This clip has no audio track." : "No video in this slot yet."}</p>
          )}
        </Section>
      ) : null}

      <Section title="Background music">
        <Toggle label="Background music" checked={m.enabled && !!m.mediaKey} onChange={(v) => (m.mediaKey ? setMusic({ enabled: v }) : fileRef.current?.click())} />
        {m.mediaKey ? (
          <div className="flex items-center gap-2 rounded-lg border border-line bg-panel-2 p-2 text-sm">
            <Music size={15} className="text-accent" />
            <span className="min-w-0 flex-1 truncate">{m.name}</span>
            <button className="rounded p-1 text-subtle hover:text-danger" onClick={() => setMusic({ enabled: false, assetId: null, mediaKey: null, name: null })} aria-label="Remove music">
              <Trash2 size={13} />
            </button>
          </div>
        ) : null}
        {assets && assets.length > 0 ? (
          <Field label="Your music">
            <div className="max-h-32 space-y-1 overflow-y-auto">
              {assets.map((a) => (
                <button key={a.id} onClick={() => choose(a)} className={cn("flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs hover:bg-panel-3", m.assetId === a.id && "bg-panel-3 text-accent")}>
                  <Music size={12} /> <span className="truncate">{a.name}</span>
                </button>
              ))}
            </div>
          </Field>
        ) : null}
        <Button variant="outline" size="sm" onClick={() => fileRef.current?.click()} disabled={uploading !== null}>
          {uploading !== null ? <Loader2 size={13} className="animate-spin" /> : <Upload size={13} />}
          {uploading !== null ? `Uploading ${Math.round(uploading * 100)}%` : "Upload music (MP3, M4A, WAV)"}
        </Button>
        <input ref={fileRef} type="file" hidden accept="audio/*,.mp3,.m4a,.wav,.aac,.ogg" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void upload(f); }} />
        {m.mediaKey ? (
          <>
            <SliderField label="Music volume" value={Math.round(m.volume * 100)} min={0} max={100} onChange={(v) => setMusic({ volume: v / 100 }, "m-vol")} format={(v) => `${v}%`} />
            <SliderField label="Volume while clips speak" value={Math.round(m.duckTo * 100)} min={0} max={100} onChange={(v) => setMusic({ duckTo: v / 100 }, "m-duck")} format={(v) => `${v}%`} />
            <p className="-mt-1 text-[11px] text-subtle">Music automatically lowers when someone is speaking in a clip.</p>
            <div className="grid grid-cols-2 gap-3">
              <SliderField label="Fade in" value={m.fadeIn} min={0} max={5} step={0.1} onChange={(v) => setMusic({ fadeIn: v }, "m-fi")} format={(v) => `${v.toFixed(1)}s`} />
              <SliderField label="Fade out" value={m.fadeOut} min={0} max={5} step={0.1} onChange={(v) => setMusic({ fadeOut: v }, "m-fo")} format={(v) => `${v.toFixed(1)}s`} />
            </div>
          </>
        ) : null}
        <p className="text-[10px] text-subtle">Only use music you have the rights to.</p>
      </Section>

      <Section title="Sound effects">
        <Toggle label="Sound effects" checked={sfx.enabled} onChange={(v) => update((d) => void (d.style.sfx.enabled = v))} />
        {sfx.enabled ? (
          <>
            <div className="grid grid-cols-2 gap-2">
              <Field label="Rank reveal">
                <Select value={sfx.rankReveal} onChange={(v) => update((d) => void (d.style.sfx.rankReveal = v))} options={SFX} />
              </Field>
              <Field label="Transition">
                <Select value={sfx.transition} onChange={(v) => update((d) => void (d.style.sfx.transition = v))} options={SFX} />
              </Field>
            </div>
            <SliderField label="Effects volume" value={Math.round(sfx.volume * 100)} min={0} max={100} onChange={(v) => update((d) => void (d.style.sfx.volume = v / 100), { coalesce: "sfx-v" })} format={(v) => `${v}%`} />
          </>
        ) : null}
      </Section>
    </>
  );
}

function audioDuration(file: File): Promise<number> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const a = new Audio();
    a.preload = "metadata";
    a.onloadedmetadata = () => {
      URL.revokeObjectURL(url);
      resolve(Number.isFinite(a.duration) ? a.duration : 0);
    };
    a.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("unreadable"));
    };
    a.src = url;
  });
}
