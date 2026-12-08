"use client";
// Fetching Read & Score scripts: streamed sentence by sentence, plus one script prepared in
// the background (while the learner practises) so "Another script" is often instant.
import { postLines } from "./api";
import type { Level, Script, ScriptSentence } from "./types";

export interface ScriptProgress {
  title: string;
  sentences: ScriptSentence[];
  /** True once all sentences are written (the phrase list may still be coming). */
  ready?: boolean;
}

export interface ScriptRequestBody {
  topic: string;
  level: Level;
  avoidTitles?: string[];
  focusWords?: string[];
  focusSkill?: string;
  background?: boolean;
}

/** Fetch a script, reporting sentences as they arrive. Resolves with the finished script. */
export function fetchScript(
  body: ScriptRequestBody,
  onProgress: (p: ScriptProgress) => void,
  signal?: AbortSignal,
): Promise<Script> {
  return postLines<Script & { ready?: boolean }>(
    "/api/script",
    body,
    (p) => {
      if (p.sentences) onProgress({ title: p.title ?? "", sentences: p.sentences, ready: p.ready });
    },
    signal,
  );
}

// ---- One script prepared ahead of time ----

interface Prepared {
  key: string;
  abort: AbortController;
  latest: ScriptProgress | null;
  listener: ((p: ScriptProgress) => void) | null;
  promise: Promise<Script>;
}

let prepared: Prepared | null = null;

export const scriptKey = (topic: string, level: Level) => `${topic}|${level}`;

/** Start preparing the next script for this topic and level (replaces any other). */
export function prepareNextScript(body: ScriptRequestBody) {
  cancelPreparedScript();
  const job: Prepared = {
    key: scriptKey(body.topic, body.level),
    abort: new AbortController(),
    latest: null,
    listener: null,
    promise: Promise.resolve(null as unknown as Script),
  };
  job.promise = fetchScript(
    { ...body, background: true },
    (p) => {
      job.latest = p;
      job.listener?.(p);
    },
    job.abort.signal,
  );
  job.promise.catch(() => {
    if (prepared === job) prepared = null;
  });
  prepared = job;
}

/**
 * Take the prepared script if it matches this topic and level (it may still be in progress:
 * pass `onProgress` to follow it). Returns null and drops it otherwise.
 */
export function takePreparedScript(key: string, onProgress: (p: ScriptProgress) => void): Promise<Script> | null {
  const job = prepared;
  prepared = null;
  if (!job || job.key !== key) {
    job?.abort.abort();
    return null;
  }
  if (job.latest) onProgress(job.latest);
  job.listener = onProgress;
  return job.promise;
}

/** Stop background preparation (leaving Read & Score, or the topic changed). */
export function cancelPreparedScript() {
  prepared?.abort.abort();
  prepared = null;
}
