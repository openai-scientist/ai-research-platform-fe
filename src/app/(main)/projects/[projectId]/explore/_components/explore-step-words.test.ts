import { describe, expect, it } from "vitest";

import { personalDataNotice, plainStepError, waitsForPersonalData } from "./explore-step-words";

const LEFT_OUT =
  "Left out until somebody says whether they hold personal data (the dataset's personal-columns setting): class, exam_score.";
const NOTHING =
  "No column could be sent: each holds personal data, or nobody has said yet whether it does. Say it on the dataset's page.";

describe("explore step words", () => {
  it("knows an answer that waits for the personal columns", () => {
    expect(waitsForPersonalData(LEFT_OUT)).toBe(true);
    expect(waitsForPersonalData(NOTHING)).toBe(true);
    expect(waitsForPersonalData("The column has too few values.")).toBe(false);
    expect(waitsForPersonalData(null)).toBe(false);
  });

  it("names the columns that were left out", () => {
    expect(personalDataNotice(LEFT_OUT)).toMatch(/^These columns were left out: class, exam_score\. Say first/);
    expect(personalDataNotice(NOTHING)).toMatch(/^Say first/);
  });

  it("says a failure without the code's words", () => {
    expect(plainStepError("RuntimeError: Model request failed")).toBe(
      "The AI service did not answer. Wait a few minutes, then try again.",
    );
    expect(plainStepError("ValueError: No column named age")).toBe("No column named age");
    expect(plainStepError("No table came back.")).toBe("No table came back.");
  });
});
