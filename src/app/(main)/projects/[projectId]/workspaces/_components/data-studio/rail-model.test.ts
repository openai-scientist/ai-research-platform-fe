import { describe, expect, it } from "vitest";

import type { DataStep } from "@/lib/api/services/fetch-data-threads";

import { buildRailLayout, questionCountLabel, relativeTime, threadLabel, threadMeta } from "./rail-model";

function step(id: string, parent: string | null): DataStep {
  return {
    id,
    thread_id: "t",
    parent_step_id: parent,
    question: `question ${id}`,
    status: "ok",
    message: null,
    code: null,
    rows: [],
    row_count: 0,
    columns: [],
    chart: null,
    refined_goal: null,
    part: "all",
    rows_read: 0,
    with_outcome: false,
    label: null,
    df_version: null,
    created_at: "2026-01-01T00:00:00Z",
    created_by: "u",
  };
}

const summary = (steps: DataStep[], selected: string | null = null) =>
  buildRailLayout(steps, selected).map((row) => [row.step.id, row.lane, row.branchStart, row.lineBelow]);

describe("buildRailLayout", () => {
  it("keeps a single line of follow-ups in lane 0 with the line running to the last one", () => {
    expect(summary([step("a", null), step("b", "a"), step("c", "b")])).toEqual([
      ["a", 0, false, true],
      ["b", 0, false, true],
      ["c", 0, false, false],
    ]);
  });

  it("puts a later follow-up on a branch lane right after its parent, with an elbow", () => {
    const rows = buildRailLayout([step("a", null), step("b", "a"), step("c", "a"), step("d", "c")], null);
    expect(rows.map((row) => [row.step.id, row.lane, row.branchStart])).toEqual([
      ["a", 0, false],
      ["c", 1, true],
      ["d", 1, false],
      ["b", 0, false],
    ]);
    // The line of lane 0 passes beside the branch because b is still to come.
    expect(rows[1].guides).toEqual([{ open: true, dark: false }]);
    expect(rows[2].guides[0].open).toBe(true);
    // After the branch's last row its own line ends.
    expect(rows[2].lineBelow).toBe(false);
    expect(rows[3].guides).toEqual([]);
  });

  it("nests branches of branches one lane deeper", () => {
    const rows = buildRailLayout(
      [step("a", null), step("b", "a"), step("c", "a"), step("d", "c"), step("e", "c")],
      null,
    );
    expect(rows.map((row) => [row.step.id, row.lane])).toEqual([
      ["a", 0],
      ["c", 1],
      ["e", 2],
      ["d", 1],
      ["b", 0],
    ]);
    expect(rows[2].guides.map((guide) => guide.open)).toEqual([true, true]);
  });

  it("draws the selected path darker, including the line passing beside other branches", () => {
    const steps = [step("a", null), step("b", "a"), step("c", "a")];
    const rows = buildRailLayout(steps, "b");
    expect(rows.map((row) => [row.step.id, row.onPath])).toEqual([
      ["a", true],
      ["c", false],
      ["b", true],
    ]);
    expect(rows[1].guides[0].dark).toBe(true);
    expect(buildRailLayout(steps, null).every((row) => !row.onPath)).toBe(true);
  });

  it("keeps several questions asked of the table on one line and shows an orphan as a root", () => {
    expect(summary([step("a", null), step("b", null)])).toEqual([
      ["a", 0, false, true],
      ["b", 0, false, false],
    ]);
    expect(summary([step("x", "gone")])).toEqual([["x", 0, false, false]]);
  });

  it("survives a parent cycle without looping", () => {
    expect(buildRailLayout([step("a", "b"), step("b", "a")], "a")).toEqual([]);
  });
});

describe("thread switcher labels", () => {
  it("names a thread by its title, else its first question", () => {
    expect(threadLabel({ title: "Wine quality" }, "How many?")).toBe("Wine quality");
    expect(threadLabel({ title: " " }, " How many rows? ")).toBe("How many rows?");
    expect(threadLabel(null, null)).toBe("New thread");
  });

  it("shows a question count only when it is above zero", () => {
    expect(questionCountLabel(0)).toBeNull();
    expect(questionCountLabel(1)).toBe("1 question");
    expect(questionCountLabel(3)).toBe("3 questions");
  });

  it("words the time of the last step and joins it with the count", () => {
    const now = Date.parse("2026-01-01T12:00:00Z");
    expect(relativeTime("2026-01-01T11:55:00Z", now)).toBe("5 minutes ago");
    expect(relativeTime("2025-12-31T12:00:00Z", now)).toBe("yesterday");
    expect(relativeTime("2026-01-01T11:59:50Z", now)).toBe("just now");
    expect(relativeTime("nope", now)).toBe("");
    expect(threadMeta({ step_count: 3, last_step_at: "2026-01-01T11:55:00Z" }, now)).toBe(
      "5 minutes ago · 3 questions",
    );
    expect(threadMeta({ step_count: 0, last_step_at: null }, now)).toBe("");
    expect(threadMeta({ step_count: 1, last_step_at: null }, now)).toBe("1 question");
  });
});
