import { describe, expect, it } from "vitest";

import { isOpen, type ReviewPoint, raised } from "./reviewer-model";

const p = (id: string, more: Partial<ReviewPoint> = {}): ReviewPoint => ({
  id,
  on: id,
  text: `Point ${id}.`,
  taken_up_by: [],
  ...more,
});
const ids = (rounds: ReviewPoint[][]) => raised(rounds.map((points) => ({ points }))).map((r) => r.point.id);

describe("the points of the reviewer", () => {
  it("counts a point once, as the latest review says it, with how many reviews said it", () => {
    const rounds = [
      [p("1.1", { short: "A." }), p("1.2", { short: "B." })],
      [p("2.1", { short: "A again.", repeats: "1.1" })],
      [p("3.1", { short: "A, a third time.", repeats: "2.1" }), p("3.2", { short: "C." })],
    ];
    expect(raised(rounds.map((points) => ({ points }))).map((r) => [r.point.id, r.times])).toEqual([
      ["3.1", 3],
      ["3.2", 1],
      ["1.2", 1],
    ]);
  });

  it("reads old reviews from the last one, which said again whatever still stood", () => {
    const still = "This point still stands: the claim is too strong.";
    const rounds = [
      [p("1.1"), p("1.2")],
      [p("2.1", { on: "analysis" }), p("2.2", { on: "analysis", text: still }), p("2.3", { on: "rows", text: still })],
    ];
    expect(ids(rounds)).toEqual(["2.1", "2.3"]);
    // a review with nothing to say settles no point
    expect(ids([[p("1.1")], []])).toEqual(["1.1"]);
    expect(ids([])).toEqual([]);
  });

  it("is open until something takes it up", () => {
    const [open, taken] = raised([{ points: [p("1.1"), p("1.2", { taken_up_by: [{ kind: "draft", ref: "H1" }] })] }]);
    expect([isOpen(open), isOpen(taken)]).toEqual([true, false]);
  });
});
