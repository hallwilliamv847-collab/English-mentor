// Zod schemas shared by the API routes (request validation + structured outputs).
import { z } from "zod";
import { LIMITS } from "./config";

export const LevelSchema = z.enum(["beginner", "intermediate", "advanced"]);
export const TopicSchema = z.string().trim().min(1).max(LIMITS.customTopicChars);

export const CategorySchema = z.enum([
  "pronunciation",
  "intonation",
  "rhythm_fluency",
  "tone",
  "grammar",
  "wording",
]);

export const PhraseKindSchema = z.enum(["slang", "idiom", "reduced_form", "phrasal_verb"]);

// ----- Structured outputs -----

export const ScriptSentenceSchema = z.object({
  text: z.string(),
  intonation: z.enum(["rise", "fall"]),
  stress: z.array(z.string()),
});

/** Local model step 1: the script without its phrase list. */
export const ScriptCoreOutput = z.object({ title: z.string(), sentences: z.array(ScriptSentenceSchema) });

/** Local model step 2: the casual phrases used in the script. */
export const PhrasesOutput = z.object({
  phrases: z.array(z.object({ text: z.string(), meaning: z.string(), kind: PhraseKindSchema })),
});

export const ScriptOutput = z.object({
  title: z.string(),
  sentences: z.array(
    z.object({
      text: z.string(),
      intonation: z.enum(["rise", "fall"]),
      stress: z.array(z.string()),
    }),
  ),
  phrases: z.array(z.object({ text: z.string(), meaning: z.string(), kind: PhraseKindSchema })),
});

export const CoachOutput = z.object({
  categories: z.array(
    z.object({
      name: CategorySchema,
      points: z.array(z.object({ words: z.array(z.string()), tip: z.string() })),
    }),
  ),
  topTips: z.array(z.string()),
  encouragement: z.string(),
});

export const CorrectionsOutput = z.object({
  points: z.array(
    z.object({ category: CategorySchema, original: z.string(), better: z.string(), why: z.string() }),
  ),
});

export const SuggestOutput = z.object({ suggestions: z.array(z.string()) });

export const ExplainOutput = z.object({
  meaning: z.string(),
  example: z.string(),
  kind: z.enum(["slang", "idiom", "reduced_form", "phrasal_verb", "word"]),
});

// ----- Requests -----

const ChatMessage = z.object({
  role: z.enum(["user", "assistant"]),
  text: z.string().max(LIMITS.chatMessageChars * 2),
});

export const ScriptRequest = z.object({
  topic: TopicSchema,
  level: LevelSchema,
  avoidTitles: z.array(z.string().max(120)).max(10).optional(),
  focusWords: z.array(z.string().max(40)).max(20).optional(),
  focusSkill: CategorySchema.optional(),
  /** Prepared ahead of time while the learner practises: lowest priority on the local model. */
  background: z.boolean().optional(),
});

export const CoachRequest = z.object({
  level: LevelSchema,
  analysis: z.unknown(), // compact analysis built on the client; serialized as JSON into the prompt
});

export const ChatRequest = z.object({
  topic: TopicSchema,
  level: LevelSchema,
  messages: z.array(ChatMessage).max(LIMITS.chatHistoryMessages),
});

export const CorrectionsRequest = z.object({
  level: LevelSchema,
  topic: TopicSchema,
  previousReply: z.string().max(LIMITS.chatMessageChars * 2).optional(),
  message: z.string().min(1).max(LIMITS.chatMessageChars),
  voice: z.unknown().optional(),
});

export const SuggestRequest = z.object({
  topic: TopicSchema,
  level: LevelSchema,
  messages: z.array(ChatMessage).max(LIMITS.chatHistoryMessages),
});

export const PronounceRequest = z.object({
  phrase: z.string().trim().min(1).max(LIMITS.explainPhraseChars),
});

export const ExplainRequest = z.object({
  phrase: z.string().trim().min(1).max(LIMITS.explainPhraseChars),
  context: z.string().max(LIMITS.explainContextChars).optional(),
});
