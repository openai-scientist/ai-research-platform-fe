import { describe, expect, it } from "vitest";

import type { ExecutionDesign, SandboxRun } from "@/lib/api/services/fetch-execution";

import {
  bestAt,
  bestModel,
  momentOf,
  partsOf,
  questionOf,
  replayed,
  sceneModels,
  scoresOf,
  scoresReading,
  strokes,
  targetText,
  turnsOf,
  turnsWon,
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
      "“Linear regression” has the lowest RMSE: 22.00, against 32.00 for “A constant guess”.",
    );
    expect(scoresReading(run(22, 32), design, true)).toBe(
      "On rows nobody had looked at, no model beat “A constant guess”, at RMSE 22.00.",
    );
    expect(scoresReading(run(22, 32), design, false)).toBe("No model beat “A constant guess”, at RMSE 22.00.");
  });

  it("sets a set of columns against the one it adds to", () => {
    const sets = {
      ...design,
      configs: [
        design.configs[0],
        { id: "C2", model: "linear_regression", role: "compared", arm: "features:base", columns: ["age"] },
        { id: "C3", model: "linear_regression", role: "compared", arm: "features:full", columns: ["age", "sleep"] },
      ],
    } as unknown as ExecutionDesign;
    const scored = run(32, 30);
    scored.result?.arms.push({ config: "C3", metric: "rmse", value: 22, by_fold: [22, 22, 22] } as never);
    expect(scoresReading(scored, sets, false)).toBe(
      "“With sleep” has the lowest RMSE: 22.00, against 30.00 for “age only”.",
    );
  });
});

describe("how it is drawn", () => {
  it("draws one row for each turn, and says when it cannot", () => {
    expect(turnsOf(design)).toMatchObject({ way: "parts", drawn: 3, parts: 3, each: true, cut: false });
    expect(turnsOf({ ...design, validation: null })).toBeNull();
    const repeated = { ...design, validation: { scheme: "repeated_kfold", folds: 5, repeats: 10 } };
    expect(turnsOf(repeated)).toMatchObject({ drawn: 5, repeats: 10, all: 50, each: false });
    const forward = { ...design, validation: { scheme: "rolling_origin", origins: 4 } };
    expect(turnsOf(forward)).toMatchObject({ way: "forward", drawn: 4, parts: 5, each: true });
    const many = { ...design, validation: { scheme: "kfold", folds: 20 } };
    expect(turnsOf(many)).toMatchObject({ drawn: 5, all: 20, cut: true, each: false });
  });

  it("counts the turns the best model won", () => {
    expect(turnsWon(design, scoresOf(run(32, 22), design))).toBe("“Linear regression” was best in all 3 turns.");
    const close = scoresOf(run(22.5, 22), design);
    expect(bestAt(close, 2, false)).toBe("C1");
    expect(turnsWon(design, close)).toBe("“Linear regression” was best in 2 of the 3 turns.");
    expect(turnsWon(design, scoresOf(run(32, 32), design))).toBeNull();
  });

  it("opens on the question the plan asks", () => {
    const one = { ...design, rule: { ...design.rule, smallest_difference: 1 } };
    expect(questionOf(one, "milliseconds")).toBe("Is the RMSE lower by more than 1 millisecond?");
    expect(targetText(one, "milliseconds")).toContain("more than 1 millisecond,");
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
