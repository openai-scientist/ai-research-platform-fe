import { describe, expect, it } from "vitest";

import { type DataProgressResponse, outcomeOf } from "./progress-phase";

const progress = (constraints: object[], phases: object[] = []) =>
  ({ constraints, phases }) as unknown as DataProgressResponse;

describe("outcomeOf", () => {
  it("reads the outcome from the constraint that names it", () => {
    expect(
      outcomeOf(
        progress([
          { kind: "split_by_group", columns: ["student_id"] },
          { kind: "outcome", columns: ["exam_score"] },
        ]),
      ),
    ).toBe("exam_score");
  });

  it("falls back on the phase of an older server, and is null when nothing names one", () => {
    expect(outcomeOf(progress([], [{ key: "understand", outcome: "grade" }]))).toBe("grade");
    expect(outcomeOf(progress([], [{ key: "understand" }]))).toBeNull();
    expect(outcomeOf(undefined)).toBeNull();
  });
});
