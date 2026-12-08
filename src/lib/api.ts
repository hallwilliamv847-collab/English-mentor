"use client";
// Small typed fetch helpers for the app's own API routes.

export async function postJSON<T>(url: string, body: unknown, signal?: AbortSignal): Promise<T> {
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((data as { error?: string }).error ?? `Request failed (${res.status})`);
  return data as T;
}

/**
 * POST to a route that streams JSON lines ({"partial":...}, then {"done":...} or {"error":...}).
 * Calls onPartial with early fields as they arrive and resolves with the final object.
 */
export async function postLines<T>(
  url: string,
  body: unknown,
  onPartial: (partial: Partial<T>) => void,
  signal?: AbortSignal,
): Promise<T> {
  let result: T | undefined;
  let error: string | undefined;
  let handled = 0; // characters of the response already processed
  const handle = (line: string) => {
    if (!line.trim()) return;
    const msg = JSON.parse(line) as { partial?: Partial<T>; done?: T; error?: string };
    if (msg.partial) onPartial(msg.partial);
    if (msg.done) result = msg.done;
    if (msg.error) error = msg.error;
  };
  const full = await postStream(
    url,
    body,
    (soFar) => {
      // Handle only complete lines; the last piece may still be arriving.
      const end = soFar.lastIndexOf("\n") + 1;
      if (end > handled) {
        soFar.slice(handled, end).split("\n").forEach(handle);
        handled = end;
      }
    },
    signal,
  );
  handle(full.slice(handled));
  if (error) throw new Error(error);
  if (result === undefined) throw new Error("Something went wrong. Please try again.");
  return result;
}

/** POST and stream the plain-text response, calling onText with each chunk. Returns the full text. */
export async function postStream(
  url: string,
  body: unknown,
  onText: (full: string) => void,
  signal?: AbortSignal,
): Promise<string> {
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal,
  });
  if (!res.ok || !res.body) {
    const data = await res.json().catch(() => ({}));
    throw new Error((data as { error?: string }).error ?? `Request failed (${res.status})`);
  }
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let full = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    full += decoder.decode(value, { stream: true });
    onText(full);
  }
  return full;
}
