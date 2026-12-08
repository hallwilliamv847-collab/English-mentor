import { afterEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import {
  acquireSlot,
  localChatStream,
  localModel,
  localStructured,
  LocalModelError,
  parseNdjson,
} from "./ollama";

function streamOf(chunks: string[]) {
  const enc = new TextEncoder();
  return new ReadableStream<Uint8Array>({
    start(c) {
      for (const ch of chunks) c.enqueue(enc.encode(ch));
      c.close();
    },
  });
}
async function collect(gen: AsyncGenerator<string>) {
  let out = "";
  for await (const t of gen) out += t;
  return out;
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("parseNdjson", () => {
  it("joins content across lines split mid-chunk", async () => {
    const lines = [
      '{"message":{"content":"Hey"},"done":false}\n{"message":{"con',
      'tent":" there!"},"done":false}\n',
      '{"message":{"content":""},"done":true}',
    ];
    expect(await collect(parseNdjson(streamOf(lines)))).toBe("Hey there!");
  });

  it("throws a LocalModelError on an error line", async () => {
    await expect(collect(parseNdjson(streamOf(['{"error":"boom"}\n'])))).rejects.toBeInstanceOf(LocalModelError);
  });
});

describe("localStructured", () => {
  const Schema = z.object({ meaning: z.string() });

  it("sends the JSON schema as format and validates the reply", async () => {
    const fetchMock = vi.fn<(url: string, init: RequestInit) => Promise<Response>>(async () =>
      Response.json({ message: { content: '{"meaning":"to relax"}' }, done_reason: "stop" }),
    );
    vi.stubGlobal("fetch", fetchMock);
    const out = await localStructured({ system: "s", user: "u", schema: Schema });
    expect(out).toEqual({ meaning: "to relax" });
    const sent = JSON.parse((fetchMock.mock.calls[0][1] as RequestInit).body as string);
    expect(sent.model).toBe(localModel());
    expect(sent.stream).toBe(false);
    expect(sent.format.properties.meaning.type).toBe("string");
  });

  it("forces CPU-only when OLLAMA_NUM_GPU=0", async () => {
    vi.stubEnv("OLLAMA_NUM_GPU", "0");
    const fetchMock = vi.fn<(url: string, init: RequestInit) => Promise<Response>>(async () =>
      Response.json({ message: { content: '{"meaning":"x"}' } }),
    );
    vi.stubGlobal("fetch", fetchMock);
    await localStructured({ system: "s", user: "u", schema: Schema });
    const sent = JSON.parse(fetchMock.mock.calls[0][1].body as string);
    expect(sent.options.num_gpu).toBe(0);
    expect(sent.options.num_ctx).toBe(8192);
  });

  it("rejects a reply in the wrong shape", async () => {
    vi.stubGlobal("fetch", async () => Response.json({ message: { content: '{"nope":1}' } }));
    await expect(localStructured({ system: "s", user: "u", schema: Schema })).rejects.toThrow(/wrong shape/);
  });

  it("says to pull the model when Ollama returns 404", async () => {
    vi.stubEnv("OLLAMA_MODEL", "tiny:1b");
    vi.stubGlobal("fetch", async () => new Response('{"error":"model \\"tiny:1b\\" not found"}', { status: 404 }));
    await expect(localStructured({ system: "s", user: "u", schema: Schema })).rejects.toThrow("ollama pull tiny:1b");
  });

  it("says to start Ollama when it can't connect", async () => {
    vi.stubGlobal("fetch", async () => {
      throw new TypeError("fetch failed");
    });
    await expect(localStructured({ system: "s", user: "u", schema: Schema })).rejects.toThrow(/Start Ollama/);
  });
});


describe("acquireSlot", () => {
  it("runs one at a time, most urgent waiter first", async () => {
    const order: string[] = [];
    const first = await acquireSlot("normal");
    const low = acquireSlot("low").then((r) => (order.push("low"), r));
    const normal = acquireSlot("normal").then((r) => (order.push("normal"), r));
    const high = acquireSlot("high").then((r) => (order.push("high"), r));
    first();
    (await high)();
    (await normal)();
    (await low)();
    expect(order).toEqual(["high", "normal", "low"]);
  });

  it("drops a waiter whose request was aborted", async () => {
    const first = await acquireSlot();
    const ac = new AbortController();
    const waiting = acquireSlot("high", ac.signal);
    ac.abort();
    await expect(waiting).rejects.toBeTruthy();
    first();
    (await acquireSlot())(); // slot is free again, nothing stuck
  });
});

describe("localChatStream", () => {
  it("streams the reply text", async () => {
    vi.stubGlobal("fetch", async () => new Response(streamOf(['{"message":{"content":"Hi!"}}\n'])));
    expect(await collect(localChatStream([{ role: "user", content: "yo" }]))).toBe("Hi!");
  });
});
