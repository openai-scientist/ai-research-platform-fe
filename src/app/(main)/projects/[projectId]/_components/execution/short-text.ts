/* What stands on the page of a longer text: the rest is one click away. */

/** The first sentences of a text. A decimal point or an abbreviation before a small letter ends nothing. */
export function firstSentences(text: string, count = 1): string {
  const flat = text.replace(/\s+/g, " ").trim();
  return flat
    .split(/(?<=[.!?]["”')\]]?)\s+(?=["“'(]?[A-Z])/)
    .slice(0, count)
    .join(" ");
}

/** About as many letters as three lines hold. */
const ROOM = 340;

/** A conclusion in short: its opening paragraph when it is written to stand alone, else its first two sentences. */
export function opening(text: string): string {
  const [first, ...rest] = text.trim().split(/\n\s*\n/);
  if (rest.length && first.length <= ROOM) return first.replace(/\s+/g, " ").trim();
  const two = firstSentences(text, 2);
  return two.length <= ROOM ? two : firstSentences(text);
}

/** Whether there is more to read than what stands on the page. */
export const isWhole = (text: string, shown: string) => text.replace(/\s+/g, " ").trim() === shown.trim();
