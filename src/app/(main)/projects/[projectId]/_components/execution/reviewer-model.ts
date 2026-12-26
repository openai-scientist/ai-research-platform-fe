import type { Review } from "@/lib/api/services/fetch-execution";

/* The independent reviewer reads the work more than once and says again what still stands: here a point is one
   thing, however many reviews say it. */

export type ReviewPoint = Review["points"][number];

export interface Raised {
  /** The point as the latest review that says it puts it. */
  point: ReviewPoint;
  /** The reviews that say it; null on reviews recorded before a point named the one it says again. */
  times: number | null;
}

const AGAIN = /^this point still stands\b[:.,]?\s*/i;

/** The points as things to weigh, each once, in the order of the latest review. */
export function raised(reviews: readonly Pick<Review, "points">[]): Raised[] {
  const rounds = reviews.map((r) => r.points).filter((points) => points.length);
  if (!rounds.length) return [];
  if (!rounds.flat().some((p) => p.short)) {
    // an old review was told to say again whatever still stood, so the last one holds it all
    const last = rounds[rounds.length - 1];
    return last
      .filter((p, i) => !(AGAIN.test(p.text) && last.slice(0, i).some((before) => before.on === p.on)))
      .map((point) => ({ point, times: null }));
  }
  const all = new Map(rounds.flat().map((p) => [p.id, p]));
  const replaced = new Set([...all.values()].flatMap((p) => p.repeats ?? []));
  const times = (p: ReviewPoint): number => {
    const before = p.repeats ? all.get(p.repeats) : undefined;
    return before ? times(before) + 1 : 1;
  };
  return [...rounds]
    .reverse()
    .flat()
    .filter((p) => !replaced.has(p.id))
    .map((point) => ({ point, times: times(point) }));
}

/** The words of a point without the note that it was said before. */
export function wordsOf(point: Pick<ReviewPoint, "text">): string {
  const text = point.text.replace(AGAIN, "");
  return text ? text.charAt(0).toUpperCase() + text.slice(1) : point.text;
}

export const isOpen = ({ point }: Raised) => !point.taken_up_by.length;
