"use client";
import { useEffect, useState } from "react";
import { MicCheck } from "@/components/MicCheck";
import { THEME_ICON, THEME_LABEL } from "@/components/Theme";
import { englishVoices, speak, ttsSupported } from "@/lib/audio/tts";
import { WHISPER_MODELS } from "@/lib/config";
import { comboFromEvent, validateCombo } from "@/lib/shortcuts";
import { DEFAULT_SETTINGS, store, useSettings } from "@/lib/store";
import { LEVELS } from "@/lib/topics";
import type { Level } from "@/lib/types";

function Row({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-2 border-b border-zinc-100 py-4 sm:flex-row sm:items-center sm:justify-between">
      <div>
        <p className="font-medium">{label}</p>
        {hint && <p className="text-xs text-zinc-500">{hint}</p>}
      </div>
      <div>{children}</div>
    </div>
  );
}

function Toggle({ on, onChange }: { on: boolean; onChange: (v: boolean) => void }) {
  return (
    <button
      role="switch"
      aria-checked={on}
      onClick={() => onChange(!on)}
      className={`relative h-6 w-11 rounded-full transition ${on ? "bg-indigo-600" : "bg-zinc-300"}`}
    >
      <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white transition ${on ? "left-5" : "left-0.5"}`} />
    </button>
  );
}

export default function SettingsPage() {
  const [s, update] = useSettings();
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [recording, setRecording] = useState(false);
  const [comboError, setComboError] = useState<string | null>(null);
  const [cleared, setCleared] = useState(false);

  useEffect(() => {
    if (!ttsSupported()) return;
    const load = () => setVoices(englishVoices());
    load();
    speechSynthesis.addEventListener("voiceschanged", load);
    return () => speechSynthesis.removeEventListener("voiceschanged", load);
  }, []);

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold">⚙️ Settings</h1>

      <section className="rounded-xl border border-zinc-200 bg-surface px-5">
        <h2 className="pt-4 text-sm font-semibold uppercase tracking-wide text-zinc-500">Appearance</h2>
        <Row label="Theme" hint="System follows your Windows light/dark setting.">
          <div className="flex gap-2">
            {(["light", "dark", "system"] as const).map((t) => (
              <button
                key={t}
                onClick={() => update({ theme: t })}
                aria-pressed={s.theme === t}
                className={`rounded-lg border px-3 py-1.5 text-sm ${
                  s.theme === t ? "border-indigo-600 bg-indigo-50" : "border-zinc-300"
                }`}
              >
                {THEME_ICON[t]} {THEME_LABEL[t]}
              </button>
            ))}
          </div>
        </Row>
      </section>

      <section className="rounded-xl border border-zinc-200 bg-surface px-5">
        <h2 className="pt-4 text-sm font-semibold uppercase tracking-wide text-zinc-500">Speech</h2>
        <Row label="Speech recognition model" hint="Runs in your browser. Switching downloads the other model once.">
          <div className="flex gap-2">
            {(Object.keys(WHISPER_MODELS) as (keyof typeof WHISPER_MODELS)[]).map((k) => (
              <button
                key={k}
                onClick={() => update({ whisperModel: k })}
                className={`rounded-lg border px-3 py-1.5 text-sm ${
                  s.whisperModel === k ? "border-indigo-600 bg-indigo-50" : "border-zinc-300"
                }`}
              >
                {WHISPER_MODELS[k].label} <span className="text-xs text-zinc-500">{WHISPER_MODELS[k].approxSize}</span>
              </button>
            ))}
          </div>
        </Row>
        <Row label="Microphone check">
          <MicCheck />
        </Row>
      </section>

      <section className="rounded-xl border border-zinc-200 bg-surface px-5">
        <h2 className="pt-4 text-sm font-semibold uppercase tracking-wide text-zinc-500">Read aloud</h2>
        <Row label="Read scripts and typed-chat replies aloud" hint="Uses your browser's voices. Off by default. Voice chat always speaks its replies.">
          <Toggle on={s.readAloud} onChange={(v) => update({ readAloud: v })} />
        </Row>
            <Row label="Voice" hint="Edge has very natural “Online (Natural)” voices.">
              <select
                value={s.voiceName ?? ""}
                onChange={(e) => update({ voiceName: e.target.value || undefined })}
                className="max-w-xs rounded-lg border border-zinc-300 px-2 py-1.5 text-sm"
              >
                <option value="">Automatic</option>
                {voices.map((v) => (
                  <option key={v.name} value={v.name}>
                    {v.name} ({v.lang})
                  </option>
                ))}
              </select>
            </Row>
            <Row label={`Speed: ${s.speechRate.toFixed(1)}×`}>
              <div className="flex items-center gap-2">
                <input
                  type="range"
                  min={0.8}
                  max={1.2}
                  step={0.1}
                  value={s.speechRate}
                  onChange={(e) => update({ speechRate: Number(e.target.value) })}
                />
                <button
                  onClick={() => speak("Hey, how's it going? Wanna grab a coffee later?", { voiceName: s.voiceName, rate: s.speechRate })}
                  className="rounded border border-zinc-300 px-2 py-1 text-sm"
                >
                  🔊 Try
                </button>
              </div>
            </Row>
      </section>

      <section className="rounded-xl border border-zinc-200 bg-surface px-5">
        <h2 className="pt-4 text-sm font-semibold uppercase tracking-wide text-zinc-500">Practice</h2>
        <Row label="Default level">
          <div className="flex gap-2">
            {LEVELS.map((l) => (
              <button
                key={l.id}
                onClick={() => update({ defaultLevel: l.id as Level })}
                className={`rounded-lg border px-3 py-1.5 text-sm ${
                  s.defaultLevel === l.id ? "border-indigo-600 bg-indigo-50" : "border-zinc-300"
                }`}
              >
                {l.label}
              </button>
            ))}
          </div>
        </Row>
      </section>

      <section className="rounded-xl border border-zinc-200 bg-surface px-5">
        <h2 className="pt-4 text-sm font-semibold uppercase tracking-wide text-zinc-500">Phrase explainer</h2>
        <Row label="Explain words and phrases" hint="See what slang, idioms and words mean in scripts and chat.">
          <Toggle on={s.explainerEnabled} onChange={(v) => update({ explainerEnabled: v })} />
        </Row>
        {s.explainerEnabled && (
          <>
            <Row label="Explain a word" hint="Hold this key and click a word.">
              <div className="flex gap-2">
                {(["alt", "ctrl"] as const).map((m) => (
                  <button
                    key={m}
                    onClick={() => update({ shortcuts: { ...s.shortcuts, explainWordModifier: m } })}
                    className={`rounded-lg border px-3 py-1.5 text-sm ${
                      s.shortcuts.explainWordModifier === m ? "border-indigo-600 bg-indigo-50" : "border-zinc-300"
                    }`}
                  >
                    {m === "alt" ? "Alt" : "Ctrl"} + click
                  </button>
                ))}
              </div>
            </Row>
            <Row label="Explain a selected phrase" hint="Select text, then press this shortcut. Click the box and press keys to change it.">
              <div className="flex flex-col items-end gap-1">
                <div className="flex gap-2">
                  <button
                    onClick={() => {
                      setRecording(true);
                      setComboError(null);
                    }}
                    onBlur={() => setRecording(false)}
                    onKeyDown={(e) => {
                      if (!recording) return;
                      e.preventDefault();
                      if (e.key === "Escape") {
                        setRecording(false);
                        return;
                      }
                      const combo = comboFromEvent(e);
                      if (!combo) return;
                      const err = validateCombo(combo);
                      if (err) {
                        setComboError(err);
                        return;
                      }
                      update({ shortcuts: { ...s.shortcuts, explainSelection: combo } });
                      setRecording(false);
                      setComboError(null);
                    }}
                    className={`min-w-32 rounded-lg border px-3 py-1.5 font-mono text-sm ${
                      recording ? "border-indigo-600 bg-indigo-50 text-indigo-700" : "border-zinc-300"
                    }`}
                  >
                    {recording ? "Press keys…" : s.shortcuts.explainSelection}
                  </button>
                  <button
                    onClick={() => {
                      update({ shortcuts: DEFAULT_SETTINGS.shortcuts });
                      setComboError(null);
                    }}
                    className="rounded-lg border border-zinc-300 px-3 py-1.5 text-sm hover:bg-zinc-50"
                  >
                    Reset to default
                  </button>
                </div>
                {comboError && <p className="text-xs text-red-600">{comboError}</p>}
              </div>
            </Row>
          </>
        )}
      </section>

      <section className="rounded-xl border border-zinc-200 bg-surface px-5">
        <h2 className="pt-4 text-sm font-semibold uppercase tracking-wide text-zinc-500">Data</h2>
        <Row label="Clear practice history" hint="Removes saved scores and chats from this browser.">
          <button
            onClick={() => {
              if (confirm("Delete all practice history from this browser? This can't be undone.")) {
                store.clearHistory();
                setCleared(true);
              }
            }}
            className="rounded-lg border border-red-300 px-3 py-1.5 text-sm text-red-600 hover:bg-red-50"
          >
            {cleared ? "Cleared" : "Clear history"}
          </button>
        </Row>
      </section>
    </div>
  );
}
