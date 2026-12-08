"use client";
import { useEffect } from "react";
import { WHISPER_MODELS } from "@/lib/config";
import { loadModel, useEngine } from "@/lib/audio/engine";
import { useSettings } from "@/lib/store";

/** Starts loading the Whisper model and shows download progress. */
export function ModelStatus() {
  const [settings] = useSettings();
  const engine = useEngine();
  const wanted = WHISPER_MODELS[settings.whisperModel];

  useEffect(() => {
    loadModel(settings.whisperModel).catch(() => {});
  }, [settings.whisperModel]);

  if (engine.status === "ready" && engine.model === wanted.id) {
    return (
      <p className="text-xs text-zinc-500">
        🎧 Speech recognition ready ({wanted.label}, {engine.device === "webgpu" ? "GPU" : "CPU"})
      </p>
    );
  }
  if (engine.status === "error") {
    return (
      <div className="rounded-lg bg-red-50 p-3 text-sm text-red-700">
        Couldn&apos;t load speech recognition: {engine.error}{" "}
        <button className="underline" onClick={() => loadModel(settings.whisperModel).catch(() => {})}>
          Retry
        </button>
      </div>
    );
  }
  return (
    <div className="rounded-lg bg-indigo-50 p-3 text-sm text-indigo-800">
      <p>
        Downloading speech recognition ({wanted.label}, {wanted.approxSize}) — only the first time…
      </p>
      <div className="mt-2 h-2 overflow-hidden rounded bg-indigo-100">
        <div className="h-full bg-indigo-500 transition-all" style={{ width: `${engine.progress}%` }} />
      </div>
    </div>
  );
}
