"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { cleanWord } from "@/lib/scoring/normalize";
import { store } from "@/lib/store";
import { CATEGORY_LABELS } from "@/lib/topics";
import type { CoachCategory, HistoryItem, ScriptAttempt } from "@/lib/types";

function dayKey(iso: string) {
  const d = new Date(iso);
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
}

function streak(items: HistoryItem[]) {
  const days = new Set(items.map((i) => dayKey(i.date)));
  let n = 0;
  const d = new Date();
  if (!days.has(dayKey(d.toISOString()))) d.setDate(d.getDate() - 1); // today not practiced yet: count up to yesterday
  while (days.has(dayKey(d.toISOString()))) {
    n++;
    d.setDate(d.getDate() - 1);
  }
  return n;
}

function LineChart({ values }: { values: number[] }) {
  if (values.length < 2) return <p className="text-sm text-zinc-500">Do a couple more readings to see your trend.</p>;
  const w = 600;
  const h = 160;
  const pts = values.map((v, i) => [(i / (values.length - 1)) * (w - 20) + 10, h - 10 - (v / 100) * (h - 20)]);
  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="h-40 w-full" role="img" aria-label="Overall score over time">
      {[25, 50, 75].map((g) => (
        <line key={g} x1={10} x2={w - 10} y1={h - 10 - (g / 100) * (h - 20)} y2={h - 10 - (g / 100) * (h - 20)} stroke="#e4e4e7" />
      ))}
      <polyline points={pts.map((p) => p.join(",")).join(" ")} fill="none" stroke="#4f46e5" strokeWidth={2.5} />
      {pts.map(([x, y], i) => (
        <circle key={i} cx={x} cy={y} r={3.5} fill="#4f46e5">
          <title>{values[i]}</title>
        </circle>
      ))}
    </svg>
  );
}

export default function ProgressPage() {
  const router = useRouter();
  const [items, setItems] = useState<HistoryItem[] | null>(null);
  const [filter, setFilter] = useState<"all" | "read" | "chat">("all");

  useEffect(() => {
    // localStorage is only available after mount.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setItems(store.listHistory());
  }, []);

  const stats = useMemo(() => {
    if (!items) return null; // not loaded yet (also keeps `new Date()` out of the prerender)
    const all = items;
    const reads = all.filter((i): i is ScriptAttempt => i.kind === "read");
    const words = new Map<string, number>();
    reads.slice(0, 30).forEach((r) =>
      r.result.sentences.forEach((s) =>
        s.words.forEach((w) => {
          if (w.mark === "substituted" || w.mark === "missed") {
            const k = cleanWord(w.text);
            if (k.length > 1) words.set(k, (words.get(k) ?? 0) + 1);
          }
        }),
      ),
    );
    const problemWords = [...words.entries()].sort((a, b) => b[1] - a[1]).slice(0, 12);

    const cats = new Map<CoachCategory, number>();
    all.slice(0, 20).forEach((i) => {
      if (i.kind === "read") i.coaching?.categories.forEach((c) => cats.set(c.name, (cats.get(c.name) ?? 0) + c.points.length));
      else i.coaching.forEach((c) => cats.set(c.category, (cats.get(c.category) ?? 0) + 1));
    });
    const catList = [...cats.entries()].sort((a, b) => b[1] - a[1]);

    const trend = reads.slice(0, 20).reverse().map((r) => r.result.scores.overall);
    const avg = (k: keyof ScriptAttempt["result"]["scores"]) =>
      reads.length ? Math.round(reads.slice(0, 10).reduce((s, r) => s + r.result.scores[k], 0) / Math.min(10, reads.length)) : null;

    return {
      problemWords,
      catList,
      weakest: catList[0]?.[0],
      trend,
      streak: streak(all),
      averages: {
        overall: avg("overall"),
        accuracy: avg("accuracy"),
        fluency: avg("fluency"),
        intonation: avg("intonation"),
      },
    };
  }, [items]);

  const practice = (focus: { words?: string[]; skill?: CoachCategory }) => {
    sessionStorage.setItem("em.focus", JSON.stringify(focus));
    router.push("/read");
  };

  if (!items || !stats) return null;
  const shown = items.filter((i) => filter === "all" || i.kind === filter);

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold">📈 Progress</h1>

      {items.length === 0 ? (
        <p className="rounded-xl border border-zinc-200 bg-white p-6 text-zinc-600">
          Nothing here yet. Try a <Link href="/read" className="text-indigo-600 underline">reading</Link> or a{" "}
          <Link href="/chat" className="text-indigo-600 underline">chat</Link>!
        </p>
      ) : (
        <>
          <section className="grid grid-cols-2 gap-3 sm:grid-cols-5">
            <div className="rounded-xl border border-orange-200 bg-orange-50 p-3">
              <p className="text-xs text-zinc-500">Streak</p>
              <p className="text-2xl font-bold text-orange-600">🔥 {stats.streak} day{stats.streak === 1 ? "" : "s"}</p>
            </div>
            {(["overall", "accuracy", "fluency", "intonation"] as const).map((k) => (
              <div key={k} className="rounded-xl border border-zinc-200 bg-white p-3">
                <p className="text-xs capitalize text-zinc-500">Avg {k} (last 10)</p>
                <p className="text-2xl font-bold">{stats.averages[k] ?? "–"}</p>
              </div>
            ))}
          </section>

          <section className="rounded-xl border border-zinc-200 bg-white p-4">
            <p className="mb-2 font-semibold">Overall score trend</p>
            <LineChart values={stats.trend} />
          </section>

          <section className="grid gap-4 sm:grid-cols-2">
            <div className="rounded-xl border border-zinc-200 bg-white p-4">
              <p className="mb-2 font-semibold">Problem words</p>
              {stats.problemWords.length === 0 ? (
                <p className="text-sm text-zinc-500">No problem words yet. Nice!</p>
              ) : (
                <>
                  <div className="mb-3 flex flex-wrap gap-2">
                    {stats.problemWords.map(([w, n]) => (
                      <span key={w} className="rounded-full bg-red-50 px-2.5 py-1 text-sm text-red-700">
                        {w} <span className="text-xs text-red-400">×{n}</span>
                      </span>
                    ))}
                  </div>
                  <button
                    onClick={() => practice({ words: stats.problemWords.map(([w]) => w) })}
                    className="rounded-lg bg-indigo-600 px-3 py-1.5 text-sm text-white hover:bg-indigo-700"
                  >
                    🎯 Practice these words
                  </button>
                </>
              )}
            </div>
            <div className="rounded-xl border border-zinc-200 bg-white p-4">
              <p className="mb-2 font-semibold">Skills to work on</p>
              {stats.catList.length === 0 ? (
                <p className="text-sm text-zinc-500">Coaching tips will be counted here.</p>
              ) : (
                <>
                  <ul className="mb-3 space-y-1 text-sm">
                    {stats.catList.map(([c, n]) => (
                      <li key={c} className="flex justify-between">
                        <span>{CATEGORY_LABELS[c]}</span>
                        <span className="text-zinc-400">{n} tip{n === 1 ? "" : "s"}</span>
                      </li>
                    ))}
                  </ul>
                  {stats.weakest && (
                    <button
                      onClick={() => practice({ skill: stats.weakest })}
                      className="rounded-lg bg-indigo-600 px-3 py-1.5 text-sm text-white hover:bg-indigo-700"
                    >
                      🎯 Practice {CATEGORY_LABELS[stats.weakest].toLowerCase()}
                    </button>
                  )}
                </>
              )}
            </div>
          </section>

          <section className="rounded-xl border border-zinc-200 bg-white p-4">
            <div className="mb-3 flex items-center justify-between">
              <p className="font-semibold">History</p>
              <div className="flex gap-1 text-sm">
                {(["all", "read", "chat"] as const).map((f) => (
                  <button
                    key={f}
                    onClick={() => setFilter(f)}
                    className={`rounded px-2 py-1 ${filter === f ? "bg-indigo-50 text-indigo-700" : "text-zinc-500 hover:bg-zinc-100"}`}
                  >
                    {f === "all" ? "All" : f === "read" ? "Readings" : "Chats"}
                  </button>
                ))}
              </div>
            </div>
            <ul className="divide-y divide-zinc-100 text-sm">
              {shown.map((i) => (
                <li key={i.id} className="flex items-center justify-between py-2">
                  <span>
                    {i.kind === "read" ? "🎤" : "💬"}{" "}
                    <span className="font-medium">{i.kind === "read" ? i.script.title : i.topic}</span>{" "}
                    <span className="text-zinc-400">
                      · {i.topic} · {i.level}
                    </span>
                  </span>
                  <span className="text-zinc-500">
                    {i.kind === "read"
                      ? `${i.result.scores.overall}/100`
                      : `${i.messages.filter((m) => m.role === "user").length} msgs · ${i.coaching.length} tips`}{" "}
                    · {new Date(i.date).toLocaleDateString()}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        </>
      )}
    </div>
  );
}
