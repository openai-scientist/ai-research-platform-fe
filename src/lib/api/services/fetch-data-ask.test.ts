import { describe, expect, it } from "vitest";

import { type DataProgress, jobErrorMessage, workspaceState } from "./fetch-data-ask";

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
