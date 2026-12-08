// Rough delivery stats for a free-speech chat message (no script to compare against).
import { hzToSemitones } from "../audio/pitch";
import { LONG_PAUSE_SECONDS } from "../config";
import type { PitchTrack, Transcription } from "../types";

export interface VoiceSummary {
  wpm: number | null;
  longPauses: number;
  rangeSemitones: number | null;
  endingDirection: "rise" | "fall" | "flat" | "unknown";
}

export function voiceSummary(t: Transcription, track: PitchTrack): VoiceSummary {
  const w = t.words;
  const duration = w.length ? w[w.length - 1].end - w[0].start : 0;
  let longPauses = 0;
  for (let i = 1; i < w.length; i++) if (w[i].start - w[i - 1].end > LONG_PAUSE_SECONDS) longPauses++;

  const voiced = track.f0.filter((f) => f > 0).map(hzToSemitones);
  let rangeSemitones: number | null = null;
  let endingDirection: VoiceSummary["endingDirection"] = "unknown";
  if (voiced.length >= 10) {
    const mean = voiced.reduce((s, v) => s + v, 0) / voiced.length;
    rangeSemitones = Math.round(Math.sqrt(voiced.reduce((s, v) => s + (v - mean) ** 2, 0) / voiced.length) * 10) / 10;
    const med = [...voiced].sort((a, b) => a - b)[Math.floor(voiced.length / 2)];
    const tail = voiced.slice(Math.floor(voiced.length * 0.9));
    const diff = tail.reduce((s, v) => s + v, 0) / tail.length - med;
    endingDirection = diff > 1.5 ? "rise" : diff < -1 ? "fall" : "flat";
  }
  return {
    wpm: duration > 0.5 ? Math.round((w.length / duration) * 60) : null,
    longPauses,
    rangeSemitones,
    endingDirection,
  };
}
