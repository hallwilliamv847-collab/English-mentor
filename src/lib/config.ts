// Single place for model IDs and app-wide limits.

/** Claude model used by every server route. Change here only. */
export const CLAUDE_MODEL = "claude-opus-5-5";

/** Whisper models (Transformers.js / ONNX) for in-browser speech recognition. */
export const WHISPER_MODELS = {
  fast: { id: "Xenova/whisper-base.en", label: "Fast", approxSize: "~75 MB" },
  accurate: { id: "Xenova/whisper-small.en", label: "Accurate", approxSize: "~250 MB" },
} as const;

export const LIMITS = {
  maxRecordingSeconds: 90,
  customTopicChars: 100,
  chatMessageChars: 1000,
  chatHistoryMessages: 40,
  explainPhraseChars: 120,
  explainContextChars: 400,
};

/** Natural casual speaking speed (words per minute) by level. */
export const WPM_RANGE = {
  beginner: [100, 150],
  intermediate: [120, 165],
  advanced: [130, 175],
} as const;

/** Gap between two words (seconds) that counts as a long pause. */
export const LONG_PAUSE_SECONDS = 0.8;
