// Voice activity detection for hands-free voice chat: finds where the learner starts and
// stops talking in a live mic stream. Pure logic (no browser APIs) so it can be unit tested.

export interface VadOptions {
  /** Speech shorter than this is ignored (coughs, clicks, "uh"). */
  minSpeechMs: number;
  /** Silence that ends a turn. */
  endSilenceMs: number;
  /** Audio kept from just before speech was detected, so the first word isn't clipped. */
  prerollMs: number;
  /** Trailing silence kept at the end of an utterance. */
  tailMs: number;
  /** Hard cap on one utterance. */
  maxMs: number;
  /** Lowest RMS level that can count as speech. */
  minThreshold: number;
}

export const DEFAULT_VAD: VadOptions = {
  minSpeechMs: 300,
  endSilenceMs: 1000,
  prerollMs: 300,
  tailMs: 250,
  maxMs: 30_000,
  minThreshold: 0.012,
};

export type VadEvent = { type: "start" } | { type: "end"; samples: Float32Array } | { type: "discard" };

const FRAME_MS = 20;
/** Consecutive loud frames needed before we call it speech. */
const START_FRAMES = 3;

export class Vad {
  readonly frameSize: number;
  private opts: VadOptions;
  private pending = new Float32Array(0);
  private preroll: Float32Array[] = [];
  private utterance: Float32Array[] = [];
  private inSpeech = false;
  private loudRun = 0;
  private voicedFrames = 0;
  private silentFrames = 0;
  private noise = 0.005;

  constructor(
    readonly sampleRate: number,
    opts: Partial<VadOptions> = {},
  ) {
    this.opts = { ...DEFAULT_VAD, ...opts };
    this.frameSize = Math.max(1, Math.round((sampleRate * FRAME_MS) / 1000));
  }

  /** Speech threshold, adapted to the room's background noise. */
  get threshold() {
    return Math.max(this.opts.minThreshold, this.noise * 3);
  }

  get speaking() {
    return this.inSpeech;
  }

  /** Forget any partial utterance (e.g. while the partner is talking). Keeps the noise estimate. */
  reset() {
    this.pending = new Float32Array(0);
    this.preroll = [];
    this.utterance = [];
    this.inSpeech = false;
    this.loudRun = 0;
    this.voicedFrames = 0;
    this.silentFrames = 0;
  }

  /** Feed raw samples (any chunk size). Returns the events they caused, in order. */
  push(chunk: Float32Array): VadEvent[] {
    const events: VadEvent[] = [];
    const data = new Float32Array(this.pending.length + chunk.length);
    data.set(this.pending);
    data.set(chunk, this.pending.length);
    let i = 0;
    for (; i + this.frameSize <= data.length; i += this.frameSize) {
      const ev = this.frame(data.slice(i, i + this.frameSize));
      if (ev) events.push(ev);
    }
    this.pending = data.slice(i);
    return events;
  }

  private frame(f: Float32Array): VadEvent | null {
    let s = 0;
    for (const v of f) s += v * v;
    const rms = Math.sqrt(s / f.length);
    const loud = rms > this.threshold;
    const framesFor = (ms: number) => Math.ceil(ms / FRAME_MS);

    if (!this.inSpeech) {
      // Track background noise only while nobody is talking.
      if (!loud) this.noise = this.noise * 0.95 + rms * 0.05;
      this.preroll.push(f);
      const keep = framesFor(this.opts.prerollMs) + START_FRAMES;
      if (this.preroll.length > keep) this.preroll.shift();
      this.loudRun = loud ? this.loudRun + 1 : 0;
      if (this.loudRun >= START_FRAMES) {
        this.inSpeech = true;
        this.utterance = this.preroll;
        this.preroll = [];
        this.voicedFrames = this.loudRun;
        this.silentFrames = 0;
        return { type: "start" };
      }
      return null;
    }

    this.utterance.push(f);
    if (loud) {
      this.voicedFrames++;
      this.silentFrames = 0;
    } else {
      this.silentFrames++;
    }

    const tooLong = this.utterance.length >= framesFor(this.opts.maxMs);
    if (this.silentFrames < framesFor(this.opts.endSilenceMs) && !tooLong) return null;

    // Turn over: drop most of the trailing silence, keep a short natural tail.
    const dropFrames = Math.max(0, this.silentFrames - framesFor(this.opts.tailMs));
    const frames = this.utterance.slice(0, this.utterance.length - dropFrames);
    const enoughSpeech = this.voicedFrames * FRAME_MS >= this.opts.minSpeechMs;
    this.reset();
    if (!enoughSpeech) return { type: "discard" };
    return { type: "end", samples: concat(frames) };
  }
}

function concat(parts: Float32Array[]) {
  const out = new Float32Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

/** Resample mono audio (e.g. 48 kHz mic) to 16 kHz for Whisper, averaging to avoid aliasing. */
export function resampleTo16k(samples: Float32Array, fromRate: number): Float32Array {
  const to = 16000;
  if (fromRate === to) return samples.slice();
  const ratio = fromRate / to;
  const out = new Float32Array(Math.floor(samples.length / ratio));
  for (let i = 0; i < out.length; i++) {
    const start = i * ratio;
    const end = Math.min(samples.length, start + Math.max(1, ratio));
    let sum = 0;
    let n = 0;
    for (let k = Math.floor(start); k < end; k++) {
      sum += samples[k];
      n++;
    }
    out[i] = n ? sum / n : 0;
  }
  return out;
}
