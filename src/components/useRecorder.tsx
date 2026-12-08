"use client";
import { useEffect, useRef, useState } from "react";
import { LIMITS } from "@/lib/config";
import { Recorder, voicedSeconds } from "@/lib/audio/recorder";

/** Mic recording hook with level meter, timer and auto-stop. */
export function useRecorder(onAudio: (samples: Float32Array) => void, maxSeconds = LIMITS.maxRecordingSeconds) {
  const [recording, setRecording] = useState(false);
  const [level, setLevel] = useState(0);
  const [seconds, setSeconds] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const rec = useRef<Recorder | null>(null);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);
  const cb = useRef(onAudio);
  useEffect(() => {
    cb.current = onAudio;
  });

  const stop = async () => {
    if (!rec.current) return;
    if (timer.current) clearInterval(timer.current);
    const r = rec.current;
    rec.current = null;
    setRecording(false);
    try {
      const samples = await r.stop();
      if (voicedSeconds(samples) < 0.3) {
        setError("I didn't hear anything. Check your mic and try again.");
        return;
      }
      cb.current(samples);
    } catch (e) {
      setError(`Recording failed: ${(e as Error).message}`);
    }
  };

  const start = async () => {
    setError(null);
    const r = new Recorder(setLevel);
    try {
      await r.start();
    } catch (e) {
      const name = (e as DOMException).name;
      setError(
        name === "NotAllowedError"
          ? "Microphone access is blocked. Click the lock icon in the address bar and allow the microphone."
          : name === "NotFoundError"
            ? "No microphone found. Plug one in and try again."
            : `Couldn't start the microphone: ${(e as Error).message}`,
      );
      return;
    }
    rec.current = r;
    setRecording(true);
    setSeconds(0);
    const t0 = Date.now();
    timer.current = setInterval(() => {
      const s = Math.floor((Date.now() - t0) / 1000);
      setSeconds(s);
      if (s >= maxSeconds) void stop();
    }, 250);
  };

  useEffect(
    () => () => {
      if (timer.current) clearInterval(timer.current);
      rec.current?.cancel();
    },
    [],
  );

  return { recording, level, seconds, error, setError, start, stop, toggle: () => (recording ? stop() : start()) };
}

export function LevelMeter({ level }: { level: number }) {
  return (
    <div className="h-2 w-32 overflow-hidden rounded bg-zinc-200" aria-hidden>
      <div className="h-full bg-emerald-500 transition-[width] duration-75" style={{ width: `${Math.round(level * 100)}%` }} />
    </div>
  );
}
