/* A hypothesis can name a size ("by more than one point") that its locked plan never tested. The interval can still
   be set beside that size: it says whether the result fits, never that it was confirmed. */

const WORDS = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"];
const NUMBER = `(\\d+(?:\\.\\d+)?|${WORDS.join("|")})`;
const LESS = new RegExp(
  `\\b(?:adds?|gains?|improves?|reduces?|lowers?|raises?|increases?|decreases?|changes?|differs?|by)\\s+(?:less|no more|not more|fewer)\\s+than\\s+${NUMBER}\\s*([%\\w-]+)?`,
  "i",
);
const MORE = new RegExp(
  `\\b(?:(?:improvement|gain|reduction|increase|decrease|difference|drop|benefit)s?\\s+(?:exceeding|of more than|of at least|above)|by\\s+(?:more than|at least))\\s+${NUMBER}\\s*([%\\w-]+)?`,
  "i",
);
/** Sizes on another scale than the difference that was measured. */
const RELATIVE = /^(%|percent|percentage|fold|times|sd|sds|standard)/i;

export interface SizeClaim {
  side: "less" | "more";
  size: number;
}

export function sizeClaim(statement: string | null | undefined): SizeClaim | null {
  for (const [side, pattern] of [
    ["less", LESS],
    ["more", MORE],
  ] as const) {
    const found = statement?.match(pattern);
    if (!found || RELATIVE.test(found[2] ?? "")) continue;
    const word = WORDS.indexOf(found[1].toLowerCase());
    return { side, size: word >= 0 ? word : Number(found[1]) };
  }
  return null;
}

/** What an answer carries of the numbers it was read from. */
export interface Measured {
  results?: { low?: number | null; high?: number | null }[];
  /** The smallest difference the plan tests; null when it only tests which is better. */
  size_that_matters?: number | string | null;
}

/** Whether a statement denies a large change, whatever the size it names. */
export const deniesSize = (statement: string | null | undefined) => LESS.test(statement ?? "");

/**
 * How a result on the predicted side stands to the size its hypothesis names. "open": the interval holds that size.
 * Null when the hypothesis names none, the plan tested one, or the result has no interval on one side of zero.
 */
export function besideSize(answer: Measured, statement: string | null | undefined): "fits" | "against" | "open" | null {
  const claim = sizeClaim(statement);
  if (!claim || answer.size_that_matters != null) return null;
  const read = (answer.results ?? []).map(({ low, high }) => {
    if (low == null || high == null || Math.sign(low) !== Math.sign(high)) return null;
    const [least, most] = [Math.abs(low), Math.abs(high)].sort((a, b) => a - b);
    if (least > claim.size) return claim.side === "more" ? "fits" : "against";
    if (most < claim.size) return claim.side === "more" ? "against" : "fits";
    return "open";
  });
  return read.length && read.every((r) => r === read[0]) ? read[0] : null;
}
