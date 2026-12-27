import { describe, expect, it } from "vitest";

import { suggestOutcomeColumns } from "./outcome-suggestions";

describe("suggestOutcomeColumns", () => {
  it("offers the last column first and leaves the identifier out", () => {
    expect(suggestOutcomeColumns(["person_id", "office", "age", "sleep_hours", "reaction_ms"])).toEqual([
      "reaction_ms",
      "office",
      "age",
      "sleep_hours",
    ]);
  });

  it("puts columns named like an outcome before the others", () => {
    expect(suggestOutcomeColumns(["id", "exam_score", "hours", "room"])).toEqual(["exam_score", "room", "hours"]);
  });

  it("still offers something when every column is an identifier", () => {
    expect(suggestOutcomeColumns(["user_id", "email"])).toEqual(["email", "user_id"]);
  });
});
