"use client";
import { CATEGORY_LABELS } from "@/lib/topics";
import type { CoachingResult, Scores } from "@/lib/types";

const ICONS: Record<string, string> = {
  pronunciation: "👄",
  intonation: "🎵",
  rhythm_fluency: "🥁",
  tone: "😎",
  grammar: "📝",
  wording: "💬",
};

export function ScoreCards({ scores }: { scores: Scores }) {
  const items = [
    { label: "Overall", value: scores.overall, big: true },
    { label: "Accuracy", value: scores.accuracy },
    { label: "Completeness", value: scores.completeness },
    { label: "Fluency", value: scores.fluency, sub: `${scores.wpm} wpm · ${scores.pauses} long pause${scores.pauses === 1 ? "" : "s"}` },
    { label: "Intonation", value: scores.intonation, sub: "estimate" },
  ];
  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
      {items.map((i) => (
        <div
          key={i.label}
          className={`rounded-xl border p-3 ${i.big ? "border-indigo-200 bg-indigo-50" : "border-zinc-200 bg-surface"}`}
        >
          <p className="text-xs text-zinc-500">{i.label}</p>
          <p className={`font-bold ${i.big ? "text-3xl text-indigo-700" : "text-2xl"} ${color(i.value)}`}>{i.value}</p>
          {i.sub && <p className="text-xs text-zinc-400">{i.sub}</p>}
        </div>
      ))}
    </div>
  );
}

function color(v: number) {
  return v >= 85 ? "text-emerald-600" : v >= 65 ? "text-amber-600" : "text-red-600";
}

export function CoachingView({ coaching }: { coaching: CoachingResult }) {
  return (
    <div className="space-y-4" data-explainable>
      <div className="rounded-xl border border-indigo-200 bg-indigo-50 p-4">
        <p className="mb-2 font-semibold text-indigo-900">Top 3 things to work on</p>
        <ol className="list-decimal space-y-1 pl-5 text-sm text-indigo-900">
          {coaching.topTips.map((t, i) => (
            <li key={i}>{t}</li>
          ))}
        </ol>
        <p className="mt-3 text-sm text-indigo-700">✨ {coaching.encouragement}</p>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        {coaching.categories.map((c) => (
          <div key={c.name} className="rounded-xl border border-zinc-200 bg-surface p-4">
            <p className="mb-2 font-medium">
              {ICONS[c.name]} {CATEGORY_LABELS[c.name] ?? c.name}
            </p>
            <ul className="space-y-2 text-sm text-zinc-700">
              {c.points.map((p, i) => (
                <li key={i}>
                  {p.words.length > 0 && (
                    <span className="mr-1 rounded bg-zinc-100 px-1.5 py-0.5 font-mono text-xs">{p.words.join(", ")}</span>
                  )}
                  {p.tip}
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </div>
  );
}
