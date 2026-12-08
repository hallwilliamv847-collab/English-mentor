"use client";
// Microphone capture → 16 kHz mono Float32Array, with a live level callback.

export const TARGET_RATE = 16000;

export class Recorder {
  private stream: MediaStream | null = null;
  private media: MediaRecorder | null = null;
  private chunks: Blob[] = [];
  private ctx: AudioContext | null = null;
  private raf = 0;

  constructor(private onLevel?: (level: number) => void) {}

  get recording() {
    return this.media?.state === "recording";
  }

  async start() {
    this.stream = await navigator.mediaDevices.getUserMedia({
      audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true },
    });
    this.chunks = [];
    this.media = new MediaRecorder(this.stream);
    this.media.ondataavailable = (e) => e.data.size && this.chunks.push(e.data);
    this.media.start(250);

    if (this.onLevel) {
      this.ctx = new AudioContext();
      const src = this.ctx.createMediaStreamSource(this.stream);
      const analyser = this.ctx.createAnalyser();
      analyser.fftSize = 1024;
      src.connect(analyser);
      const buf = new Float32Array(analyser.fftSize);
      const tick = () => {
        analyser.getFloatTimeDomainData(buf);
        let s = 0;
        for (const v of buf) s += v * v;
        this.onLevel?.(Math.min(1, Math.sqrt(s / buf.length) * 6));
        this.raf = requestAnimationFrame(tick);
      };
      tick();
    }
  }

  /** Stop and return 16 kHz mono samples. */
  async stop(): Promise<Float32Array> {
    const media = this.media;
    if (!media) return new Float32Array();
    const done = new Promise<void>((r) => (media.onstop = () => r()));
    if (media.state !== "inactive") media.stop();
    await done;
    this.cleanup();
    const blob = new Blob(this.chunks, { type: media.mimeType });
    return decodeTo16k(await blob.arrayBuffer());
  }

  cancel() {
    if (this.media && this.media.state !== "inactive") this.media.stop();
    this.cleanup();
  }

  private cleanup() {
    cancelAnimationFrame(this.raf);
    this.onLevel?.(0);
    this.stream?.getTracks().forEach((t) => t.stop());
    this.ctx?.close().catch(() => {});
    this.stream = null;
    this.ctx = null;
  }
}

export async function decodeTo16k(data: ArrayBuffer): Promise<Float32Array> {
  const ctx = new AudioContext({ sampleRate: TARGET_RATE });
  try {
    const audio = await ctx.decodeAudioData(data);
    if (audio.numberOfChannels === 1) return audio.getChannelData(0).slice();
    const a = audio.getChannelData(0);
    const b = audio.getChannelData(1);
    const out = new Float32Array(a.length);
    for (let i = 0; i < a.length; i++) out[i] = (a[i] + b[i]) / 2;
    return out;
  } finally {
    ctx.close().catch(() => {});
  }
}

/** Play back 16 kHz samples (mic check). */
export async function playSamples(samples: Float32Array) {
  const ctx = new AudioContext({ sampleRate: TARGET_RATE });
  const buf = ctx.createBuffer(1, samples.length, TARGET_RATE);
  buf.copyToChannel(new Float32Array(samples), 0);
  const src = ctx.createBufferSource();
  src.buffer = buf;
  src.connect(ctx.destination);
  src.start();
  await new Promise((r) => (src.onended = r));
  await ctx.close();
}

/** Seconds of audio louder than a small threshold — used to reject silent recordings. */
export function voicedSeconds(samples: Float32Array) {
  const frame = 160;
  let voiced = 0;
  for (let i = 0; i + frame <= samples.length; i += frame) {
    let s = 0;
    for (let k = 0; k < frame; k++) s += samples[i + k] * samples[i + k];
    if (Math.sqrt(s / frame) > 0.01) voiced++;
  }
  return (voiced * frame) / TARGET_RATE;
}
