import { describe, expect, it } from "vitest";

import type { StudioSummary } from "@/lib/api/services/dsw";
import type { HswStudioSummary } from "@/lib/api/services/hsw/studio-summary";

import { dataRunResult, hypothesisRunResult } from "./run-result";

const data = (open: number, blocked: string[]) =>
  ({
    diagnose: { total: 9, classified: 9 - open, open, groups: {} },
    review: {
      readiness: {
        assessed: true,
        level: "confirmation",
        tiers: [{ level: "confirmation", checks: blocked.map((name) => ({ name, status: "blocked" })) }],
      },
    },
  }) as unknown as StudioSummary;

describe("dataRunResult", () => {
  it("marks what is still open as something to be careful with", () => {
    const got = dataRunResult(data(3, ["unit_known"]), null, "/h");
    expect(got?.title).toBe("This data can test a hypothesis");
    expect(got?.points).toEqual([
      { text: "6 of 9 findings are settled, 3 left open.", careful: true },
      { text: "It is not known what one row stands for, so one case may be on several rows.", careful: true },
    ]);
    expect(got?.next.href).toBe("/h");
  });

  it("has nothing to warn about when all is settled", () => {
    expect(dataRunResult(data(0, []), null, "/h")?.points).toEqual([{ text: "All 9 findings are settled." }]);
    expect(dataRunResult(null, null, "/h")).toBeNull();
  });
});

describe("hypothesisRunResult", () => {
  it("counts an answer that fixes nothing as not settled", () => {
    const summary = {
      hypotheses: [{ role: "main" }, { role: "rival" }],
      review: {
        critique: {
          state: "stale",
          objections: [{ resolution: { outcome: "fixed" } }, { resolution: { outcome: "disagree" } }, {}],
        },
      },
    } as unknown as HswStudioSummary;
    expect(hypothesisRunResult(summary, "/d")?.points).toEqual([
      { text: "H1 can be tested, against H2 as the other explanation." },
      { text: "1 of 2 objections of the reviewer are settled, 1 is not.", careful: true },
      { text: "The reviewer has not read the last changes.", careful: true },
    ]);
  });
});
