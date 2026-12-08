"use client";
// Optional read-aloud using the browser's speechSynthesis.

export function ttsSupported() {
  return typeof window !== "undefined" && "speechSynthesis" in window;
}

export function englishVoices(): SpeechSynthesisVoice[] {
  if (!ttsSupported()) return [];
  return speechSynthesis.getVoices().filter((v) => v.lang.toLowerCase().startsWith("en"));
}

export interface SpeakOptions {
  voiceName?: string;
  rate?: number;
}

export function speak(text: string, opts: SpeakOptions = {}): Promise<void> {
  if (!ttsSupported()) return Promise.resolve();
  speechSynthesis.cancel();
  return speakQueued(text, opts);
}

/**
 * Speaks a reply while it is still streaming in: each finished sentence is queued as soon
 * as it arrives, so the partner starts talking without waiting for the whole reply.
 */
export class SentenceSpeaker {
  private spoken = 0;
  private last: Promise<void> = Promise.resolve();
  private cancelled = false;

  constructor(private opts: SpeakOptions = {}) {}

  /** Pass the full reply text so far; speaks any newly completed sentences. */
  feed(full: string) {
    const rest = full.slice(this.spoken);
    const m = rest.match(/^[\s\S]*[.!?…](?=\s)/);
    if (!m) return;
    this.say(m[0]);
    this.spoken += m[0].length;
  }

  /** Speak whatever is left and resolve when the partner has finished talking. */
  finish(full: string): Promise<void> {
    this.say(full.slice(this.spoken));
    this.spoken = full.length;
    return this.last;
  }

  cancel() {
    this.cancelled = true;
    stopSpeaking();
  }

  private say(text: string) {
    // Skip app notices like "[Hmm, let's talk about something else!]".
    const t = text.replace(/\[[^\]]*\]/g, "").trim();
    if (!t || this.cancelled) return;
    this.last = speakQueued(t, this.opts);
  }
}

/** Queue an utterance after anything already speaking. Resolves when it ends or is cancelled. */
function speakQueued(text: string, opts: SpeakOptions): Promise<void> {
  if (!ttsSupported()) return Promise.resolve();
  const u = new SpeechSynthesisUtterance(text);
  const voices = englishVoices();
  u.voice =
    voices.find((v) => v.name === opts.voiceName) ??
    voices.find((v) => /natural/i.test(v.name) && v.lang === "en-US") ??
    voices.find((v) => v.lang === "en-US") ??
    voices[0] ??
    null;
  u.lang = u.voice?.lang ?? "en-US";
  u.rate = opts.rate ?? 1;
  return new Promise((resolve) => {
    u.onend = () => resolve();
    u.onerror = () => resolve();
    speechSynthesis.speak(u);
  });
}

export function stopSpeaking() {
  if (ttsSupported()) speechSynthesis.cancel();
}
