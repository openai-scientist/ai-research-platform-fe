import { describe, expect, it } from "vitest";

import { type HandoffSummaryInput, handoffSummary } from "./handoff-summary";

const base: HandoffSummaryInput = {
  level: "confirmation",
  split: { exploration: 256, confirmation: 64 },
  totalRows: 320,
  outcome: "score",
  inputs: ["hours", "attendance"],
  linked: ["hours"],
  rules: [
    { kind: "outcome", label: "Prediction target", columns: ["score"], rule: "x" },
    { kind: "sealed_part", label: "Reserved data", columns: [], rule: "x" },
    { kind: "split_by_group", label: "Split by group", columns: ["student_id"], rule: "x" },
    { kind: "forbidden_column", label: "Identifier", columns: ["student_id"], rule: "x" },
  ],
  notPassed: [],
  limitations: [],
};

describe("handoffSummary", () => {
  it("promises no test on rows kept aside that a test read already", () => {
    const { can, careful } = handoffSummary({ ...base, split: { exploration: 256, confirmation: 64, opened: true } });
    expect(can[0]).toBe("Look for patterns in 256 rows. What you find is an idea to test, not a conclusion.");
    expect(careful[0]).toContain("The 64 rows kept aside were already read by a test");
  });

  it("says what the data is good for and what to be careful with", () => {
    expect(handoffSummary(base)).toEqual({
      can: [
        "Look for patterns in 256 rows, then test a hypothesis once on the 64 rows kept aside.",
        "Explain or predict score from hours and attendance.",
        "Start from hours: it shows a link with score.",
      ],
      careful: [
        "When you split the data, keep all rows with the same student_id together.",
        "Leave student_id out of any prediction: it only names a record.",
      ],
    });
  });

  it("says once what a step left open", () => {
    const open = "Nobody settled the order of the file";
    const { careful } = handoffSummary({
      ...base,
      rules: [],
      notPassed: [open],
      limitations: [open, "Duplicate rows"],
    });
    expect(careful).toEqual([`${open}.`, "One other limitation was recorded: Duplicate rows."]);
  });

  it("never promises a test the data does not allow", () => {
    const { can, careful } = handoffSummary({
      ...base,
      level: "exploration",
      split: null,
      linked: [],
      rules: [
        { kind: "keep_row_order", label: "Time order", columns: ["day"], rule: "x" },
        { kind: "no_shuffle", label: "No row shuffling", columns: [], rule: "x" },
      ],
      notPassed: ["The cleaned data has not passed its checks"],
      limitations: ["Rows sorted by the outcome", "Duplicate rows"],
    });
    expect(can[0]).toBe("Look for patterns in 320 rows. What you find is an idea to test, not a conclusion.");
    expect(careful).toEqual([
      "Keep the rows in time order, and check a result on later rows only.",
      "The cleaned data has not passed its checks.",
      "2 limitations were recorded, among them: Rows sorted by the outcome.",
    ]);
  });
});
