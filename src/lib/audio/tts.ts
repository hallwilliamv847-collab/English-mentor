"use client";
// Optional read-aloud using the browser's speechSynthesis.

export function ttsSupported() {
  return typeof window !== "undefined" && "speechSynthesis" in window;
}

export function englishVoices(): SpeechSynthesisVoice[] {
  if (!ttsSupported()) return [];
  return speechSynthesis.getVoices().filter((v) => v.lang.toLowerCase().startsWith("en"));
}

export function speak(text: string, opts: { voiceName?: string; rate?: number } = {}): Promise<void> {
  if (!ttsSupported()) return Promise.resolve();
  speechSynthesis.cancel();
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
