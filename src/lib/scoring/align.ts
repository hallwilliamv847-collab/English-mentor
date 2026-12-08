// Word-level Levenshtein alignment between expected (script) and heard (transcript) tokens.
import { sameWord, type Token } from "./normalize";

export type AlignOp =
  | { type: "match"; i: number; j: number }
  | { type: "sub"; i: number; j: number }
  | { type: "del"; i: number } // script token not heard
  | { type: "ins"; j: number }; // extra heard token

// Costs (scaled integers): a substitution costs a bit more than one insert/delete, so when
// a word is skipped and another added, we report miss + extra instead of a chain of substitutions.
const SUB = 14;
const INDEL = 10;

export function align(a: Token[], b: Token[]): AlignOp[] {
  const n = a.length;
  const m = b.length;
  const dp: Uint32Array[] = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
  for (let i = 0; i <= n; i++) dp[i][0] = i * INDEL;
  for (let j = 0; j <= m; j++) dp[0][j] = j * INDEL;
  for (let i = 1; i <= n; i++) {
    for (let j = 1; j <= m; j++) {
      const cost = sameWord(a[i - 1].norm, b[j - 1].norm) ? 0 : SUB;
      dp[i][j] = Math.min(dp[i - 1][j - 1] + cost, dp[i - 1][j] + INDEL, dp[i][j - 1] + INDEL);
    }
  }
  const ops: AlignOp[] = [];
  let i = n;
  let j = m;
  while (i > 0 || j > 0) {
    if (i > 0 && j > 0) {
      const same = sameWord(a[i - 1].norm, b[j - 1].norm);
      if (dp[i][j] === dp[i - 1][j - 1] + (same ? 0 : SUB)) {
        ops.push({ type: same ? "match" : "sub", i: i - 1, j: j - 1 });
        i--;
        j--;
        continue;
      }
    }
    if (i > 0 && dp[i][j] === dp[i - 1][j] + INDEL) {
      ops.push({ type: "del", i: i - 1 });
      i--;
    } else {
      ops.push({ type: "ins", j: j - 1 });
      j--;
    }
  }
  return ops.reverse();
}
