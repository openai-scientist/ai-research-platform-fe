import { describe, expect, it } from "vitest";

import { hypothesisBadge, metricMeaning, plainCodes } from "./design-labels";

const A = "hypothesis-e450b807c830bf48";
const B = "hypothesis-bbbbbbbbbbbbbbbb";
const family = [{ hypothesis: A }, { hypothesis: B }];

describe("plainCodes", () => {
  it("says the codes of the standard in words and keeps the names of columns", () => {
    expect(plainCodes("The models: random_forest, gradient_boosting read sleep_hours")).toBe(
      "The models: random forest, gradient boosting read sleep_hours",
    );
    expect(plainCodes("the difference in mae, corrected by benjamini_hochberg")).toBe(
      "the difference in mean absolute error, corrected by Benjamini–Hochberg",
    );
    expect(plainCodes("left open: key_candidate (found again)")).toBe(
      "left open: a column that may name each row (found again)",
    );
  });
});

describe("hypothesisBadge", () => {
  it("keeps a short id", () => {
    expect(hypothesisBadge("H1", family)).toBe("H1");
    expect(hypothesisBadge("H2a")).toBe("H2a");
  });

  it("numbers a long id by its place in the family", () => {
    expect(hypothesisBadge(A, family)).toBe("H1");
    expect(hypothesisBadge(B, family)).toBe("H2");
  });

  it("has no label for a long id outside a family, or no id", () => {
    expect(hypothesisBadge(A, null)).toBeNull();
    expect(hypothesisBadge("hypothesis-cccccccccccccccc", family)).toBeNull();
    expect(hypothesisBadge(undefined, family)).toBeNull();
  });
});

describe("metricMeaning", () => {
  it("says what a metric tells, about the outcome of the plan", () => {
    expect(metricMeaning("mae", "reaction_ms")).toContain("reaction_ms");
    expect(metricMeaning("rmse")).toContain("the outcome");
  });

  it("says nothing for a name it does not know", () => {
    expect(metricMeaning("proportion", "x")).toBeNull();
  });
});
