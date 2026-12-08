/// <reference lib="webworker" />
import { pipeline, env, type AutomaticSpeechRecognitionPipeline } from "@huggingface/transformers";

env.allowLocalModels = false;

type InMsg =
  | { type: "load"; model: string }
  | { type: "transcribe"; id: number; audio: Float32Array };

let asr: AutomaticSpeechRecognitionPipeline | null = null;
let loadedModel: string | null = null;
let loading: Promise<void> | null = null;
let device: "webgpu" | "wasm" = "wasm";

async function hasWebGPU() {
  try {
    const gpu = (navigator as Navigator & { gpu?: { requestAdapter(): Promise<unknown> } }).gpu;
    return !!(gpu && (await gpu.requestAdapter()));
  } catch {
    return false;
  }
}

async function load(model: string) {
  if (asr && loadedModel === model) return;
  if (loading && loadedModel === model) return loading;
  loadedModel = model;
  loading = (async () => {
    if (asr) {
      await asr.dispose();
      asr = null;
    }
    device = (await hasWebGPU()) ? "webgpu" : "wasm";
    const opts = {
      device,
      dtype: device === "webgpu" ? { encoder_model: "fp32", decoder_model_merged: "q4" } : "q8",
      progress_callback: (p: unknown) => self.postMessage({ type: "progress", data: p }),
    } as const;
    asr = (await pipeline("automatic-speech-recognition", model, opts as never)) as AutomaticSpeechRecognitionPipeline;
    self.postMessage({ type: "ready", model, device });
  })();
  try {
    await loading;
  } catch (err) {
    loadedModel = null;
    asr = null;
    throw err;
  } finally {
    loading = null;
  }
}

interface Chunk {
  text: string;
  timestamp: [number, number | null];
}

function chunksToWords(chunks: Chunk[], totalSec: number) {
  const words: { text: string; start: number; end: number }[] = [];
  for (const c of chunks) {
    const start = c.timestamp[0] ?? 0;
    const end = c.timestamp[1] ?? totalSec;
    const parts = c.text.trim().split(/\s+/).filter(Boolean);
    // Word-level chunks have one word; sentence-level chunks get evenly spread timings.
    const step = parts.length ? (end - start) / parts.length : 0;
    parts.forEach((w, i) => words.push({ text: w, start: start + i * step, end: start + (i + 1) * step }));
  }
  return words;
}

async function transcribe(id: number, audio: Float32Array) {
  if (!asr) throw new Error("Model not loaded");
  const totalSec = audio.length / 16000;
  const base = { chunk_length_s: 30, stride_length_s: 5 };
  let out: { text: string; chunks?: Chunk[] };
  try {
    out = (await asr(audio, { ...base, return_timestamps: "word" })) as typeof out;
  } catch {
    // Some model exports lack cross-attention outputs needed for word timings.
    out = (await asr(audio, { ...base, return_timestamps: true })) as typeof out;
  }
  const words = chunksToWords(out.chunks ?? [{ text: out.text, timestamp: [0, totalSec] }], totalSec);
  self.postMessage({ type: "result", id, text: out.text.trim(), words });
}

self.onmessage = async (e: MessageEvent<InMsg>) => {
  const msg = e.data;
  try {
    if (msg.type === "load") await load(msg.model);
    else if (msg.type === "transcribe") await transcribe(msg.id, msg.audio);
  } catch (err) {
    self.postMessage({
      type: "error",
      id: msg.type === "transcribe" ? msg.id : undefined,
      error: err instanceof Error ? err.message : String(err),
    });
  }
};
