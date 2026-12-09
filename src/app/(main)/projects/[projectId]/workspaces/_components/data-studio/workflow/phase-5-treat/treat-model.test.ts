import { describe, expect, it, vi } from "vitest";

import type { CleanVersionItem, StepItem } from "@/lib/api/services/dsw";
import { ApiError } from "@/types/api";

import {
  buildVersionTree,
  countSteps,
  currentVersionId,
  latestRevisionFromError,
  parseImpact,
  sortSteps,
  summarizeLocality,
  versionLabel,
  withLatestRevision,
} from "./treat-model";

const step = (id: string, state: StepItem["state"]): StepItem => ({
  id,
  kind: "to_missing",
  step_class: "value",
  columns: ["age"],
  params: {},
  derived_from: [],
  findings: [],
  reason: "r",
  proposed_by: "agent",
  state,
  reviewer: null,
  review_reason: null,
  learns: null,
  learned_from: null,
  locality: {},
  looks: 0,
  label: null,
});

const version = (number: number, recipe: string[], branch = "main"): CleanVersionItem => ({
  type: "CleanVersion",
  id: `cv-${number}`,
  version: 1,
  based_on: [],
  dataset_version: "dv",
  tier1_sha256: "t1",
  recipe: recipe.map((s) => ({ step: s, kind: "to_missing" })),
  recipe_sha256: `r${number}`,
  suite_version: "s1",
  tier2_sha256: "t2",
  number,
  branch,
  outcome: null,
  rows: 10,
  columns: 3,
});

describe("steps", () => {
  it("counts by state and sorts pending first", () => {
    const steps = [step("a", "approved"), step("b", "proposed"), step("c", "rejected"), step("d", "proposed")];
    expect(countSteps(steps)).toEqual({ total: 4, proposed: 2, approved: 1, rejected: 1, inFold: 0 });
    expect(sortSteps(steps).map((s) => s.id)).toEqual(["b", "d", "a", "c"]);
  });
});

describe("summarizeLocality", () => {
  it("handles pass, learns, refusal and empty", () => {
    expect(summarizeLocality({ local: true, trials: 4, rows: 200 }).tone).toBe("done");
    expect(summarizeLocality({ local: false, reason: "learns_from_other_rows", column: "x" }).tone).toBe("needs_you");
    expect(summarizeLocality({ local: false, reason: "cast_loses_cells", message: "3 cells lost" })).toMatchObject({
      tone: "error",
      detail: "3 cells lost",
    });
    expect(summarizeLocality({ local: null, reason: "rows_step_measured_by_impact" }).tone).toBe("muted");
    expect(summarizeLocality({}).title).toMatch(/not run/);
  });
});

describe("parseImpact", () => {
  it("reads counts, distributions and finding changes without rows", () => {
    const impact = parseImpact({
      rows_before: 100,
      rows_after: 98,
      rows_dropped: 2,
      cells_changed: 5,
      cells_by_column: { a: 1, b: 4 },
      columns_added: ["a_flag"],
      outcome_touched: true,
      distributions: {
        b: {
          before: { n: 100, missing: 0, mean: 1.5, sd: 0.2, quantiles_0_25_50_75_100: [0, 1, 2, 3, 4] },
          after: { n: 98, missing: 4, distinct: 3, top: { x: 40 } },
        },
      },
      findings: { gone: [{ check: "missing", kind: "disguised_missing", columns: ["b"] }], new: [] },
    });
    expect(impact.cellsByColumn[0]).toEqual({ column: "b", cells: 4 });
    expect(impact.rowsDropped).toBe(2);
    expect(impact.outcomeTouched).toBe(true);
    expect(impact.distributions[0].before?.quantiles).toHaveLength(5);
    expect(impact.distributions[0].after?.top).toEqual([{ level: "x", count: 40 }]);
    expect(impact.findingsGone[0].columns).toEqual(["b"]);
  });
});

describe("version tree", () => {
  it("nests by recipe prefix, marks current and stale versions", () => {
    const versions = [version(1, []), version(2, ["s1"]), version(3, ["s1", "s2"]), version(4, ["s1", "s3"], "alt")];
    const steps = [step("s1", "approved"), step("s2", "rejected"), step("s3", "approved")];
    const tree = buildVersionTree(versions, steps, "cv-4");
    expect(tree.map((n) => [n.version.number, n.depth])).toEqual([
      [1, 0],
      [2, 1],
      [3, 2],
      [4, 2],
    ]);
    expect(tree.find((n) => n.version.number === 3)?.stale).toBe(true);
    expect(tree.find((n) => n.version.number === 2)?.stale).toBe(false);
    expect(tree.find((n) => n.version.number === 4)?.isCurrent).toBe(true);
    expect(versionLabel(versions[3])).toBe("v4 (alt)");
  });

  it("falls back to the newest version as current", () => {
    expect(currentVersionId([version(1, []), version(2, ["s1"])], null)).toBe("cv-2");
    expect(currentVersionId([version(1, [])], "missing")).toBe("cv-1");
    expect(currentVersionId([], null)).toBeNull();
  });
});

describe("withLatestRevision", () => {
  const stale = new ApiError(409, "REVISION_NOT_LATEST", "Revision 1 is not the latest (4): read it again and retry");

  it("reads the latest number from the refusal", () => {
    expect(latestRevisionFromError(stale)).toBe(4);
    expect(latestRevisionFromError(new ApiError(409, "DATA_REFUSED", "x (3)"))).toBeNull();
  });

  it("retries once with the named revision", async () => {
    const write = vi.fn(async (n: number) => {
      if (n === 1) throw stale;
      return { number: n + 1 };
    });
    await expect(withLatestRevision(1, write)).resolves.toEqual({ number: 5 });
    expect(write).toHaveBeenCalledTimes(2);
  });

  it("passes other refusals through", async () => {
    const refusal = new ApiError(422, "STEP_REFUSED", "no");
    await expect(withLatestRevision(1, async () => Promise.reject(refusal))).rejects.toBe(refusal);
  });
});
