// Server-only local model provider: talks to Ollama (https://ollama.com) on this PC.
// Free and offline. Uses Ollama's native /api/chat with JSON-schema structured output.
import { z } from "zod";
import { LOCAL_KEEP_ALIVE, LOCAL_MODEL, OLLAMA_URL } from "../config";

if (typeof window !== "undefined") {
  throw new Error("lib/claude/ollama must not be imported in the browser");
}

export type LocalMessage = { role: "system" | "user" | "assistant"; content: string };

export function localModel() {
  return process.env.OLLAMA_MODEL?.trim() || LOCAL_MODEL;
}
function baseUrl() {
  return (process.env.OLLAMA_URL?.trim() || OLLAMA_URL).replace(/\/+$/, "");
}

/** Error with a learner-facing message (mapped by friendly() in server.ts). */
export class LocalModelError extends Error {
  constructor(
    message: string,
    public status = 502,
  ) {
    super(message);
  }
}

// Coaching prompts carry a ~5k-token analysis, so raise Ollama's small default context.
const OPTIONS = { num_ctx: 8192, temperature: 0.7 };

/**
 * OLLAMA_NUM_GPU=0 runs the model on the CPU only (e.g. when the GPU driver is too old
 * for Ollama's CUDA build). Unset = let Ollama decide.
 */
function gpuOption(): { num_gpu?: number } {
  const n = Number.parseInt(process.env.OLLAMA_NUM_GPU ?? "", 10);
  return Number.isFinite(n) && n >= 0 ? { num_gpu: n } : {};
}

// ---- One request at a time, most urgent first ----
// Ollama answers one request at a time anyway (especially on the CPU). Queueing here lets
// quick lookups (the phrase explainer) go ahead of slow background work (chat corrections).
export type Priority = "high" | "normal" | "low";
const RANK: Record<Priority, number> = { high: 2, normal: 1, low: 0 };
let busy = false;
const waiting: { rank: number; go: () => void }[] = [];

/** Wait for a turn at the local model. Call the returned function when done. */
export async function acquireSlot(priority: Priority = "normal", signal?: AbortSignal): Promise<() => void> {
  if (!busy) {
    busy = true;
  } else {
    await new Promise<void>((resolve, reject) => {
      const entry = { rank: RANK[priority], go: resolve };
      // Insert after every waiter of the same or higher rank (first come, first served within a priority).
      const at = waiting.findIndex((w) => w.rank < entry.rank);
      waiting.splice(at < 0 ? waiting.length : at, 0, entry);
      signal?.addEventListener(
        "abort",
        () => {
          const i = waiting.indexOf(entry);
          if (i >= 0) waiting.splice(i, 1);
          reject(signal.reason ?? new DOMException("Aborted", "AbortError"));
        },
        { once: true },
      );
    });
  }
  let released = false;
  return () => {
    if (released) return;
    released = true;
    const next = waiting.shift();
    if (next) next.go();
    else busy = false;
  };
}

async function post(body: Record<string, unknown>, signal?: AbortSignal): Promise<Response> {
  const model = localModel();
  const options = { ...OPTIONS, ...(body.options as object | undefined), ...gpuOption() };
  let res: Response;
  try {
    res = await fetch(`${baseUrl()}/api/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      // keep_alive keeps the model in memory between requests (reloading costs several seconds).
      body: JSON.stringify({ model, keep_alive: LOCAL_KEEP_ALIVE, ...body, options }),
      signal,
    });
  } catch (err) {
    if (signal?.aborted) throw err;
    throw new LocalModelError(
      "Can't reach the local model. Start Ollama (open the Ollama app or run `ollama serve`) and try again.",
      503,
    );
  }
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    if (res.status === 404 || /not found/i.test(text)) {
      throw new LocalModelError(`The local model "${model}" isn't downloaded yet. Run: ollama pull ${model}`, 503);
    }
    console.error("Ollama error", res.status, text.slice(0, 500));
    throw new LocalModelError("The local model had a problem. Please try again.", 502);
  }
  return res;
}

/** One structured (JSON) call. Returns the object validated by `schema`. */
export async function localStructured<T extends z.ZodType>(opts: {
  system: string;
  user: string;
  schema: T;
  maxTokens?: number;
  priority?: Priority;
}): Promise<z.infer<T>> {
  // Ollama's `format` grammar already forces the exact JSON shape, so the prompt only says
  // "JSON only" instead of spelling out the schema (fewer tokens to read on the CPU).
  const format = z.toJSONSchema(opts.schema);
  const release = await acquireSlot(opts.priority);
  let data: { message?: { content?: string }; done_reason?: string };
  try {
    const res = await post({
      stream: false,
      format,
      options: { ...OPTIONS, temperature: 0.4, num_predict: opts.maxTokens ?? 2048 },
      messages: [
        { role: "system", content: `${opts.system}\n\nAnswer with JSON only.` },
        { role: "user", content: opts.user },
      ],
    });
    data = (await res.json()) as typeof data;
  } finally {
    release();
  }
  if (data.done_reason === "length") {
    throw new LocalModelError("The answer got cut off. Please try again.", 502);
  }
  let json: unknown;
  try {
    json = JSON.parse(data.message?.content ?? "");
  } catch {
    throw new LocalModelError("The local model gave a garbled answer. Please try again.", 502);
  }
  const parsed = opts.schema.safeParse(json);
  if (!parsed.success) {
    throw new LocalModelError("The local model gave an answer in the wrong shape. Please try again.", 502);
  }
  return parsed.data;
}

/**
 * Structured call that streams the raw JSON text as the model writes it, so callers can show
 * early fields (e.g. a phrase's meaning) before the rest is done. Validate the final text with
 * `parseLocalJson` once the stream ends.
 */
export async function* localStructuredStream(opts: {
  system: string;
  user: string;
  schema: z.ZodType;
  maxTokens?: number;
  priority?: Priority;
  signal?: AbortSignal;
}): AsyncGenerator<string> {
  const release = await acquireSlot(opts.priority, opts.signal);
  try {
    const res = await post(
      {
        stream: true,
        format: z.toJSONSchema(opts.schema),
        options: { ...OPTIONS, temperature: 0.4, num_predict: opts.maxTokens ?? 2048 },
        messages: [
          { role: "system", content: `${opts.system}\n\nAnswer with JSON only.` },
          { role: "user", content: opts.user },
        ],
      },
      opts.signal,
    );
    if (!res.body) throw new LocalModelError("The local model sent no reply. Please try again.", 502);
    yield* parseNdjson(res.body);
  } finally {
    release();
  }
}

/** Parse and validate the complete JSON text from `localStructuredStream`. */
export function parseLocalJson<T extends z.ZodType>(text: string, schema: T): z.infer<T> {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    throw new LocalModelError("The local model gave a garbled answer. Please try again.", 502);
  }
  const parsed = schema.safeParse(json);
  if (!parsed.success) {
    throw new LocalModelError("The local model gave an answer in the wrong shape. Please try again.", 502);
  }
  return parsed.data;
}

/** Stream a chat reply. Yields text deltas. */
export async function* localChatStream(
  messages: LocalMessage[],
  signal?: AbortSignal,
): AsyncGenerator<string> {
  const release = await acquireSlot("normal", signal);
  try {
    const res = await post({ stream: true, messages, options: { ...OPTIONS, num_predict: 400 } }, signal);
    if (!res.body) throw new LocalModelError("The local model sent no reply. Please try again.", 502);
    yield* parseNdjson(res.body);
  } finally {
    release();
  }
}

/** Ollama streams one JSON object per line: { message: { content }, done }. */
export async function* parseNdjson(body: ReadableStream<Uint8Array>): AsyncGenerator<string> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buf = "";
  const handle = (line: string) => {
    if (!line.trim()) return "";
    const obj = JSON.parse(line) as { message?: { content?: string }; error?: string };
    if (obj.error) throw new LocalModelError("The local model had a problem. Please try again.", 502);
    return obj.message?.content ?? "";
  };
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true });
    let nl: number;
    while ((nl = buf.indexOf("\n")) >= 0) {
      const text = handle(buf.slice(0, nl));
      buf = buf.slice(nl + 1);
      if (text) yield text;
    }
  }
  const tail = handle(buf + decoder.decode());
  if (tail) yield tail;
}
