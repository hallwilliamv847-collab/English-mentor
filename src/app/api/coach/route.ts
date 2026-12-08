import { COACH_SYSTEM, tag } from "@/lib/claude/prompts";
import { errorResponse, FriendlyError, rateLimit, readBody, structured } from "@/lib/claude/server";
import { CoachOutput, CoachRequest } from "@/lib/schemas";

export async function POST(req: Request) {
  try {
    rateLimit(req);
    const body = await readBody(req, CoachRequest);
    const analysis = JSON.stringify(body.analysis);
    if (analysis.length > 20_000) throw new FriendlyError("That reading is too long to coach.", 413);

    const coaching = await structured({
      system: COACH_SYSTEM,
      user: `Level: ${body.level}\n\n${tag("analysis", analysis)}\n\nCoach me.`,
      schema: CoachOutput,
      effort: "medium",
    });
    coaching.categories = coaching.categories.filter((c) => c.name !== "wording" && c.points.length > 0);
    coaching.topTips = coaching.topTips.slice(0, 3);
    return Response.json(coaching);
  } catch (err) {
    return errorResponse(err);
  }
}
