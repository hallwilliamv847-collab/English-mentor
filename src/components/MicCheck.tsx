"use client";
import { useState } from "react";
import { playSamples } from "@/lib/audio/recorder";
import { LevelMeter, useRecorder } from "./useRecorder";

/** Records 3 seconds and plays it back, with a live level meter. */
export function MicCheck() {
  const [playing, setPlaying] = useState(false);
  const rec = useRecorder(async (samples) => {
    setPlaying(true);
    await playSamples(samples);
    setPlaying(false);
  }, 3);

  return (
    <div className="flex flex-wrap items-center gap-3">
      <button
        onClick={rec.start}
        disabled={rec.recording || playing}
        className="rounded-lg border border-zinc-300 px-3 py-1.5 text-sm hover:bg-zinc-50 disabled:opacity-50"
      >
        {rec.recording ? `Recording… ${3 - rec.seconds}s` : playing ? "Playing back…" : "🎙️ Test mic (3s)"}
      </button>
      <LevelMeter level={rec.level} />
      {rec.error && <span className="text-sm text-red-600">{rec.error}</span>}
    </div>
  );
}
