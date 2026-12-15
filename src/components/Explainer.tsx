"use client";
// Phrase explainer: Alt+click a word, or select a phrase and press the shortcut (default Alt+X).
// Works inside any element marked with data-explainable; context comes from the closest [data-explain-context].
import { useCallback, useEffect, useRef, useState } from "react";
import { postJSON, postLines } from "@/lib/api";
import { speak, ttsSupported } from "@/lib/audio/tts";
import { cleanWord } from "@/lib/scoring/normalize";
import { isTypingTarget, matchesCombo } from "@/lib/shortcuts";
import { useSettings } from "@/lib/store";
import type { Explanation, PronouncedWord, ScriptPhrase } from "@/lib/types";

// Phrases already explained by the script generator (no API call needed).
const known = new Map<string, ScriptPhrase>();
export function setKnownPhrases(phrases: ScriptPhrase[]) {
  known.clear();
  phrases.forEach((p) => known.set(normPhrase(p.text), p));
}
function normPhrase(s: string) {
  return s.split(/\s+/).map(cleanWord).filter(Boolean).join(" ");
}

// Answers already fetched this session, keyed by phrase + context (repeat clicks are instant).
interface Answer {
  data: Explanation;
  pron: PronouncedWord[];
}
const answered = new Map<string, Answer>();
const MAX_ANSWERED = 200;
function remember(key: string, answer: Answer) {
  if (answered.size >= MAX_ANSWERED) answered.delete(answered.keys().next().value as string);
  answered.set(key, answer);
}

interface PopupState {
  phrase: string;
  x: number;
  y: number;
  loading: boolean;
  data?: Explanation;
  /** Dictionary pronunciation, word by word (IPA). */
  pron?: PronouncedWord[];
  error?: string;
}

/** "/ˈhæŋ ˈaʊt/"; unknown words are shown as plain text. Null if no word is in the dictionary. */
function Pronunciation({ words }: { words: PronouncedWord[] }) {
  if (!words.some((w) => w.ipa)) return null;
  return (
    <span className="font-mono text-sm text-zinc-600" title="American English pronunciation (IPA)">
      /
      {words.map((w, i) => (
        <span key={i}>
          {i > 0 && " "}
          {w.ipa ?? <span className="font-sans italic text-zinc-400">{w.word}</span>}
        </span>
      ))}
      /
    </span>
  );
}

const KIND_LABEL: Record<string, string> = {
  slang: "Slang",
  idiom: "Idiom",
  reduced_form: "Reduced form",
  phrasal_verb: "Phrasal verb",
  word: "Word",
};

function wordAtPoint(x: number, y: number): string | null {
  const doc = document as Document & {
    caretPositionFromPoint?: (x: number, y: number) => { offsetNode: Node; offset: number } | null;
  };
  let node: Node | null = null;
  let offset = 0;
  if (doc.caretPositionFromPoint) {
    const p = doc.caretPositionFromPoint(x, y);
    if (p) {
      node = p.offsetNode;
      offset = p.offset;
    }
  } else if (document.caretRangeFromPoint) {
    const r = document.caretRangeFromPoint(x, y);
    if (r) {
      node = r.startContainer;
      offset = r.startOffset;
    }
  }
  if (!node || node.nodeType !== Node.TEXT_NODE) return null;
  const text = node.textContent ?? "";
  const isWordChar = (c: string) => /[A-Za-z0-9'’-]/.test(c);
  let s = offset;
  let e = offset;
  while (s > 0 && isWordChar(text[s - 1])) s--;
  while (e < text.length && isWordChar(text[e])) e++;
  const word = text.slice(s, e).replace(/^[-']+|[-']+$/g, "");
  return word || null;
}

function contextFor(el: Element | null) {
  const ctx = el?.closest("[data-explain-context]");
  return (ctx?.getAttribute("data-explain-context") || ctx?.textContent || "").slice(0, 400);
}

export function ExplainerProvider() {
  const [settings] = useSettings();
  const [popup, setPopup] = useState<PopupState | null>(null);
  const reqId = useRef(0);
  const popupRef = useRef<HTMLDivElement>(null);

  /** Close the popup. Bumping reqId makes a still-loading answer land nowhere (no reopening). */
  const close = useCallback(() => {
    reqId.current++;
    setPopup(null);
  }, []);

  useEffect(() => {
    if (!settings.explainerEnabled) return;

    const explain = (phrase: string, context: string, x: number, y: number) => {
      const id = ++reqId.current;
      // Apply a change only if this is still the open popup (closed or replaced → ignored).
      const update = (patch: Partial<PopupState>) =>
        setPopup((p) => (p && id === reqId.current ? { ...p, ...patch } : p));
      const norm = normPhrase(phrase);

      // The script generator already explained this phrase: show it instantly and only
      // fetch the (instant, dictionary) pronunciation.
      const k = known.get(norm);
      if (k) {
        setPopup({ phrase, x, y, loading: false, data: { meaning: k.meaning, example: "", kind: k.kind } });
        postJSON<{ pronunciation: PronouncedWord[] }>("/api/pronounce", { phrase })
          .then(({ pronunciation }) => update({ pron: pronunciation }))
          .catch(() => {});
        return;
      }
      const key = `${norm}|${context}`;
      const cached = answered.get(key);
      if (cached) {
        setPopup({ phrase, x, y, loading: false, data: cached.data, pron: cached.pron });
        return;
      }

      setPopup({ phrase, x, y, loading: true });
      // Pronunciation arrives first (dictionary), then the meaning, then the example.
      let pron: PronouncedWord[] = [];
      postLines<Explanation & { pronunciation?: PronouncedWord[] }>("/api/explain", { phrase, context }, (partial) => {
        if (partial.pronunciation) {
          pron = partial.pronunciation;
          update({ pron });
        }
        if (partial.meaning) {
          update({ data: { meaning: partial.meaning, example: "", kind: "" as Explanation["kind"] } });
        }
      })
        .then((data) => {
          remember(key, { data, pron });
          update({ loading: false, data });
        })
        .catch((err: Error) => update({ loading: false, data: undefined, error: err.message }));
    };

    const onClick = (e: MouseEvent) => {
      const mod = settings.shortcuts.explainWordModifier;
      const pressed = mod === "alt" ? e.altKey && !e.ctrlKey : e.ctrlKey && !e.altKey;
      const target = e.target as Element | null;
      if (!pressed) {
        // A normal click anywhere outside the popup closes it.
        if (!popupRef.current?.contains(target)) close();
        return;
      }
      if (!target?.closest("[data-explainable]")) return;
      const word = wordAtPoint(e.clientX, e.clientY);
      if (!word) return;
      e.preventDefault();
      e.stopPropagation();
      explain(word, contextFor(target), e.clientX, e.clientY);
    };

    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        close();
        return;
      }
      if (isTypingTarget(e.target)) return;
      if (!matchesCombo(e, settings.shortcuts.explainSelection)) return;
      const sel = window.getSelection();
      const text = sel?.toString().trim();
      if (!sel || !text || sel.rangeCount === 0) return;
      const anchor = sel.anchorNode instanceof Element ? sel.anchorNode : sel.anchorNode?.parentElement ?? null;
      if (!anchor?.closest("[data-explainable]")) return;
      e.preventDefault();
      const rect = sel.getRangeAt(0).getBoundingClientRect();
      explain(text.slice(0, 120), contextFor(anchor), rect.left + rect.width / 2, rect.bottom);
    };

    window.addEventListener("click", onClick, true);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("click", onClick, true);
      window.removeEventListener("keydown", onKey);
    };
  }, [close, settings.explainerEnabled, settings.shortcuts.explainWordModifier, settings.shortcuts.explainSelection]);

  if (!popup) return null;
  const left = typeof window !== "undefined" ? Math.min(popup.x, window.innerWidth - 340) : popup.x;
  return (
    <div
      ref={popupRef}
      role="dialog"
      aria-label={`Meaning of ${popup.phrase}`}
      className="fixed z-50 w-80 rounded-xl border border-zinc-200 bg-surface p-4 shadow-xl"
      style={{ left: Math.max(8, left - 20), top: popup.y + 14 }}
    >
      <div className="mb-1 flex items-start justify-between gap-2">
        <p className="font-semibold text-zinc-900">“{popup.phrase}”</p>
        <button onClick={close} className="text-zinc-400 hover:text-zinc-700" aria-label="Close">
          ✕
        </button>
      </div>
      <div className="mb-2 flex flex-wrap items-center gap-2">
        {popup.pron && <Pronunciation words={popup.pron} />}
        {ttsSupported() && (
          <button
            onClick={() => void speak(popup.phrase, { voiceName: settings.voiceName, rate: settings.speechRate })}
            className="rounded-md border border-zinc-300 px-1.5 py-0.5 text-xs text-zinc-600 hover:bg-zinc-100"
            title="Hear it"
            aria-label={`Hear “${popup.phrase}”`}
          >
            🔊
          </button>
        )}
      </div>
      {popup.data && (
        <>
          {popup.data.kind && (
            <span className="mb-2 inline-block rounded-full bg-indigo-50 px-2 py-0.5 text-xs font-medium text-indigo-700">
              {KIND_LABEL[popup.data.kind] ?? popup.data.kind}
            </span>
          )}
          <p className="text-sm text-zinc-800">{popup.data.meaning}</p>
          {popup.data.example && <p className="mt-2 text-sm italic text-zinc-500">e.g. “{popup.data.example}”</p>}
        </>
      )}
      {popup.loading && (
        <p className="mt-1 text-sm text-zinc-400">{popup.data ? "Adding an example…" : "Looking it up…"}</p>
      )}
      {popup.error && <p className="text-sm text-red-600">{popup.error}</p>}
    </div>
  );
}
