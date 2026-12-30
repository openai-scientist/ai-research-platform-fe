import { describe, expect, it } from "vitest";

import { byWeight, isOpen, type ReviewPoint, raised } from "./reviewer-model";

const p = (id: string, more: Partial<ReviewPoint> = {}): ReviewPoint => ({ id, text: `Point ${id}.`, ...more });
const ids = (rounds: ReviewPoint[][]) => raised(rounds.map((points) => ({ points }))).map((r) => r.id);

describe("the points of the reviewer", () => {
  it("holds those of every review, each once, the latest review first", () => {
    expect(ids([[p("1.1"), p("1.2")], [p("2.1")], []])).toEqual(["2.1", "1.1", "1.2"]);
    expect(ids([])).toEqual([]);
  });

  it("reads old reviews from the last one, which said again whatever still stood", () => {
    const still = "This point still stands: the claim is too strong.";
    const rounds = [
      [p("1.1"), p("1.2")],
      [
        p("2.1", { where: "analysis" }),
        p("2.2", { where: "analysis", text: still }),
        p("2.3", { where: "rows", text: still }),
      ],
    ];
    expect(ids(rounds)).toEqual(["2.1", "2.3"]);
  });

  it("is open until it is answered or the reviewer closes it", () => {
    expect([p("a"), p("b", { answer: "limit" }), p("c", { closed: true })].map(isOpen)).toEqual([true, false, false]);
  });

  it("puts what nobody answered first, the heaviest in front", () => {
    const points = [
      p("done", { answer: "fixed", level: "blocks" }),
      p("minor", { level: "minor" }),
      p("important", { level: "important" }),
    ];
    expect(points.sort(byWeight).map((x) => x.id)).toEqual(["important", "minor", "done"]);
  });
});
