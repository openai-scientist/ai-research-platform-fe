import { describe, expect, it } from "vitest";

import { type DataProgress, jobErrorMessage, parseDictionary, workspaceState } from "./fetch-data-ask";

const empty: DataProgress = {
  phases: [{ key: "choose", exit: [{ key: "data_version", met: false }] }],
  clean_version: null,
};

describe("workspaceState", () => {
  it("is unchecked and unsealed before any check ran", () => {
    expect(workspaceState(empty)).toEqual({ checked: false, sealed: false, outcome: null });
    expect(workspaceState(undefined)).toEqual({ checked: false, sealed: false, outcome: null });
  });

  it("reads checked, outcome and the seal off the phases", () => {
    const progress: DataProgress = {
      clean_version: "v1",
      phases: [
        { key: "intake", sealed: false, exit: [{ key: "seal_decided", met: false }] },
        { key: "understand", outcome: "y" },
      ],
    };
    expect(workspaceState(progress)).toEqual({ checked: true, sealed: false, outcome: "y" });
    progress.phases[0] = { key: "intake", sealed: true, exit: [{ key: "seal_decided", met: true }] };
    expect(workspaceState(progress).sealed).toBe(true);
  });
});

describe("jobErrorMessage", () => {
  it("reads a string or a message field, else a fallback", () => {
    expect(jobErrorMessage({ error: "bad" })).toBe("bad");
    expect(jobErrorMessage({ error: { message: "worse" } })).toBe("worse");
    expect(jobErrorMessage({ error: null })).toMatch(/failed/);
  });
});

describe("parseDictionary", () => {
  it("reads columns, with type and missing share when sent", () => {
    const columns = parseDictionary({
      columns: [
        { column: "age", meaning: "Age in years", unit: "y", role: "feature", sourced: true, label: "có nguồn" },
        { column: "y", role: "outcome", sourced: false, label: "chưa có nguồn", dtype: "int", missing_share: 0.25 },
        { meaning: "no name" },
      ],
    });
    expect(columns).toHaveLength(2);
    expect(columns[0]).toMatchObject({ name: "age", unit: "y", sourced: true, source: "có nguồn", missing: null });
    expect(columns[1]).toMatchObject({ name: "y", type: "int", missing: 0.25 });
  });
  it("gives no columns for another shape", () => {
    expect(parseDictionary(null)).toEqual([]);
    expect(parseDictionary({ columns: "x" })).toEqual([]);
  });
});
