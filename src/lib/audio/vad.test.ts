import { describe, expect, it } from "vitest";
import { resampleTo16k, Vad, type VadEvent } from "./vad";

const RATE = 16000;
const tone = (ms: number, amp = 0.2) => {
  const n = Math.round((RATE * ms) / 1000);
  return Float32Array.from({ length: n }, (_, i) => amp * Math.sin((2 * Math.PI * 220 * i) / RATE));
};
const silence = (ms: number) => new Float32Array(Math.round((RATE * ms) / 1000));

/** Feed in odd-sized chunks, like a real audio callback. */
function feed(vad: Vad, audio: Float32Array): VadEvent[] {
  const out: VadEvent[] = [];
  for (let i = 0; i < audio.length; i += 128) out.push(...vad.push(audio.slice(i, i + 128)));
  return out;
}

describe("Vad", () => {
  it("emits start, then one utterance after a second of silence", () => {
    const vad = new Vad(RATE);
    const events = [...feed(vad, silence(500)), ...feed(vad, tone(800)), ...feed(vad, silence(1200))];
    expect(events.map((e) => e.type)).toEqual(["start", "end"]);
    const end = events[1] as { samples: Float32Array };
    const secs = end.samples.length / RATE;
    // ~0.8s of speech + preroll + short tail, without the full second of silence.
    expect(secs).toBeGreaterThan(0.8);
    expect(secs).toBeLessThan(1.5);
  });

  it("keeps going through short pauses inside a sentence", () => {
    const vad = new Vad(RATE);
    const audio = [tone(500), silence(500), tone(500), silence(1100)];
    const events = audio.flatMap((a) => feed(vad, a));
    expect(events.filter((e) => e.type === "end")).toHaveLength(1);
  });

  it("discards a short click instead of sending it", () => {
    const vad = new Vad(RATE);
    const events = [...feed(vad, tone(100)), ...feed(vad, silence(1200))];
    expect(events.map((e) => e.type)).toEqual(["start", "discard"]);
  });

  it("ignores steady background hum", () => {
    const vad = new Vad(RATE);
    expect(feed(vad, tone(3000, 0.004))).toEqual([]);
  });

  it("reset() drops a half-finished utterance", () => {
    const vad = new Vad(RATE);
    feed(vad, tone(500));
    expect(vad.speaking).toBe(true);
    vad.reset();
    expect(vad.speaking).toBe(false);
    expect(feed(vad, silence(1200))).toEqual([]);
  });
});

describe("resampleTo16k", () => {
  it("converts 48 kHz to a third as many samples", () => {
    const out = resampleTo16k(new Float32Array(48000).fill(0.5), 48000);
    expect(out.length).toBe(16000);
    expect(out[100]).toBeCloseTo(0.5);
  });
});
