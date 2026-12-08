"use client";
import { useEffect, useRef, useState } from "react";
import { LiveMic } from "@/lib/audio/liveMic";
import { resampleTo16k, Vad } from "@/lib/audio/vad";

/**
 * Hands-free mic for voice chat. While `on`, the mic stays open; while `armed`, it listens for
 * the learner's turn and calls `onUtterance` with 16 kHz samples once they stop talking
 * (about a second of silence). When not armed (thinking / partner speaking) audio is ignored,
 * so the partner's own voice can't be mistaken for the learner.
 */
export function useHandsFree(opts: { on: boolean; armed: boolean; onUtterance: (samples16k: Float32Array) => void }) {
  const [hearing, setHearing] = useState(false);
  const [level, setLevel] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [ready, setReady] = useState(false);

  const armed = useRef(opts.armed);
  const cb = useRef(opts.onUtterance);
  const vad = useRef<Vad | null>(null);
  const lastLevelAt = useRef(0);

  useEffect(() => {
    cb.current = opts.onUtterance;
  });

  // Disarming drops any half-heard turn.
  useEffect(() => {
    armed.current = opts.armed;
    if (!opts.armed) vad.current?.reset();
  }, [opts.armed]);

  useEffect(() => {
    if (!opts.on) return;
    const mic = new LiveMic();
    let stopped = false;

    mic
      .start((chunk) => {
        const v = (vad.current ??= new Vad(mic.sampleRate));
        // Level meter, throttled to ~10 updates a second.
        const now = performance.now();
        if (now - lastLevelAt.current > 100) {
          lastLevelAt.current = now;
          let s = 0;
          for (const x of chunk) s += x * x;
          setLevel(armed.current ? Math.min(1, Math.sqrt(s / chunk.length) * 6) : 0);
        }
        if (!armed.current) return;
        for (const ev of v.push(chunk)) {
          if (ev.type === "start") setHearing(true);
          else if (ev.type === "discard") setHearing(false);
          else {
            setHearing(false);
            armed.current = false; // wait for the parent to re-arm after this turn
            cb.current(resampleTo16k(ev.samples, mic.sampleRate));
          }
        }
      })
      .then(() => {
        if (stopped) mic.stop();
        else {
          setError(null);
          setReady(true);
        }
      })
      .catch((e: Error) => {
        const name = (e as DOMException).name;
        setError(
          name === "NotAllowedError"
            ? "Microphone access is blocked. Click the lock icon in the address bar and allow the microphone."
            : name === "NotFoundError"
              ? "No microphone found. Plug one in and try again."
              : `Couldn't start the microphone: ${e.message}`,
        );
      });

    return () => {
      stopped = true;
      mic.stop();
      vad.current = null;
      setReady(false);
      setHearing(false);
      setLevel(0);
    };
  }, [opts.on]);

  // A turn only counts as "being heard" while armed (disarming drops it).
  return { ready, hearing: hearing && opts.armed, level, error };
}
