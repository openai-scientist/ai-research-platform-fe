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

  it("says which rows are on both sides of the split", () => {
    expect(
      findingWords(
        "A seal over rows that repeat a unit (person_id): rows of one unit are on both sides; seal by_group on the unit to confirm",
      ),
    ).toMatch(/^rows with the same person_id are both/);
  });
});
