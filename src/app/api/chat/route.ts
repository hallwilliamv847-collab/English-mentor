import type Anthropic from "@anthropic-ai/sdk";
import { CLAUDE_MODEL } from "@/lib/config";
import { CHAT_SYSTEM, tag } from "@/lib/claude/prompts";
import { errorResponse, FALLBACK, friendly, getClient, rateLimit, readBody } from "@/lib/claude/server";
import { ChatRequest } from "@/lib/schemas";

// Streams Claude's reply as plain text chunks.
export async function POST(req: Request) {
  try {
    rateLimit(req, 40);
    const body = await readBody(req, ChatRequest);

    const header = `${tag("topic", body.topic)}\nLevel: ${body.level}`;
    const history = body.messages.length ? body.messages : [{ role: "user" as const, text: "[start]" }];
    const messages: Anthropic.Beta.BetaMessageParam[] = history.map((m, i) => ({
      role: m.role,
      content: i === 0 && m.role === "user" ? `${header}\n\n${tag("message", m.text)}` : m.role === "user" ? tag("message", m.text) : m.text,
    }));
    if (messages[0]?.role !== "user") {
      messages.unshift({ role: "user", content: `${header}\n\n${tag("message", "[start]")}` });
    }

    const stream = getClient().beta.messages.stream({
      model: CLAUDE_MODEL,
      max_tokens: 2000,
      ...FALLBACK,
      system: [{ type: "text", text: CHAT_SYSTEM, cache_control: { type: "ephemeral" } }],
      messages,
      output_config: { effort: "low" },
    });

    const encoder = new TextEncoder();
    const body$ = new ReadableStream<Uint8Array>({
      async start(controller) {
        try {
          stream.on("text", (delta) => controller.enqueue(encoder.encode(delta)));
          const final = await stream.finalMessage();
          if (final.stop_reason === "refusal") {
            controller.enqueue(encoder.encode("\n[Hmm, let's talk about something else!]"));
          }
          controller.close();
        } catch (err) {
          controller.enqueue(encoder.encode(`[${friendly(err).message}]`));
          controller.close();
        }
      },
      cancel() {
        stream.abort();
      },
    });

    return new Response(body$, {
      headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" },
    });
  } catch (err) {
    return errorResponse(err);
  }
}
