// Read finished pieces out of JSON that is still being written by a model, so the UI can show
// early parts (a meaning, the first sentences of a script) before the whole answer is done.

/** A finished string field, e.g. `"meaning": "to relax"` → "to relax". Null while still being written. */
export function partialField(json: string, field: string): string | null {
  const m = json.match(new RegExp(`"${field}"\\s*:\\s*"((?:[^"\\\\]|\\\\.)*)"`));
  if (!m) return null;
  try {
    return JSON.parse(`"${m[1]}"`) as string;
  } catch {
    return null;
  }
}

/** The complete objects so far in an array field, e.g. the finished sentences of `"sentences": [...]`. */
export function completedItems<T = unknown>(json: string, field: string): T[] {
  const start = json.search(new RegExp(`"${field}"\\s*:\\s*\\[`));
  if (start < 0) return [];
  const items: T[] = [];
  let i = json.indexOf("[", start) + 1;
  let depth = 0;
  let itemStart = -1;
  let inString = false;
  let escaped = false;
  for (; i < json.length; i++) {
    const c = json[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (c === "\\") escaped = true;
      else if (c === '"') inString = false;
      continue;
    }
    if (c === '"') inString = true;
    else if (c === "{" || c === "[") {
      if (depth === 0) itemStart = i;
      depth++;
    } else if (c === "}" || c === "]") {
      if (depth === 0) break; // end of the array itself
      depth--;
      if (depth === 0 && itemStart >= 0) {
        try {
          items.push(JSON.parse(json.slice(itemStart, i + 1)) as T);
        } catch {
          // a malformed item; skip it
        }
        itemStart = -1;
      }
    }
  }
  return items;
}
