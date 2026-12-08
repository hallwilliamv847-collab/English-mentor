"use client";
import { useEffect, useRef, useState } from "react";
import { ModelStatus } from "@/components/ModelStatus";
import { TopicLevelPicker } from "@/components/TopicLevelPicker";
import { useHandsFree } from "@/components/useHandsFree";
import { postJSON, postStream } from "@/lib/api";
import { analyze, loadModel } from "@/lib/audio/engine";
import { SentenceSpeaker, stopSpeaking } from "@/lib/audio/tts";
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

/** Where a hands-free voice turn is. */
type Phase = "idle" | "listening" | "transcribing" | "thinking" | "speaking";

export default function ChatPage() {
  const [settings, updateSettings] = useSettings();
  const topic = settings.lastTopic;
  const level = settings.defaultLevel;
  const voiceMode = settings.chatMode === "voice";

  const [messages, setMessages] = useState<Msg[]>([]);
  const [input, setInput] = useState("");
  const [streaming, setStreaming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [suggestions, setSuggestions] = useState<string[] | "loading" | null>(null);
  const [showPicker, setShowPicker] = useState(false);
  const [phase, setPhase] = useState<Phase>("idle");
  const [paused, setPaused] = useState(false);

  const sessionId = useRef<string>("");
  const abort = useRef<AbortController | null>(null);
  const speaker = useRef<SentenceSpeaker | null>(null);
  const bottom = useRef<HTMLDivElement>(null);
  const msgsRef = useRef<Msg[]>([]);
  // Latest values for async code (replies finish long after the render that started them).
  const live = useRef({ voiceMode, settings });
  useEffect(() => {
    live.current = { voiceMode, settings };
  });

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
      speaker.current?.cancel();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [topic, level]);

  /** Back to the learner's turn (voice mode) once the partner is done. */
  function yourTurn() {
    setPhase(live.current.voiceMode ? "listening" : "idle");
  }

  function setMode(mode: "type" | "voice") {
    if (mode === settings.chatMode) return;
    updateSettings({ chatMode: mode });
    setSuggestions(null);
    setError(null);
    if (mode === "voice") {
      setPaused(false);
      loadModel(settings.whisperModel).catch(() => {});
      if (!streaming) setPhase("listening");
    } else {
      speaker.current?.cancel();
      setPhase("idle");
    }
  }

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

  /**
   * Stream the partner's reply. Resolves when the text is complete; `spoken` resolves when
   * the partner has finished saying it (voice mode or read-aloud), sentence by sentence.
   */
  async function streamReply(history: Msg[]): Promise<{ spoken: Promise<void> }> {
    abort.current?.abort();
    speaker.current?.cancel();
    const ac = new AbortController();
    abort.current = ac;
    const { voiceMode: voice, settings: s } = live.current;
    const talk = voice || s.readAloud ? new SentenceSpeaker({ voiceName: s.voiceName, rate: s.speechRate }) : null;
    speaker.current = talk;

    setStreaming(true);
    setError(null);
    if (voice) setPhase("thinking");
    setMsgs((m) => [...m, { role: "assistant", text: "" }]);
    let spoken: Promise<void> = Promise.resolve();
    try {
      const full = await postStream(
        "/api/chat",
        { topic, level, messages: history.slice(-LIMITS.chatHistoryMessages).map(({ role, text }) => ({ role, text })) },
        (text) => {
          if (voice) setPhase("speaking");
          talk?.feed(text);
          setMsgs((m) => {
            const copy = [...m];
            copy[copy.length - 1] = { role: "assistant", text };
            return copy;
          });
        },
        ac.signal,
      );
      if (talk) spoken = talk.finish(full);
    } catch (e) {
      if ((e as Error).name === "AbortError") return { spoken };
      setError((e as Error).message);
      setMsgs((m) => (m[m.length - 1]?.role === "assistant" && !m[m.length - 1].text ? m.slice(0, -1) : m));
    } finally {
      if (abort.current === ac) setStreaming(false);
      save();
    }
    return { spoken };
  }

  async function startChat() {
    stopSpeaking();
    sessionId.current = newId();
    setMsgs(() => []);
    setSuggestions(null);
    setInput("");
    const { spoken } = await streamReply([]);
    await spoken;
    if (abort.current?.signal.aborted === false) yourTurn();
  }

  async function send(text: string, voice: VoiceSummary | null = null) {
    const clean = text.trim().slice(0, LIMITS.chatMessageChars);
    if (!clean || streaming) return;
    stopSpeaking();
    setInput("");
    setSuggestions(null);
    const prev = msgsRef.current;
    const lastAssistant = [...prev].reverse().find((m) => m.role === "assistant")?.text;
    const userMsg: Msg = { role: "user", text: clean, viaVoice: voice !== null, coaching: "loading" };
    const history = [...prev, userMsg];
    setMsgs(() => history);
    const userIndex = history.length - 1;

    // Reply first: the local model answers one request at a time, so coaching waits until
    // the partner's reply is written (it's checked while the partner is still speaking).
    const ac = abort.current;
    const { spoken } = await streamReply(history);
    void postJSON<{ points: ChatCoachPoint[] }>("/api/corrections", {
      topic,
      level,
      message: clean,
      previousReply: lastAssistant,
      ...(voice ? { voice } : {}),
    })
      .then(({ points }) => setMsgs((m) => m.map((x, i) => (i === userIndex ? { ...x, coaching: points } : x))))
      .catch(() => setMsgs((m) => m.map((x, i) => (i === userIndex ? { ...x, coaching: "error" } : x))))
      .finally(save);

    await spoken;
    if (abort.current !== ac) yourTurn();
  }

  // ---- Hands-free voice ----
  const mic = useHandsFree({
    on: voiceMode && !paused,
    armed: voiceMode && !paused && phase === "listening",
    onUtterance: async (samples) => {
      setPhase("transcribing");
      try {
        await loadModel(settings.whisperModel);
        const { transcription, pitchTrack } = await analyze(samples);
        const text = transcription.text.trim();
        // Whisper hears "you" / "Thank you." in near-silence; treat tiny results as noise.
        if (!text || /^(you|thank you)[.!]?$/i.test(text)) {
          setPhase("listening");
          return;
        }
        await send(text, voiceSummary(transcription, pitchTrack));
      } catch (e) {
        setError(`Couldn't transcribe: ${(e as Error).message}`);
        setPhase("listening");
      }
    },
  });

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

  const voiceStatus = paused
    ? "Paused. Press Resume when you're ready."
    : mic.error
      ? mic.error
      : !mic.ready
        ? "Starting the microphone…"
        : phase === "listening"
          ? mic.hearing
            ? "Listening… just stop talking when you're done."
            : "Your turn. Just start talking!"
          : phase === "transcribing"
            ? "Got it. Writing down what you said…"
            : phase === "thinking"
              ? "Thinking…"
              : phase === "speaking"
                ? "Your partner is talking…"
                : "…";

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-2xl font-bold">💬 Chat Partner</h1>
        {voiceMode && <ModelStatus />}
      </div>

      <div className="flex flex-wrap items-center gap-2 text-sm">
        <div className="mr-2 inline-flex rounded-lg border border-zinc-300 p-0.5" role="group" aria-label="Chat mode">
          {(["type", "voice"] as const).map((m) => (
            <button
              key={m}
              onClick={() => setMode(m)}
              aria-pressed={settings.chatMode === m}
              className={`rounded-md px-3 py-1 font-medium ${
                settings.chatMode === m ? "bg-indigo-600 text-white" : "text-zinc-700 hover:bg-zinc-50"
              }`}
            >
              {m === "type" ? "⌨️ Type" : "🎙️ Voice"}
            </button>
          ))}
        </div>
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
        <div className="rounded-xl border border-zinc-200 bg-surface p-4">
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

      <div className="grid gap-4 md:grid-cols-[1fr_280px] lg:grid-cols-[1fr_320px]">
        {/* Conversation */}
        <div className="flex h-[65vh] flex-col rounded-xl border border-zinc-200 bg-surface">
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
                <p className="text-xs font-medium text-indigo-700">
                  {voiceMode ? "You could say… (just say it out loud!)" : "You could say… (click to use, then say it out loud!)"}
                </p>
                {suggestions.map((s, i) =>
                  voiceMode ? (
                    <p key={i} className="rounded-lg bg-indigo-50 px-3 py-2 text-sm text-indigo-900">
                      {s}
                    </p>
                  ) : (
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
                  ),
                )}
              </div>
            )}
            <div ref={bottom} />
          </div>

          {error && <p className="mx-4 mb-2 rounded bg-red-50 p-2 text-sm text-red-700">{error}</p>}

          {voiceMode ? (
            <div className="flex flex-col items-center gap-3 border-t border-zinc-200 p-4">
              <VoiceOrb phase={paused || mic.error ? "idle" : phase} hearing={mic.hearing} level={mic.level} />
              <p className="text-center text-sm text-zinc-700" aria-live="polite">
                {voiceStatus}
              </p>
              <div className="flex flex-wrap items-center justify-center gap-2">
                <button
                  onClick={() => {
                    if (paused) {
                      setPaused(false);
                      if (!streaming) setPhase("listening");
                    } else {
                      setPaused(true);
                      speaker.current?.cancel();
                    }
                  }}
                  className="rounded-lg border border-zinc-300 px-3 py-1.5 text-sm hover:bg-zinc-50"
                >
                  {paused ? "▶️ Resume" : "⏸ Pause"}
                </button>
                <button
                  type="button"
                  onClick={helpMeSay}
                  disabled={streaming || suggestions === "loading"}
                  className="rounded-lg border border-zinc-300 px-3 py-1.5 text-sm hover:bg-zinc-50 disabled:opacity-50"
                >
                  {suggestions === "loading" ? "…" : "💡 Help me say it"}
                </button>
              </div>
              <p className="text-xs text-zinc-400">Tip: use headphones so the mic doesn&apos;t hear your partner.</p>
            </div>
          ) : (
            <form
              className="flex items-center gap-2 border-t border-zinc-200 p-3"
              onSubmit={(e) => {
                e.preventDefault();
                void send(input);
              }}
            >
              <input
                value={input}
                onChange={(e) => setInput(e.target.value)}
                maxLength={LIMITS.chatMessageChars}
                placeholder="Type your message…"
                className="min-w-0 flex-1 rounded-lg border border-zinc-300 px-3 py-2"
              />
              <button
                type="button"
                onClick={helpMeSay}
                disabled={streaming || suggestions === "loading"}
                className="rounded-lg border border-zinc-300 px-3 py-2 text-sm hover:bg-zinc-50 disabled:opacity-50"
                title="Help me say it"
              >
                {suggestions === "loading" ? "…" : "💡"}
                <span className="hidden sm:inline"> Help me say it</span>
              </button>
              <button
                disabled={!input.trim() || streaming}
                className="rounded-lg bg-indigo-600 px-4 py-2 font-medium text-white hover:bg-indigo-500 disabled:opacity-50"
              >
                Send
              </button>
            </form>
          )}
        </div>

        {/* Coaching side panel */}
        <aside className="h-[65vh] overflow-y-auto rounded-xl border border-zinc-200 bg-surface p-4" data-explainable>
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

/** Big status circle for voice mode: pulses with your voice while it's your turn. */
function VoiceOrb({ phase, hearing, level }: { phase: Phase; hearing: boolean; level: number }) {
  const color =
    phase === "listening"
      ? hearing
        ? "bg-emerald-500"
        : "bg-emerald-400"
      : phase === "speaking"
        ? "bg-indigo-500"
        : phase === "idle"
          ? "bg-zinc-300"
          : "bg-amber-400";
  const icon = phase === "listening" ? "🎙️" : phase === "speaking" ? "🔊" : phase === "idle" ? "⏸" : "💭";
  const scale = phase === "listening" ? 1 + level * 0.35 : 1;
  return (
    <div
      className={`flex h-20 w-20 items-center justify-center rounded-full text-3xl text-white shadow-md transition-transform duration-100 ${color} ${
        phase === "thinking" || phase === "transcribing" || phase === "speaking" ? "animate-pulse" : ""
      }`}
      style={{ transform: `scale(${scale})` }}
      aria-hidden
    >
      {icon}
    </div>
  );
}
