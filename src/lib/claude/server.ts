// Server-only helpers for calling Claude. Never import from client components.
import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import type { z } from "zod";
import { CLAUDE_MODEL, DEFAULT_LLM_PROVIDER } from "../config";
import {
  localChatStream,
  localStructured,
  localStructuredStream,
  LocalModelError,
  parseLocalJson,
  type LocalMessage,
  type Priority,
} from "./ollama";
import { partialField } from "./partialJson";

if (typeof window !== "undefined") {
  throw new Error("lib/claude/server must not be imported in the browser");
}

export type Provider = "claude" | "local";

/** Which model answers the routes: LLM_PROVIDER env var, else the config default. */
export function provider(): Provider {
  const p = (process.env.LLM_PROVIDER || DEFAULT_LLM_PROVIDER).trim().toLowerCase();
  return p === "claude" ? "claude" : "local";
}

let client: Anthropic | null = null;
export function getClient() {
  // Resolves ANTHROPIC_API_KEY, or an `ant auth login` profile.
  client ??= new Anthropic();
  return client;
}

/** Server-side fallback on refusals (routes by refusal category). */
export const FALLBACK: { betas: Anthropic.Beta.AnthropicBeta[]; fallbacks: "default" } = {
  betas: ["server-side-fallback-2026-07-01"],
  fallbacks: "default",
};

export type Effort = "low" | "medium" | "high";

export class FriendlyError extends Error {
  constructor(
    message: string,
    public status = 500,
  ) {
    super(message);
  }
}

export interface StructuredOptions<T extends z.ZodType> {
  system: string;
  user: string;
  schema: T;
  effort?: Effort;
  maxTokens?: number;
  /** Local model only: queue order (explainer "high", background corrections "low"). */
  priority?: Priority;
  /** Local model only: a shorter system prompt (fewer tokens for a small CPU model to read). */
  localSystem?: string;
  /** Local model only: output token cap (defaults to 2048). */
  localMaxTokens?: number;
}

/**
 * A structured call that reports progress: with the local model, `onText` gets the JSON
 * written so far after every chunk (read early fields with `partialJson.ts`). Claude answers
 * in one go, so `onText` is never called. Resolves with the validated object.
 */
export async function structuredWithProgress<T extends z.ZodType>(
  opts: StructuredOptions<T>,
  onText: (soFar: string) => void,
  signal?: AbortSignal,
): Promise<z.infer<T>> {
  if (provider() !== "local") return structured(opts);
  let text = "";
  for await (const delta of localStructuredStream({
    system: opts.localSystem ?? opts.system,
    user: opts.user,
    schema: opts.schema,
    priority: opts.priority,
    maxTokens: opts.localMaxTokens,
    signal,
  })) {
    text += delta;
    onText(text);
  }
  return parseLocalJson(text, opts.schema);
}

/**
 * A streamed JSON-lines Response. `run` sends lines like `{"partial":...}` and `{"done":...}`;
 * any error becomes a final `{"error":"friendly message"}` line.
 */
export function linesResponse(run: (send: (obj: unknown) => void) => Promise<void>, signal?: AbortSignal): Response {
  const encoder = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (obj: unknown) => controller.enqueue(encoder.encode(`${JSON.stringify(obj)}\n`));
      try {
        await run(send);
      } catch (err) {
        if (!signal?.aborted) send({ error: friendly(err).message });
      }
      try {
        controller.close();
      } catch {
        // already closed by a cancel
      }
    },
  });
  return new Response(body, {
    headers: { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-store" },
  });
}

/**
 * Structured call returned as JSON lines, so the UI can show early fields first:
 * `{"partial":{"meaning":"..."}}` as each of `earlyFields` finishes (local model), then
 * `{"done":{...}}` or `{"error":"..."}`. With Claude only the final line is sent.
 */
export function structuredLines<T extends z.ZodType>(
  opts: StructuredOptions<T> & {
    earlyFields: string[];
    /** Sent as the very first `{"partial":...}` line, before the model starts (e.g. dictionary data). */
    initial?: Record<string, unknown>;
  },
  signal?: AbortSignal,
): Response {
  return linesResponse(async (send) => {
    if (opts.initial) send({ partial: opts.initial });
    const sent = new Set<string>();
    const done = await structuredWithProgress(
      opts,
      (text) => {
        for (const f of opts.earlyFields) {
          if (sent.has(f)) continue;
          const v = partialField(text, f);
          if (v !== null) {
            sent.add(f);
            send({ partial: { [f]: v } });
          }
        }
      },
      signal,
    );
    send({ done });
  }, signal);
}

/** One structured-output call. Returns the parsed object or throws FriendlyError. */
export async function structured<T extends z.ZodType>(opts: StructuredOptions<T>): Promise<z.infer<T>> {
  if (provider() === "local") {
    return localStructured({
      system: opts.localSystem ?? opts.system,
      user: opts.user,
      schema: opts.schema,
      priority: opts.priority,
      maxTokens: opts.localMaxTokens,
    });
  }
  const res = await getClient().beta.messages.parse({
    model: CLAUDE_MODEL,
    max_tokens: opts.maxTokens ?? 16000,
    ...FALLBACK,
    system: [{ type: "text", text: opts.system, cache_control: { type: "ephemeral" } }],
    messages: [{ role: "user", content: opts.user }],
    output_config: { effort: opts.effort ?? "medium", format: betaZodOutputFormat(opts.schema) },
  });
  if (res.stop_reason === "refusal") {
    throw new FriendlyError("Claude couldn't help with that one. Try a different topic or phrase.", 422);
  }
  if (res.stop_reason === "max_tokens" || !res.parsed_output) {
    throw new FriendlyError("The answer got cut off. Please try again.", 502);
  }
  return res.parsed_output as z.infer<T>;
}

export type ChatMessage = { role: "user" | "assistant"; content: string };

/**
 * Stream a chat reply as a plain-text Response (works for both providers).
 * Errors after the stream starts are sent as a bracketed line, e.g. "[Start Ollama...]".
 */
export function chatStream(system: string, messages: ChatMessage[]): Response {
  const encoder = new TextEncoder();
  const abort = new AbortController();
  const useLocal = provider() === "local";

  const body = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (t: string) => controller.enqueue(encoder.encode(t));
      try {
        if (useLocal) {
          const local: LocalMessage[] = [{ role: "system", content: system }, ...messages];
          for await (const delta of localChatStream(local, abort.signal)) send(delta);
        } else {
          const stream = getClient().beta.messages.stream(
            {
              model: CLAUDE_MODEL,
              max_tokens: 2000,
              ...FALLBACK,
              system: [{ type: "text", text: system, cache_control: { type: "ephemeral" } }],
              messages,
              output_config: { effort: "low" },
            },
            { signal: abort.signal },
          );
          stream.on("text", send);
          const final = await stream.finalMessage();
          if (final.stop_reason === "refusal") send("\n[Hmm, let's talk about something else!]");
        }
      } catch (err) {
        if (!abort.signal.aborted) send(`[${friendly(err).message}]`);
      }
      try {
        controller.close();
      } catch {
        // already closed by a cancel
      }
    },
    cancel() {
      abort.abort();
    },
  });

  return new Response(body, {
    headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" },
  });
}

/** Map any error to a user-facing message and HTTP status. */
export function friendly(err: unknown): { message: string; status: number } {
  if (err instanceof FriendlyError) return { message: err.message, status: err.status };
  if (err instanceof LocalModelError) return { message: err.message, status: err.status };
  if (err instanceof Anthropic.AuthenticationError) {
    return { message: "Claude API credentials are missing or invalid. Set ANTHROPIC_API_KEY in .env.local.", status: 500 };
  }
  if (err instanceof Anthropic.RateLimitError) {
    return { message: "Claude is busy right now. Wait a moment and try again.", status: 429 };
  }
  if (err instanceof Anthropic.APIError) {
    console.error("Claude API error", err.status, err.message);
    return { message: "Claude had a problem. Please try again.", status: 502 };
  }
  if (err instanceof Error && /credentials|api key|apiKey|authToken/i.test(err.message)) {
    return {
      message: "Claude API credentials are missing. Set ANTHROPIC_API_KEY in .env.local or run `ant auth login`.",
      status: 500,
    };
  }
  console.error(err);
  return { message: "Something went wrong. Please try again.", status: 500 };
}

/** Map any error to a JSON Response with a friendly message. */
export function errorResponse(err: unknown): Response {
  const { message, status } = friendly(err);
  return Response.json({ error: message }, { status });
}

// ---- Very small per-IP rate limiter (in memory; fine for a single local server) ----
const hits = new Map<string, number[]>();
export function rateLimit(req: Request, perMinute = 30) {
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "local";
  const now = Date.now();
  const recent = (hits.get(ip) ?? []).filter((t) => now - t < 60_000);
  recent.push(now);
  hits.set(ip, recent);
  if (recent.length > perMinute) {
    throw new FriendlyError("Slow down a little! Too many requests in a minute.", 429);
  }
}

/** Parse and validate a JSON body. */
export async function readBody<T extends z.ZodType>(req: Request, schema: T): Promise<z.infer<T>> {
  let json: unknown;
  try {
    json = await req.json();
  } catch {
    throw new FriendlyError("Invalid request.", 400);
  }
  const parsed = schema.safeParse(json);
  if (!parsed.success) throw new FriendlyError("Invalid request.", 400);
  return parsed.data;
}
