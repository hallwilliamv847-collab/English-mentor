"use client";
import Link from "next/link";
import { TopicLevelPicker } from "@/components/TopicLevelPicker";
import { useSettings } from "@/lib/store";

export default function Home() {
  const [settings, update] = useSettings();

  return (
    <div className="space-y-8">
      <section className="text-center">
        <h1 className="text-3xl font-bold">Hey! Ready to practice? 👋</h1>
        <p className="mt-2 text-zinc-600">Pick a topic and level, then chat or read out loud. Everything&apos;s casual, real-life English.</p>
      </section>

      <section className="rounded-2xl border border-zinc-200 bg-surface p-5">
        <TopicLevelPicker
          topic={settings.lastTopic}
          level={settings.defaultLevel}
          onChange={(v) => update({ lastTopic: v.topic, defaultLevel: v.level })}
        />
      </section>

      <section className="grid gap-4 sm:grid-cols-2">
        <Link
          href="/chat"
          className="rounded-2xl border-2 border-indigo-200 bg-surface p-6 transition hover:border-indigo-500 hover:shadow-md"
        >
          <p className="text-4xl">💬</p>
          <p className="mt-2 text-xl font-semibold">Chat Partner</p>
          <p className="mt-1 text-sm text-zinc-600">
            Talk or type with a friendly native speaker. Get gentle tips on grammar, wording and tone on the side.
          </p>
        </Link>
        <Link
          href="/read"
          className="rounded-2xl border-2 border-emerald-200 bg-surface p-6 transition hover:border-emerald-500 hover:shadow-md"
        >
          <p className="text-4xl">🎤</p>
          <p className="mt-2 text-xl font-semibold">Read & Score</p>
          <p className="mt-1 text-sm text-zinc-600">
            Read a natural spoken script out loud. See every word marked, plus scores and coaching on pronunciation and intonation.
          </p>
        </Link>
      </section>

      <p className="text-center text-xs text-zinc-400">
        Your voice is processed in your browser and never uploaded. Works best in Chrome or Edge on Windows.
      </p>
    </div>
  );
}
