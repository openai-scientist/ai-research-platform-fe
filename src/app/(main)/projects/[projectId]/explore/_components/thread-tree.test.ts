import { describe, expect, it } from "vitest";

import type { ExploreStep } from "@/lib/api/services/fetch-explore";

import {
  buildStepTree,
  canFollowUpStep,
  columnKind,
  csvFileName,
  filterRows,
  flattenSteps,
  goalText,
  resolveFollowUpStep,
  toCsv,
} from "./thread-tree";

const step = (id: string, parent: string | null = null): ExploreStep => ({
  id,
  session_id: "s",
  parent_step_id: parent,
  question: `q ${id}`,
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
});

describe("buildStepTree", () => {
  it("hangs follow-ups and branches under the step they were asked of", () => {
    const roots = buildStepTree([step("a"), step("b", "a"), step("c", "a"), step("d", "b"), step("e")]);
    expect(roots.map((n) => n.step.id)).toEqual(["a", "e"]);
    expect(roots[0].children.map((n) => n.step.id)).toEqual(["b", "c"]);
    expect(roots[0].children[0].children[0]).toMatchObject({ depth: 2 });
    expect(flattenSteps(roots).map((n) => `${n.depth}${n.step.id}`)).toEqual(["0a", "1b", "2d", "1c", "0e"]);
  });

  it("keeps a step whose parent is missing as a root", () => {
    expect(buildStepTree([step("x", "gone")]).map((n) => n.step.id)).toEqual(["x"]);
    expect(buildStepTree([])).toEqual([]);
  });
});

describe("follow-up eligibility", () => {
  it("allows follow-ups only on ok steps and ignores error or missing steps", () => {
    const okStep = step("ok-1");
    const errStep: ExploreStep = { ...step("err-1", "ok-1"), status: "error", message: "Timed out" };
    expect(canFollowUpStep(okStep)).toBe(true);
    expect(canFollowUpStep(errStep)).toBe(false);
    expect(canFollowUpStep(null)).toBe(false);

    const list = [okStep, errStep];
    expect(resolveFollowUpStep(list, "ok-1")).toBe(okStep);
    expect(resolveFollowUpStep(list, "err-1")).toBeNull();
    expect(resolveFollowUpStep(list, "missing")).toBeNull();
    expect(resolveFollowUpStep(list, null)).toBeNull();
  });
});

describe("rows helpers", () => {
  const rows = [
    { g: "Alpha", v: 1.5 },
    { g: "Beta, two", v: null },
  ];
  it("filters by any cell", () => {
    expect(filterRows(rows, ["g", "v"], " alp ")).toHaveLength(1);
    expect(filterRows(rows, ["g", "v"], "")).toHaveLength(2);
    expect(filterRows(rows, ["g", "v"], "1.5")).toHaveLength(1);
  });
  it("writes quoted CSV", () => {
    expect(toCsv(["g", "v"], rows)).toBe('g,v\r\nAlpha,1.5\r\n"Beta, two",');
  });
  it("names the file from the question", () => {
    expect(csvFileName("How many rows per group?")).toBe("how-many-rows-per-group.csv");
    expect(csvFileName("???")).toBe("result.csv");
  });
  it("tells number columns from text", () => {
    expect(columnKind("v", rows)).toBe("number");
    expect(columnKind("g", rows)).toBe("text");
  });
  it("reads a goal", () => {
    expect(goalText({ goal: "mean per group" })).toBe("mean per group");
    expect(goalText("x")).toBe("x");
    expect(goalText(null)).toBeNull();
  });
});
