"use client";
import { cleanWord, displayWords } from "@/lib/scoring/normalize";
import type { MarkedWord, Script, ScoreResult } from "@/lib/types";

const MARK_CLASS: Record<MarkedWord["mark"], string> = {
  correct: "text-emerald-700",
  substituted: "text-red-600 underline decoration-wavy decoration-red-400 underline-offset-4",
  missed: "text-zinc-400 line-through",
  extra: "text-amber-600 text-sm italic",
};

const MARK_LABEL: Record<MarkedWord["mark"], string> = {
  correct: "Correct",
  substituted: "Heard differently",
  missed: "Not heard",
  extra: "Extra word",
};

/** Indices of display words that belong to a known slang/idiom phrase. */
function phraseIndices(words: string[], phrases: string[]) {
  const clean = words.map(cleanWord);
  const hit = new Set<number>();
  for (const p of phrases) {
    const pw = p.split(/\s+/).map(cleanWord).filter(Boolean);
    if (!pw.length) continue;
    for (let i = 0; i + pw.length <= clean.length; i++) {
      if (pw.every((w, k) => clean[i + k] === w)) for (let k = 0; k < pw.length; k++) hit.add(i + k);
    }
  }
  return hit;
}

export function ScriptView({
  script,
  result,
  onRetry,
  onListen,
  activeSentence,
  busy,
}: {
  script: Script;
  result: ScoreResult | null;
  onRetry?: (index: number) => void;
  onListen?: (index: number) => void;
  activeSentence: number | null;
  busy: boolean;
}) {
  const phrases = script.phrases.map((p) => p.text);

  return (
    <div className="space-y-3" data-explainable>
      {script.sentences.map((s, i) => {
        const words = displayWords(s.text);
        const underline = phraseIndices(words, phrases);
        const sr = result?.sentences.find((x) => x.index === i);
        let scriptIdx = 0;
        const isActive = activeSentence === i;
        const endIssue =
          sr && sr.pitch.actual !== "unknown" && sr.pitch.actual !== sr.pitch.expected
            ? `Ending went ${sr.pitch.actual}, expected ${sr.pitch.expected}`
            : null;

        return (
          <div
            key={i}
            data-explain-context={s.text}
            className={`group rounded-xl border p-3 ${isActive ? "border-red-300 bg-red-50" : "border-zinc-200 bg-surface"}`}
          >
            <p className="text-lg leading-relaxed">
              {sr
                ? sr.words.map((w, k) => {
                    const di = w.mark === "extra" ? -1 : scriptIdx++;
                    const title =
                      w.mark === "substituted"
                        ? `Heard: “${w.heard}”`
                        : w.saidFullForm
                          ? "You said the full form — try the reduced form"
                          : MARK_LABEL[w.mark];
                    return (
                      <span key={k}>
                        <span
                          title={title}
                          className={`${MARK_CLASS[w.mark]} ${di >= 0 && underline.has(di) ? "border-b-2 border-dotted border-indigo-400" : ""} ${
                            w.saidFullForm ? "rounded bg-amber-100" : ""
                          } ${s.stress.some((x) => cleanWord(x) === cleanWord(w.text)) && sr.pitch.missedStress.some((x) => cleanWord(x) === cleanWord(w.text)) ? "rounded bg-sky-100" : ""}`}
                        >
                          {w.mark === "extra" ? `+${w.text}` : w.text}
                        </span>{" "}
                      </span>
                    );
                  })
                : words.map((w, k) => (
                    <span key={k}>
                      <span className={underline.has(k) ? "border-b-2 border-dotted border-indigo-400" : ""}>{w}</span>{" "}
                    </span>
                  ))}
            </p>
            {sr && (sr.longPauses.length > 0 || endIssue || sr.pitch.missedStress.length > 0) && (
              <p className="mt-1 text-xs text-zinc-500">
                {sr.longPauses.map((p) => `⏸ ${p.seconds}s pause after “${p.afterWord}”`).join(" · ")}
                {sr.longPauses.length > 0 && (endIssue || sr.pitch.missedStress.length > 0) ? " · " : ""}
                {endIssue && `🎵 ${endIssue}`}
                {endIssue && sr.pitch.missedStress.length > 0 ? " · " : ""}
                {sr.pitch.missedStress.length > 0 && `Stress: ${sr.pitch.missedStress.join(", ")}`}
              </p>
            )}
            <div className="mt-2 flex gap-2 text-xs">
              {onListen && (
                <button onClick={() => onListen(i)} className="rounded border border-zinc-300 px-2 py-1 hover:bg-zinc-50">
                  🔊 Listen
                </button>
              )}
              {onRetry && result && (
                <button
                  onClick={() => onRetry(i)}
                  disabled={busy && !isActive}
                  className={`rounded border px-2 py-1 disabled:opacity-40 ${
                    isActive ? "border-red-400 bg-red-500 text-white" : "border-zinc-300 hover:bg-zinc-50"
                  }`}
                >
                  {isActive ? "⏹ Stop" : "🎤 Retry this line"}
                </button>
              )}
              <span className="ml-auto self-center text-zinc-400">{s.intonation === "rise" ? "↗ rises at the end" : "↘ falls at the end"}</span>
            </div>
          </div>
        );
      })}
    </div>
  );
}

export function MarkLegend() {
  return (
    <div className="flex flex-wrap gap-3 text-xs text-zinc-600">
      <span className={MARK_CLASS.correct}>✓ correct</span>
      <span className={MARK_CLASS.substituted}>heard differently</span>
      <span className={MARK_CLASS.missed}>not heard</span>
      <span className={MARK_CLASS.extra}>+extra</span>
      <span className="rounded bg-amber-100 px-1">said full form</span>
      <span className="rounded bg-sky-100 px-1">needs stress</span>
      <span className="border-b-2 border-dotted border-indigo-400">slang / idiom</span>
    </div>
  );
}
