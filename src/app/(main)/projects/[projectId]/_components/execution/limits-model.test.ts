import { describe, expect, it } from "vitest";

import type { ExecutionContents, ExecutionState, HypothesisAnswer } from "@/lib/api/services/fetch-execution";

import { limitsOf } from "./limits-model";

const LEAD = "The design was locked as an exploration: its results are leads.";
const answer = (design: string, more = {}) =>
  ({
    answer: "more_unclear_size",
    design,
    member: design,
    reasons: [LEAD],
    conditions: [],
    ...more,
  }) as unknown as HypothesisAnswer;
const contents = (limitations: object[]) =>
  ({
    designs: ["a", "b"].map((design) => ({ design, configs: [], features: [], rule: { smallest_difference: null } })),
    limitations,
  }) as unknown as ExecutionContents;
const state = (opened: boolean) =>
  ({ seal: opened ? { opened_before: true } : null, answers: [] }) as unknown as ExecutionState;
const both = [
  { tag: "H1", answer: answer("a"), statement: "It improves by more than one point." },
  { tag: "H2", answer: answer("b"), statement: null },
];

describe("what limits the result", () => {
  it("says once what is true of every hypothesis, and what the plan did not test", () => {
    const { shown } = limitsOf(state(false), contents([{ source: "level", text: LEAD }]), both);
    expect(shown[0]).toBe("This is a lead, not proof: the design was locked as an exploration.");
    expect(shown[1]).toContain("The plan tested which");
    expect(shown).toHaveLength(2);
    const only = limitsOf(state(false), contents([]), [both[0], { ...both[1], answer: answer("b", { reasons: [] }) }]);
    expect(only.shown[0]).toBe("H1: This is a lead, not proof: the design was locked as an exploration.");
  });

  it("keeps the first sentence of each, once, and counts the rest", () => {
    const many = [1, 2, 3, 4, 5, 6].map((n) => ({ source: "data", text: `Column ${n} is assumed. Longer words.` }));
    const { shown, more } = limitsOf(
      state(true),
      contents([{ source: "plan", text: "The rows kept aside were already opened." }, ...many]),
      [],
    );
    expect(shown).toHaveLength(5);
    expect(shown[0]).toContain("opened before");
    expect(shown[1]).toBe("Column 1 is assumed.");
    expect(more).toBe(2);
  });
});
