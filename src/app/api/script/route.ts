import { SCRIPT_SYSTEM, tag } from "@/lib/claude/prompts";
import { errorResponse, rateLimit, readBody, structured } from "@/lib/claude/server";
import { ScriptOutput, ScriptRequest } from "@/lib/schemas";

export async function POST(req: Request) {
  try {
    rateLimit(req);
    const body = await readBody(req, ScriptRequest);
    const parts = [tag("topic", body.topic), `Level: ${body.level}`];
    if (body.avoidTitles?.length) parts.push(tag("avoid_titles", body.avoidTitles.join("\n")));
    if (body.focusWords?.length) parts.push(tag("focus_words", body.focusWords.join(", ")));
    if (body.focusSkill) parts.push(`<focus_skill>${body.focusSkill}</focus_skill>`);
    parts.push("Write the script.");

    const script = await structured({
      system: SCRIPT_SYSTEM,
      user: parts.join("\n\n"),
      schema: ScriptOutput,
      effort: "medium",
    });
    if (!script.sentences.length) throw new Error("empty script");
    return Response.json(script);
  } catch (err) {
    return errorResponse(err);
  }
}
