import { errorResponse, rateLimit, readBody } from "@/lib/claude/server";
import { pronounce } from "@/lib/pronounce";
import { PronounceRequest } from "@/lib/schemas";

// Dictionary pronunciation only (no model): used when the popup already knows the meaning,
// e.g. phrases the script generator explained.
export async function POST(req: Request) {
  try {
    rateLimit(req, 120);
    const body = await readBody(req, PronounceRequest);
    return Response.json({ pronunciation: pronounce(body.phrase) });
  } catch (err) {
    return errorResponse(err);
  }
}
