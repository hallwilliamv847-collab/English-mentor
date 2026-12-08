// Text normalization so casual and full forms compare equal (gonna == going to, I'm == I am).

export interface Token {
  norm: string;
  /** Index of the display word this token came from. */
  src: number;
  /** True when this token came from expanding a reduced form or contraction. */
  fromReduced: boolean;
}

const REDUCED: Record<string, string> = {
  gonna: "going to",
  wanna: "want to",
  gotta: "got to",
  kinda: "kind of",
  sorta: "sort of",
  "'cause": "because",
  cuz: "because",
  coz: "because",
  cos: "because",
  "y'know": "you know",
  lemme: "let me",
  gimme: "give me",
  dunno: "do not know",
  outta: "out of",
  lotta: "lot of",
  tryna: "trying to",
  hafta: "have to",
  gotcha: "got you",
  "c'mon": "come on",
  "'em": "them",
  "ain't": "is not",
  "y'all": "you all",
  whatcha: "what are you",
  wassup: "what is up",
  "won't": "will not",
  "can't": "can not",
  cannot: "can not",
  "shan't": "shall not",
  "let's": "let us",
};

const IS_PRONOUNS = new Set(["it", "that", "what", "there", "here", "he", "she", "who", "where", "how", "this"]);

const FILLERS = new Set(["um", "uh", "er", "erm", "hmm", "mm", "uhh", "umm"]);
export function isFiller(word: string) {
  return FILLERS.has(word);
}

/** Words treated as equal (recognizer spelling variants). */
const SYNONYMS: string[][] = [
  ["would", "had"],
  ["okay", "ok"],
  ["yeah", "yea"],
  ["alright", "allright"],
  ["til", "till", "until"],
];
const SYN = new Map<string, number>();
SYNONYMS.forEach((group, i) => group.forEach((w) => SYN.set(w, i)));

const ONES = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen"];
const TENS = ["", "", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"];

export function numberToWords(n: number): string {
  if (!Number.isFinite(n) || n < 0 || n > 999_999) return String(n);
  if (n < 20) return ONES[n];
  if (n < 100) return TENS[Math.floor(n / 10)] + (n % 10 ? " " + ONES[n % 10] : "");
  if (n < 1000) return ONES[Math.floor(n / 100)] + " hundred" + (n % 100 ? " " + numberToWords(n % 100) : "");
  return numberToWords(Math.floor(n / 1000)) + " thousand" + (n % 1000 ? " " + numberToWords(n % 1000) : "");
}

/** Lowercase, unify apostrophes, strip surrounding punctuation (keeps internal/leading apostrophes). */
export function cleanWord(raw: string): string {
  let w = raw.toLowerCase().replace(/[‘’`´]/g, "'");
  w = w.replace(/^[^a-z0-9']+|[^a-z0-9']+$/g, "");
  // Strip quote-style apostrophes unless they form a known leading contraction ('cause, 'em).
  if (w.startsWith("'") && !REDUCED[w]) w = w.replace(/^'+/, "");
  w = w.replace(/'+$/, (m) => (w.endsWith("in'") ? m : ""));
  return w;
}

/** Expand one cleaned word into normalized tokens. */
export function expandWord(w: string): { words: string[]; reduced: boolean } {
  if (!w) return { words: [], reduced: false };
  if (REDUCED[w]) return { words: REDUCED[w].split(" "), reduced: true };
  if (/^\d+$/.test(w)) return { words: numberToWords(Number(w)).split(" "), reduced: false };
  let m: RegExpMatchArray | null;
  if ((m = w.match(/^(.+)n't$/))) return { words: [m[1], "not"], reduced: true };
  if ((m = w.match(/^(.+)'m$/))) return { words: [m[1], "am"], reduced: true };
  if ((m = w.match(/^(.+)'re$/))) return { words: [m[1], "are"], reduced: true };
  if ((m = w.match(/^(.+)'ve$/))) return { words: [m[1], "have"], reduced: true };
  if ((m = w.match(/^(.+)'ll$/))) return { words: [m[1], "will"], reduced: true };
  if ((m = w.match(/^(.+)'d$/))) return { words: [m[1], "would"], reduced: true };
  if ((m = w.match(/^(.+)'s$/)) && IS_PRONOUNS.has(m[1])) return { words: [m[1], "is"], reduced: true };
  // "talkin'" → "talking"
  if ((m = w.match(/^(.+)in'$/))) return { words: [m[1] + "ing"], reduced: true };
  return { words: [w], reduced: false };
}

/** Split text into display words (punctuation kept for display). Hyphens split words. */
export function displayWords(text: string): string[] {
  return text
    .replace(/[—–]/g, " ")
    .split(/\s+/)
    .flatMap((w) => (/[a-z]-[a-z]/i.test(w) ? w.split("-") : [w]))
    .filter((w) => cleanWord(w).length > 0);
}

/** Normalize a list of display words into comparison tokens. */
export function tokenize(words: string[]): Token[] {
  const out: Token[] = [];
  words.forEach((raw, src) => {
    const { words: parts, reduced } = expandWord(cleanWord(raw));
    parts.forEach((norm) => out.push({ norm, src, fromReduced: reduced }));
  });
  return out;
}

function editDistance(a: string, b: string): number {
  if (Math.abs(a.length - b.length) > 1) return 2;
  const dp = Array.from({ length: a.length + 1 }, (_, i) => [i, ...new Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) dp[0][j] = j;
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++)
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return dp[a.length][b.length];
}

/** Are two normalized tokens the same word (allowing recognizer spelling noise)? */
export function sameWord(a: string, b: string): boolean {
  if (a === b) return true;
  const sa = SYN.get(a);
  if (sa !== undefined && sa === SYN.get(b)) return true;
  if (a.length >= 4 && b.length >= 4 && editDistance(a, b) <= 1) return true;
  return false;
}
