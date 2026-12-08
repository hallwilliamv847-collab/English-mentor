import { describe, expect, it } from "vitest";
import { completedItems, partialField } from "./partialJson";

describe("partialField", () => {
  it("reads a finished field from half-written JSON", () => {
    expect(partialField('{"meaning": "to chill \\"a lot\\"", "exam', "meaning")).toBe('to chill "a lot"');
  });
  it("waits while the field is still being written", () => {
    expect(partialField('{"meaning": "to chi', "meaning")).toBeNull();
  });
});

describe("completedItems", () => {
  const head = '{"title":"Weekend","sentences":[';
  const s1 = '{"text":"So, like, what\'s up?","intonation":"rise","stress":["up"]}';
  const s2 = '{"text":"I\'m gonna chill {seriously} [ok].","intonation":"fall","stress":["chill"]}';

  it("returns nothing before the array starts", () => {
    expect(completedItems('{"title":"We', "sentences")).toEqual([]);
  });

  it("returns only the finished objects while the next one is half-written", () => {
    const items = completedItems(`${head}${s1},{"text":"I'm gon`, "sentences");
    expect(items).toEqual([JSON.parse(s1)]);
  });

  it("handles brackets and braces inside strings", () => {
    const items = completedItems(`${head}${s1},${s2}],"phr`, "sentences");
    expect(items).toHaveLength(2);
    expect((items[1] as { text: string }).text).toBe("I'm gonna chill {seriously} [ok].");
  });

  it("stops at the end of the array", () => {
    const json = `${head}${s1}],"phrases":[{"text":"chill"}]}`;
    expect(completedItems(json, "sentences")).toHaveLength(1);
  });
});
