# EnglishMentor — Product & Technical Spec

> Status: Draft v2 · Date: 2026-12-07

## 1. Overview

EnglishMentor is a web app that helps learners improve **spoken, casual English**. It has two modes:

1. **Chat Partner** — a relaxed voice/text conversation with Claude about a chosen topic, with a coaching side panel.
2. **Read & Score** — Claude writes a short, natural spoken script; the user reads it aloud; the app transcribes the reading, marks each word, measures pitch and timing, and Claude coaches.

The language throughout is **very spoken English**: contractions, fillers, everyday idioms and reduced forms (gonna, wanna, kinda, y'know, I mean).

### Goals
- Make speaking practice feel like talking to a friend, not taking a test.
- Give concrete feedback on pronunciation, intonation, rhythm/fluency, tone and grammar that the user can act on immediately.
- Free to run by default: a local model via Ollama answers all routes offline. Claude is an optional, paid upgrade (no paid speech services either way).
- Keep the user's audio private (all audio processing runs in the browser).

### Non-goals for V1
- User accounts, login, cloud sync. (Accounts may come later; storage sits behind an interface so it can sync to a server.)
- Phoneme-level pronunciation scoring (e.g. Azure Pronunciation Assessment). The scoring layer is swappable so this can be added later.
- macOS, Linux and mobile platforms.
- Native desktop or mobile apps (the web app can be wrapped later).
- Languages other than English.

---

## 2. Platform

- **Windows 10 and 11 only in V1.**
- Browsers: **latest Google Chrome and Microsoft Edge**. Other browsers are untested; show a notice suggesting Chrome or Edge.
- No macOS-specific code paths or Cmd-key shortcuts.

---

## 3. Tech Stack

| Area | Choice |
|---|---|
| Framework | Next.js (App Router) + TypeScript |
| Styling | Tailwind CSS |
| LLM | Switchable with `LLM_PROVIDER`, always called only from server route handlers: `local` (default) = an open-weight model run by Ollama on the user's PC, free and offline; `claude` = Claude via official `@anthropic-ai/sdk` |
| Default models | Local: `gemma3:4b` (fits a 4 GB GPU; override with `OLLAMA_MODEL`). Claude: `claude-opus-5-5`. Both set in `src/lib/config.ts` |
| Speech-to-text | Whisper running in the browser via Transformers.js (WebGPU when available, WASM fallback), in a Web Worker |
| Pitch / loudness analysis | Web Audio API + a pitch detector (YIN or autocorrelation) in a Web Worker |
| Text-to-speech | Browser `speechSynthesis` (optional feature, off by default) |
| Audio capture | `MediaRecorder` / Web Audio API, resampled to 16 kHz mono for Whisper |
| Storage | `localStorage` / IndexedDB behind a `Store` interface |

### Credentials
- Local development: `ant auth login` (browser sign-in, picked up automatically by the SDK) or `ANTHROPIC_API_KEY` in `.env.local`.
- `.env.local` is git-ignored. The key is never sent to the browser.

---

## 4. Architecture

```
Browser                                         Next.js server
┌──────────────────────────────────────┐        ┌────────────────────────────┐
│ UI (React)                           │        │ /api/script                │
│  ├─ Mic + recorder                   │        │ /api/coach                 │
│  ├─ Whisper worker (STT + timings)   │──HTTP─▶│ /api/chat     (stream)     │──▶ Claude API
│  ├─ Pitch worker (pitch, loudness)   │ text   │ /api/corrections           │
│  ├─ Scorer (alignment, metrics)      │ only   │ /api/suggest               │
│  ├─ Shortcut manager                 │        │ /api/explain               │
│  ├─ speechSynthesis (optional TTS)   │        └────────────────────────────┘
│  └─ Store (settings, history)        │
└──────────────────────────────────────┘
```

- Audio **never leaves the browser**. Only text (script, transcript, scores, pitch summaries) is sent to the server.
- The scorer sits behind a `Scorer` interface so a different engine (e.g. Azure) can replace it without UI changes.
- Storage sits behind a `Store` interface so a server-backed implementation can be added when accounts arrive.

```ts
interface Scorer {
  score(script: Script, audio: Float32Array): Promise<ScoreResult>;
}

interface Store {
  getSettings(): Promise<Settings>;
  saveSettings(s: Settings): Promise<void>;
  addAttempt(a: ScriptAttempt): Promise<void>;
  addChatSession(c: ChatSession): Promise<void>;
  listHistory(filter?: HistoryFilter): Promise<(ScriptAttempt | ChatSession)[]>;
}
```

---

## 5. Features

All features **F1–F30 ship in V1**. Each lists a description and acceptance criteria.

### 5.1 General

#### F1 — Home screen
Two large buttons: **Chat Partner** and **Read & Score**, with topic and level pickers.
- [ ] Both modes reachable in one click from `/`.
- [ ] Last-used topic and level are pre-selected.

#### F2 — Topic picker
Preset topics: Small talk, Coffee shop & restaurant, Travel & airport, Job interview, Work meetings, Phone calls, Shopping, Making friends, Dating, Sports & hobbies, Movies & music. Plus a **custom topic** text box.
- [ ] Custom topic accepts up to 100 characters and is passed to Claude as user content.

#### F3 — Level picker
Beginner / Intermediate / Advanced. Affects script length, vocabulary, slang density and Claude's reply length.

| Level | Script length | Style |
|---|---|---|
| Beginner | 3–4 short sentences (~40 words) | Common contractions, few idioms, simple words |
| Intermediate | 5–7 sentences (~80 words) | Fillers, reduced forms, a couple of idioms |
| Advanced | 8–10 sentences (~130 words) | Fast natural speech, slang, phrasal verbs, idioms |

#### F4 — In-browser Whisper speech recognition
- Runs in a Web Worker so the UI stays responsive.
- Model downloads on first use, then is cached by the browser; a progress bar shows download status.
- Uses WebGPU if available, otherwise WASM.
- Returns text plus **word-level timestamps** (used for pauses, rhythm, stress and intonation).
- [ ] Works offline after the first model download (except Claude features).
- [ ] Clear error if mic permission is denied or the browser lacks support.

#### F5 — Model size setting
- **Fast**: `whisper-base.en` (~75 MB). **Accurate**: `whisper-small.en` (~250 MB, quantized where available).
- Default: Fast. Switching triggers a one-time download of the other model.

#### F6 — Read-aloud toggle
- Optional, **off by default**. When on, scripts (F11) and chat replies (F21) can be spoken via `speechSynthesis`.
- Hidden if the browser has no English voices.

#### F7 — Mic check
- Live input level meter and a "Test" button that records 3 seconds and plays it back.

#### F8 — Settings page
- Whisper model size, read-aloud on/off, voice, speech rate, default level, phrase-explainer on/off and **shortcuts** (see F17).
- Stored via the `Store` interface.

### 5.2 Mode 1 — Read & Score

#### F9 — Script generator
Claude writes a script for the selected topic and level using very spoken English.
- Output via structured outputs (JSON):
  ```ts
  {
    title: string;
    sentences: {
      text: string;
      intonation: "rise" | "fall";   // expected pitch movement at the end
      stress: string[];              // key words that should carry stress
    }[];
    phrases: { text: string; meaning: string; kind: "slang" | "idiom" | "reduced_form" | "phrasal_verb" }[];
  }
  ```
- `phrases` feeds the underline and explainer (F17); `intonation` and `stress` feed intonation scoring (F14).
- Delivery (`/api/script` streams JSON lines): with the local model, sentences appear one by one as they're written; reading/recording unlocks once all sentences are in; the phrase list is a second, smaller request and the underlines appear when it finishes. With Claude the whole script arrives at once.
- [ ] No sentence over ~20 words; avoid rare proper nouns and digits that Whisper may format inconsistently.

#### F10 — Another script
- Regenerates a new script for the same topic/level; avoids repeating the last 5 script titles.
- After a reading is scored and coached, the next script for the same topic and level is prepared in the background (lowest priority on the local model), so "Another script" is often instant. Leaving Read & Score or changing topic/level cancels it.

#### F11 — Listen first
- Plays the whole script or one sentence via TTS. Only visible when read-aloud is on.

#### F12 — Record
- Press to start, press to stop (max 90 s). Timer and level meter while recording.
- After stopping: "Analyzing…" state while Whisper and the pitch worker run in parallel, then results.

#### F13 — Word-by-word marking
The transcript is aligned to the script and each script word is marked:

| Mark | Meaning |
|---|---|
| 🟢 Correct | Word heard as expected |
| 🔴 Substituted | A different word was heard (show what was heard on hover) |
| ⚪ Missed | Word not heard at all |
| 🟡 Extra | Word heard that isn't in the script (shown inline, smaller) |

Marks are also shown with icons/underline styles, not colour alone. See §6 for the algorithm. Casual equivalents count as correct (gonna ↔ going to, wanna ↔ want to, kinda ↔ kind of, 'cause ↔ because, y'know ↔ you know).

#### F14 — Scores
- **Accuracy** = correct / (correct + substituted)
- **Completeness** = (correct + substituted) / script words
- **Fluency** — speed in words per minute against a natural range (130–170 wpm, level-adjusted), plus long pauses (> 0.8 s)
- **Intonation** — pitch range, sentence-end rise/fall match, stress on key words (see §6.2)
- **Overall** (0–100) = 50% accuracy + 20% completeness + 15% fluency + 15% intonation

#### F15 — Claude coaching
Input: script, transcript, alignment, scores, pitch summary, level. Output is grouped by category:

| Category | What it covers in Read & Score |
|---|---|
| **Pronunciation** | Substituted/missed words and the likely sound behind them (e.g. "think" → "sink": the "th" sound) |
| **Intonation** | Flat/monotone delivery, questions that don't rise (or statements that do), missing stress on key words |
| **Rhythm & fluency** | Speed, long pauses, and stiff full forms where the script used reduced forms (said "going to" where the script had "gonna") |
| **Tone** | Whether the delivery sounds relaxed and natural or stiff/formal, judged from speed, pitch range and pauses |
| **Grammar** | Only when the user changed the script's words (e.g. said "he go" for "he goes") |

- Each category shows 0–3 short points tied to specific words; empty categories are hidden.
- Always ends with the **top 3 tips overall** and one line of encouragement, in friendly casual language.

#### F16 — Sentence retry
- Click any sentence to record just that sentence. Results replace that sentence's marks; scores update.

#### F17 — Phrase explainer (customizable shortcuts)
- Slang, idioms, reduced forms and phrasal verbs from `phrases` are lightly underlined in the script.
- **Explain word:** hold a modifier and click a word. **Default: `Alt + click`.**
- **Explain selection:** select a phrase/idiom and press a key combination. **Default: `Alt + X`.**
- Popup shows: meaning, a casual example sentence, and the kind (slang / idiom / reduced form / phrasal verb). Uses `phrases` from F9 when available, otherwise calls `/api/explain` with the phrase and its sentence for context.
- Popup also shows the **American English pronunciation in IPA** (e.g. "hang out" /ˈhæŋ ˈaʊt/) from the CMU Pronouncing Dictionary (`cmu-pronouncing-dictionary`, server-side, `src/lib/pronounce.ts`), never model-generated. It is sent as the first line of `/api/explain` (or from `/api/pronounce` for script phrases), so it appears before the meaning. Words not in the dictionary show as plain text instead of a guess. Stress is marked on every word of a phrase but not on a lone one-syllable word.
- A 🔊 button reads the word or phrase aloud with the browser voice (Settings → Read aloud voice and speed).
- The popup closes on ✕, Esc, or any normal click outside it; an answer still loading when it closes is discarded (it never reopens the popup).
- **Customization (Settings → Shortcuts):**
  - Explain word modifier: `Alt` or `Ctrl` (Shift is excluded because Shift + click extends a text selection).
  - Explain selection: click the box and press the desired combination to record it. Must include `Alt` or `Ctrl`.
  - "Reset to default" button.
  - **Conflict check:** reject combinations reserved by Windows or the browser, including `Ctrl+W`, `Ctrl+T`, `Ctrl+N`, `Ctrl+Shift+N`, `Ctrl+Tab`, `Ctrl+L`, `Ctrl+R`, `Ctrl+P`, `Ctrl+F`, `Ctrl+H`, `Ctrl+J`, `Ctrl+D`, `Ctrl+S`, `Ctrl+C`, `Ctrl+V`, `Ctrl+X`, `Ctrl+A`, `Ctrl+Z`, `Alt+F4`, `Alt+Tab`, `Alt+D`, `Alt+E`, `Alt+F`, `Alt+Home`, `Alt+Left`, `Alt+Right`, `F5`, `F11`, `F12`.
  - Shortcuts do not fire while focus is in a text input.
- The whole explainer can be switched off in Settings.
- [ ] Verify the defaults do not trigger browser actions in current Chrome and Edge on Windows; if `Alt + X` conflicts, choose another free combination and update this spec.

### 5.3 Mode 2 — Chat Partner

#### F18 — Casual conversation
- Claude plays a friendly native speaker on the chosen topic and level.
- Replies are short (1–3 sentences), casual, and end with a question or hook to keep the user talking.
- Never lectures in the main chat; coaching goes to the side panel (F22).

#### F19 — Voice or typing
- Two modes, switched with **⌨️ Type / 🎙️ Voice** buttons; the choice is remembered (`chatMode` setting).
- **Type:** text box, Send and "Help me say it".
- **Voice (hands-free, like a real call):** no text box, Send or Talk button. The mic stays open; an in-browser voice detector starts a turn when the learner speaks and ends it after ~1 s of silence, then Whisper transcribes and the message is sent automatically. The partner's reply is read aloud sentence by sentence as it streams (voice mode always speaks, whatever the read-aloud setting). The mic ignores audio while the partner is thinking or talking, then listens again. Pause/Resume and "Help me say it" stay available. V1 has no barge-in (the learner waits for the partner to finish); headphones are recommended.
- In both modes the partner's reply is generated first and the coaching check runs after it, so replies aren't slowed down.

#### F20 — Streaming replies
- Claude replies stream word by word into the chat.

#### F21 — Read replies aloud
- When read-aloud is on, each finished reply is spoken. Speaking stops when the user starts talking.

#### F22 — Coaching side panel
For each user message, a separate structured-output call returns coaching points, run in parallel with the chat reply so the chat stays fast.

| Category | What it covers in Chat Partner |
|---|---|
| **Grammar** | e.g. "I am agree" → "I agree" |
| **Natural wording** | e.g. "I'm very hungry" → "I'm starving" |
| **Tone** | Too formal/blunt/stiff for the situation, e.g. "That's pretty formal for a friend. Try 'Sounds good!'" |
| **Pronunciation, intonation, rhythm & fluency** | Only for voice messages; based on Whisper timings and the pitch summary (no script, so pronunciation is limited to likely mis-heard words in context) |

- Output: `{ points: { category, original, better, why }[] }`, 0–3 points; nothing shown when the message was already natural.
- Shown in a side panel (drawer on narrow windows).

#### F23 — Role-play starters
- Claude opens the scene in character, e.g. coffee shop: *"Hey! What can I get started for you?"*

#### F24 — "Help me say it"
- Shows 2–3 natural replies the user could say next, at their level. Clicking one fills the input box (the user should still say it out loud).

#### F25 — New chat / change topic
- Clears the conversation and restarts with the new topic/level.

#### F26 — Phrase explainer in chat
- The F17 shortcuts and popup also work on Claude's chat messages (always via `/api/explain`, with the message as context).

### 5.4 Progress

#### F27 — History
- Saves each Read & Score attempt (date, topic, level, scores, missed words, coaching) and each chat session (date, topic, number of messages, coaching points).
- List view with filtering by mode and topic.

#### F28 — Problem words & skills
- Tracks words most often substituted or missed, and the user's **weakest coaching category** (e.g. intonation) from recent sessions.
- "Practice these" asks Claude for a script built around the problem words or targeting the weak skill (e.g. many yes/no questions for rising intonation).

#### F29 — Stats & streak
- Average overall score and per-category trend over time (simple line chart) and a daily practice streak.

### 5.5 Behind the scenes

#### Theme
- Light / Dark / System (default System, follows Windows). Sun/moon button in the nav bar cycles Light → Dark → System; also in Settings → Appearance.
- Dark mode swaps the Tailwind palette under a `.dark` class (greys flip; accent tints flip; button fills keep their colour) and cards use a `surface` colour instead of white.
- A small script in `<head>` applies the saved theme before first paint (no white flash). It reads the setting straight from localStorage, the one exception to "storage only through the `Store`".

#### F30 — Server-only model calls, configurable provider and model
- All model calls (Claude or local) go through Next.js route handlers. No key or SDK in client bundles.
- `LLM_PROVIDER=local` (default) uses Ollama at `OLLAMA_URL` (default `http://localhost:11434`) with JSON-schema structured output; `LLM_PROVIDER=claude` uses the Claude API.
- If Ollama isn't running or the model isn't downloaded, routes return a friendly message telling the user to start Ollama or run `ollama pull <model>`.
- Basic per-IP rate limiting and input length limits on every route.
- Model IDs and the default provider defined in one config file (`src/lib/config.ts`). Defaults: local `gemma3:4b`, Claude `claude-opus-5-5`.

---

## 6. Scoring Algorithms (F13–F14)

### 6.1 Words, completeness and fluency

1. **Normalize** script and transcript:
   - Lowercase, strip punctuation (keep apostrophes inside words), collapse whitespace.
   - Expand numbers to words ("2" → "two") and common symbols.
   - Map casual/full forms to one canonical form via an equivalence table (e.g. `gonna`/`going to` → `going_to`), so either is accepted. Remember which form was actually spoken for rhythm coaching.
2. **Align** script tokens to transcript tokens with word-level Levenshtein (dynamic programming): match 0, substitute 1, insert 1, delete 1. Near-matches (edit distance ≤ 1 for words ≥ 4 letters, e.g. "realy"/"really") count as correct to forgive transcription spelling noise.
3. **Classify** each step: match → Correct, substitute → Substituted, delete → Missed, insert → Extra.
4. **Timing:** map Whisper word timestamps onto aligned tokens; compute speaking time (first word start → last word end), WPM, and pauses > 0.8 s.
5. **Fluency score:** 100 when WPM is in range and no long pauses; deduct proportionally for distance outside the range and per long pause.

### 6.2 Intonation

The pitch worker computes a pitch (F0) contour and loudness (RMS) every 10 ms on voiced frames.

1. **Pitch range:** spread of pitch in semitones across the reading. Below ~3 semitones (standard deviation) is flagged as **flat/monotone**.
2. **Sentence endings:** for each sentence, compare mean pitch over the last ~400 ms of its final word with the sentence's mean pitch. Check against the expected `intonation` from F9 (`rise` for yes/no questions and some casual tags, `fall` for statements and wh-questions).
3. **Stress:** for each word in the sentence's `stress` list, compare its peak loudness and pitch with the sentence average. A key word that is not louder or higher than average is flagged as **missing stress**.
4. **Intonation score:** weighted mix of pitch range (40%), sentence-ending match (35%) and stress hits (25%).
5. A compact **pitch summary** (per-sentence ending direction, range, missed stress words) is sent to `/api/coach`; raw audio and contours are not.

### Known limitations
- Whisper tends to "clean up" speech toward real words, so some mispronunciations are transcribed as the intended word. Word scores measure **intelligibility** (would a listener understand you?), not phoneme accuracy. Mitigation: decode without an initial prompt containing the script, and use the raw greedy output.
- Intonation is an **estimate**. It reliably catches monotone delivery and wrong sentence-end direction; stress detection is approximate and noisy recordings reduce accuracy.

---

## 7. Claude Prompts (outline)

All prompts share a stable style guide placed first in the system prompt:

> Write the way people actually talk in casual American English: contractions, fillers (like, y'know, I mean), reduced forms (gonna, wanna, kinda), everyday idioms and phrasal verbs. Keep it friendly and natural. Match the learner's level.

| Route | Purpose | Output |
|---|---|---|
| `POST /api/script` | Generate a script (F9, F10, F28) | Structured JSON (see F9) |
| `POST /api/coach` | Read & Score coaching (F15) | `{ categories: { name, points: { words: string[], tip: string }[] }[], topTips: string[], encouragement: string }` |
| `POST /api/chat` | Chat reply (F18, F20, F23) | Streamed text |
| `POST /api/corrections` | Chat coaching for the last user message (F22) | `{ points: { category, original, better, why }[] }` |
| `POST /api/suggest` | "Help me say it" (F24) | `{ suggestions: string[] }` |
| `POST /api/explain` | Explain a word/phrase (F17, F26) | `{ meaning, example, kind }` |

Implementation notes:
- Use `output_config.format` (structured outputs) for JSON routes; stream the chat route.
- Keep the shared system prompt stable so prompt caching applies; per-request content goes after it.
- Level, topic and other per-request values go in the user content, not the system prompt.
- Check `stop_reason` before reading content; handle `refusal` and `max_tokens` with a friendly message.
- User-provided text (custom topic, chat messages, selected phrases) is passed as user content, never concatenated into the system prompt.

---

## 8. Data Model (browser storage via `Store`)

```ts
type Level = "beginner" | "intermediate" | "advanced";
type CoachCategory = "pronunciation" | "intonation" | "rhythm_fluency" | "tone" | "grammar" | "wording";

interface Shortcuts {
  explainWordModifier: "alt" | "ctrl";   // default "alt"
  explainSelection: string;              // e.g. "Alt+X" (default)
}

interface Settings {
  whisperModel: "fast" | "accurate";
  readAloud: boolean;                    // default false
  voiceName?: string;
  speechRate: number;                    // 0.8–1.2
  defaultLevel: Level;
  lastTopic?: string;
  explainerEnabled: boolean;             // default true
  shortcuts: Shortcuts;
}

interface ScriptAttempt {
  id: string;
  date: string;                          // ISO
  topic: string;
  level: Level;
  script: { text: string; intonation: "rise" | "fall"; stress: string[] }[];
  transcript: string;
  words: { text: string; mark: "correct" | "substituted" | "missed" | "extra"; heard?: string }[];
  pitch: {
    rangeSemitones: number;
    sentences: { expected: "rise" | "fall"; actual: "rise" | "fall" | "flat"; missedStress: string[] }[];
  };
  scores: {
    accuracy: number;
    completeness: number;
    wpm: number;
    pauses: number;
    fluency: number;
    intonation: number;
    overall: number;
  };
  coaching: { category: CoachCategory; words: string[]; tip: string }[];
}

interface ChatSession {
  id: string;
  date: string;
  topic: string;
  level: Level;
  messages: { role: "user" | "assistant"; text: string; viaVoice?: boolean }[];
  coaching: { category: CoachCategory; original: string; better: string; why: string }[];
}
```

---

## 9. Pages

| Route | Content |
|---|---|
| `/` | Home: mode buttons, topic and level pickers |
| `/read` | Read & Score |
| `/chat` | Chat Partner |
| `/progress` | History, problem words & skills, stats |
| `/settings` | Settings, including shortcuts |

---

## 10. Non-functional Requirements

- **Platform:** Windows 10/11, latest Chrome and Edge.
- **Performance:** transcription + pitch analysis of a 30 s recording in ≤ 5 s on a mid-range laptop with the Fast model (WebGPU); first token of a chat reply ≤ 2 s.
- **Privacy:** audio stays in the browser; only text and numeric summaries go to the server/Claude. No analytics.
- **Accessibility:** keyboard-operable controls; marks shown with icons/underline styles, not colour alone; every shortcut action also reachable by a visible button or menu.
- **Responsive:** usable in narrow windows; side panel becomes a drawer.

---

## 11. Release Plan

| Version | Features |
|---|---|
| **V1** | F1–F30 (everything in this spec) |
| Later | Accounts and cloud sync, macOS/other platforms, optional phoneme-level scoring engine |

---

## 12. Open Questions

1. American English only, or let the user choose American / British style?
2. Should the "Accurate" Whisper model be the default on PCs with WebGPU?
3. Any usage cap per day to control Claude API cost?
