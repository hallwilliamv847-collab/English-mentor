import { completedItems, partialField } from "@/lib/claude/partialJson";
import { PHRASES_SYSTEM, SCRIPT_CORE_SYSTEM, SCRIPT_SYSTEM, tag } from "@/lib/claude/prompts";
import {
  errorResponse,
  FriendlyError,
  linesResponse,
  provider,
  rateLimit,
  readBody,
  structured,
  structuredWithProgress,
} from "@/lib/claude/server";
import { PhrasesOutput, ScriptCoreOutput, ScriptOutput, ScriptRequest, ScriptSentenceSchema } from "@/lib/schemas";
import type { ScriptPhrase, ScriptSentence } from "@/lib/types";

// Streams JSON lines:
//   {"partial":{"title","sentences"}}             as each sentence is finished (local model)
//   {"partial":{"title","sentences","ready":true}} when the script can be read and recorded
//   {"done":{"title","sentences","phrases"}}      once the phrase list (underlines) is added
//   {"error":"..."}
export async function POST(req: Request) {
  try {
    rateLimit(req);
    const body = await readBody(req, ScriptRequest);
    const parts = [tag("topic", body.topic), `Level: ${body.level}`];
    if (body.avoidTitles?.length) parts.push(tag("avoid_titles", body.avoidTitles.join("\n")));
    if (body.focusWords?.length) parts.push(tag("focus_words", body.focusWords.join(", ")));
    if (body.focusSkill) parts.push(`<focus_skill>${body.focusSkill}</focus_skill>`);
    parts.push("Write the script.");
    const user = parts.join("\n\n");
    const priority = body.background ? "low" : "normal";

    return linesResponse(async (send) => {
      // Claude is fast enough to write the whole script, phrases included, in one go.
      if (provider() === "claude") {
        const script = await structured({ system: SCRIPT_SYSTEM, user, schema: ScriptOutput, effort: "medium" });
        if (!script.sentences.length) throw new FriendlyError("The script came back empty. Please try again.", 502);
        send({ done: script });
        return;
      }

      // Local model, step 1: stream the sentences as they're written.
      let sentCount = 0;
      let title = "";
      const core = await structuredWithProgress(
        { system: SCRIPT_CORE_SYSTEM, user, schema: ScriptCoreOutput, priority, localMaxTokens: 1500 },
        (text) => {
          const sentences = completedItems(text, "sentences").filter(
            (s): s is ScriptSentence => ScriptSentenceSchema.safeParse(s).success,
          );
          const t = partialField(text, "title") ?? "";
          if (sentences.length > sentCount || t !== title) {
            sentCount = sentences.length;
            title = t;
            send({ partial: { title, sentences } });
          }
        },
        req.signal,
      );
      if (!core.sentences.length) throw new FriendlyError("The script came back empty. Please try again.", 502);
      send({ partial: { ...core, ready: true } });

      // Step 2: the casual phrases it uses (underlines + instant meanings). Optional: a
      // failure here still leaves a perfectly usable script.
      let phrases: ScriptPhrase[] = [];
      try {
        const text = core.sentences.map((s) => s.text).join(" ");
        const out = await structured({
          system: PHRASES_SYSTEM,
          user: tag("script", text),
          schema: PhrasesOutput,
          priority,
          localMaxTokens: 600,
        });
        const lower = text.toLowerCase();
        phrases = out.phrases.filter((p) => p.text.trim() && lower.includes(p.text.toLowerCase()));
      } catch (err) {
        if (req.signal.aborted) throw err;
        console.error("phrase list failed", err);
      }
      send({ done: { ...core, phrases } });
    }, req.signal);
  } catch (err) {
    return errorResponse(err);
  }
}
