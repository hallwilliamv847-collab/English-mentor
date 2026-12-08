# CLAUDE.md

Guidance for Claude Code when working in this repository.

## Project

**EnglishMentor** is a web app for improving **spoken, casual English**. Two modes:

1. **Chat Partner** — casual voice/text conversation with Claude on a chosen topic and level, with a coaching side panel.
2. **Read & Score** — Claude writes a short spoken-style script; the user reads it aloud; the app transcribes it, marks each word, and Claude coaches.

The full product and technical spec is in [docs/spec.md](docs/spec.md). Read it before starting a feature. If a decision below conflicts with the spec, this file wins, and the spec should be updated to match.

## Current decisions (V1)

- **All features F1–F30 ship in V1.** No V2/V3 split.
- **Windows only in V1.** Target the latest Chrome and Edge on Windows 10/11. Don't add macOS-specific code paths or Cmd-key shortcuts; other platforms are untested.
- **Phrase explainer (optional, shortcuts customizable):** works in Read & Score scripts and Chat Partner messages; slang/idioms in scripts are lightly underlined. Defaults: `Alt + click` to explain a word, select a phrase and press `Alt + X` to explain the selection. Users can change both in Settings → Shortcuts (modifier `Alt`/`Ctrl`; combos must include `Alt` or `Ctrl`), reset to default, or turn the explainer off. Reject combos reserved by Windows/the browser (e.g. `Alt+E` and `Alt+F` open Chrome's menu) — see spec F17 for the list. Shortcuts never fire while focus is in a text input.
- **Coaching categories:** pronunciation, intonation, rhythm/fluency, tone, grammar. Always end with the top 3 tips plus one line of encouragement.
  - In Read & Score, grammar applies only when the user changed the script's words.
  - Intonation comes from an in-browser pitch detector on the recording (an estimate: monotone speech, questions that don't rise, missing stress). Whisper alone gives only text and timings.
  - Tone is judged by Claude from the words, plus speed and pitch when spoken.
- **Read-aloud (TTS) is optional and off by default.**
- **No login in V1.** Settings and history live in browser storage. Accounts may come later, so all storage goes through the `Store` interface (spec §4) — never call `localStorage`/IndexedDB directly from components.

## Stack

- Next.js (App Router) + TypeScript + Tailwind CSS
- Claude via the official `@anthropic-ai/sdk`, **server-side only** (Next.js route handlers)
- Speech-to-text: Whisper in the browser via Transformers.js, in a Web Worker (WebGPU, WASM fallback)
- Pitch detection: Web Audio API, in the browser
- TTS: browser `speechSynthesis`
- Storage: `localStorage` / IndexedDB

## Commands

```powershell
npm install
npm run dev      # http://localhost:3000
npm run build
npm run lint
npm test         # vitest (scoring, normalization, pitch)
```

- Next.js 16 with Cache Components: avoid `new Date()`/`Math.random()` during render in client pages (compute in effects or handlers), or the build fails at prerender.
- On Windows, `npm run build` can fail with `EBUSY`/`os error 32` while antivirus scans `.next`; delete `.next` and rerun.

## Code map

- `src/app/api/*` — Claude routes (script, coach, chat [streamed], corrections, suggest, explain)
- `src/lib/claude/` — server-only client, prompts, error mapping, rate limit
- `src/lib/audio/` — recorder, Whisper/pitch worker manager (`engine.ts`), pitch tracker, TTS
- `src/workers/` — Whisper and pitch Web Workers
- `src/lib/scoring/` — normalization, alignment, scores, intonation, `Scorer` interface
- `src/lib/store.ts` — `Store` interface + localStorage implementation, `useSettings`
- `src/components/` — UI pieces (ScriptView, Coaching, Explainer, pickers, recorder hook)

## Architecture rules

- **Never call Claude from the browser.** All Claude calls go through `src/app/api/*` route handlers. No key, no SDK in client bundles.
- **Audio never leaves the browser.** Only text (scripts, transcripts, scores, pitch summaries) is sent to the server.
- **One place for the model ID:** `src/lib/config.ts`. Default `claude-opus-5-5`. Don't hard-code model IDs elsewhere.
- **Scoring sits behind a `Scorer` interface** so another engine (e.g. Azure) can replace it without UI changes.
- **Storage sits behind a `Store` interface** so a server-backed version can be added with accounts.
- Run Whisper and heavy audio processing in Web Workers; keep the UI thread responsive.

## Claude API conventions

- Use structured outputs (`output_config.format`) for JSON routes (script, coach, corrections, suggest, explain); stream the chat route.
- Keep the shared system prompt (casual-English style guide) stable and first so prompt caching applies; put per-request content after it.
- Pass user-provided text (custom topics, chat messages) as user content, never concatenated into the system prompt.
- Check `stop_reason` before reading content; handle `refusal` and `max_tokens` with a friendly UI message.
- Use the SDK's typed errors and types (`Anthropic.MessageParam`, etc.) rather than redefining them.
- Don't use assistant prefill (not supported on current models) or `budget_tokens`.

## Content style

Everything Claude writes for the learner uses **very spoken English**: contractions, fillers (like, y'know, I mean), reduced forms (gonna, wanna, kinda), everyday idioms and phrasal verbs, adjusted to the selected level. Feedback is friendly and short, never a lecture.

## Secrets

- Local auth: `ant auth login` (picked up by the SDK automatically) or `ANTHROPIC_API_KEY` in `.env.local`.
- `.env*` files are git-ignored (except `.env.example`). Never commit keys, and never print them in logs or chat.

## Git

- Work on `dev`; open PRs into `main`.
- Commit only when asked.
