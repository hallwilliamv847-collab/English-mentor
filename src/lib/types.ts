export type Level = "beginner" | "intermediate" | "advanced";

export type CoachCategory =
  | "pronunciation"
  | "intonation"
  | "rhythm_fluency"
  | "tone"
  | "grammar"
  | "wording";

export type PhraseKind = "slang" | "idiom" | "reduced_form" | "phrasal_verb";

export interface ScriptSentence {
  text: string;
  intonation: "rise" | "fall";
  stress: string[];
}

export interface ScriptPhrase {
  text: string;
  meaning: string;
  kind: PhraseKind;
}

export interface Script {
  title: string;
  sentences: ScriptSentence[];
  phrases: ScriptPhrase[];
}

// ---------- Audio analysis ----------

export interface TimedWord {
  text: string;
  start: number; // seconds
  end: number; // seconds
}

export interface Transcription {
  text: string;
  words: TimedWord[];
}

export interface PitchTrack {
  hop: number; // seconds between frames
  f0: number[]; // Hz, 0 = unvoiced
  rms: number[];
}

// ---------- Scoring ----------

export type WordMark = "correct" | "substituted" | "missed" | "extra";

export interface MarkedWord {
  text: string; // display text (script word, or heard word for extras)
  mark: WordMark;
  heard?: string; // what Whisper heard (substitutions)
  start?: number;
  end?: number;
  saidFullForm?: boolean; // script had a reduced form, user said the full form
}

export type EndingDirection = "rise" | "fall" | "flat" | "unknown";

export interface SentenceResult {
  index: number;
  words: MarkedWord[];
  durationSec: number; // speaking time for this sentence
  spokenWordCount: number;
  longPauses: { afterWord: string; seconds: number }[];
  pitch: {
    rangeSemitones: number | null;
    expected: "rise" | "fall";
    actual: EndingDirection;
    stressHit: string[];
    missedStress: string[];
  };
}

export interface Scores {
  accuracy: number;
  completeness: number;
  wpm: number;
  pauses: number;
  fluency: number;
  intonation: number;
  overall: number;
}

export interface ScoreResult {
  transcript: string;
  sentences: SentenceResult[];
  scores: Scores;
}

// ---------- Coaching ----------

export interface CoachPoint {
  words: string[];
  tip: string;
}

export interface CoachingResult {
  categories: { name: CoachCategory; points: CoachPoint[] }[];
  topTips: string[];
  encouragement: string;
}

export interface ChatCoachPoint {
  category: CoachCategory;
  original: string;
  better: string;
  why: string;
}

/** One word's dictionary pronunciation (American English IPA, no slashes). */
export interface PronouncedWord {
  word: string;
  /** e.g. "ˈɡɑnə"; null when the word isn't in the dictionary. */
  ipa: string | null;
}

export interface Explanation {
  meaning: string;
  example: string;
  kind: PhraseKind | "word";
}

// ---------- Storage ----------

export interface Shortcuts {
  explainWordModifier: "alt" | "ctrl";
  explainSelection: string; // e.g. "Alt+X"
}

export interface Settings {
  whisperModel: "fast" | "accurate";
  readAloud: boolean;
  voiceName?: string;
  speechRate: number;
  defaultLevel: Level;
  lastTopic: string;
  explainerEnabled: boolean;
  shortcuts: Shortcuts;
  /** Chat Partner input: typing, or hands-free voice chat. */
  chatMode: "type" | "voice";
  /** Color theme. "system" follows the Windows light/dark setting. */
  theme: "system" | "light" | "dark";
}

export interface ScriptAttempt {
  kind: "read";
  id: string;
  date: string;
  topic: string;
  level: Level;
  script: Script;
  result: ScoreResult;
  coaching?: CoachingResult;
}

export interface ChatSession {
  kind: "chat";
  id: string;
  date: string;
  topic: string;
  level: Level;
  messages: { role: "user" | "assistant"; text: string; viaVoice?: boolean }[];
  coaching: ChatCoachPoint[];
}

export type HistoryItem = ScriptAttempt | ChatSession;
