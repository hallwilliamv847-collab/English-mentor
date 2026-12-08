import { EXPLAIN_SYSTEM, tag } from "@/lib/claude/prompts";
import { errorResponse, rateLimit, readBody, structured } from "@/lib/claude/server";
import { ExplainOutput, ExplainRequest } from "@/lib/schemas";

export async function POST(req: Request) {
  try {
    rateLimit(req, 40);
    const body = await readBody(req, ExplainRequest);
    const parts = [tag("phrase", body.phrase)];
    if (body.context) parts.push(tag("context", body.context));
    const out = await structured({
      system: EXPLAIN_SYSTEM,
      user: parts.join("\n\n"),
      schema: ExplainOutput,
      effort: "low",
      maxTokens: 4000,
    });
    return Response.json(out);
  } catch (err) {
    return errorResponse(err);
  }
}
