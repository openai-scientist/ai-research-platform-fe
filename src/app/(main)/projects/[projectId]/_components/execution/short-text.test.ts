import { describe, expect, it } from "vitest";

import { firstSentences, isWhole, opening } from "./short-text";

describe("a text in short", () => {
  it("ends on a sentence, never on a decimal or an abbreviation", () => {
    const text = "The gain is 2.88 points (approx. 1.48 to 4.28). It is a lead. More follows.";
    expect(firstSentences(text)).toBe("The gain is 2.88 points (approx. 1.48 to 4.28).");
    expect(firstSentences(text, 2)).toBe("The gain is 2.88 points (approx. 1.48 to 4.28). It is a lead.");
    expect(firstSentences("No full stop")).toBe("No full stop");
  });

  it("takes the opening paragraph of a conclusion, else two sentences", () => {
    expect(opening("A gain. A lead. Third.\n\nThe rest.")).toBe("A gain. A lead. Third.");
    expect(opening("A gain. A lead. Third.")).toBe("A gain. A lead.");
    expect(opening(`${"Long words ".repeat(30)}end. Second sentence here.`)).toMatch(/end\.$/);
  });

  it("knows when nothing is left to read", () => {
    expect(isWhole("A gain.\n A lead.", opening("A gain.\n A lead."))).toBe(true);
    expect(isWhole("One. Two. Three.", opening("One. Two. Three."))).toBe(false);
  });
});
