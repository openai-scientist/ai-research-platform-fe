import { describe, expect, it } from "vitest";

import type { TimingQuestionItem } from "@/lib/api/services/dsw";

import {
  buildPurposeViewPayload,
  filterTimingQuestions,
  parseRowFilterValue,
  summarizeTimingQuestions,
} from "./handoff-helpers";

describe("handoff safeguards", () => {
  const base = {
    name: "Model",
    purpose: "Predict",
    reason: "Study",
    columns: ["age", "outcome"],
    outcome: "outcome",
    forbiddenColumns: ["after"],
    filters: [],
  };
  it("rejects outcome filters and forbidden predictors in an outcome view", () => {
    const result = buildPurposeViewPayload({
      ...base,
      columns: [...base.columns, "after"],
      filters: [{ id: "1", column: "outcome", op: "==", rawValue: "1", reason: "test" }],
    });
    expect(result.ok).toBe(false);
    expect(result.errors).toHaveLength(2);
    expect(result.payload).toBeNull();
  });
  it("builds typed filters with reasons", () => {
    const result = buildPurposeViewPayload({
      ...base,
      columnTypes: new Map([["age", "number"]]),
      filters: [{ id: "1", column: "age", op: ">=", rawValue: "18", reason: " adults " }],
    });
    expect(result.payload?.filters).toEqual([{ column: "age", op: ">=", value: 18, reason: "adults" }]);
    expect(parseRowFilterValue("in", "1, 2", "integer")).toEqual({ ok: true, value: [1, 2] });
    expect(parseRowFilterValue(">", "abc").ok).toBe(false);
  });
  it("hides withheld questions and counts answers", () => {
    const questions: TimingQuestionItem[] = [
      { id: "1", column: null, question: null, why: "", based_on: [], answer: null, withheld: true },
      {
        id: "2",
        column: "age",
        question: "When?",
        why: "timing",
        based_on: [],
        answer: { id: "a", known_before: false, reason: "after" },
        withheld: false,
      },
    ];
    expect(summarizeTimingQuestions(questions)).toMatchObject({
      withheldCount: 1,
      answeredCount: 1,
      forbiddenCount: 1,
    });
    expect(filterTimingQuestions(questions, "forbidden", "AGE").map((q) => q.id)).toEqual(["2"]);
  });
});
