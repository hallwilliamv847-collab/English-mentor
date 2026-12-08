"use client";
// Scorer interface + the default in-browser implementation (Whisper + pitch tracker).
import { analyze } from "../audio/engine";
import { WPM_RANGE } from "../config";
import type { Level, ScoreResult, Script, SentenceResult } from "../types";
import { aggregate, scoreReading } from "./score";

export interface Scorer {
  /** Score a full reading of the script. */
  score(script: Script, audio: Float32Array, level: Level): Promise<ScoreResult>;
  /** Score a single-sentence retry. */
  scoreSentence(script: Script, index: number, audio: Float32Array): Promise<{ result: SentenceResult; transcript: string }>;
}

export const whisperScorer: Scorer = {
  async score(script, audio, level) {
    const { transcription, pitchTrack } = await analyze(audio);
    const sentences = scoreReading(
      script.sentences.map((sentence, index) => ({ sentence, index })),
      transcription,
      pitchTrack,
    );
    return aggregate(sentences, level, transcription.text);
  },
  async scoreSentence(script, index, audio) {
    const { transcription, pitchTrack } = await analyze(audio);
    const [result] = scoreReading([{ sentence: script.sentences[index], index }], transcription, pitchTrack);
    return { result, transcript: transcription.text };
  },
};

/** Compact analysis sent to /api/coach (text and numbers only, never audio). */
export function buildCoachAnalysis(script: Script, result: ScoreResult, level: Level) {
  return {
    wpmNaturalRange: WPM_RANGE[level],
    scores: result.scores,
    heard: result.transcript,
    sentences: result.sentences.map((s) => ({
      text: script.sentences[s.index]?.text,
      issues: s.words
        .filter((w) => w.mark !== "correct" || w.saidFullForm)
        .map((w) => ({
          word: w.text,
          mark: w.mark,
          ...(w.heard ? { heard: w.heard } : {}),
          ...(w.saidFullForm ? { saidFullForm: true } : {}),
        })),
      longPauses: s.longPauses,
      wpm: s.durationSec > 0.5 ? Math.round((s.spokenWordCount / s.durationSec) * 60) : null,
      pitch: s.pitch,
    })),
  };
}
