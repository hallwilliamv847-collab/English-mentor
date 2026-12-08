import { SUGGEST_SYSTEM, tag } from "@/lib/claude/prompts";
import { errorResponse, rateLimit, readBody, structured } from "@/lib/claude/server";
import { SuggestOutput, SuggestRequest } from "@/lib/schemas";

export async function POST(req: Request) {
  try {
    rateLimit(req);
    const body = await readBody(req, SuggestRequest);
    const transcript = body.messages
      .slice(-10)
      .map((m) => `${m.role === "user" ? "Me" : "Partner"}: ${m.text}`)
      .join("\n");
    const out = await structured({
      system: SUGGEST_SYSTEM,
      user: `${tag("topic", body.topic)}\nLevel: ${body.level}\n\n${tag("context", transcript || "(conversation not started)")}\n\nWhat could I say next?`,
      schema: SuggestOutput,
      effort: "low",
      priority: "high", // the learner is stuck and waiting
      localMaxTokens: 300,
    });
    return Response.json({ suggestions: out.suggestions.slice(0, 3) });
  } catch (err) {
    return errorResponse(err);
  }
}
