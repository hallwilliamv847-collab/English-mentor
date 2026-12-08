// Server-only helpers for calling Claude. Never import from client components.
import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import type { z } from "zod";
import { CLAUDE_MODEL } from "../config";

if (typeof window !== "undefined") {
  throw new Error("lib/claude/server must not be imported in the browser");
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

/** One structured-output call. Returns the parsed object or throws FriendlyError. */
export async function structured<T extends z.ZodType>(opts: {
  system: string;
  user: string;
  schema: T;
  effort?: Effort;
  maxTokens?: number;
}): Promise<z.infer<T>> {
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

/** Map any error to a user-facing message and HTTP status. */
export function friendly(err: unknown): { message: string; status: number } {
  if (err instanceof FriendlyError) return { message: err.message, status: err.status };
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
