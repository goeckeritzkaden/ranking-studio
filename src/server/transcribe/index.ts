import fs from "node:fs";
import type { CaptionWord } from "@/lib/composition/types";
import { env } from "../env";

/**
 * Speech-to-text with word-level timestamps. Add providers by implementing
 * this interface and selecting them with TRANSCRIPTION_PROVIDER.
 */
export interface TranscriptionProvider {
  id: string;
  available: boolean;
  transcribe(audioPath: string): Promise<CaptionWord[]>;
}

export const openAiProvider: TranscriptionProvider = {
  id: "openai",
  available: !!env.openaiKey,
  async transcribe(audioPath) {
    const form = new FormData();
    const buf = await fs.promises.readFile(audioPath);
    form.append("file", new Blob([buf], { type: "audio/mpeg" }), "audio.mp3");
    form.append("model", env.transcriptionModel);
    form.append("response_format", "verbose_json");
    form.append("timestamp_granularities[]", "word");
    const res = await fetch("https://api.openai.com/v1/audio/transcriptions", {
      method: "POST",
      headers: { Authorization: `Bearer ${env.openaiKey}` },
      body: form,
      signal: AbortSignal.timeout(180_000),
    });
    if (!res.ok) {
      const text = await res.text().catch(() => "");
      throw new Error(`Transcription service error ${res.status}: ${text.slice(0, 200)}`);
    }
    const data = (await res.json()) as { words?: { word: string; start: number; end: number }[] };
    return (data.words ?? [])
      .map((w) => ({ word: w.word.trim(), start: +w.start.toFixed(3), end: +Math.max(w.end, w.start + 0.05).toFixed(3) }))
      .filter((w) => w.word);
  },
};

export function getTranscriber(): TranscriptionProvider | null {
  if (env.transcriptionProvider === "openai" && openAiProvider.available) return openAiProvider;
  return null;
}
