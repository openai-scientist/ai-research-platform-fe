import type { OutcomeShapeGroup, OutcomeShapes } from "@/lib/api/services/dsw/eda-features-patterns-outcome";

import type { OutcomeLink } from "../finding-summary";

/** Three digits are enough to compare two groups by eye. */
export function shortNumber(value: number): string {
  const size = Math.abs(value);
  const rounded = size >= 100 ? Math.round(value) : Number(value.toPrecision(3));
  return rounded.toLocaleString("en-US", { maximumFractionDigits: 6 });
}

const reading = (value: number, share: boolean) => (share ? `${Math.round(value * 100)}%` : shortNumber(value));

/** Round values that cover `low` to `high`, about `count` of them. */
export function niceTicks(low: number, high: number, count: number): number[] {
  if (!(high > low)) return [low];
  const wanted = (high - low) / Math.max(1, count);
  const power = 10 ** Math.floor(Math.log10(wanted));
  const step = ([1, 2, 2.5, 5, 10].find((m) => m * power >= wanted * 0.999) ?? 10) * power;
  const ticks: number[] = [];
  for (let i = Math.ceil(low / step - 1e-9); i * step <= high + step * 1e-9; i += 1) {
    ticks.push(Number((i * step).toPrecision(12)));
  }
  return ticks;
}

/** One scale for every column, so a flat column looks flat beside a steep one. */
export function outcomeRange(shapes: OutcomeShapes): [number, number] {
  const share = shapes.level !== null;
  const values = shapes.columns.flatMap(({ groups }) =>
    groups.flatMap((group) => [group.low ?? group.middle, group.high ?? group.middle]),
  );
  const low = share ? 0 : Math.min(...values);
  const high = Math.max(...values);
  const room = (high - low || Math.abs(high) || 1) * 0.08;
  return [share ? 0 : low - room, share ? Math.min(1, high + room) : high + room];
}

export function groupName({ from, to, label }: OutcomeShapeGroup): string {
  if (label !== undefined) return label;
  if (from == null && to == null) return "All rows";
  if (from == null) return `Under ${shortNumber(to as number)}`;
  if (to == null) return `${shortNumber(from)} or more`;
  return from === to ? shortNumber(from) : `${shortNumber(from)} to ${shortNumber(to)}`;
}

export function groupReading(group: OutcomeShapeGroup, { outcome, level }: OutcomeShapes): string {
  if (level !== null) return `${reading(group.middle, true)} are “${level}”`;
  const middle = `Middle ${outcome}: ${shortNumber(group.middle)}`;
  return group.low == null || group.high == null
    ? middle
    : `${middle}, half between ${shortNumber(group.low)} and ${shortNumber(group.high)}`;
}

/** What the picture shows, in the words of the link the run recorded. */
export function shapeTitle({ column, linked, measure, value }: OutcomeLink, { outcome, level }: OutcomeShapes): string {
  const what = level === null ? outcome : `The share of “${level}”`;
  if (!linked) return `No clear link between ${column} and ${outcome}`;
  if (measure === "rho") return value > 0 ? `${what} rises with ${column}` : `${what} falls as ${column} rises`;
  return `${what} differs between the groups of ${column}`;
}

/** The first and the last group of a number column, or the lowest and the highest level. */
export function shapeEnds(groups: readonly OutcomeShapeGroup[], ordered: boolean): [number, number] {
  if (ordered) return [0, groups.length - 1];
  const order = groups.map((group, i) => [group.middle, i] as const).sort((a, b) => a[0] - b[0]);
  return [order[0][1], order[order.length - 1][1]];
}

export { reading as outcomeReading };
