import { CORRECTIONS_SYSTEM, tag } from "@/lib/claude/prompts";
import { errorResponse, rateLimit, readBody, structured } from "@/lib/claude/server";
import { CorrectionsOutput, CorrectionsRequest } from "@/lib/schemas";

export async function POST(req: Request) {
  try {
    rateLimit(req, 40);
    const body = await readBody(req, CorrectionsRequest);
    const parts = [tag("topic", body.topic), `Level: ${body.level}`];
    if (body.previousReply) parts.push(tag("context", `Partner just said: ${body.previousReply}`));
    parts.push(tag("message", body.message));
    if (body.voice) parts.push(tag("voice", JSON.stringify(body.voice).slice(0, 4000)));

    const out = await structured({
      system: CORRECTIONS_SYSTEM,
      user: parts.join("\n\n"),
      schema: CorrectionsOutput,
      effort: "low",
      priority: "low", // background coaching: never hold up a reply or a lookup
      localMaxTokens: 600,
    });
    return Response.json({ points: out.points.slice(0, 3) });
  } catch (err) {
    return errorResponse(err);
  }
}
