/// <reference lib="webworker" />
import { trackPitch } from "../lib/audio/pitch";

self.onmessage = (e: MessageEvent<{ id: number; audio: Float32Array; sampleRate: number }>) => {
  const { id, audio, sampleRate } = e.data;
  try {
    const track = trackPitch(audio, sampleRate);
    self.postMessage({ id, track });
  } catch (err) {
    self.postMessage({ id, error: String(err) });
  }
};
