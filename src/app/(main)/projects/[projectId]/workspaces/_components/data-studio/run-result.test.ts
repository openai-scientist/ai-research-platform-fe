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

const go = { href: "/h", label: "Go to Hypothesis", text: "Go on." };

describe("dataRunResult", () => {
  it("does not say the data can test a hypothesis once a test read the rows kept aside", () => {
    expect(dataRunResult(data(0, []), null, go, true)?.title).toBe("This data is ready to explore");
  });

  it("marks what is still open as something to be careful with", () => {
    const got = dataRunResult(data(3, ["unit_known"]), null, go);
    expect(got?.title).toBe("This data can test a hypothesis");
    expect(got?.points).toEqual([
      { text: "6 of 9 findings of the first checks are settled, 3 left open.", careful: true },
      { text: "It is not known what one row stands for, so one case may be on several rows.", careful: true },
    ]);
    expect(got?.next).toMatchObject({ href: "/h", label: "Go to Hypothesis" });
  });

  it("leads to the run that was already made from it", () => {
    const made = { href: "/h/runs/1", label: "Open Hypothesis #001", text: "A run already works on this data." };
    expect(dataRunResult(data(0, []), null, made)?.next).toEqual(made);
  });

  it("has nothing to warn about when all is settled", () => {
    expect(dataRunResult(data(0, []), null, go)?.points).toEqual([
      { text: "All 9 findings of the first checks are settled." },
    ]);
    expect(dataRunResult(null, null, go)).toBeNull();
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
    expect(hypothesisRunResult(summary, go)?.points).toEqual([
      { text: "H1 can be tested, against H2 as the other explanation." },
      {
        text: "The reviewer raised 3 objections: 1 settled by a fix, 1 answered without a fix, 1 not answered.",
        careful: true,
      },
      { text: "The reviewer has not read the last changes.", careful: true },
    ]);
  });
});
