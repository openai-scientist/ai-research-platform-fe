import { describe, expect, it } from "vitest";

import type { ExecutionDesign, SandboxRun } from "@/lib/api/services/fetch-execution";

import { activityLines } from "./execution-activity";
import { besideTheHypothesis, outcomes, runLog, sameInputs, splitText, tuningText, weakness } from "./plan-words";

const config = (id: string, model: string, extra = {}) => ({ id, model, role: "compared", arm_label: null, ...extra });
const design = {
  design: "d1",
  metric: "rmse",
  features: ["a", "b", "c"],
  configs: [config("C1", "linear_regression"), config("C2", "random_forest")],
  validation: { scheme: "group_kfold", folds: 5, repeats: null, unit: ["student_id"], tuning: "none" },
  diagnosis: { adequate: false, power_at_sesoi: 0.5062 },
  sample_size: { n: 64, required: 237, enough: false },
  readings: [
    { id: "worse", when: "", conclusion: "Worse", hypothesis: "against", say: "the model is worse." },
    { id: "low_power", when: "", conclusion: "Qualifies", hypothesis: "qualifies", say: "…" },
  ],
} as unknown as ExecutionDesign;

describe("the locked plan in words", () => {
  it("says how the rows are split", () => {
    expect(splitText(design)).toBe(
      "The development rows are cut into 5 parts. Each model learns from 4 of them and is scored on the one left out, in turn. Rows that share student_id always stay in the same part.",
    );
    expect(splitText({ ...design, validation: { scheme: "something_new" } })).toBeNull();
    expect(splitText({ ...design, validation: undefined })).toBeNull();
  });

  it("says that settings are searched only when a model has some", () => {
    const searched = { ...design, validation: { scheme: "kfold", tuning: "small_random_search" } };
    expect(tuningText(searched)).toContain("small random search");
    expect(tuningText({ ...searched, configs: [design.configs[0]] })).toContain("nothing is tuned");
  });

  it("warns that a comparison of models does not test an input, and only then", () => {
    expect(sameInputs(design)).toContain("compares models");
    const sets = [
      config("C1", "linear_regression", { arm: "features:known" }),
      config("C2", "random_forest", { arm: "features:new" }),
    ];
    expect(sameInputs({ ...design, configs: sets })).toBeNull();
    expect(sameInputs({ ...design, configs: [design.configs[0]] })).toBeNull();
  });

  it("notices a hypothesis about an input that a comparison of models does not test", () => {
    const features = ["attendance", "study_hours"];
    const asks = (question: string) => besideTheHypothesis({ ...design, features, question });
    expect(asks("Adding weekly study hours lowers the error.")).toBe(true);
    expect(asks("A random forest predicts better than a linear model.")).toBe(false);
  });

  it("says why a test is weak, and nothing of one strong enough or not diagnosed", () => {
    expect(weakness(design)).toEqual([
      "If a difference just big enough to matter exists, this test finds it only about 51 times in 100.",
      "The plan asks for 237 rows and has 64.",
    ]);
    expect(weakness({ ...design, diagnosis: null, sample_size: { n: 900, required: 237, enough: true } })).toEqual([]);
  });

  it("keeps the results that decide, not those that qualify", () => {
    expect(outcomes(design).map((o) => [o.name, o.label, o.say])).toEqual([
      ["Worse", "Speaks against it", "The model is worse."],
    ]);
  });
});

describe("what a run did", () => {
  const run = (by_fold: number[] | undefined, part = "development") =>
    ({
      part,
      result: {
        rows: 256,
        arms: [
          { config: "C1", name: "linear_regression", metric: "rmse", value: 5.302, by_fold },
          { config: "C1", name: "linear_regression", metric: "r2", value: 0.7, by_fold },
        ],
        items: [{ key: "C2-C1", metric: "rmse", compared: "C2", reference: "C1", evidence: { estimate: 0.7949 } }],
      },
      check: {
        status: "passed",
        problems: [],
        leakage: [{ status: "pass" }, { status: "warn" }, { status: "not_applicable" }],
      },
    }) as unknown as SandboxRun;

  it("is read from the recorded result, on the measure of the plan", () => {
    const lines = runLog(run([5.5, 5.1]), design);
    expect(lines.map((l) => [l.text, l.value, l.splits])).toEqual([
      ["Read the development rows", "256 rows", undefined],
      ["Trained and scored Linear regression", "RMSE 5.30", ["5.50", "5.10"]],
      ["Checked that no answer leaked into the models", "1 passed, 1 to note", undefined],
      ["Compared Random forest with Linear regression", "+0.79 RMSE", undefined],
      ["Recorded the results. They cannot change any more.", undefined, undefined],
    ]);
  });

  it("gives the range of many splits, and copes with none", () => {
    expect(runLog(run([5, 6, 7, 8, 9, 4, 5]), design)[1].splits).toEqual(["7 splits, 4.00 to 9.00"]);
    expect(runLog(run(undefined, "sealed"), design)[1]).toMatchObject({
      text: "Scored Linear regression",
      splits: undefined,
    });
    expect(runLog({ ...run([1]), result: null }, design)).toEqual([]);
  });
});

describe("the activity", () => {
  const record = (seq: number, kind: string, payload: object, label: string | null = null) => ({
    seq,
    kind,
    payload,
    actor: { kind: label ? "agent" : "user", label },
    created_at: "2026-12-24T06:00:00Z",
  });
  it("speaks to a reader, without ids, timings or bookkeeping", () => {
    const texts = activityLines([
      record(1, "execution.run_done", {
        part: "development",
        summary: "82f… ran: 2 result(s) frozen.",
        result: { items: [1, 2] },
      }),
      record(2, "tool.finished", { summary: "Done: Read result  (120 ms)." }, "assistant:m"),
      record(3, "tool.finished", { summary: "Done: Read result  (88 ms)." }, "assistant:m"),
      record(4, "tool.finished", { summary: "Done: tool read_skill (190 ms)." }, "critic:m"),
      record(5, "message.done", { summary: "The agent answered (claim: exploratory)." }, "critic:m"),
      record(6, "execution.critique", { points: [{}, {}] }, "critic:m"),
      record(7, "object.committed", { summary: "Research package: 44 files." }),
    ] as never).map((l) => l.text);
    expect(texts).toEqual([
      "Finished the test on the development rows: 2 comparisons recorded.",
      "Looked at the results.",
      "Reviewed the work and raised 2 points.",
      "Assembled the package: 44 files.",
    ]);
  });
});
