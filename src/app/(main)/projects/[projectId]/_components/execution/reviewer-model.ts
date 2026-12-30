import type { Review, ReviewPoint } from "@/lib/api/services/fetch-execution";

/* The independent reviewer reads the work more than once: here a point is one thing, however many reviews say it. */

export type { ReviewPoint };

const AGAIN = /^this point still stands\b[:.,]?\s*/i;

/** The points as things to weigh, each once, the latest review first. */
export function raised(reviews: readonly Pick<Review, "points">[]): ReviewPoint[] {
  const rounds = reviews.map((r) => r.points).filter((points) => points.length);
  const last = rounds.at(-1);
  if (!last) return [];
  // an old review was told to say again whatever still stood, so the last one holds it all
  if (rounds.flat().some((p) => AGAIN.test(p.text)))
    return last.filter((p, i) => !(AGAIN.test(p.text) && last.slice(0, i).some((before) => before.where === p.where)));
  return [...new Map(rounds.toReversed().flatMap((points) => points.map((p) => [p.id, p] as const))).values()];
}

/** The words of a point without the note that it was said before. */
export function wordsOf(point: Pick<ReviewPoint, "text">): string {
  const text = point.text.replace(AGAIN, "");
  return text ? text.charAt(0).toUpperCase() + text.slice(1) : point.text;
}

/** Nobody has answered it, and the reviewer has not closed it. */
export const isOpen = (point: ReviewPoint) => !point.answer && !point.closed;

const WEIGHT = { blocks: 0, important: 1, minor: 2 };

/** What nobody has answered first, and of those the ones that matter most. */
export const byWeight = (a: ReviewPoint, b: ReviewPoint) =>
  Number(isOpen(b)) - Number(isOpen(a)) || WEIGHT[a.level ?? "minor"] - WEIGHT[b.level ?? "minor"];
