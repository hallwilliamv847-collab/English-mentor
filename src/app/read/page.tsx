"use client";
import { useEffect, useRef, useState } from "react";
import { CoachingView, ScoreCards } from "@/components/Coaching";
import { setKnownPhrases } from "@/components/Explainer";
import { ModelStatus } from "@/components/ModelStatus";
import { MarkLegend, ScriptView } from "@/components/ScriptView";
import { TopicLevelPicker } from "@/components/TopicLevelPicker";
import { LevelMeter, useRecorder } from "@/components/useRecorder";
import { postJSON } from "@/lib/api";
import {
  cancelPreparedScript,
  fetchScript,
  prepareNextScript,
  scriptKey,
  takePreparedScript,
  type ScriptProgress,
} from "@/lib/scriptClient";
import { loadModel } from "@/lib/audio/engine";
import { speak, stopSpeaking } from "@/lib/audio/tts";
import { LIMITS } from "@/lib/config";
import { mergeRetry } from "@/lib/scoring/score";
import { buildCoachAnalysis, whisperScorer } from "@/lib/scoring/scorer";
import { newId, store, useSettings } from "@/lib/store";
import type { CoachCategory, CoachingResult, ScoreResult, Script, ScriptAttempt } from "@/lib/types";

type Phase = "idle" | "generating" | "ready" | "analyzing" | "scored";

export default function ReadPage() {
  const [settings, updateSettings] = useSettings();
  const topic = settings.lastTopic;
  const level = settings.defaultLevel;

  const [script, setScript] = useState<Script | null>(null);
  const [phase, setPhase] = useState<Phase>("idle");
  const [result, setResult] = useState<ScoreResult | null>(null);
  const [coaching, setCoaching] = useState<CoachingResult | null>(null);
  const [coachState, setCoachState] = useState<"idle" | "loading" | "stale" | "error">("idle");
  const [error, setError] = useState<string | null>(null);
  const [retryIndex, setRetryIndex] = useState<number | null>(null);
  const [phrasesPending, setPhrasesPending] = useState(false);
  const attemptId = useRef<string | null>(null);
  const focus = useRef<{ words?: string[]; skill?: CoachCategory } | null>(null);

  // A "practice these" request from the Progress page.
  useEffect(() => {
    const raw = sessionStorage.getItem("em.focus");
    if (raw) {
      sessionStorage.removeItem("em.focus");
      try {
        focus.current = JSON.parse(raw);
        void generate();
      } catch {}
    }
    return () => {
      stopSpeaking();
      // Don't keep the local model busy with a script nobody will read (e.g. after going to Chat).
      cancelPreparedScript();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const recentTitles = () =>
    store
      .listHistory({ kind: "read", topic })
      .slice(0, 5)
      .map((a) => (a as ScriptAttempt).script.title);

  async function generate() {
    setError(null);
    setPhase("generating");
    setResult(null);
    setCoaching(null);
    setCoachState("idle");
    setPhrasesPending(true);
    setKnownPhrases([]);
    attemptId.current = null;
    // Show sentences as they're written; reading and recording can start once all are in.
    const onProgress = (p: ScriptProgress) => {
      setScript({ title: p.title, sentences: p.sentences, phrases: [] });
      if (p.ready) setPhase("ready");
    };
    try {
      const focused = focus.current;
      focus.current = null;
      // A script prepared in the background (same topic and level) is often already done.
      const prepared = focused ? null : takePreparedScript(scriptKey(topic, level), onProgress);
      let s: Script;
      try {
        if (!prepared) throw new Error("none prepared");
        s = await prepared;
      } catch {
        s = await fetchScript(
          { topic, level, avoidTitles: recentTitles(), focusWords: focused?.words, focusSkill: focused?.skill },
          onProgress,
        );
      }
      setScript(s);
      setKnownPhrases(s.phrases);
      setPhase((p) => (p === "generating" ? "ready" : p));
    } catch (e) {
      setError((e as Error).message);
      setPhase(script ? "ready" : "idle");
    } finally {
      setPhrasesPending(false);
    }
  }

  async function coach(s: Script, r: ScoreResult, id: string) {
    setCoachState("loading");
    try {
      const c = await postJSON<CoachingResult>("/api/coach", { level, analysis: buildCoachAnalysis(s, r, level) });
      setCoaching(c);
      setCoachState("idle");
      const prev = store.listHistory({ kind: "read" }).find((x) => x.id === id) as ScriptAttempt | undefined;
      if (prev) store.updateHistory({ ...prev, result: r, coaching: c });
      // While they look at the coaching and practise, quietly prepare the next script.
      prepareNextScript({ topic, level, avoidTitles: recentTitles() });
    } catch (e) {
      setCoachState("error");
      setError((e as Error).message);
    }
  }

  const full = useRecorder(async (samples) => {
    if (!script) return;
    setPhase("analyzing");
    setError(null);
    try {
      await loadModel(settings.whisperModel);
      const r = await whisperScorer.score(script, samples, level);
      setResult(r);
      setPhase("scored");
      const id = newId();
      attemptId.current = id;
      store.addHistory({ kind: "read", id, date: new Date().toISOString(), topic, level, script, result: r });
      void coach(script, r, id);
    } catch (e) {
      setError(`Couldn't analyze the recording: ${(e as Error).message}`);
      setPhase(result ? "scored" : "ready");
    }
  });

  const retry = useRecorder(async (samples) => {
    if (!script || !result || retryIndex === null) return;
    const idx = retryIndex;
    setRetryIndex(null);
    setPhase("analyzing");
    try {
      await loadModel(settings.whisperModel);
      const { result: sr } = await whisperScorer.scoreSentence(script, idx, samples);
      const merged = mergeRetry(result, sr, level);
      setResult(merged);
      setCoachState(coaching ? "stale" : coachState);
      const id = attemptId.current;
      const prev = id ? (store.listHistory({ kind: "read" }).find((x) => x.id === id) as ScriptAttempt | undefined) : undefined;
      if (prev) store.updateHistory({ ...prev, result: merged });
    } catch (e) {
      setError(`Couldn't analyze the recording: ${(e as Error).message}`);
    } finally {
      setPhase("scored");
    }
  }, 30);

  const onRetry = (i: number) => {
    if (retry.recording) {
      void retry.stop();
      return;
    }
    stopSpeaking();
    setRetryIndex(i);
    void retry.start();
  };

  const onListen = settings.readAloud
    ? (i: number) => script && speak(script.sentences[i].text, { voiceName: settings.voiceName, rate: settings.speechRate })
    : undefined;

  const busy = full.recording || retry.recording || phase === "analyzing" || phase === "generating";
  const recError = full.error || retry.error;

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold">🎤 Read & Score</h1>
        <ModelStatus />
      </div>

      <details className="rounded-xl border border-zinc-200 bg-surface p-4" open={!script}>
        <summary className="cursor-pointer text-sm font-medium text-zinc-700">
          Topic: <span className="text-indigo-700">{topic}</span> · Level: <span className="text-indigo-700">{level}</span>
        </summary>
        <div className="mt-4">
          <TopicLevelPicker
            topic={topic}
            level={level}
            compact
            onChange={(v) => updateSettings({ lastTopic: v.topic, defaultLevel: v.level })}
          />
        </div>
      </details>

      <div className="flex flex-wrap items-center gap-3">
        <button
          onClick={generate}
          disabled={busy}
          className="rounded-lg bg-indigo-600 px-4 py-2 font-medium text-white hover:bg-indigo-500 disabled:opacity-50"
        >
          {phase === "generating" ? "Writing a script…" : script ? "🔄 Another script" : "✨ Get a script"}
        </button>
        {script && settings.readAloud && (
          <button
            onClick={() => speak(script.sentences.map((s) => s.text).join(" "), { voiceName: settings.voiceName, rate: settings.speechRate })}
            className="rounded-lg border border-zinc-300 px-4 py-2 hover:bg-zinc-50"
          >
            🔊 Listen first
          </button>
        )}
      </div>

      {error && <p className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}
      {recError && <p className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{recError}</p>}

      {script && (
        <section className="space-y-4">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="text-xl font-semibold">{script.title}</h2>
            {settings.explainerEnabled && (
              <p className="text-xs text-zinc-500">
                Tip: {settings.shortcuts.explainWordModifier === "alt" ? "Alt" : "Ctrl"} + click a word, or select a phrase and press{" "}
                {settings.shortcuts.explainSelection}, to see what it means.
              </p>
            )}
          </div>

          <ScriptView
            script={script}
            result={result}
            onRetry={onRetry}
            onListen={onListen}
            activeSentence={retry.recording ? retryIndex : null}
            busy={busy}
          />

          <div className="flex flex-wrap items-center gap-4 rounded-xl border border-zinc-200 bg-surface p-4">
            <button
              onClick={() => {
                stopSpeaking();
                void full.toggle();
              }}
              disabled={(busy && !full.recording) || retry.recording}
              className={`rounded-full px-6 py-3 font-semibold text-white disabled:opacity-50 ${
                full.recording ? "bg-red-500 hover:bg-red-600" : "bg-emerald-600 hover:bg-emerald-500"
              }`}
            >
              {full.recording ? `⏹ Stop (${full.seconds}s / ${LIMITS.maxRecordingSeconds}s)` : result ? "🎤 Read it again" : "🎤 Start reading"}
            </button>
            {(full.recording || retry.recording) && <LevelMeter level={full.recording ? full.level : retry.level} />}
            {phase === "analyzing" && <span className="text-sm text-zinc-500">Listening back to you… ⏳</span>}
            {phase === "generating" && (
              <span className="text-sm text-zinc-500">
                Still writing… {script.sentences.length ? `${script.sentences.length} sentence${script.sentences.length > 1 ? "s" : ""} so far. ` : ""}
                You can start practising in your head!
              </span>
            )}
            {phase !== "generating" && phrasesPending && (
              <span className="text-xs text-zinc-400">Adding phrase underlines…</span>
            )}
            {!result && !full.recording && phase === "ready" && (
              <span className="text-sm text-zinc-500">Read the whole script out loud, then press stop.</span>
            )}
          </div>
        </section>
      )}

      {result && (
        <section className="space-y-4">
          <ScoreCards scores={result.scores} />
          <MarkLegend />
          <details className="text-sm text-zinc-500">
            <summary className="cursor-pointer">What I heard</summary>
            <p className="mt-1 italic">{result.transcript || "(nothing)"}</p>
          </details>

          <div className="flex items-center gap-3">
            <h3 className="text-lg font-semibold">Coaching</h3>
            {coachState === "loading" && <span className="text-sm text-zinc-500">Claude is thinking…</span>}
            {(coachState === "stale" || coachState === "error") && script && attemptId.current && (
              <button
                onClick={() => coach(script, result, attemptId.current!)}
                className="rounded border border-zinc-300 px-2 py-1 text-sm hover:bg-zinc-50"
              >
                {coachState === "stale" ? "🔄 Update coaching for your retries" : "Try again"}
              </button>
            )}
          </div>
          {coaching && <CoachingView coaching={coaching} />}
        </section>
      )}
    </div>
  );
}
