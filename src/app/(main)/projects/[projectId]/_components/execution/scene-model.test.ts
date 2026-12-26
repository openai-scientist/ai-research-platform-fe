import { describe, expect, it } from "vitest";

import type { ExecutionDesign, SandboxRun } from "@/lib/api/services/fetch-execution";

import {
  apart,
  bestModel,
  cloud,
  momentOf,
  partsOf,
  questionOf,
  replayed,
  rowsPerDot,
  sceneModels,
  scoresOf,
  scoresReading,
  strokes,
} from "./scene-model";

const design = {
  metric: "rmse",
  estimand: { outcome: "reaction_ms" },
  rule: { higher_is_better: false },
  features: ["age", "coffee", "sleep"],
  validation: { scheme: "kfold", folds: 3 },
  configs: [
    { id: "C1", model: "constant", role: "baseline", arm_label: null },
    { id: "C2", model: "linear_regression", role: "compared", arm_label: null },
  ],
} as unknown as ExecutionDesign;

const run = (one: number, two: number) =>
  ({
    job_id: "j",
    result: {
      arms: [
        { config: "C1", metric: "rmse", value: one, by_fold: [one, one, one] },
        { config: "C2", metric: "rmse", value: two, by_fold: [two - 1, two, two + 1] },
        { config: "C2", metric: "r2", value: 0.4, by_fold: [0.4, 0.4, 0.4] },
      ],
    },
  }) as unknown as SandboxRun;

const told = { design, part: "development" as const, kept: 96 };

describe("the picture of a test", () => {
  it("counts the rounds each model is tested in", () => {
    expect(partsOf(design)).toBe(3);
    expect(partsOf({ ...design, validation: { scheme: "repeated_kfold", folds: 5, repeats: 10 } })).toBe(50);
    expect(partsOf({ ...design, validation: { scheme: "rolling_origin", origins: 6 } })).toBe(6);
    expect(partsOf({ ...design, validation: null })).toBe(1);
  });

  it("says what each model predicts from", () => {
    expect(sceneModels(design).map((m) => m.reads)).toEqual([
      "Always gives the same answer",
      "Uses age, coffee, sleep",
    ]);
  });

  it("keeps the locked measure only, and names the best score when it stands alone", () => {
    const scores = scoresOf(run(32, 22), design);
    expect(scores.get("C2")).toEqual({ value: 22, byPart: [21, 22, 23] });
    expect(bestModel(scores, false)).toBe("C2");
    expect(bestModel(scoresOf(run(32, 32), design), false)).toBeNull();
  });

  it("reads the scores without deciding anything", () => {
    expect(scoresReading(run(32, 22), design, false)).toBe(
      "“Linear regression” has the lowest RMSE: 22.00, against 32.00 for “Constant”.",
    );
    expect(scoresReading(run(22, 32), design, true)).toBe(
      "On rows nobody had looked at, no model beat “Constant”, at RMSE 22.00.",
    );
    expect(scoresReading(run(22, 32), design, false)).toBe("No model beat “Constant”, at RMSE 22.00.");
  });
});

describe("how it is drawn", () => {
  it("lets a dot stand for as many rows as keeps the cloud small", () => {
    expect(rowsPerDot(64)).toBe(1);
    expect(rowsPerDot(480)).toBe(4);
    expect(rowsPerDot(1_000_000)).toBe(10_000);
    const dots = cloud(96, 6, 5);
    expect(new Set(dots.map((d) => d.part)).size).toBe(5);
    expect(cloud(96, 6, 5)).toEqual(dots);
  });

  it("moves labels apart without leaving the figure", () => {
    expect(apart([10, 12, 60], 16, 100)).toEqual([10, 26, 60]);
    expect(apart([95, 98], 16, 100)).toEqual([84, 100]);
  });

  it("ends on the question the plan asks", () => {
    const one = { ...design, rule: { ...design.rule, smallest_difference: 1 } };
    expect(questionOf(one, "milliseconds")).toBe("Is the RMSE lower by 1 millisecond or more?");
    expect(questionOf(design, null)).toBe("Which has the lower RMSE?");
  });
});

describe("a run at work", () => {
  it("says what happens at each stage the server tells", () => {
    expect(momentOf(undefined, told).stage).toBe("rows");
    expect(momentOf("rows", told).stage).toBe("train");
    expect(momentOf("harness", told).text).toContain("learns from 2 parts");
    expect(momentOf("scorer", told)).toEqual({
      stage: "score",
      text: "The predictions are compared with the real reaction_ms.",
    });
  });

  it("gives the scores one by one when it is replayed", () => {
    expect(replayed(0, 6, told).stage).toBe("rows");
    expect(replayed(4, 6, told)).toMatchObject({ stage: "train", cells: 0 });
    expect(replayed(11, 6, told)).toMatchObject({ stage: "score", cells: 2 });
    expect(replayed(strokes(6), 6, told)).toMatchObject({ stage: "compare", cells: 6 });
  });
});
