import { CHAT_SYSTEM, tag } from "@/lib/claude/prompts";
import { chatStream, errorResponse, rateLimit, readBody, type ChatMessage } from "@/lib/claude/server";
import { ChatRequest } from "@/lib/schemas";

// Streams the partner's reply as plain text chunks (Claude or the local model).
export async function POST(req: Request) {
  try {
    rateLimit(req, 40);
    const body = await readBody(req, ChatRequest);

    const header = `${tag("topic", body.topic)}\nLevel: ${body.level}`;
    const history = body.messages.length ? body.messages : [{ role: "user" as const, text: "[start]" }];
    const messages: ChatMessage[] = history.map((m, i) => ({
      role: m.role,
      content: i === 0 && m.role === "user" ? `${header}\n\n${tag("message", m.text)}` : m.role === "user" ? tag("message", m.text) : m.text,
    }));
    if (messages[0]?.role !== "user") {
      messages.unshift({ role: "user", content: `${header}\n\n${tag("message", "[start]")}` });
    }

    return chatStream(CHAT_SYSTEM, messages);
  } catch (err) {
    return errorResponse(err);
  }
}
