import { describe, expect, it } from "vitest";

import { groupedDigits, typedDigits, wholeNumber } from "./number-text";

describe("whole numbers typed in a field", () => {
  it("groups thousands and reads them back", () => {
    expect(groupedDigits("120000000")).toBe("120,000,000");
    expect(wholeNumber(typedDigits("120,000,000"))).toBe(120_000_000);
  });

  it.each(["-5", "2e6", "1.5", "abc", ""])("keeps %j as typed and does not take it for a number", (text) => {
    expect(groupedDigits(typedDigits(text))).toBe(text);
    expect(wholeNumber(text)).toBeNull();
  });
});
