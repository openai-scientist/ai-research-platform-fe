import { describe, expect, it } from "vitest";

import type { OutcomeShapes } from "@/lib/api/services/dsw/eda-features-patterns-outcome";

import type { OutcomeLink } from "../finding-summary";
import { groupName, groupReading, niceTicks, outcomeRange, shapeEnds, shapeTitle } from "./outcome-shape-model";

const sleep = [
  { from: null, to: 5, at: 4.6, n: 20, low: 287, middle: 304.4, high: 333 },
  { from: 5, to: 8.5, at: 7, n: 300, low: 230, middle: 250, high: 275 },
  { from: 8.5, to: null, at: 8.9, n: 27, low: 198, middle: 208.4, high: 222 },
];
const shapes: OutcomeShapes = {
  outcome: "reaction_ms",
  level: null,
  rows: 387,
  columns: [{ column: "sleep_hours", kind: "number", left_out: 0, groups: sleep }],
};
const yes: OutcomeShapes = {
  outcome: "y",
  level: "yes",
  rows: 100,
  columns: [
    {
      column: "job",
      kind: "level",
      left_out: 3,
      groups: [
        { label: "admin", n: 60, middle: 0.4 },
        { label: "services", n: 37, middle: 0.123 },
      ],
    },
  ],
};
const link = (over: Partial<OutcomeLink>): OutcomeLink => ({
  column: "sleep_hours",
  measure: "rho",
  value: -0.58,
  linked: true,
  strength: "Strong",
  ...over,
});

describe("the picture of a link", () => {
  it("names a group by where it starts and ends", () => {
    expect(sleep.map(groupName)).toEqual(["Under 5", "5 to 8.5", "8.5 or more"]);
    expect(groupName({ from: 3, to: 3, at: 3, n: 12, middle: 1 })).toBe("3");
    expect(groupName(yes.columns[0].groups[0])).toBe("admin");
  });

  it("says which way the outcome goes, and nothing more when there is no link", () => {
    expect(shapeTitle(link({}), shapes)).toBe("reaction_ms falls as sleep_hours rises");
    expect(shapeTitle(link({ value: 0.4 }), shapes)).toBe("reaction_ms rises with sleep_hours");
    expect(shapeTitle(link({ linked: false }), shapes)).toBe("No clear link between sleep_hours and reaction_ms");
    expect(shapeTitle(link({ column: "job", measure: "v" }), yes)).toBe(
      "The share of “yes” differs between the groups of job",
    );
  });

  it("reads a group as its middle half, or as a share", () => {
    expect(groupReading(sleep[0], shapes)).toBe("Middle reaction_ms: 304, half between 287 and 333");
    expect(groupReading(yes.columns[0].groups[1], yes)).toBe("12% are “yes”");
  });

  it("keeps one scale for every column, from zero for a share", () => {
    const [low, high] = outcomeRange(shapes);
    expect(low).toBeLessThan(198);
    expect(high).toBeGreaterThan(333);
    expect(outcomeRange(yes)[0]).toBe(0);
    expect(outcomeRange(yes)[1]).toBeLessThanOrEqual(1);
  });

  it("ticks round values and marks the two ends worth a number", () => {
    expect(niceTicks(187, 344, 4)).toEqual([200, 250, 300]);
    expect(niceTicks(4.6, 8.9, 5)).toEqual([5, 6, 7, 8]);
    expect(shapeEnds(sleep, true)).toEqual([0, 2]);
    expect(shapeEnds(yes.columns[0].groups, false)).toEqual([1, 0]);
  });
});
