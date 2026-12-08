"use client";
import { useState } from "react";
import { LIMITS } from "@/lib/config";
import { LEVELS, TOPICS } from "@/lib/topics";
import type { Level } from "@/lib/types";

export function TopicLevelPicker({
  topic,
  level,
  onChange,
  compact = false,
}: {
  topic: string;
  level: Level;
  onChange: (v: { topic: string; level: Level }) => void;
  compact?: boolean;
}) {
  const isPreset = (TOPICS as readonly string[]).includes(topic);
  const [custom, setCustom] = useState(isPreset ? "" : topic);

  return (
    <div className="space-y-4">
      <div>
        <p className="mb-2 text-sm font-medium text-zinc-700">Topic</p>
        <div className="flex flex-wrap gap-2">
          {TOPICS.map((t) => (
            <button
              key={t}
              onClick={() => onChange({ topic: t, level })}
              className={`rounded-full border px-3 py-1 text-sm ${
                t === topic
                  ? "border-indigo-600 bg-indigo-600 text-white"
                  : "border-zinc-300 bg-surface text-zinc-700 hover:border-indigo-400"
              }`}
            >
              {t}
            </button>
          ))}
        </div>
        <form
          className="mt-2 flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (custom.trim()) onChange({ topic: custom.trim(), level });
          }}
        >
          <input
            value={custom}
            maxLength={LIMITS.customTopicChars}
            onChange={(e) => setCustom(e.target.value)}
            placeholder="Or type your own topic…"
            className={`flex-1 rounded-lg border px-3 py-1.5 text-sm ${
              !isPreset && topic === custom.trim() && custom ? "border-indigo-600" : "border-zinc-300"
            }`}
          />
          <button className="rounded-lg border border-zinc-300 px-3 text-sm hover:bg-zinc-50">Use</button>
        </form>
      </div>
      <div>
        <p className="mb-2 text-sm font-medium text-zinc-700">Level</p>
        <div className={`grid gap-2 ${compact ? "grid-cols-3" : "grid-cols-1 sm:grid-cols-3"}`}>
          {LEVELS.map((l) => (
            <button
              key={l.id}
              onClick={() => onChange({ topic, level: l.id })}
              className={`rounded-lg border px-3 py-2 text-left ${
                l.id === level ? "border-indigo-600 bg-indigo-50" : "border-zinc-300 bg-surface hover:border-indigo-400"
              }`}
            >
              <span className="block text-sm font-medium">{l.label}</span>
              {!compact && <span className="block text-xs text-zinc-500">{l.hint}</span>}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
