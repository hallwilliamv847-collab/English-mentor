import { describe, expect, it } from "vitest";
import { trackPitch } from "../audio/pitch";
import type { PitchTrack, ScriptSentence, Transcription } from "../types";
import { aggregate, mergeRetry, scoreReading } from "./score";
import { cleanWord, displayWords, expandWord, sameWord, tokenize } from "./normalize";

function transcript(text: string, wordSec = 0.35, gapAfter: Record<number, number> = {}): Transcription {
  let t = 0;
  const words = text.split(/\s+/).map((w, i) => {
    const start = t;
    t += wordSec;
    const end = t;
    t += gapAfter[i] ?? 0.05;
    return { text: w, start, end };
  });
  return { text, words };
}

const S = (text: string, intonation: "rise" | "fall" = "fall", stress: string[] = []): ScriptSentence => ({
  text,
  intonation,
  stress,
});

describe("normalize", () => {
  it("cleans punctuation and curly apostrophes", () => {
    expect(cleanWord("“Hey,")).toBe("hey");
    expect(cleanWord("I’m")).toBe("i'm");
    expect(cleanWord("'cause")).toBe("'cause");
    expect(cleanWord("'hello'")).toBe("hello");
  });

  it("expands reduced forms and contractions", () => {
    expect(expandWord("gonna").words).toEqual(["going", "to"]);
    expect(expandWord("i'm").words).toEqual(["i", "am"]);
    expect(expandWord("don't").words).toEqual(["do", "not"]);
    expect(expandWord("can't").words).toEqual(["can", "not"]);
    expect(expandWord("it's").words).toEqual(["it", "is"]);
    expect(expandWord("john's").words).toEqual(["john's"]);
    expect(expandWord("22").words).toEqual(["twenty", "two"]);
  });

  it("splits hyphenated words", () => {
    expect(displayWords("It's super laid-back — y'know?")).toEqual(["It's", "super", "laid", "back", "y'know?"]);
  });

  it("matches near spellings", () => {
    expect(sameWord("really", "realy")).toBe(true);
    expect(sameWord("think", "sink")).toBe(false);
    expect(sameWord("okay", "ok")).toBe(true);
  });

  it("gonna and going to produce the same tokens", () => {
    expect(tokenize(["gonna"]).map((t) => t.norm)).toEqual(tokenize(["going", "to"]).map((t) => t.norm));
  });
});

describe("scoreReading", () => {
  it("marks a perfect reading correct", () => {
    const [r] = scoreReading([{ sentence: S("I'm gonna grab a coffee."), index: 0 }], transcript("I'm gonna grab a coffee."), null);
    expect(r.words.map((w) => w.mark)).toEqual(["correct", "correct", "correct", "correct", "correct"]);
    expect(r.words.some((w) => w.saidFullForm)).toBe(false);
  });

  it("accepts full forms but flags them", () => {
    const [r] = scoreReading([{ sentence: S("I'm gonna grab a coffee."), index: 0 }], transcript("I am going to grab a coffee"), null);
    expect(r.words.every((w) => w.mark === "correct")).toBe(true);
    expect(r.words.filter((w) => w.saidFullForm).map((w) => w.text)).toEqual(["I'm", "gonna"]);
  });

  it("detects substitutions, misses and extras", () => {
    const [r] = scoreReading(
      [{ sentence: S("I think it's really cool"), index: 0 }],
      transcript("I sink it's like really"),
      null,
    );
    const byText = Object.fromEntries(r.words.map((w) => [w.text, w]));
    expect(byText["think"].mark).toBe("substituted");
    expect(byText["think"].heard).toBe("sink");
    expect(byText["cool"].mark).toBe("missed");
    expect(r.words.find((w) => w.mark === "extra")?.text).toBe("like");
  });

  it("treats a missing filler as fine", () => {
    const [r] = scoreReading([{ sentence: S("Um, I dunno"), index: 0 }], transcript("I dunno"), null);
    expect(r.words.every((w) => w.mark === "correct")).toBe(true);
  });

  it("finds long pauses and computes wpm", () => {
    const sentences = scoreReading(
      [{ sentence: S("So yeah I was like totally lost"), index: 0 }],
      transcript("So yeah I was like totally lost", 0.3, { 2: 1.2 }),
      null,
    );
    expect(sentences[0].longPauses).toHaveLength(1);
    expect(sentences[0].longPauses[0].afterWord).toBe("i");
    const res = aggregate(sentences, "intermediate", "");
    expect(res.scores.accuracy).toBe(100);
    expect(res.scores.completeness).toBe(100);
    expect(res.scores.pauses).toBe(1);
    expect(res.scores.wpm).toBeGreaterThan(0);
  });

  it("splits a multi-sentence reading by sentence", () => {
    const sentences = scoreReading(
      [
        { sentence: S("Hey what's up?"), index: 0 },
        { sentence: S("Not much, just chilling."), index: 1 },
      ],
      transcript("Hey what's up not much just chilling"),
      null,
    );
    expect(sentences.map((s) => s.words.length)).toEqual([3, 4]);
  });

  it("merges a sentence retry", () => {
    const sents = [
      { sentence: S("I think so."), index: 0 },
      { sentence: S("Sounds good."), index: 1 },
    ];
    const first = aggregate(scoreReading(sents, transcript("I sink so sounds good"), null), "beginner", "");
    expect(first.scores.accuracy).toBeLessThan(100);
    const [retry] = scoreReading([sents[0]], transcript("I think so"), null);
    const merged = mergeRetry(first, retry, "beginner");
    expect(merged.scores.accuracy).toBe(100);
  });
});

describe("intonation", () => {
  // Build a synthetic pitch track: flat 150 Hz, then a rise or fall over the last word.
  function track(totalSec: number, ending: "rise" | "fall" | "flat"): PitchTrack {
    const n = Math.round(totalSec / 0.01);
    const f0: number[] = [];
    for (let i = 0; i < n; i++) {
      const t = i / n;
      let hz = 150 + 25 * Math.sin(i / 7); // some natural movement
      if (t > 0.75) hz = ending === "rise" ? 150 + 120 * (t - 0.75) * 4 : ending === "fall" ? 150 - 60 * (t - 0.75) * 4 : 150;
      f0.push(hz);
    }
    return { hop: 0.01, f0, rms: f0.map(() => 0.1) };
  }

  it("detects rising and falling endings", () => {
    const tr = transcript("are you coming tonight");
    const total = tr.words[tr.words.length - 1].end;
    const [rise] = scoreReading([{ sentence: S("Are you coming tonight?", "rise"), index: 0 }], tr, track(total, "rise"));
    expect(rise.pitch.actual).toBe("rise");
    const [fall] = scoreReading([{ sentence: S("Are you coming tonight?", "rise"), index: 0 }], tr, track(total, "fall"));
    expect(fall.pitch.actual).toBe("fall");
    const res = aggregate([rise], "intermediate", "");
    const res2 = aggregate([fall], "intermediate", "");
    expect(res.scores.intonation).toBeGreaterThan(res2.scores.intonation);
  });
});

describe("trackPitch", () => {
  it("finds the frequency of a pure tone", () => {
    const sr = 16000;
    const audio = new Float32Array(sr); // 1 s at 200 Hz
    for (let i = 0; i < audio.length; i++) audio[i] = 0.5 * Math.sin((2 * Math.PI * 200 * i) / sr);
    const t = trackPitch(audio, sr);
    const voiced = t.f0.filter((f) => f > 0);
    expect(voiced.length).toBeGreaterThan(50);
    const med = voiced.sort((a, b) => a - b)[Math.floor(voiced.length / 2)];
    expect(med).toBeGreaterThan(190);
    expect(med).toBeLessThan(210);
  });

  it("returns unvoiced frames for silence", () => {
    const t = trackPitch(new Float32Array(16000), 16000);
    expect(t.f0.every((f) => f === 0)).toBe(true);
  });
});
