// Single place for model IDs and app-wide limits.

/** Browser storage key for settings (also read by the no-flash theme script in layout.tsx). */
export const SETTINGS_KEY = "em.settings.v1";

/**
 * Which model answers the server routes. Set LLM_PROVIDER in .env.local:
 * - "local" (default): a free, offline model run by Ollama on this PC.
 * - "claude": the Claude API (needs credentials, billed per token).
 */
export const DEFAULT_LLM_PROVIDER = "local";

/** Claude model used when LLM_PROVIDER=claude. Change here only. */
export const CLAUDE_MODEL = "claude-opus-5-5";

/**
 * Ollama model used when LLM_PROVIDER=local (override with OLLAMA_MODEL).
 * gemma3:4b fits a 4 GB GPU; on 8 GB+ try a bigger one, e.g. gemma3:12b.
 */
export const LOCAL_MODEL = "gemma3:4b";
export const OLLAMA_URL = "http://localhost:11434";
/** How long Ollama keeps the model in memory after the last request (reloading costs seconds). */
export const LOCAL_KEEP_ALIVE = "60m";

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
