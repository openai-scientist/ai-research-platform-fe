import { createElement } from "react";

import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { ImpactView } from "./impact-view";
import {
  countAffectedColumns,
  formatPercent,
  formatSignedDelta,
  summarizeDistributionChange,
  summarizeFindingChanges,
} from "./impact-view-helpers";
import { parseImpact } from "./treat-model";

describe("impact-view helpers", () => {
  it("formats signed deltas and percentages safely", () => {
    expect(formatSignedDelta(100, 98)).toMatchObject({ delta: -2, text: "−2", direction: "down" });
    expect(formatSignedDelta(0, 4)).toMatchObject({ delta: 4, text: "+4", direction: "up" });
    expect(formatSignedDelta(5, 5)).toMatchObject({ delta: 0, text: "0", direction: "flat" });
    expect(formatSignedDelta(null, 5)).toMatchObject({ delta: null, text: null, direction: "flat" });

    expect(formatPercent(2, 100)).toBe("2.0%");
    expect(formatPercent(1, 5000)).toBe("<0.1%");
    expect(formatPercent(10, 10)).toBe("100%");
    expect(formatPercent(0, 100)).toBe("0%");
    expect(formatPercent(5, 0)).toBeNull();
  });

  it("computes Before/After column deltas and highlights missingness increases", () => {
    const summary = summarizeDistributionChange({
      column: "pdays",
      before: { n: 100, missing: 0, mean: 900, sd: 200, quantiles: [0, 999, 999, 999, 999], distinct: 5, top: [] },
      after: { n: 100, missing: 80, mean: 6.5, sd: 3.1, quantiles: [0, 3, 6, 9, 14], distinct: 4, top: [] },
    });

    expect(summary.status).toBe("changed");
    expect(summary.missing.direction).toBe("up");
    expect(summary.missing.text).toBe("+80");
    expect(summary.missing.afterPct).toBe("80.0%");
    expect(summary.distinct.text).toBe("−1");
    expect(summary.highlights.map((h) => h.label)).toContain("missing +80");
    expect(summary.highlights.find((h) => h.key === "missing")?.tone).toBe("attention");
  });

  it("handles added, removed, and unchanged column distributions", () => {
    const added = summarizeDistributionChange({
      column: "pdays_flag",
      before: null,
      after: { n: 100, missing: 0, mean: null, sd: null, quantiles: null, distinct: 2, top: [] },
    });
    expect(added.status).toBe("added");
    expect(added.highlights[0]).toMatchObject({ key: "added", tone: "complete" });

    const unchanged = summarizeDistributionChange({
      column: "age",
      before: { n: 100, missing: 0, mean: 40, sd: 10, quantiles: [18, 32, 40, 48, 70], distinct: 50, top: [] },
      after: { n: 100, missing: 0, mean: 40, sd: 10, quantiles: [18, 32, 40, 48, 70], distinct: 50, top: [] },
    });
    expect(unchanged.status).toBe("unchanged");
    expect(unchanged.highlights).toHaveLength(0);
  });

  it("deduplicates finding changes without collapsing distinct checks on the same column", () => {
    const changes = summarizeFindingChanges(
      [
        { check: "sentinel", kind: "end_code", columns: ["pdays"] },
        { check: "sentinel", kind: "end_code", columns: ["pdays"] },
      ],
      [
        { check: "missing", kind: "high_missingness", columns: ["pdays"] },
        { check: "drift", kind: "distribution_shift", columns: ["pdays"] },
      ],
    );
    expect(changes.resolvedCount).toBe(1);
    expect(changes.predictedNewCount).toBe(2);
    expect(changes.hasAny).toBe(true);
  });

  it("counts unique affected columns across impact fields", () => {
    const impact = parseImpact({
      cells_by_column: { pdays: 80, age: 2 },
      columns_added: ["pdays_flag"],
      columns_removed: ["tmp"],
      distributions: { pdays: { before: { n: 100, missing: 0 }, after: { n: 100, missing: 80 } } },
    });
    expect(countAffectedColumns(impact)).toBe(4);
  });
});

describe("ImpactView rendering", () => {
  it("renders Before/After deltas, predicted consequences, evidence, and provenance when provided", () => {
    const impact = parseImpact({
      rows_before: 100,
      rows_after: 98,
      rows_dropped: 2,
      rows_changed: 10,
      cells_changed: 12,
      cells_to_missing: 10,
      cells_by_column: { pdays: 10, age: 2 },
      columns_added: ["pdays_was_999"],
      outcome_touched: true,
      distributions: {
        pdays: {
          before: { n: 100, missing: 0, mean: 900, sd: 200, quantiles_0_25_50_75_100: [0, 999, 999, 999, 999] },
          after: { n: 98, missing: 10, mean: 7.5, sd: 2.1, quantiles_0_25_50_75_100: [0, 4, 7, 10, 14] },
        },
      },
      findings: {
        gone: [{ check: "sentinel", kind: "end_code", columns: ["pdays"] }],
        new: [{ check: "missing", kind: "missing", columns: ["pdays"] }],
      },
    });

    const html = renderToStaticMarkup(
      createElement(ImpactView, {
        impact,
        part: "exploration",
        locality: { local: true, trials: 4, rows: 98 },
        evidence: [
          {
            evidenceType: "documented",
            source: "codebook.md",
            summary: "999 indicates client was not previously contacted.",
            quote: "999 means client was not previously contacted",
          },
        ],
        provenance: {
          stepClass: "value",
          mode: "guided",
          actor: "agent",
          reversible: true,
          beforeHash: "abcdef1234567890",
          afterHash: "1234567890abcdef",
        },
      }),
    );

    expect(html).toContain("Outcome column affected");
    expect(html).toContain("Exploration split");
    expect(html).toContain("Tier: Value");
    expect(html).toContain("Mode: Guided");
    expect(html).toContain("Reversible");
    expect(html).toContain("Evidence on record");
    expect(html).toContain("codebook.md");
    expect(html).toContain("missing +10");
    expect(html).toContain("Findings expected to resolve");
    expect(html).toContain("Predicted new findings");
    expect(html).toContain("accepted consequences of this step");
    expect(html).toContain("+pdays_was_999");
  });

  it("omits evidence, locality, and provenance sections when the API does not provide them", () => {
    const impact = parseImpact({
      rows_before: 50,
      rows_after: 50,
      cells_changed: 0,
    });
    const html = renderToStaticMarkup(createElement(ImpactView, { impact }));
    expect(html).toContain("leaves every measured cell, row and column as it was");
    expect(html).not.toContain("Evidence on record");
    expect(html).not.toContain("Outcome column affected");
    expect(html).not.toContain("Tier:");
    expect(html).not.toContain("accepted consequences of this step");
  });
});
