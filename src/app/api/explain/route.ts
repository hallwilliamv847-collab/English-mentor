import { EXPLAIN_SYSTEM, EXPLAIN_SYSTEM_LOCAL, tag } from "@/lib/claude/prompts";
import { errorResponse, rateLimit, readBody, structuredLines } from "@/lib/claude/server";
import { pronounce } from "@/lib/pronounce";
import { ExplainOutput, ExplainRequest } from "@/lib/schemas";

// Streams JSON lines: {"partial":{"meaning":...}} as soon as the meaning is written
// (local model), then {"done":{meaning, example, kind}} or {"error":...}.
export async function POST(req: Request) {
  try {
    rateLimit(req, 40);
    const body = await readBody(req, ExplainRequest);
    const parts = [tag("phrase", body.phrase)];
    if (body.context) parts.push(tag("context", body.context));
    return structuredLines(
      {
        system: EXPLAIN_SYSTEM,
        user: parts.join("\n\n"),
        schema: ExplainOutput,
        effort: "low",
        maxTokens: 4000,
        localSystem: EXPLAIN_SYSTEM_LOCAL,
        localMaxTokens: 200,
        priority: "high",
        earlyFields: ["meaning"],
        // Dictionary pronunciation is instant, so it arrives before anything the model writes.
        initial: { pronunciation: pronounce(body.phrase) },
      },
      req.signal,
    );
  } catch (err) {
    return errorResponse(err);
  }
}
