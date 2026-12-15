// American English pronunciation in IPA, from the CMU Pronouncing Dictionary (~135k words).
// Server-only: the dictionary is ~4.7 MB and must never be bundled into the browser.
import { dictionary } from "cmu-pronouncing-dictionary";

if (typeof window !== "undefined") {
  throw new Error("lib/pronounce must not be imported in the browser");
}

export type { PronouncedWord } from "./types";
import type { PronouncedWord } from "./types";

// ARPAbet → IPA (General American). AH and ER differ by stress.
const VOWELS: Record<string, string> = {
  AA: "ɑ", AE: "æ", AH: "ʌ", AO: "ɔ", AW: "aʊ", AY: "aɪ", EH: "ɛ", ER: "ɝ",
  EY: "eɪ", IH: "ɪ", IY: "i", OW: "oʊ", OY: "ɔɪ", UH: "ʊ", UW: "u",
};
const UNSTRESSED: Record<string, string> = { AH: "ə", ER: "ɚ" };
const CONSONANTS: Record<string, string> = {
  B: "b", CH: "tʃ", D: "d", DH: "ð", F: "f", G: "ɡ", HH: "h", JH: "dʒ", K: "k", L: "l",
  M: "m", N: "n", NG: "ŋ", P: "p", R: "r", S: "s", SH: "ʃ", T: "t", TH: "θ", V: "v",
  W: "w", Y: "j", Z: "z", ZH: "ʒ",
};

// Consonant clusters that can start an English syllable (used to place stress marks).
const ONSETS = new Set([
  "P R", "P L", "B R", "B L", "T R", "D R", "K R", "K L", "G R", "G L", "F R", "F L", "TH R", "SH R",
  "S P", "S T", "S K", "S M", "S N", "S L", "S W", "T W", "K W", "D W", "G W", "TH W",
  "P Y", "B Y", "K Y", "F Y", "M Y", "V Y", "HH Y",
  "S P R", "S T R", "S K R", "S P L", "S K W", "S K Y", "S P Y",
]);

/** How many of `consonants` (the ones before a vowel) start that vowel's syllable. */
function onsetLength(consonants: string[], wordStart: boolean): number {
  if (wordStart) return consonants.length;
  for (let n = Math.min(3, consonants.length); n >= 2; n--) {
    if (ONSETS.has(consonants.slice(-n).join(" "))) return n;
  }
  return Math.min(1, consonants.length);
}

/** Convert one ARPAbet pronunciation ("G AA1 N AH0") to IPA ("ˈɡɑnə"). */
export function arpabetToIpa(arpabet: string, { markSingleSyllable = false } = {}): string {
  const phones = arpabet.trim().split(/\s+/);
  const vowelCount = phones.filter((p) => /\d$/.test(p)).length;
  const out: string[] = [];
  let pending: string[] = []; // consonants since the last vowel (ARPAbet)
  let seenVowel = false;

  for (const p of phones) {
    const m = p.match(/^([A-Z]+)(\d)?$/);
    if (!m) continue;
    const [, base, stress] = m;
    if (stress === undefined) {
      pending.push(base);
      continue;
    }
    // A vowel: emit the consonants before it, with the stress mark at the start of its syllable.
    const onset = onsetLength(pending, !seenVowel);
    const coda = pending.slice(0, pending.length - onset);
    const head = pending.slice(pending.length - onset);
    out.push(...coda.map((c) => CONSONANTS[c] ?? ""));
    const mark =
      vowelCount > 1 || markSingleSyllable ? (stress === "1" ? "ˈ" : stress === "2" && vowelCount > 1 ? "ˌ" : "") : "";
    out.push(mark, ...head.map((c) => CONSONANTS[c] ?? ""));
    out.push(stress === "0" && UNSTRESSED[base] ? UNSTRESSED[base] : (VOWELS[base] ?? ""));
    pending = [];
    seenVowel = true;
  }
  out.push(...pending.map((c) => CONSONANTS[c] ?? ""));
  return out.join("");
}

/** Split a word or phrase into dictionary words ("binge-watch" → binge, watch). */
function words(text: string): string[] {
  return text
    .replace(/[‘’`]/g, "'")
    .toLowerCase()
    .split(/[\s\-–—/]+/)
    // Keep apostrophes: they matter ("goin'", "'cause", "y'know").
    .map((w) => w.replace(/^[^a-z0-9']+|[^a-z0-9']+$/g, ""))
    .filter((w) => /[a-z0-9]/.test(w));
}

function lookup(word: string): string | undefined {
  // "goin'" → "going", "nothin'" → "nothing" (checked first: "goin" alone is a surname).
  if (word.endsWith("in'")) {
    const g = dictionary[`${word.slice(0, -1)}g`];
    if (g) return g;
  }
  // Then as written, then without quote marks around it ('hello').
  return dictionary[word] ?? dictionary[word.replace(/^'+|'+$/g, "")];
}

/**
 * Pronunciation of a word or short phrase, word by word. Stress marks are shown on every
 * word of a phrase (stress matters in phrases like "hang OUT"), but not on a single
 * one-syllable word on its own. Returns [] for empty input or phrases over 8 words.
 */
export function pronounce(text: string): PronouncedWord[] {
  const ws = words(text);
  if (!ws.length || ws.length > 8) return [];
  return ws.map((word) => {
    const arpabet = lookup(word);
    return { word, ipa: arpabet ? arpabetToIpa(arpabet, { markSingleSyllable: ws.length > 1 }) : null };
  });
}
