import { describe, expect, it } from "vitest";

import type { ExploreStep } from "@/lib/api/services/fetch-explore";

import { findingGoal, findingOf, findingParam, parseFinding } from "./explore-finding";

const step = {
  id: "step",
  session_id: "session",
  question: " Does study time matter? ",
  columns: ["hours", "score"],
  explanation: "Scores rise with **study hours**.",
  tables: [{ dataset_version_id: "v", name: "students", part: "all", rows_read: 320, with_outcome: false }],
} as unknown as ExploreStep;

describe("an answer of Explore taken into a run", () => {
  it("travels in the address by its session and step", () => {
    expect(parseFinding(findingParam(step))).toEqual({ sessionId: "session", stepId: "step" });
    for (const bad of [null, "", "one", "a.b.c", ".b"]) expect(parseFinding(bad)).toBeNull();
  });

  it("says what was seen, where, and whether every row was read", () => {
    const finding = findingOf(step);
    expect(finding).toMatchObject({
      text: "Scores rise with study hours.",
      question: "Does study time matter?",
      dataset: "students",
      sawEveryRow: true,
    });
    const table = { ...step.tables?.[0], part: "exploration" };
    expect(findingOf({ ...step, tables: [table] } as ExploreStep).sawEveryRow).toBe(false);
    expect(findingGoal(finding, "question")).toBe(
      "Test whether this holds, seen in Explore: Scores rise with study hours.\n\nQuestion asked there: Does study time matter?",
    );
  });
});
