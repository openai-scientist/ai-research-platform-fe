import { describe, expect, it } from "vitest";

import type { Design, Reading, StudyRecordItem } from "@/lib/api/services/fetch-design";

import {
  isPlanWorded,
  leftToDo,
  namesNumber,
  offeredStatement,
  planStatement,
  statementSource,
  unusedSize,
  verdicts,
} from "./design-sign";

const reading = (id: string, hypothesis: Reading["hypothesis"], when: string): Reading => ({
  id,
  hypothesis,
  when,
  conclusion: "",
  say: "",
});
const RULE = [
  reading("better_meaningful", "fits", "The whole 95% interval of the difference lies beyond +1 on the better side"),
  reading("equivalent", "against", "The whole interval lies within ±1"),
  reading("inconclusive", "not_settled", "Any other interval: it crosses zero and reaches beyond ±1"),
  reading("fragile", "qualifies", "The main result and the other analyses disagree"),
];
const design = (readings: Reading[], over: object = {}) =>
  ({
    statement: null,
    decisions: { sesoi: 1 },
    submit_blockers: [],
    protocol: { level: "exploration", readings, analysis: { primary_metric: "mae" } },
    ...over,
  }) as unknown as Design;
const record = (seq: number, kind: string, payload: object) =>
  ({ seq, object_id: "d", kind: "design.statement", payload, actor: { kind } }) as unknown as StudyRecordItem;

describe("the sentence signed with a plan", () => {
  it("says what every result means, from the plan's own rule", () => {
    expect(verdicts(design(RULE)).map((v) => v.key)).toEqual(["fits", "against", "not_settled"]);
    const said = planStatement(design(RULE)) ?? "";
    expect(said).toContain("the hypothesis holds if the gain is clearly more than 1");
    expect(said).toContain("does not hold if the difference is clearly smaller than 1");
    expect(said).toContain("inconclusive if the data cannot tell");
    expect(said).not.toContain("analyses disagree");
    expect(namesNumber(said, 1)).toBe(true);
  });

  it("says so when no result can show that the hypothesis holds", () => {
    expect(planStatement(design([RULE[2]]))).toContain("No result of this plan can show");
    expect(planStatement(design([]))).toBeNull();
  });

  it("keeps a sentence that still fits the plan and replaces one that does not", () => {
    const written = "I conclude it helps if the error drops by more than 1 ms.";
    expect(offeredStatement(design(RULE, { statement: written }))).toMatchObject({ text: written, from: "saved" });
    expect(offeredStatement(design(RULE, { statement: "It helps if it is above 10." }))).toMatchObject({
      from: "plan",
      outdated: true,
    });
    // the plan's own sentence follows the plan
    expect(offeredStatement(design(RULE, { statement: written }), true)).toMatchObject({
      from: "plan",
      outdated: true,
    });
  });

  it("tells when the plan leaves out the size its hypothesis names", () => {
    const question = { hypothesis: { sesoi_suggestion: { value: 1 } } };
    expect(unusedSize(design(RULE, { question, decisions: { sesoi: null } }))).toBe(1);
    expect(unusedSize(design(RULE, { question }))).toBeNull();
  });

  it("does not count the sentence among what is left to do", () => {
    const blockers = [{ field: "statement" }, { field: "critique" }];
    expect(leftToDo(design(RULE, { submit_blockers: blockers }))).toEqual([{ field: "critique" }]);
  });

  it("names who worded it", () => {
    expect(statementSource([record(1, "user", { drafted_by: "plan" })], "d")).toMatch(/plan's own rule/);
    expect(statementSource([record(1, "agent", {})], "d")).toMatch(/assistant/);
    expect(statementSource([record(1, "agent", {}), record(2, "user", {})], "d")).toBeNull();
    expect(isPlanWorded([record(1, "user", { drafted_by: "plan" }), record(2, "user", {})], "d")).toBe(false);
  });
});
