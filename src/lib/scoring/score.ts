// Turns a transcription + pitch track into per-sentence results and overall scores.
import { LONG_PAUSE_SECONDS, WPM_RANGE } from "../config";
import { hzToSemitones } from "../audio/pitch";
import type {
  EndingDirection,
  Level,
  MarkedWord,
  PitchTrack,
  ScoreResult,
  Scores,
  ScriptSentence,
  SentenceResult,
  Transcription,
} from "../types";
import { align } from "./align";
import { cleanWord, displayWords, isFiller, tokenize, type Token } from "./normalize";

interface ScriptWordRef {
  sentence: number; // position in the `sentences` argument
  word: number; // index within that sentence's display words
}

/**
 * Score a reading.
 * @param sentences script sentences that were read, each with its index in the full script
 */
export function scoreReading(
  sentences: { sentence: ScriptSentence; index: number }[],
  transcription: Transcription,
  pitch: PitchTrack | null,
): SentenceResult[] {
  // Script tokens with a global display-word index.
  const sentenceWords = sentences.map((s) => displayWords(s.sentence.text));
  const refs: ScriptWordRef[] = [];
  const flatWords: string[] = [];
  sentenceWords.forEach((ws, si) =>
    ws.forEach((w, wi) => {
      refs.push({ sentence: si, word: wi });
      flatWords.push(w);
    }),
  );
  const scriptTokens = tokenize(flatWords);

  // Transcript tokens; src indexes into transcription.words.
  const heardRaw = transcription.words.map((w) => w.text);
  const heardTokens = tokenize(heardRaw);

  const ops = align(scriptTokens, heardTokens);

  // Group ops by script display word.
  type Acc = { match: number[]; sub: number[]; del: number; total: number; scriptReduced: boolean };
  const acc: Acc[] = flatWords.map(() => ({ match: [], sub: [], del: 0, total: 0, scriptReduced: false }));
  scriptTokens.forEach((t) => {
    acc[t.src].total++;
    if (t.fromReduced) acc[t.src].scriptReduced = true;
  });
  // extras keyed by the global script display word they follow (-1 = before first)
  const extras = new Map<number, Set<number>>();
  let lastScriptWord = -1;
  for (const op of ops) {
    if (op.type === "ins") {
      const set = extras.get(lastScriptWord) ?? new Set<number>();
      set.add(heardTokens[op.j].src);
      extras.set(lastScriptWord, set);
      continue;
    }
    const src = scriptTokens[op.i].src;
    lastScriptWord = src;
    if (op.type === "match") acc[src].match.push(op.j);
    else if (op.type === "sub") acc[src].sub.push(op.j);
    else acc[src].del++;
  }

  // Heard display words that were consumed by a script word (so they aren't also shown as extras).
  const consumed = new Set<number>();
  acc.forEach((a) => [...a.match, ...a.sub].forEach((j) => consumed.add(heardTokens[j].src)));

  const timing = (tokenIdx: number[]) => {
    const srcs = [...new Set(tokenIdx.map((j) => heardTokens[j].src))];
    if (!srcs.length) return {};
    const ws = srcs.map((s) => transcription.words[s]);
    return { start: Math.min(...ws.map((w) => w.start)), end: Math.max(...ws.map((w) => w.end)) };
  };
  const heardText = (tokenIdx: number[]) =>
    [...new Set(tokenIdx.map((j) => heardTokens[j].src))].map((s) => cleanWord(heardRaw[s])).join(" ");

  const fullFormHeard = (tokenIdx: number[], tokens: Token[]) => tokenIdx.length > 0 && tokenIdx.every((j) => !tokens[j].fromReduced);

  const perSentence: MarkedWord[][] = sentences.map(() => []);
  const pushExtras = (after: number, si: number) => {
    const set = extras.get(after);
    if (!set) return;
    [...set]
      .filter((s) => !consumed.has(s))
      .sort((a, b) => a - b)
      .forEach((s) => {
        const w = transcription.words[s];
        perSentence[si].push({ text: cleanWord(w.text), mark: "extra", start: w.start, end: w.end });
      });
  };

  flatWords.forEach((word, g) => {
    const { sentence: si } = refs[g];
    if (g === 0) pushExtras(-1, si);
    const a = acc[g];
    let mw: MarkedWord;
    if (a.match.length === a.total && a.total > 0) {
      mw = { text: word, mark: "correct", ...timing(a.match) };
      if (a.scriptReduced && fullFormHeard(a.match, heardTokens)) mw.saidFullForm = true;
    } else if (a.del === a.total) {
      mw = { text: word, mark: isFiller(cleanWord(word)) ? "correct" : "missed" };
    } else {
      mw = { text: word, mark: "substituted", heard: heardText([...a.sub, ...a.match]), ...timing([...a.match, ...a.sub]) };
    }
    perSentence[si].push(mw);
    pushExtras(g, si);
  });

  return sentences.map((s, si) => buildSentence(s.index, s.sentence, perSentence[si], pitch));
}

function buildSentence(
  index: number,
  sentence: ScriptSentence,
  words: MarkedWord[],
  pitch: PitchTrack | null,
): SentenceResult {
  const timed = words.filter((w) => w.start !== undefined && w.end !== undefined) as (MarkedWord & {
    start: number;
    end: number;
  })[];
  const durationSec = timed.length ? Math.max(0, timed[timed.length - 1].end - timed[0].start) : 0;
  const longPauses: SentenceResult["longPauses"] = [];
  for (let k = 1; k < timed.length; k++) {
    const gap = timed[k].start - timed[k - 1].end;
    if (gap > LONG_PAUSE_SECONDS) longPauses.push({ afterWord: cleanWord(timed[k - 1].text), seconds: round(gap, 1) });
  }
  return {
    index,
    words,
    durationSec: round(durationSec, 2),
    spokenWordCount: words.filter((w) => w.mark !== "missed").length,
    longPauses,
    pitch: sentencePitch(sentence, timed, pitch),
  };
}

function framesIn(track: PitchTrack, start: number, end: number) {
  const a = Math.max(0, Math.floor(start / track.hop));
  const b = Math.min(track.f0.length, Math.ceil(end / track.hop));
  return { a, b };
}

function voicedSemitones(track: PitchTrack, start: number, end: number) {
  const { a, b } = framesIn(track, start, end);
  const out: number[] = [];
  for (let i = a; i < b; i++) if (track.f0[i] > 0) out.push(hzToSemitones(track.f0[i]));
  return out;
}

function sentencePitch(
  sentence: ScriptSentence,
  timed: (MarkedWord & { start: number; end: number })[],
  track: PitchTrack | null,
): SentenceResult["pitch"] {
  const base = { expected: sentence.intonation, stressHit: [] as string[], missedStress: [] as string[] };
  if (!track || !timed.length) return { ...base, rangeSemitones: null, actual: "unknown" };

  const spanStart = timed[0].start;
  const spanEnd = timed[timed.length - 1].end;
  const all = voicedSemitones(track, spanStart, spanEnd);
  if (all.length < 10) return { ...base, rangeSemitones: null, actual: "unknown" };

  const mean = all.reduce((s, v) => s + v, 0) / all.length;
  const std = Math.sqrt(all.reduce((s, v) => s + (v - mean) ** 2, 0) / all.length);
  const med = median(all);

  // Ending direction: last ~30% of the final script word's voiced frames vs. the sentence median.
  const lastWord = [...timed].reverse().find((w) => w.mark !== "extra") ?? timed[timed.length - 1];
  let tail = voicedSemitones(track, lastWord.start, lastWord.end);
  if (tail.length < 3) tail = voicedSemitones(track, Math.max(spanStart, spanEnd - 0.4), spanEnd);
  let actual: EndingDirection = "unknown";
  if (tail.length >= 3) {
    const t = tail.slice(Math.floor(tail.length * 0.7));
    const endMean = t.reduce((s, v) => s + v, 0) / t.length;
    const diff = endMean - med;
    actual = diff > 1.5 ? "rise" : diff < -1 ? "fall" : "flat";
  }

  // Stress: key words should be louder or higher than the sentence's average word.
  const peaks = timed
    .filter((w) => w.mark !== "extra")
    .map((w) => {
      const { a, b } = framesIn(track, w.start, w.end);
      let peakRms = 0;
      let peakSt = -Infinity;
      for (let i = a; i < b; i++) {
        if (track.rms[i] > peakRms) peakRms = track.rms[i];
        if (track.f0[i] > 0) peakSt = Math.max(peakSt, hzToSemitones(track.f0[i]));
      }
      return { word: cleanWord(w.text), peakRms, peakSt };
    });
  const avgRms = peaks.reduce((s, p) => s + p.peakRms, 0) / Math.max(1, peaks.length);
  const voicedPeaks = peaks.filter((p) => Number.isFinite(p.peakSt));
  const avgSt = voicedPeaks.reduce((s, p) => s + p.peakSt, 0) / Math.max(1, voicedPeaks.length);
  const used = new Set<number>();
  for (const sw of sentence.stress) {
    const target = cleanWord(sw.split(/\s+/)[0] ?? "");
    const k = peaks.findIndex((p, i) => !used.has(i) && p.word === target);
    if (k < 0) continue; // word missed or not timed: no judgement
    used.add(k);
    const p = peaks[k];
    const hit = p.peakRms >= avgRms * 1.1 || (Number.isFinite(p.peakSt) && p.peakSt >= avgSt + 1);
    (hit ? base.stressHit : base.missedStress).push(sw);
  }

  return { ...base, rangeSemitones: round(std, 1), actual };
}

/** Combine sentence results into overall scores. */
export function aggregate(sentences: SentenceResult[], level: Level, transcript: string): ScoreResult {
  const scriptWords = sentences.flatMap((s) => s.words.filter((w) => w.mark !== "extra"));
  const correct = scriptWords.filter((w) => w.mark === "correct").length;
  const sub = scriptWords.filter((w) => w.mark === "substituted").length;
  const accuracy = correct + sub ? (correct / (correct + sub)) * 100 : 0;
  const completeness = scriptWords.length ? ((correct + sub) / scriptWords.length) * 100 : 0;

  const duration = sentences.reduce((s, x) => s + x.durationSec, 0);
  const spoken = sentences.reduce((s, x) => s + x.spokenWordCount, 0);
  const wpm = duration > 0.5 ? (spoken / duration) * 60 : 0;
  const pauses = sentences.reduce((s, x) => s + x.longPauses.length, 0);
  const [lo, hi] = WPM_RANGE[level];
  const speedScore = wpm === 0 ? 0 : wpm < lo ? 100 - 2 * (lo - wpm) : wpm > hi ? 100 - 2 * (wpm - hi) : 100;
  const fluency = clamp(speedScore - 8 * pauses);

  // Intonation: range 40%, sentence endings 35%, stress 25% (re-weighted over available parts).
  const ranges = sentences.map((s) => s.pitch.rangeSemitones).filter((r): r is number => r !== null);
  const rangeScore = ranges.length ? clamp(((avg(ranges) - 1.5) / 2) * 100) : null;
  const endingScores = sentences
    .filter((s) => s.pitch.actual !== "unknown")
    .map((s) => {
      const { expected, actual } = s.pitch;
      if (actual === expected) return 100;
      if (actual === "flat") return expected === "fall" ? 60 : 30;
      return 0;
    });
  const endingScore = endingScores.length ? avg(endingScores) : null;
  const hits = sentences.reduce((s, x) => s + x.pitch.stressHit.length, 0);
  const misses = sentences.reduce((s, x) => s + x.pitch.missedStress.length, 0);
  const stressScore = hits + misses ? (hits / (hits + misses)) * 100 : null;
  const parts = [
    [rangeScore, 0.4],
    [endingScore, 0.35],
    [stressScore, 0.25],
  ].filter((p): p is [number, number] => p[0] !== null);
  const weight = parts.reduce((s, p) => s + p[1], 0);
  const intonation = weight ? parts.reduce((s, p) => s + p[0] * p[1], 0) / weight : 0;

  const scores: Scores = {
    accuracy: Math.round(accuracy),
    completeness: Math.round(completeness),
    wpm: Math.round(wpm),
    pauses,
    fluency: Math.round(fluency),
    intonation: Math.round(intonation),
    overall: Math.round(0.5 * accuracy + 0.2 * completeness + 0.15 * fluency + 0.15 * intonation),
  };
  return { transcript, sentences, scores };
}

/** Replace one sentence's result (sentence retry) and recompute scores. */
export function mergeRetry(prev: ScoreResult, retry: SentenceResult, level: Level): ScoreResult {
  const sentences = prev.sentences.map((s) => (s.index === retry.index ? retry : s));
  return aggregate(sentences, level, prev.transcript);
}

function clamp(v: number) {
  return Math.max(0, Math.min(100, v));
}
function avg(xs: number[]) {
  return xs.reduce((s, v) => s + v, 0) / xs.length;
}
function median(xs: number[]) {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
}
function round(v: number, d: number) {
  const f = 10 ** d;
  return Math.round(v * f) / f;
}
