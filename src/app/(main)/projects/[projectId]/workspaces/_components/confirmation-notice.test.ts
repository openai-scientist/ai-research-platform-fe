import { describe, expect, it } from "vitest";

import { confirmationNotice } from "./confirmation-notice";

const setup = { aim: "predict_or_test", outcome: "score", rows: 320, percent: 20 } as const;

describe("what a data setup means for confirming later", () => {
  it("says nothing when enough rows are kept aside or their number is not known", () => {
    expect(confirmationNotice(setup)).toBeNull();
    expect(confirmationNotice({ ...setup, rows: null })).toBeNull();
    expect(confirmationNotice({ ...setup, percent: null })).toBeNull();
  });

  it("warns when few rows would be kept aside", () => {
    expect(confirmationNotice({ ...setup, rows: 90 })).toContain("Only about 18 rows");
    expect(confirmationNotice({ ...setup, rows: 90, percent: 40 })).toBeNull();
  });

  it("warns when no rows are kept aside", () => {
    expect(confirmationNotice({ ...setup, aim: "explore" })).toContain("cannot confirm");
    expect(confirmationNotice({ ...setup, outcome: " " })).toContain("Without a target");
  });
});
