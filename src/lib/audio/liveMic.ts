"use client";
// Always-on microphone for hands-free voice chat: streams raw samples to a callback.
// Uses an AudioWorklet (loaded from an inline module) so capture stays off the UI thread's timers.

const WORKLET = `
class EmMicTap extends AudioWorkletProcessor {
  process(inputs) {
    const ch = inputs[0] && inputs[0][0];
    if (ch) this.port.postMessage(ch.slice(0));
    return true;
  }
}
registerProcessor("em-mic-tap", EmMicTap);
`;

export class LiveMic {
  private stream: MediaStream | null = null;
  private ctx: AudioContext | null = null;
  private node: AudioWorkletNode | null = null;

  get sampleRate() {
    return this.ctx?.sampleRate ?? 48000;
  }

  get running() {
    return this.ctx !== null;
  }

  async start(onSamples: (chunk: Float32Array) => void) {
    if (this.ctx) return;
    this.stream = await navigator.mediaDevices.getUserMedia({
      // Echo cancellation helps keep the partner's voice (speakers) out of the mic.
      audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true },
    });
    const ctx = new AudioContext();
    this.ctx = ctx;
    const url = URL.createObjectURL(new Blob([WORKLET], { type: "application/javascript" }));
    try {
      await ctx.audioWorklet.addModule(url);
    } finally {
      URL.revokeObjectURL(url);
    }
    const src = ctx.createMediaStreamSource(this.stream);
    const node = new AudioWorkletNode(ctx, "em-mic-tap");
    node.port.onmessage = (e: MessageEvent<Float32Array>) => onSamples(e.data);
    // Route through a muted gain so the graph keeps pulling audio without playing it back.
    const mute = ctx.createGain();
    mute.gain.value = 0;
    src.connect(node).connect(mute).connect(ctx.destination);
    this.node = node;
    if (ctx.state === "suspended") await ctx.resume();
  }

  stop() {
    this.node?.port.close();
    this.node?.disconnect();
    this.stream?.getTracks().forEach((t) => t.stop());
    this.ctx?.close().catch(() => {});
    this.node = null;
    this.stream = null;
    this.ctx = null;
  }
}
