import { describe, expect, it } from "vitest";

import { stepEffect } from "./approval-steps";
import { parseApprovalPreview } from "./timeline-reducer";
import { stepProposer } from "./workflow/phase-5-treat/treat-model";

describe("an approval that covers several cleaning steps", () => {
  const preview = parseApprovalPreview({
    steps: {
      "9406aa8cfe4a": {
        rows_changed: { n: 16, label: "to_missing", column: "absences" },
        rows_dropped: { n: 0 },
        cells_changed: { n: 16 },
      },
      d76046055087: {
        rows_changed: { n: 0, label: "drop_duplicates", column: "student_id, class" },
        rows_dropped: { n: 3 },
        cells_changed: { n: 0 },
      },
    },
  });

  it("reads each step with its columns and says what it does", () => {
    expect(preview?.steps?.map((step) => [step.kind, step.columns, stepEffect(step)])).toEqual([
      ["to_missing", "absences", "Changes 16 values in 16 rows"],
      ["drop_duplicates", "student_id, class", "Removes 3 rows"],
    ]);
    expect(preview?.metrics).toEqual([]);
  });

  it("names who proposed a step without the record's code", () => {
    expect(stepProposer("agent:assistant")).toBe("the data agent");
    expect(stepProposer("1429958f-eea9-451b-8a86-12f73b56183b")).toBe("a researcher");
  });
});
