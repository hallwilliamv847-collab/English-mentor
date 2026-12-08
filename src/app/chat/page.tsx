"use client";
import { useEffect, useRef, useState } from "react";
import { ModelStatus } from "@/components/ModelStatus";
import { TopicLevelPicker } from "@/components/TopicLevelPicker";
import { LevelMeter, useRecorder } from "@/components/useRecorder";
import { postJSON, postStream } from "@/lib/api";
import { analyze, loadModel } from "@/lib/audio/engine";
import { speak, stopSpeaking } from "@/lib/audio/tts";
import { LIMITS } from "@/lib/config";
import { voiceSummary, type VoiceSummary } from "@/lib/scoring/voice";
import { newId, store, useSettings } from "@/lib/store";
import { CATEGORY_LABELS } from "@/lib/topics";
import type { ChatCoachPoint, ChatSession } from "@/lib/types";

interface Msg {
  role: "user" | "assistant";
  text: string;
  viaVoice?: boolean;
  coaching?: ChatCoachPoint[] | "loading" | "error";
}

export default function ChatPage() {
  const [settings, updateSettings] = useSettings();
  const topic = settings.lastTopic;
  const level = settings.defaultLevel;

  const [messages, setMessages] = useState<Msg[]>([]);
  const [input, setInput] = useState("");
  const [streaming, setStreaming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [suggestions, setSuggestions] = useState<string[] | "loading" | null>(null);
  const [transcribing, setTranscribing] = useState(false);
  const [showPicker, setShowPicker] = useState(false);
  const pendingVoice = useRef<VoiceSummary | null>(null);
  const sessionId = useRef<string>("");
  const abort = useRef<AbortController | null>(null);
  const bottom = useRef<HTMLDivElement>(null);
  const msgsRef = useRef<Msg[]>([]);

  const setMsgs = (fn: (m: Msg[]) => Msg[]) => {
    setMessages((prev) => {
      const next = fn(prev);
      msgsRef.current = next;
      return next;
    });
  };

  useEffect(() => {
    bottom.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, suggestions]);

  // Start (or restart) the conversation whenever topic/level change.
  useEffect(() => {
    void startChat();
    return () => {
      abort.current?.abort();
      stopSpeaking();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [topic, level]);

  function save() {
    const msgs = msgsRef.current;
    if (!msgs.some((m) => m.role === "user")) return;
    const session: ChatSession = {
      kind: "chat",
      id: sessionId.current,
      date: new Date().toISOString(),
      topic,
      level,
      messages: msgs.map((m) => ({ role: m.role, text: m.text, viaVoice: m.viaVoice })),
      coaching: msgs.flatMap((m) => (Array.isArray(m.coaching) ? m.coaching : [])),
    };
    store.updateHistory(session);
  }

  async function streamReply(history: Msg[]) {
    abort.current?.abort();
    const ac = new AbortController();
    abort.current = ac;
    setStreaming(true);
    setError(null);
    setMsgs((m) => [...m, { role: "assistant", text: "" }]);
    try {
      const full = await postStream(
        "/api/chat",
        { topic, level, messages: history.slice(-LIMITS.chatHistoryMessages).map(({ role, text }) => ({ role, text })) },
        (text) =>
          setMsgs((m) => {
            const copy = [...m];
            copy[copy.length - 1] = { role: "assistant", text };
            return copy;
          }),
        ac.signal,
      );
      if (settings.readAloud && full.trim()) void speak(full, { voiceName: settings.voiceName, rate: settings.speechRate });
    } catch (e) {
      if ((e as Error).name === "AbortError") return;
      setError((e as Error).message);
      setMsgs((m) => (m[m.length - 1]?.role === "assistant" && !m[m.length - 1].text ? m.slice(0, -1) : m));
    } finally {
      if (abort.current === ac) setStreaming(false);
      save();
    }
  }

  async function startChat() {
    stopSpeaking();
    sessionId.current = newId();
    setMsgs(() => []);
    setSuggestions(null);
    setInput("");
    await streamReply([]);
  }

  async function send(text: string, viaVoice = false) {
    const clean = text.trim().slice(0, LIMITS.chatMessageChars);
    if (!clean || streaming) return;
    stopSpeaking();
    setInput("");
    setSuggestions(null);
    const voice = viaVoice ? pendingVoice.current : null;
    pendingVoice.current = null;
    const prev = msgsRef.current;
    const lastAssistant = [...prev].reverse().find((m) => m.role === "assistant")?.text;
    const userMsg: Msg = { role: "user", text: clean, viaVoice, coaching: "loading" };
    const history = [...prev, userMsg];
    setMsgs(() => history);
    const userIndex = history.length - 1;

    // Coaching runs in parallel with the reply.
    postJSON<{ points: ChatCoachPoint[] }>("/api/corrections", {
      topic,
      level,
      message: clean,
      previousReply: lastAssistant,
      ...(voice ? { voice } : {}),
    })
      .then(({ points }) => setMsgs((m) => m.map((x, i) => (i === userIndex ? { ...x, coaching: points } : x))))
      .catch(() => setMsgs((m) => m.map((x, i) => (i === userIndex ? { ...x, coaching: "error" } : x))))
      .finally(save);

    await streamReply(history);
  }

  const rec = useRecorder(async (samples) => {
    setTranscribing(true);
    try {
      await loadModel(settings.whisperModel);
      const { transcription, pitchTrack } = await analyze(samples);
      const text = transcription.text.trim();
      if (!text) {
        setError("I couldn't make out any words. Try again a bit closer to the mic.");
        return;
      }
      pendingVoice.current = voiceSummary(transcription, pitchTrack);
      if (settings.autoSendVoice) void send(text, true);
      else setInput(text);
    } catch (e) {
      setError(`Couldn't transcribe: ${(e as Error).message}`);
    } finally {
      setTranscribing(false);
    }
  }, 60);

  async function helpMeSay() {
    setSuggestions("loading");
    try {
      const { suggestions } = await postJSON<{ suggestions: string[] }>("/api/suggest", {
        topic,
        level,
        messages: msgsRef.current.map(({ role, text }) => ({ role, text })),
      });
      setSuggestions(suggestions);
    } catch (e) {
      setError((e as Error).message);
      setSuggestions(null);
    }
  }

  const coachingItems = messages
    .map((m, i) => ({ m, i }))
    .filter(({ m }) => m.role === "user")
    .reverse();

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-2xl font-bold">💬 Chat Partner</h1>
        <ModelStatus />
      </div>

      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="text-zinc-600">
          Topic: <b className="text-indigo-700">{topic}</b> · Level: <b className="text-indigo-700">{level}</b>
        </span>
        <button onClick={() => setShowPicker((s) => !s)} className="rounded border border-zinc-300 px-2 py-1 hover:bg-zinc-50">
          Change topic
        </button>
        <button onClick={() => void startChat()} className="rounded border border-zinc-300 px-2 py-1 hover:bg-zinc-50">
          🔄 New chat
        </button>
      </div>
      {showPicker && (
        <div className="rounded-xl border border-zinc-200 bg-white p-4">
          <TopicLevelPicker
            topic={topic}
            level={level}
            compact
            onChange={(v) => {
              updateSettings({ lastTopic: v.topic, defaultLevel: v.level });
              setShowPicker(false);
            }}
          />
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-[1fr_320px]">
        {/* Conversation */}
        <div className="flex h-[65vh] flex-col rounded-xl border border-zinc-200 bg-white">
          <div className="flex-1 space-y-3 overflow-y-auto p-4" data-explainable>
            {messages.map((m, i) => (
              <div key={i} className={`flex ${m.role === "user" ? "justify-end" : "justify-start"}`}>
                <div
                  data-explain-context={m.text}
                  className={`max-w-[80%] rounded-2xl px-4 py-2 ${
                    m.role === "user" ? "bg-indigo-600 text-white" : "bg-zinc-100 text-zinc-900"
                  }`}
                >
                  {m.text || <span className="animate-pulse text-zinc-400">…</span>}
                  {m.viaVoice && <span className="ml-2 text-xs opacity-70">🎙️</span>}
                </div>
              </div>
            ))}
            {Array.isArray(suggestions) && (
              <div className="space-y-2 rounded-xl border border-dashed border-indigo-300 p-3">
                <p className="text-xs font-medium text-indigo-700">You could say… (click to use, then say it out loud!)</p>
                {suggestions.map((s, i) => (
                  <button
                    key={i}
                    onClick={() => {
                      setInput(s);
                      setSuggestions(null);
                    }}
                    className="block w-full rounded-lg bg-indigo-50 px-3 py-2 text-left text-sm text-indigo-900 hover:bg-indigo-100"
                  >
                    {s}
                  </button>
                ))}
              </div>
            )}
            <div ref={bottom} />
          </div>

          {error && <p className="mx-4 mb-2 rounded bg-red-50 p-2 text-sm text-red-700">{error}</p>}
          {rec.error && <p className="mx-4 mb-2 rounded bg-red-50 p-2 text-sm text-red-700">{rec.error}</p>}

          <form
            className="flex items-center gap-2 border-t border-zinc-200 p-3"
            onSubmit={(e) => {
              e.preventDefault();
              void send(input, pendingVoice.current !== null);
            }}
          >
            <button
              type="button"
              onClick={() => {
                stopSpeaking();
                void rec.toggle();
              }}
              disabled={transcribing}
              title={rec.recording ? "Stop recording" : "Talk"}
              className={`h-10 w-10 shrink-0 rounded-full text-white disabled:opacity-50 ${
                rec.recording ? "bg-red-500" : "bg-emerald-600 hover:bg-emerald-700"
              }`}
            >
              {rec.recording ? "⏹" : "🎤"}
            </button>
            {rec.recording && <LevelMeter level={rec.level} />}
            <input
              value={transcribing ? "Transcribing…" : input}
              onChange={(e) => {
                setInput(e.target.value);
                if (!e.target.value) pendingVoice.current = null;
              }}
              disabled={transcribing}
              maxLength={LIMITS.chatMessageChars}
              placeholder={rec.recording ? "Listening… press ⏹ when done" : "Type or press 🎤 to talk"}
              className="flex-1 rounded-lg border border-zinc-300 px-3 py-2"
            />
            <button
              type="button"
              onClick={helpMeSay}
              disabled={streaming || suggestions === "loading"}
              className="rounded-lg border border-zinc-300 px-3 py-2 text-sm hover:bg-zinc-50 disabled:opacity-50"
            >
              {suggestions === "loading" ? "…" : "💡 Help me say it"}
            </button>
            <button
              disabled={!input.trim() || streaming || transcribing}
              className="rounded-lg bg-indigo-600 px-4 py-2 font-medium text-white hover:bg-indigo-700 disabled:opacity-50"
            >
              Send
            </button>
          </form>
        </div>

        {/* Coaching side panel */}
        <aside className="h-[65vh] overflow-y-auto rounded-xl border border-zinc-200 bg-white p-4" data-explainable>
          <p className="mb-3 font-semibold">📋 Coaching</p>
          {coachingItems.length === 0 && (
            <p className="text-sm text-zinc-500">Tips on grammar, wording, tone and delivery will show up here as you chat.</p>
          )}
          <div className="space-y-3">
            {coachingItems.map(({ m, i }) => (
              <div key={i} className="border-b border-zinc-100 pb-3 text-sm">
                <p className="mb-1 truncate text-xs text-zinc-400">“{m.text}”</p>
                {m.coaching === "loading" && <p className="text-zinc-400">Checking…</p>}
                {m.coaching === "error" && <p className="text-zinc-400">Couldn&apos;t check this one.</p>}
                {Array.isArray(m.coaching) && m.coaching.length === 0 && <p className="text-emerald-600">👍 Sounds natural!</p>}
                {Array.isArray(m.coaching) &&
                  m.coaching.map((p, k) => (
                    <div key={k} className="mb-2">
                      <span className="rounded bg-zinc-100 px-1.5 py-0.5 text-xs text-zinc-600">{CATEGORY_LABELS[p.category]}</span>
                      <p className="mt-1">
                        <span className="text-red-600 line-through">{p.original}</span> →{" "}
                        <span className="font-medium text-emerald-700">{p.better}</span>
                      </p>
                      <p className="text-xs text-zinc-500">{p.why}</p>
                    </div>
                  ))}
              </div>
            ))}
          </div>
        </aside>
      </div>
    </div>
  );
}
