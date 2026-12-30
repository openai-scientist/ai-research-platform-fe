import { describe, expect, it } from "vitest";

import type { Readiness } from "@/lib/api/services/dsw";

import { deriveReadinessView, formatLimitationRecord, openReason } from "./readiness-model";

describe("readiness-model", () => {
  it("falls back to Not assessed when readiness is missing or has no evaluated conditions", () => {
    expect(deriveReadinessView(null)).toMatchObject({
      status: "not_assessed",
      label: "Not assessed",
      filledTiers: 0,
      metCount: 0,
    });

    expect(deriveReadinessView({ level: "exploration", levels: [], scoped: [] })).toMatchObject({
      status: "not_assessed",
      label: "Not assessed",
      filledTiers: 0,
    });

    expect(
      deriveReadinessView({
        level: "confirmation",
        levels: [{ level: "exploration", reached: true, conditions: [] }],
        scoped: [],
      }),
    ).toMatchObject({
      status: "not_assessed",
      label: "Not assessed",
      filledTiers: 0,
    });
  });

  it("returns Preparing when exploration conditions fail instead of claiming Exploration", () => {
    const readiness: Readiness = {
      level: "exploration",
      levels: [
        {
          level: "exploration",
          reached: false,
          conditions: [{ name: "checks_run", holds: false, why: "Dataset checks have not finished." }],
        },
      ],
      scoped: [],
    };

    expect(deriveReadinessView(readiness)).toMatchObject({
      status: "preparing",
      label: "Preparing",
      filledTiers: 0,
      primaryReason: "Dataset checks have not finished.",
    });
  });

  it("never claims Confirmation when confirmation conditions are unmet or incomplete", () => {
    const readiness: Readiness = {
      level: "confirmation",
      levels: [
        {
          level: "exploration",
          reached: true,
          conditions: [{ name: "checks_run", holds: true, why: "Checks passed." }],
        },
        {
          level: "analysis",
          reached: true,
          conditions: [{ name: "issues_handled", holds: true, why: "Issues resolved." }],
        },
        {
          level: "confirmation",
          reached: false,
          conditions: [{ name: "holdout_sealed", holds: false, why: "Holdout is not sealed." }],
        },
      ],
      scoped: [],
    };

    const view = deriveReadinessView(readiness);
    expect(view.status).toBe("analysis");
    expect(view.label).toBe("Ready — Analysis");
    expect(view.filledTiers).toBe(2);
    expect(view.levels[2]?.reached).toBe(false);
    expect(view.primaryReason).toBe("Holdout is not sealed.");
  });

  it("keeps the level the server reached when an unmet condition is only stated beside it", () => {
    const view = deriveReadinessView({
      level: "exploration",
      levels: [
        {
          level: "exploration",
          reached: true,
          conditions: [
            { name: "checks_run", holds: true, why: "Checks passed." },
            { name: "verified_clean", holds: false, why: "One finding is left open." },
          ],
        },
      ],
      scoped: [],
    });
    expect(view.status).toBe("exploration");
    expect(view.primaryReason).toBe("One finding is left open.");
  });

  it("respects the API level ceiling and reaches Confirmation only when all tiers hold", () => {
    const capped: Readiness = {
      level: "exploration",
      levels: [
        {
          level: "exploration",
          reached: true,
          conditions: [{ name: "checks_run", holds: true, why: "Checks passed." }],
        },
        {
          level: "analysis",
          reached: true,
          conditions: [{ name: "issues_handled", holds: true, why: "Issues resolved." }],
        },
      ],
      scoped: [
        {
          columns: ["duration"],
          views: ["v1"],
          level: "exploration",
          limitation: "post_outcome",
          why: "duration is measured after outcome.",
        },
      ],
    };
    expect(deriveReadinessView(capped)).toMatchObject({
      status: "exploration",
      label: "Ready — Exploration",
      filledTiers: 1,
      primaryReason: "duration is measured after outcome.",
    });

    const full: Readiness = {
      level: "confirmation",
      levels: [
        { level: "exploration", reached: true, conditions: [{ name: "c1", holds: true, why: "ok" }] },
        { level: "analysis", reached: true, conditions: [{ name: "c2", holds: true, why: "ok" }] },
        { level: "confirmation", reached: true, conditions: [{ name: "c3", holds: true, why: "ok" }] },
      ],
      scoped: [],
    };
    expect(deriveReadinessView(full)).toMatchObject({
      status: "confirmation",
      label: "Ready — Confirmation",
      filledTiers: 3,
    });
  });

  it("extracts readable text and code from API limitation records", () => {
    expect(formatLimitationRecord({ id: "l1", code: "kept_issue", text: "Outliers retained." })).toEqual({
      id: "l1",
      code: "kept_issue",
      text: "Outliers retained.",
    });
    expect(formatLimitationRecord({ kind: "phase_exit_unmet" })).toMatchObject({
      code: "phase_exit_unmet",
      text: "phase exit unmet",
    });
    expect(formatLimitationRecord({})).toBeNull();
  });

  it("says why a check is not met without the platform's notation", () => {
    expect(openReason("2 timing questions open")).toBe("2 questions about timing are still open");
  });
});
