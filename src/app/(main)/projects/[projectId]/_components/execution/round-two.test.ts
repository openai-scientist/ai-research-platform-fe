import { describe, expect, it } from "vitest";

import type { StudyRecordItem } from "@/lib/api/services/fetch-design";
import type { ExecutionState, HypothesisAnswer } from "@/lib/api/services/fetch-execution";

import { whatNow } from "./execution-model";
import data from "./execution-samples.json";
import { causeText, changedSincePackage, changeText, draftedRounds, rowsText, undecidedRounds } from "./round-two";

const sample = (n: string, answers: HypothesisAnswer[] = []): ExecutionState => ({
  ...(data as unknown as Record<string, { state: ExecutionState }>)[n].state,
  answers,
});
const open: HypothesisAnswer = {
  member: "H1",
  design: "D",
  answer: "inconclusive",
  causes: [{ code: "too_imprecise", times_more_data: 12 }],
  round_two: {
    because: "too_imprecise",
    changes: ["confirm_on_sealed", "more_data"],
    rows: "sealed_rows_still_closed",
    sealed_rows: 1200,
  },
  round_two_approved: false,
};
const settled: HypothesisAnswer = { ...open, member: "H2", answer: "yes", causes: [], round_two: null };
const record = (seq: number, kind: string, extra: Partial<StudyRecordItem> = {}) =>
  ({ seq, kind, object_id: null, version: null, payload: {}, ...extra }) as StudyRecordItem;

describe("a second round", () => {
  it("is offered only where the backend drafted one", () => {
    const state = sample("07", [open, settled]);
    expect(draftedRounds(state).map((a) => a.member)).toEqual(["H1"]);
    expect(undecidedRounds(sample("07", [{ ...open, round_two_approved: true }]))).toEqual([]);
  });

  it("is pointed to without holding the package back", () => {
    const now = (answers: HypothesisAnswer[]) =>
      whatNow({ state: sample("07", answers), phases: undefined, finished: false, sessions: [] });
    expect(now([open])).toMatchObject({ title: "Your turn: package", step: "package" });
    expect(now([open]).detail).toContain("second round");
    expect(now([settled]).detail).not.toContain("second round");
  });

  it("says why and what to change in plain words", () => {
    expect(causeText(open.causes[0])).toContain("about 12 times as many");
    expect(causeText({ code: "changes_across_folds", folds: 4, opposite: 1, in_time_order: true })).toContain(
      "1 of 4 periods",
    );
    expect(causeText({ code: "one_fold_carries_it", folds: 5, share: 0.79 })).toContain("79%");
    if (!open.round_two) throw new Error("the sample has a draft");
    expect(changeText("confirm_on_sealed", open.round_two)).toBe("Test it on the 1,200 rows kept aside.");
    expect(rowsText({ ...open.round_two, rows: "new_data_needed" })).toContain("needs new data");
  });
});

describe("a package behind the decisions", () => {
  const state = sample("08");
  const made = record(10, "object.committed", {
    object_id: state.package?.object_id,
    version: state.package?.version,
  });
  it("is out of date once a conclusion or an approval follows it", () => {
    expect(changedSincePackage(state, [record(9, "execution.conclusion"), made])).toBe(false);
    expect(changedSincePackage(state, [made, record(11, "execution.round_two_approved")])).toBe(true);
    expect(changedSincePackage(state, [made, record(11, "execution.conclusion")])).toBe(true);
    // the history has not arrived yet: nothing is claimed
    expect(changedSincePackage(state, [record(11, "execution.conclusion")])).toBe(false);
  });
});
