import { describe, expect, it } from "vitest";

import { findingWords } from "./finding-words";

describe("findingWords", () => {
  it("names what the assistant decided without the code of the field", () => {
    expect(
      findingWords(
        "sesoi (H1): decided by the assistant, not by the researcher: '1 millisecond', because It is small.",
      ),
    ).toBe(
      "The assistant chose the smallest difference that matters, not the researcher: 1 millisecond. Why: It is small.",
    );
  });

  it("tells what a confirmed point of the review still needs in a sentence of its own", () => {
    expect(
      findingWords("The rows of one student (id 7) repeat. (it takes The data owner must say which are true.)"),
    ).toBe("The rows of one student (id 7) repeat. What it still needs: The data owner must say which are true.");
  });

  it("says which rows are on both sides of the split", () => {
    expect(
      findingWords(
        "A seal over rows that repeat a unit (person_id): rows of one unit are on both sides; seal by_group on the unit to confirm",
      ),
    ).toMatch(/^rows with the same person_id are both/);
  });

  it("keeps what is missing of a check that was not met", () => {
    expect(
      findingWords(
        "Put the evidence together: every kept study has its design appraised, confirmed by a person (not met: some kept studies are not appraised or confirmed)",
      ),
    ).toBe("Some kept studies are not appraised or confirmed");
  });

  it("leaves out the step a check was left at, and counts a repeated finding", () => {
    expect(
      findingWords(
        "Intake: a seal over rows that change along the file keeps their order, or says why (not known yet: not settled: student_id) (not met when the study moved to Understand)",
      ),
    ).toBe(
      "nobody settled whether the rows kept aside should follow the order of the file (student_id changes along it)",
    );
    expect(findingWords("Left open: multivariate_outlier (found again after the recipe) x2")).toBe(
      "Left open: rows with an unusual mix of values (found again after the recipe, 2 times)",
    );
  });

  it("says in words what a step was left with", () => {
    expect(
      findingWords(
        "Open when the study moved on (1): Intake: a seal over rows that change along the file keeps their order, or says why (not known yet: not settled: student_id)",
      ),
    ).toBe(
      "Left open when the run moved on: Intake: nobody settled whether the rows kept aside should follow the order of the file (student_id changes along it)",
    );
  });
});
