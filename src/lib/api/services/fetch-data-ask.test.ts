import { describe, expect, it, vi } from "vitest";

import {
  type DataProgress,
  fetchDataAsk,
  formatJobErrorMessage,
  jobErrorMessage,
  parseDictionary,
  parseHandoffSummary,
  workspaceState,
} from "./fetch-data-ask";

const empty: DataProgress = {
  phases: [{ key: "choose", exit: [{ key: "data_version", met: false }] }],
  clean_version: null,
};

describe("workspaceState", () => {
  it("is unchecked and unsealed before any check ran", () => {
    expect(workspaceState(empty)).toEqual({
      checked: false,
      sealed: false,
      sealStatus: "not_sealed",
      outcome: null,
    });
    expect(workspaceState(undefined)).toEqual({
      checked: false,
      sealed: false,
      sealStatus: "not_sealed",
      outcome: null,
    });
  });

  it("reads checked, outcome and distinguishes sealed from exploratory", () => {
    const progress: DataProgress = {
      clean_version: "v1",
      phases: [
        { key: "intake", sealed: false, exit: [{ key: "seal_decided", met: false }] },
        { key: "understand", outcome: "y" },
      ],
      constraints: [],
    };
    expect(workspaceState(progress)).toEqual({
      checked: true,
      sealed: false,
      sealStatus: "not_sealed",
      outcome: "y",
    });

    progress.phases[0] = { key: "intake", sealed: true, exit: [{ key: "seal_decided", met: true }] };
    progress.constraints = [{ kind: "sealed_part" }];
    expect(workspaceState(progress)).toMatchObject({ sealed: true, sealStatus: "sealed" });

    progress.constraints = [{ kind: "exploratory_only" }];
    expect(workspaceState(progress)).toMatchObject({ sealed: true, sealStatus: "exploratory" });
  });
});

describe("parseHandoffSummary", () => {
  it("extracts platform dataset version id, dimensions, and positive class", () => {
    expect(
      parseHandoffSummary({
        dataset_version: { source: "platform:ver-42", rows: 1200, columns: 8 },
        clean_version: { rows: 1180, columns: 7 },
        positive_class: "yes",
      }),
    ).toEqual({
      source: "platform:ver-42",
      platformVersionId: "ver-42",
      rows: 1180,
      columns: 7,
      positiveClass: "yes",
    });
  });

  it("handles non-platform or missing shapes cleanly", () => {
    expect(parseHandoffSummary({ dataset_version: { source: "local:foo", rows: 10, columns: 2 } })).toEqual({
      source: "local:foo",
      platformVersionId: null,
      rows: 10,
      columns: 2,
      positiveClass: null,
    });
    expect(parseHandoffSummary(null)).toEqual({
      source: null,
      platformVersionId: null,
      rows: null,
      columns: null,
      positiveClass: null,
    });
  });
});

describe("jobErrorMessage & waitForJob", () => {
  it("reads a string or a message field, else a fallback", () => {
    expect(jobErrorMessage({ error: "bad" })).toBe("bad");
    expect(jobErrorMessage({ error: { message: "worse" } })).toBe("worse");
    expect(jobErrorMessage({ error: null })).toMatch(/failed/);
    expect(formatJobErrorMessage({ error: "ValueError" }, "Checks")).toBe("Checks failed: ValueError");
  });

  it("polls queued jobs until finished or failed", async () => {
    const spy = vi
      .spyOn(fetchDataAsk, "getJob")
      .mockResolvedValueOnce({
        success: true,
        message: "",
        meta: { request_id: "1", pagination: null },
        data: { id: "j1", kind: "checks", status: "queued" },
      })
      .mockResolvedValueOnce({
        success: true,
        message: "",
        meta: { request_id: "2", pagination: null },
        data: { id: "j1", kind: "checks", status: "finished", result: { dataset_version: "dv1", findings: [] } },
      });

    vi.useFakeTimers();
    try {
      const statuses: string[] = [];
      const promise = fetchDataAsk.waitForJob("p1", "w1", "j1", undefined, (job) => statuses.push(job.status));
      await vi.advanceTimersByTimeAsync(1500);
      const finished = await promise;
      expect(finished.status).toBe("finished");
      expect(statuses).toEqual(["queued", "finished"]);
    } finally {
      vi.useRealTimers();
      spy.mockRestore();
    }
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
