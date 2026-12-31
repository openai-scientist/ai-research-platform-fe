import { describe, expect, it } from "vitest";

import type {
  ExecutionContents,
  ExecutionPhases,
  ExecutionRun,
  ExecutionState,
  Reading,
} from "@/lib/api/services/fetch-execution";
import { fullState } from "@/lib/api/services/fetch-execution";
import type { WorkspaceLinkRecord } from "@/lib/api/services/hsw";

import { activityLines } from "./execution-activity";
import {
  byHypothesis,
  type Comparison,
  comparisons,
  configName,
  differenceText,
  executionSteps,
  finding,
  hypothesisTag,
  intervalName,
  intervalText,
  itemText,
  keptAside,
  keptAsideText,
  metricOf,
  needsRetry,
  neverStarted,
  openRunState,
  plain,
  readyLinks,
  reviewerReading,
  runState,
  type Situation,
  sharedEdges,
  shortText,
  unitWord,
  verdict,
  whatNow,
  wholeTitle,
} from "./execution-model";
import data from "./execution-samples.json";

// the backend's answers on the test project, trimmed: 01 before the link, 08 packaged
const samples = Object.fromEntries(
  Object.entries(data as unknown as Record<string, { state: ExecutionState; phases: ExecutionPhases }>).map(
    ([n, sample]) => [n, { ...sample, state: fullState(sample.state) }],
  ),
);
const situation = (n: string, extra: Partial<Situation> = {}): Situation => ({
  ...samples[n],
  finished: false,
  sessions: [],
  ...extra,
});

describe("what happens now", () => {
  it.each([
    ["01", "waiting", "receive"],
    ["03", "working", "run"],
    ["04", "yours", "confirm"],
    ["05", "working", "confirm"],
    ["06", "yours", "read"],
    ["07", "yours", "package"],
    ["08", "yours", "package"],
  ])("sample %s", (n, tone, step) => {
    expect(whatNow(situation(n))).toMatchObject({ tone, step });
  });

  it("puts an approval before the next step", () => {
    expect(whatNow(situation("04", { sessions: ["waiting_approval"] })).title).toBe("The assistant waits for you");
    expect(whatNow(situation("07", { sessions: ["running"] })).tone).toBe("working");
    // the rows kept aside wait for a person also while the assistant writes
    expect(whatNow(situation("04", { sessions: ["running"] })).title).toBe("Your turn: confirm");
  });

  it("asks for the conclusion also while the assistant writes its draft", () => {
    expect(whatNow(situation("06", { sessions: ["running"] }))).toMatchObject({ tone: "yours", step: "read" });
  });

  it("names the reviewer's open points before the package is made", () => {
    const at = structuredClone(situation("07"));
    const point = (id: string, taken: boolean) => ({
      id,
      text: "",
      answer: taken ? ("fixed" as const) : null,
    });
    at.state.reviews = [
      { stage: "read", state: "done", reason: null, seq: 1, points: [point("a", false), point("b", true)] },
    ];
    expect(whatNow(at).detail).toContain("The reviewer raised 1 point nobody has answered.");
    at.state.reviews = [];
    expect(whatNow(at).detail).not.toContain("reviewer");
  });

  it("says a finished run can only be read", () => {
    expect(whatNow(situation("08", { finished: true })).tone).toBe("done");
  });

  it("names an open run the same everywhere", () => {
    expect(openRunState(whatNow(situation("08")))).toEqual({ label: "Ready to finish", yours: true, ready: true });
    expect(openRunState(whatNow(situation("07"))).label).toBe("Waiting for you");
    expect(openRunState(whatNow(situation("07")), false).label).toBe("Waiting");
    expect(openRunState(whatNow(situation("07", { sessions: ["running"] })))).toMatchObject({
      label: "Running",
      yours: false,
    });
    expect(openRunState(whatNow(situation("08", { changed: true }))).ready).toBe(false);
  });
});

describe("a run with nothing handed to it", () => {
  it("reads as empty, not as broken", () => {
    const state = fullState({ family: null, note: "Accept a link first." });
    expect(whatNow({ state, phases: undefined, finished: false, sessions: [] })).toMatchObject({
      tone: "waiting",
      step: "receive",
    });
    expect(comparisons(state, undefined)).toEqual([]);
  });
});

describe("steps", () => {
  const steps = (n: string) => executionSteps({ phases: samples[n].phases, now: whatNow(situation(n)) });

  it("keeps the order of the phases and marks the researcher's turn", () => {
    expect(steps("04").map((s) => s.key)).toEqual(["receive", "run", "confirm", "read", "package"]);
    expect(steps("04").map((s) => s.status)).toEqual(["done", "done", "needs_you", "not_started", "not_started"]);
  });

  it("closes the steps not reached yet", () => {
    expect(steps("03").map((s) => Boolean(s.disabled))).toEqual([false, false, true, true, true]);
    expect(steps("08").some((s) => s.disabled)).toBe(false);
  });
});

describe("runs", () => {
  it("offers a retry only for a run that stopped, once nothing runs", () => {
    const state = structuredClone(samples["04"].state);
    expect(needsRetry(state, "development")).toBe(false);
    state.runs[0].status = "interrupted";
    expect(runState(state.runs[0])).toBe("interrupted");
    expect(needsRetry(state, "development")).toBe(true);
    // the sealed part cannot be retried before it was opened
    expect(needsRetry(state, "sealed")).toBe(false);
    expect(needsRetry(samples["05"].state, "sealed")).toBe(false);
    // before the first run exists nothing has failed
    expect(neverStarted(state, "development")).toBe(false);
    state.runs = [];
    expect(neverStarted(state, "development")).toBe(true);
    expect(whatNow({ state, phases: undefined, finished: false, sessions: [] }).title).toBe("Starting the run");
  });
});

describe("results", () => {
  it("joins the confirmed result and the lead of each comparison", () => {
    const found = comparisons(samples["08"].state, undefined);
    expect(found).toHaveLength(2);
    expect(found.every((c) => c.confirmation && c.lead)).toBe(true);
  });

  it("names the models and says the verdict in words", () => {
    const contents = {
      designs: [
        {
          design: samples["08"].state.family?.members[0].design_id,
          metric: "rmse",
          rule: { smallest_difference: 1, higher_is_better: false, text: "" },
          configs: [
            { id: "C1", model: "linear_regression", role: "baseline", arm_label: null },
            { id: "C2", model: "random_forest", role: "compared", arm_label: null },
          ],
        },
      ],
    } as unknown as ExecutionContents;
    const [first] = comparisons(samples["08"].state, contents);
    expect(first).toMatchObject({ compared: "Random forest", reference: "Linear regression", margin: 1 });
    expect(first.confirmation && verdict(first, first.confirmation)).toBe(
      "Random forest predicts worse than linear regression: its typical error is about 0.95 higher.".replace(
        "0.95",
        String(Number(Math.abs(first.confirmation?.decision?.estimate ?? 0).toFixed(2))),
      ),
    );
  });
});

describe("the verdict", () => {
  // the direction is the backend's decision: the estimate's sign is deliberately the same in every case
  const said = (
    metric: string,
    higherIsBetter: boolean,
    conclusion: string,
    estimate: number,
    margin: number | null,
    unit: string | null = null,
  ) => {
    const c = { compared: "Random forest", reference: "Linear regression", metric, unit, margin, higherIsBetter };
    const decision = { key: "C2-C1", conclusion, text: "", interval: null, estimate };
    return verdict(c as Comparison, { decision } as Parameters<typeof verdict>[1]);
  };

  it("says better, for lower-is-better and higher-is-better measures", () => {
    expect(said("rmse", false, "better_meaningful", 1.5, 1)).toBe(
      "Random forest predicts better than linear regression: its typical error is about 1.5 lower, beyond the margin of 1 that matters.",
    );
    expect(said("auc", true, "better_meaningful", 0.08, 0.02)).toBe(
      "Random forest predicts better than linear regression: its ability to tell the two outcomes apart is about 0.08 higher, beyond the margin of 0.02 that matters.",
    );
    expect(said("rmse", false, "better_size_unclear", 0.4, 1)).toBe(
      "Random forest predicts better than linear regression: its typical error is about 0.4 lower, but it is not clear that the difference reaches the margin of 1.",
    );
    expect(said("auc", true, "better_size_unclear", 0.04, null)).toBe(
      "Random forest predicts better than linear regression: its ability to tell the two outcomes apart is about 0.04 higher. The plan sets no smallest difference that matters, so this does not say whether the gain is big enough to matter.",
    );
  });

  it("names the outcome's unit for an error in that unit only", () => {
    expect(said("rmse", false, "better_meaningful", 12.34, 5, "ms")).toBe(
      "Random forest predicts better than linear regression: its typical error is about 12.34 ms lower, beyond the margin of 5 ms that matters.",
    );
    expect(said("auc", true, "worse", 0.05, null, "ms")).toBe(
      "Random forest predicts worse than linear regression: its ability to tell the two outcomes apart is about 0.05 lower.",
    );
  });

  it.each([
    ["ms", "ms"],
    ["years, inferred", "years"],
    ["percent", "percentage points"],
    ["currency unspecified", null],
    ["score points, scale unspecified", null],
    [null, null],
  ])("reads the dictionary's unit %s as %s", (unit, word) => {
    expect(unitWord(unit)).toBe(word);
  });

  it("says worse, for both kinds of measure", () => {
    expect(said("rmse", false, "worse", 1.02, 1)).toBe(
      "Random forest predicts worse than linear regression: its typical error is about 1.02 higher.",
    );
    expect(said("accuracy", true, "worse", 0.05, null)).toBe(
      "Random forest predicts worse than linear regression: its share of right predictions is about 0.05 lower.",
    );
  });

  it("says too small to matter", () => {
    expect(said("rmse", false, "equivalent", 0.2, 1)).toBe(
      "Random forest and linear regression predict about the same: the difference in typical error is too small to matter (within the margin of 1).",
    );
    expect(said("r2", true, "equivalent", 0.01, 0.05)).toBe(
      "Random forest and linear regression predict about the same: the difference in share of variation explained is too small to matter (within the margin of 0.05).",
    );
  });

  it("says there is no clear answer", () => {
    expect(said("rmse", false, "inconclusive", 0.3, 1)).toBe(
      "No clear answer: the data cannot tell whether random forest predicts better or worse than linear regression. The difference seen is about 0.3, too uncertain to rely on.",
    );
    expect(said("auc", true, "inconclusive", 0.03, 0.02)).toBe(
      "No clear answer: the data cannot tell whether random forest predicts better or worse than linear regression. The difference seen is about 0.03, too uncertain to rely on.",
    );
  });
});

describe("titles", () => {
  const full =
    "In this simulation, adding weekly study hours to attendance and pretest predicts final scores with a held-out RMSE improvement exceeding one point.";
  const cut = full.slice(0, 120);

  it("shows the full text the title was cut from", () => {
    expect(wholeTitle(cut, full)).toBe(full);
    expect(wholeTitle("In this simulation, adding weekly…", full)).toBe(full);
  });

  it("cuts at the last whole word when the full text is not at hand", () => {
    expect(wholeTitle(cut)).toBe(`${full.slice(0, full.indexOf(" impro"))}…`);
    expect(wholeTitle("H1: Study of final_score", "Another sentence")).toBe("H1: Study of final_score");
  });

  it("shortens on whole words", () => {
    expect(shortText(full, 60)).toBe("In this simulation, adding weekly study hours to attendance…");
    expect(shortText("Short", 60)).toBe("Short");
  });
});

describe("one axis per metric", () => {
  it("is wide enough for the widest plot of the metric and for the margin", () => {
    const edges = sharedEdges([
      { metric: "rmse", margin: 1, values: [1.02, 0.4, 1.68] },
      { metric: "rmse", margin: 1, values: [0.76, 0.23, 1.28] },
      { metric: "auc", margin: 0.05, values: [0.01, null] },
    ]);
    expect(edges.get("rmse")).toBeCloseTo(1.68 * 1.15);
    expect(edges.get("auc")).toBeCloseTo(0.05 * 1.15);
  });
});

describe("ready to start", () => {
  const link = {
    id: "l1",
    status: "accepted",
    target: { workspace_id: "ex" },
    items: [{ object_id: "o1", version: 1 }],
  } as unknown as WorkspaceLinkRecord;
  const run = (status: string, extra: object) => ({ status, ...extra }) as unknown as ExecutionRun;

  it("lists an accepted link that no run works on", () => {
    expect(readyLinks([link], [], "ex")).toEqual([link]);
    expect(readyLinks([link], [run("failed", { lineage: { link: { id: "l1" } } })], "ex")).toEqual([link]);
    expect(readyLinks([{ ...link, status: "approved" }], [], "ex")).toEqual([]);
  });

  it("drops a link a run holds, by the link or by what it pins", () => {
    expect(readyLinks([link], [run("running", { lineage: { link: { id: "l1" } } })], "ex")).toEqual([]);
    expect(readyLinks([link], [run("completed", { inputs: [{ object_id: "o1", version: 1 }] })], "ex")).toEqual([]);
  });
});

describe("words on screen", () => {
  it("drops ids, hashes and keys", () => {
    expect(plain("Started 82fc0a0d-293c-4942-8d64-aa91c1ffd118 on the sealed rows.")).toBe(
      "Started on the sealed rows.",
    );
    expect(plain("A draft conclusion for hypothesis-e450b807c830bf48.")).toBe("A draft conclusion for the hypothesis.");
  });

  it("keeps bookkeeping out of the activity", () => {
    const record = (seq: number, kind: string, label: string | null) => ({
      seq,
      kind,
      actor: { kind: label ? "agent" : "platform", user_id: null, label },
      payload: { summary: "Something happened." },
      created_at: "2026-12-24T06:00:00Z",
    });
    const lines = activityLines([
      record(1, "usage", "assistant:m"),
      record(2, "execution.critique", "critic:m"),
      record(3, "execution.run_done", null),
    ] as never);
    expect(lines.map((l) => l.actor)).toEqual(["critic", "sandbox"]);
  });
});

describe("names a person reads", () => {
  it("tells a change with an amount from a difference between groups", () => {
    expect(metricOf("mean_difference", "The change in score with each extra hour").short).toBe("Average change");
    expect(metricOf("mean_difference", "Trained minus not trained").short).toBe("Mean difference");
  });

  const set = (id: string, columns: string[]) => ({
    id,
    model: "linear_regression",
    role: "compared",
    arm_label: "With the new columns",
    arm: `features:${id}`,
    columns,
  });
  const configs = [set("known", ["attendance", "pretest"]), set("with_new", ["attendance", "pretest", "study_hours"])];
  const design = { design: "d1", metric: "rmse", configs } as unknown as ExecutionContents["designs"][number];

  it("names a set of columns by what it adds", () => {
    expect(configName(configs[0], configs)).toBe("attendance and pretest only");
    expect(configName(configs[1], configs)).toBe("With study_hours");
  });

  it("hides the platform's keys", () => {
    expect(
      itemText(
        "linear_regression with features:with_new minus linear_regression with features:known in rmse, over 5 folds",
        [design],
      ),
    ).toBe(
      "linear regression with study_hours minus linear regression with attendance and pretest only in RMSE, over 5 folds",
    );
  });

  it("names the interval's level only when the reading gives it", () => {
    expect(intervalName(0.05)).toBe("95% interval");
    expect(intervalName(undefined)).toBe("interval");
  });
});

describe("rows kept aside", () => {
  const said = (confirms: string[], spent: boolean, seal: { opened_before: boolean } | null = null) =>
    keptAsideText(
      keptAside({ family: { confirms, data: { sealed: { rows: 64, spent } } }, seal } as unknown as ExecutionState),
    );

  it("says they are unread only when nobody opened them", () => {
    expect(said(["d1"], false)).toContain("stay unread until you open them, once, in the Confirm step");
    expect(said(["d1"], true)).toContain("were opened before");
    expect(said(["d1"], true, { opened_before: false })).toContain("were opened in the Confirm step");
  });

  it("promises no Confirm step when the plan has none", () => {
    expect(said([], true)).toContain("This plan has no Confirm step for them");
    expect(said([], false)).toContain("stay unread: this plan tests nothing on them");
  });
});

describe("hypotheses", () => {
  const members = [
    { design_id: "d2", title: "Second", kind: "hypothesis" },
    { design_id: "d1", title: "First", kind: "hypothesis" },
  ] as unknown as NonNullable<ExecutionState["family"]>["members"];
  const contents = {
    question: { hypotheses: [{ statement: "one" }, { statement: "two" }] },
    designs: [
      { design: "d1", question: "one" },
      { design: "d2", question: "two" },
    ],
  } as unknown as ExecutionContents;

  it("groups by hypothesis, in the question's order", () => {
    const groups = byHypothesis(["d2", "d1", "d2"], (id) => id, members, contents);
    expect(groups.map((g) => [g.tag, g.items.length])).toEqual([
      ["H1", 1],
      ["H2", 2],
    ]);
  });

  it("labels nothing when there is one", () => {
    expect(hypothesisTag("d2", members.slice(0, 1), contents)).toBeNull();
    expect(byHypothesis(["d2"], (id) => id, members.slice(0, 1), contents)[0].tag).toBeNull();
  });
});

describe("the reviewer at work", () => {
  const at = Date.parse("2026-12-24T10:00:00Z");
  const turn = (kind: string) => ({
    kind,
    created_at: "2026-12-24T10:00:00Z",
    payload: { turn_id: "t", role: "critic" },
  });
  const records = (...kinds: string[]) => kinds.map(turn) as unknown as Parameters<typeof reviewerReading>[0];

  it("is reading until its turn ends, and not forever", () => {
    expect(reviewerReading(records("turn.started"), at + 60_000)).toBe(true);
    expect(reviewerReading(records("turn.started", "turn.finished"), at + 60_000)).toBe(false);
    expect(reviewerReading(records("turn.started"), at + 3_600_000)).toBe(false);
  });
});

describe("a difference in words", () => {
  it("names the side instead of a sign", () => {
    expect(differenceText(-2.884, "rmse")).toBe("RMSE 2.88 lower");
    expect(differenceText(0.05, "auc")).toMatch(/0\.050 higher$/);
    expect(differenceText(0, "rmse")).toBe("No difference");
    expect(intervalText([-4.28, -1.48])).toBe("1.48 to 4.28");
    expect(intervalText([1.48, 4.28])).toBe("1.48 to 4.28");
    expect(intervalText([-2.1, 1.1])).toBe("2.10 lower to 1.10 higher");
  });

  it("sets the two scores side by side, with the turns the first one won", () => {
    const arm = (config: string, value: number, by_fold: number[]) => ({
      config,
      name: config,
      metric: "rmse",
      value,
      by_fold,
    });
    const reading = {
      design: "d",
      part: "development",
      decision: { conclusion: "better_size_unclear" },
    } as unknown as Reading;
    const c = {
      id: "d/C3-C2",
      compared: "With hours",
      reference: "Attendance only",
      metric: "rmse",
      unit: null,
      higherIsBetter: false,
    } as unknown as Comparison;
    const runs = [
      { design: "d", part: "development", result: { arms: [arm("C2", 8.187, [8, 8.4]), arm("C3", 5.302, [5, 9])] } },
    ] as unknown as ExecutionState["runs"];
    expect(finding(c, reading, { runs })).toEqual({
      head: expect.stringMatching(/^With hours predicts better than .*ttendance only\.$/),
      detail: "Its typical error is 5.30, against 8.19. It did better in 1 of the 2 turns.",
    });
    expect(finding(c, reading, { runs: [] }).detail).toBeNull();
  });

  it("opens with the answer when the data settle nothing", () => {
    const reading = {
      design: "d",
      part: "development",
      decision: { conclusion: "inconclusive", estimate: 1.75 },
    } as unknown as Reading;
    const c = {
      id: "d/C2-C1",
      compared: "Random forest",
      reference: "Linear regression",
      metric: "mae",
      unit: null,
    } as unknown as Comparison;
    const { head, detail } = finding(c, reading, { runs: [] });
    expect(head).toBe("No clear answer.");
    expect(detail).toMatch(/^The data cannot tell whether random forest/);
  });
});
