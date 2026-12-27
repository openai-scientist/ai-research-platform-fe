import { describe, expect, it } from "vitest";

import type { ExecutionDesign, ExecutionFigure } from "@/lib/api/services/fetch-execution";

import {
  axisDomain,
  configScores,
  configsReading,
  fitPanels,
  flowSteps,
  foldRows,
  numbersTable,
  otherAnalyses,
} from "./figures-model";

const design = {
  design: "D",
  metric: "rmse",
  rule: { smallest_difference: 1, higher_is_better: false, text: "" },
  configs: [
    { id: "C1", model: "linear_regression", role: "baseline", arm_label: null },
    { id: "C2", model: "random_forest", role: "compared", arm_label: null },
  ],
} as unknown as ExecutionDesign;
const figure = (rows: Record<string, unknown>[]): ExecutionFigure => ({
  design: "D",
  id: "F",
  key: "x",
  title: "",
  shows: "",
  state: "delivered",
  rows,
});

describe("the figures of a run", () => {
  it("counts rows step by step, and does not invent a count held back", () => {
    const steps = flowSteps(
      figure([
        { part: "development", order: 1, step: "other_part", rows: 256, dropped: 64 },
        { part: "development", order: 0, step: "version", rows: 320, dropped: 0 },
        { part: "development", order: 2, step: "outcome_missing", rows: 253, dropped: null },
        { part: "sealed", order: 0, step: "version", rows: 320, dropped: 0 },
      ]),
      "development",
    );
    expect(steps.map((s) => s.rows)).toEqual([320, 256, 253]);
    expect(steps[1].left).toBe("64 rows kept aside for the final test");
    expect(steps[2].left).toBe("a few rows with no outcome");
  });

  it("names the best configuration by the direction of the measure", () => {
    const f = figure([
      { part: "development", config: "C1", role: "baseline", mean: 5.3, lowest_fold: 4.9, highest_fold: 5.6, folds: 5 },
      { part: "development", config: "C2", role: "compared", mean: 6.1, lowest_fold: 5.6, highest_fold: 6.7, folds: 5 },
    ]);
    expect(configsReading(configScores(f, design, "development"), design)).toContain(
      "Linear regression has the lowest",
    );
  });

  it("says on how many splits a model did better", () => {
    const at = (fold: number, difference: number) => ({ result: "D/development/C2-C1", fold, difference });
    const [row] = foldRows(figure([at(1, -1), at(2, 0.5), at(3, -0.2)]), design);
    expect(row.reading).toBe("Random forest did better on 2 of 3 test splits.");
  });

  it("sets the main result first, beside the analyses that were run", () => {
    const [group] = otherAnalyses(
      figure([
        {
          analysis: "other_seeds",
          name: "other seeds",
          part: "sealed",
          result: "C2-C1",
          estimate: 0.9,
          low: 0.3,
          high: 1.5,
        },
        { analysis: "main", part: "development", result: "D/development/C2-C1", estimate: 0.8, low: 0.2, high: 1.4 },
        { analysis: "main", part: "sealed", result: "D/sealed/C2-C1", estimate: 1, low: 0.4, high: 1.6 },
        { analysis: "no_tuning", name: "no tuning", part: "sealed", result: null, holds: null },
      ]),
      design,
    );
    expect(group.rows.map((r) => r.label)).toEqual([
      "Main analysis · rows kept aside",
      "Other seeds · rows kept aside",
    ]);
  });

  it("names a choice once when two limits led to it", () => {
    const run = (key: string, estimate: number) => ({
      analysis: key,
      name: "without absences",
      part: "sealed",
      result: "D/sealed/C2-C1",
      estimate,
      low: 0.1,
      high: 0.9,
    });
    const labels = (a: number, b: number) =>
      otherAnalyses(figure([run("limit:a", a), run("limit:b", b)]), design)[0].rows.length;
    expect(labels(0.5, 0.5)).toBe(1);
    expect(labels(0.5, 0.6)).toBe(2);
  });

  it("reads the fit on the rows kept aside once they were scored", () => {
    const at = (part: string) => ({ part, config: "C1", predicted: 45, observed: 44, n: 20, low: null, high: null });
    expect(fitPanels(figure([at("development"), at("sealed")]), design)).toMatchObject({ part: "sealed" });
  });

  it("rounds the axis around the values", () => {
    expect(axisDomain(4.96, 6.79).ticks).toEqual([4.5, 5, 5.5, 6, 6.5, 7]);
    expect(axisDomain(3, 3).ticks.length).toBeGreaterThan(1);
  });

  it("shows no internal key in the numbers", () => {
    const table = numbersTable(figure([{ part: "sealed", result: "D/sealed/C2-C1", config: "C2", order: 1 }]), design);
    expect(table.rows[0]).toEqual(["kept aside", "Random forest against linear regression", "Random forest"]);
  });
});
