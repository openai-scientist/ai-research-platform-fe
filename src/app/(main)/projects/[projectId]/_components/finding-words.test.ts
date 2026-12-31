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

  it("says what is missing in words, whatever step it was left at", () => {
    expect(
      findingWords(
        "Understand: where the data came from and what it covers is settled (not known yet: not concluded on: environment, attribute_semantics) (not met when the study moved to Survey)",
      ),
    ).toBe("Nobody has settled where the data comes from and what each column means");
    expect(
      findingWords(
        "Treat: every error has a decision (left open: 1 errors have no decision) (not met when the study moved to Explore)",
      ),
    ).toBe("1 error has no decision");
    expect(
      findingWords(
        "Explore: every pattern rests on a run checked against chance or corrected (not known yet: 1 patterns not checked against chance: pattern-6ece3147c292257e (data_pattern with a run that gives p values)) (not met when the study moved to Verify)",
      ),
    ).toBe("1 pattern not checked against chance");
  });

  it("leaves out the step a check was left at, and counts a repeated finding", () => {
    expect(
      findingWords(
        "Intake: a seal over rows that change along the file keeps their order, or says why (not known yet: not settled: student_id) (not met when the study moved to Understand)",
      ),
    ).toBe("the data changes along the file (student_id), so check that the rows kept aside are like the rest");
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
      "Left open when the run moved on: Intake: the data changes along the file (student_id), so check that the rows kept aside are like the rest",
    );
  });

  it("says a note written for the agent as the reader needs it", () => {
    expect(
      findingWords(
        "gap 1: written before sourcecard-1a2b, sourcecard-3c4d, sourcecard-5e6f: write it again with replaces if one of these changes it",
      ),
    ).toContain("Gap 1 was written before 3 more papers were kept, and nobody checked whether that changes it");
    expect(findingWords("explore the data: it added nothing to the study")).toBe(
      'The step "Explore the data" changed nothing in the study',
    );
    expect(findingWords("Not clean v2: not met rerun (the analysis was not run again)")).toBe(
      "This check is not met yet: the analysis was not run again",
    );
    expect(findingWords("not settled: student_id")).toBe("A decision about student_id is still open");
    expect(findingWords("Intake: every decision was made (unknown: not settled: student_id)")).toBe(
      "A decision about student_id is still open",
    );
    expect(findingWords("1 timing question open")).toBe("1 question about timing is still open");
    expect(findingWords("3 timing questions open")).toBe("3 questions about timing are still open");
  });

  it("counts the points left open and names the first", () => {
    const said = findingWords("3 phase conditions not met when the study moved on: the order is unknown");
    expect(said).toBe("3 points were left open when the run moved on. The first: The order is unknown");
    expect(findingWords("1 phase condition not met when the study moved on: the order is unknown")).toBe(
      "The order is unknown",
    );
  });
});

describe("notes that used to show their codes", () => {
  it("says what a question lacks without its id", () => {
    expect(
      findingWords(
        "Question: define the questions: every question says why it matters (not met: not said yet: question-68b747f6464848c4: what answer settles it)",
      ),
    ).toBe("One question does not say yet: what answer settles it");
    expect(findingWords("not said yet: question-68b747f6464848c4: a, b; question-78b747f6464848c4: b")).toBe(
      "2 questions do not say yet: a, b",
    );
  });

  it("counts one kind as one and leaves out the name of an option", () => {
    expect(findingWords("1 kinds of error not checked (Label errors)")).toBe(
      "1 kind of error not checked (Label errors)",
    );
    expect(findingWords("set whole cases aside (by_group)")).toBe("set whole cases aside");
  });
});
