// Pitch (F0) and loudness tracking. Pure functions so they can run in a worker and be unit tested.
import type { PitchTrack } from "../types";

const MIN_HZ = 70;
const MAX_HZ = 400;

/**
 * Estimate F0 every 10 ms using normalized autocorrelation on audio downsampled to 8 kHz.
 * @param audio mono samples
 * @param sampleRate input sample rate (16000 expected)
 */
export function trackPitch(audio: Float32Array, sampleRate = 16000): PitchTrack {
  // Downsample by an integer factor to ~8 kHz with a simple averaging low-pass.
  const factor = Math.max(1, Math.round(sampleRate / 8000));
  const sr = sampleRate / factor;
  const n = Math.floor(audio.length / factor);
  const x = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    let s = 0;
    for (let k = 0; k < factor; k++) s += audio[i * factor + k];
    x[i] = s / factor;
  }

  const hopSamples = Math.round(sr * 0.01);
  const win = Math.round(sr * 0.032);
  const minLag = Math.floor(sr / MAX_HZ);
  const maxLag = Math.ceil(sr / MIN_HZ);
  const frames = Math.max(0, Math.floor((n - win - maxLag) / hopSamples));

  const rms: number[] = new Array(frames);
  const f0: number[] = new Array(frames).fill(0);
  let maxRms = 0;

  for (let f = 0; f < frames; f++) {
    const off = f * hopSamples;
    let e = 0;
    for (let i = 0; i < win; i++) e += x[off + i] * x[off + i];
    rms[f] = Math.sqrt(e / win);
    if (rms[f] > maxRms) maxRms = rms[f];
  }

  const silence = Math.max(0.005, maxRms * 0.08);
  const corr = new Float32Array(maxLag + 1);

  for (let f = 0; f < frames; f++) {
    if (rms[f] < silence) continue;
    const off = f * hopSamples;
    let best = -1;
    let bestLag = 0;
    for (let lag = minLag; lag <= maxLag; lag++) {
      let num = 0;
      let e1 = 0;
      let e2 = 0;
      for (let i = 0; i < win; i++) {
        const a = x[off + i];
        const b = x[off + i + lag];
        num += a * b;
        e1 += a * a;
        e2 += b * b;
      }
      const c = num / (Math.sqrt(e1 * e2) + 1e-9);
      corr[lag] = c;
      if (c > best) {
        best = c;
        bestLag = lag;
      }
    }
    // Prefer the shortest lag whose correlation is close to the best (avoids octave errors).
    for (let lag = minLag; lag < bestLag; lag++) {
      if (corr[lag] > best * 0.9 && corr[lag] >= corr[lag - 1] && corr[lag] >= corr[lag + 1]) {
        bestLag = lag;
        best = corr[lag];
        break;
      }
    }
    if (best < 0.55) continue;
    // Parabolic interpolation around the peak.
    let lag = bestLag;
    if (bestLag > minLag && bestLag < maxLag) {
      const a = corr[bestLag - 1];
      const b = corr[bestLag];
      const c = corr[bestLag + 1];
      const d = a - 2 * b + c;
      if (d !== 0) lag = bestLag + (0.5 * (a - c)) / d;
    }
    f0[f] = sr / lag;
  }

  return { hop: 0.01, f0: medianFilter(f0, 5), rms };
}

/** Median filter that keeps unvoiced (0) frames unvoiced. */
export function medianFilter(values: number[], size: number): number[] {
  const half = Math.floor(size / 2);
  return values.map((v, i) => {
    if (v === 0) return 0;
    const w: number[] = [];
    for (let k = i - half; k <= i + half; k++) if (values[k] > 0) w.push(values[k]);
    w.sort((a, b) => a - b);
    return w[Math.floor(w.length / 2)];
  });
}

export function hzToSemitones(hz: number) {
  return 12 * Math.log2(hz / 100);
}
