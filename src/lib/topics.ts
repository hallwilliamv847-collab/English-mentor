import type { Level } from "./types";

export const TOPICS = [
  "Small talk",
  "Coffee shop & restaurant",
  "Travel & airport",
  "Job interview",
  "Work meetings",
  "Phone calls",
  "Shopping",
  "Making friends",
  "Dating",
  "Sports & hobbies",
  "Movies & music",
] as const;

export const LEVELS: { id: Level; label: string; hint: string }[] = [
  { id: "beginner", label: "Beginner", hint: "Short & simple" },
  { id: "intermediate", label: "Intermediate", hint: "Everyday casual" },
  { id: "advanced", label: "Advanced", hint: "Fast, slangy, natural" },
];

export const CATEGORY_LABELS: Record<string, string> = {
  pronunciation: "Pronunciation",
  intonation: "Intonation",
  rhythm_fluency: "Rhythm & fluency",
  tone: "Tone",
  grammar: "Grammar",
  wording: "Natural wording",
};
