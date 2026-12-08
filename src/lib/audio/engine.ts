"use client";
// Browser-side speech engine: Whisper (transcription) + pitch tracker, each in its own Web Worker.
import { useSyncExternalStore } from "react";
import { WHISPER_MODELS } from "../config";
import type { PitchTrack, Settings, Transcription } from "../types";

export interface EngineState {
  status: "idle" | "loading" | "ready" | "error";
  model: string | null;
  device: string | null;
  progress: number; // 0-100 download progress
  error: string | null;
}

let state: EngineState = { status: "idle", model: null, device: null, progress: 0, error: null };
const listeners = new Set<() => void>();
function setState(patch: Partial<EngineState>) {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
}

let whisper: Worker | null = null;
let pitch: Worker | null = null;
let nextId = 1;
const pending = new Map<number, { resolve: (v: never) => void; reject: (e: Error) => void }>();
let readyWaiters: { resolve: () => void; reject: (e: Error) => void }[] = [];
const fileProgress = new Map<string, { loaded: number; total: number }>();

function getWhisper() {
  if (whisper) return whisper;
  whisper = new Worker(new URL("../../workers/whisper.worker.ts", import.meta.url), { type: "module" });
  whisper.onmessage = (e) => {
    const m = e.data;
    if (m.type === "progress") {
      const p = m.data as { status: string; file?: string; loaded?: number; total?: number };
      if (p.status === "progress" && p.file && p.total) {
        fileProgress.set(p.file, { loaded: p.loaded ?? 0, total: p.total });
        let loaded = 0;
        let total = 0;
        fileProgress.forEach((f) => {
          loaded += f.loaded;
          total += f.total;
        });
        setState({ progress: total ? Math.round((loaded / total) * 100) : 0 });
      }
    } else if (m.type === "ready") {
      setState({ status: "ready", device: m.device, progress: 100, error: null });
      readyWaiters.forEach((w) => w.resolve());
      readyWaiters = [];
    } else if (m.type === "result") {
      pending.get(m.id)?.resolve({ text: m.text, words: m.words } as never);
      pending.delete(m.id);
    } else if (m.type === "error") {
      if (m.id !== undefined) {
        pending.get(m.id)?.reject(new Error(m.error));
        pending.delete(m.id);
      } else {
        setState({ status: "error", error: m.error });
        readyWaiters.forEach((w) => w.reject(new Error(m.error)));
        readyWaiters = [];
      }
    }
  };
  return whisper;
}

function getPitch() {
  if (pitch) return pitch;
  pitch = new Worker(new URL("../../workers/pitch.worker.ts", import.meta.url), { type: "module" });
  pitch.onmessage = (e) => {
    const { id, track, error } = e.data;
    if (error) pending.get(id)?.reject(new Error(error));
    else pending.get(id)?.resolve(track as never);
    pending.delete(id);
  };
  return pitch;
}

/** Start loading (or switch) the Whisper model. Resolves when ready. */
export function loadModel(size: Settings["whisperModel"]): Promise<void> {
  const model = WHISPER_MODELS[size].id;
  if (state.status === "ready" && state.model === model) return Promise.resolve();
  const p = new Promise<void>((resolve, reject) => readyWaiters.push({ resolve, reject }));
  if (!(state.status === "loading" && state.model === model)) {
    fileProgress.clear();
    setState({ status: "loading", model, progress: 0, error: null });
    getWhisper().postMessage({ type: "load", model });
  }
  return p;
}

export function transcribe(audio: Float32Array): Promise<Transcription> {
  const id = nextId++;
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve: resolve as never, reject });
    // Copy so the caller keeps its buffer.
    getWhisper().postMessage({ type: "transcribe", id, audio: audio.slice() });
  });
}

export function analyzePitch(audio: Float32Array, sampleRate = 16000): Promise<PitchTrack> {
  const id = nextId++;
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve: resolve as never, reject });
    getPitch().postMessage({ id, audio: audio.slice(), sampleRate });
  });
}

/** Transcribe and track pitch in parallel. */
export async function analyze(audio: Float32Array) {
  const [transcription, pitchTrack] = await Promise.all([transcribe(audio), analyzePitch(audio)]);
  return { transcription, pitchTrack };
}

export function useEngine(): EngineState {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => state,
    () => state,
  );
}
