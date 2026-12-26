import { describe, expect, it } from "vitest";

import { answeredBy, byEvidence, distinct } from "./answers-model";
import type { Comparison } from "./execution-model";

const c = (id: string, compared: string, estimate: number, more: Partial<Comparison> = {}) =>
  ({
    id,
    compared,
    reference: "Constant",
    metric: "rmse",
    unit: null,
    margin: null,
    higherIsBetter: false,
    lead: { decision: { conclusion: "worse", estimate, interval: [estimate - 1, estimate + 1], alpha: 0.05 } },
    ...more,
  }) as unknown as Comparison;

const answer = (...keys: string[]) => ({ answer: { results: keys.map((key) => ({ key, answer: "yes" })) } });

describe("the answers and what they rest on", () => {
  it("finds the comparison an answer was read from, once for both parts of the rows", () => {
    expect(answeredBy(answer("d1/development/C3-C2", "d1/sealed/C3-C2").answer)).toEqual(["d1/C3-C2"]);
    expect(answeredBy({})).toEqual([]);
  });

  it("puts two hypotheses together only when their numbers are the same", () => {
    const read = [c("d1/C3-C2", "With sleep", -2), c("d2/C3-C2", "With sleep", -2), c("d3/C3-C2", "With sleep", -3)];
    const answers = [answer("d1/development/C3-C2"), answer("d2/development/C3-C2"), answer("d3/development/C3-C2")];
    const groups = byEvidence(answers, read);
    expect(groups.map((g) => g.answers.length)).toEqual([2, 1]);
    expect(groups[0].evidence.map((e) => e.id)).toEqual(["d1/C3-C2"]);
  });

  it("keeps hypotheses with no result apart", () => {
    expect(byEvidence([answer(), answer()], []).map((g) => g.answers.length)).toEqual([1, 1]);
  });

  it("tells a comparison with another margin from the same one", () => {
    const list = [c("d1/a", "A", -2), c("d2/a", "A", -2), c("d3/a", "A", -2, { margin: 1 })];
    expect(distinct(list).map((d) => d.ids)).toEqual([["d1/a", "d2/a"], ["d3/a"]]);
  });
});
