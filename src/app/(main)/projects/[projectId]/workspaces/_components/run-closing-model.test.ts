import { describe, expect, it } from "vitest";

import type { RunClosing } from "@/lib/api/services/stage-runs";

import { closingView as viewOf } from "./run-closing-model";

const number = {
  what: "Exam points per study hour",
  estimate: 2,
  low: 1.8,
  high: 2.2,
  unit: "exam point per hour",
  size_that_matters: 1,
  source: { stage: "question", analysis: "hypotheses", where: { id: "h1" } },
};

const closingView = (closing: RunClosing) => viewOf(closing, "execution");

const page = (given: Partial<RunClosing>): RunClosing => ({
  run: { id: "r", number: 1, title: "Study", status: "stopped", finished_at: null },
  question: "Do students who study more get higher scores?",
  answered: false,
  answer: "Not answered yet: no question was settled.",
  why_not_answered: "no question was settled",
  level: null,
  numbers: [],
  person_says: [],
  other_looks: [],
  not_done: [],
  could_change_it: [],
  kept: true,
  ...given,
});

describe("closingView", () => {
  it("says how far each stage got and keeps the rest apart", () => {
    const view = closingView(
      page({
        not_done: [
          "Dataset: Verify was not finished",
          "Dataset: Hand off was not finished",
          "Question: no question was settled",
          "Design: no test was planned",
          "Execution: no planned test was run",
          "Question: not reviewed independently",
        ],
      }),
    );
    expect(view.standing).toBe("Not answered yet");
    expect(view.why).toBe("No question was settled.");
    expect(view.stages.map((s) => s.state)).toEqual(["unfinished", "not_reached", "not_reached", "not_reached"]);
    expect(view.stages[0].steps).toEqual(["Verify", "Hand off"]);
    expect(view.open).toEqual(["Hypothesis: Not reviewed independently."]);
  });

  it("calls an estimate of the question a first look and puts each claim with its number", () => {
    const answer =
      'A first look, not a test. The claim, still to be tested: "More hours, higher scores." On the rows already seen, the estimate is 2 (1.8 to 2.2).';
    const view = closingView(page({ answered: true, answer, why_not_answered: null, numbers: [number] }));
    expect(view.tone).toBe("first");
    expect(view.numbers[0].claim).toBe("More hours, higher scores.");
    expect(view.why).toBeNull();
  });

  it("only calls an answer tested when the planned test gave it", () => {
    const own = { ...number, source: { stage: "execution", analysis: "effect", where: { result: "a" } } };
    const tested = { answered: true, why_not_answered: null, numbers: [own], answer: '"H": holds.' };
    expect(closingView(page({ ...tested, level: "confirmation" })).tone).toBe("tested");
    expect(closingView(page({ ...tested, level: "exploration" })).standing).toBe("A first answer, not confirmed");
    const several = "A first answer, not confirmed. A. A first answer, not confirmed. B.";
    expect(closingView(page({ ...tested, answer: several })).tone).toBe("first");
  });

  it("gives the verdict on each hypothesis and tells two estimates of one measure apart", () => {
    const own = { ...number, what: "mae", source: { stage: "execution", analysis: "effect", where: { result: "a" } } };
    const view = closingView(
      page({
        answered: true,
        why_not_answered: null,
        level: "confirmation",
        numbers: [own, { ...own, estimate: 3 }],
        answer:
          '"More hours": The data do not settle the hypothesis. The estimate is 0.69, 95% range -2.4 to 4.6; and 3.',
      }),
    );
    expect(view.verdicts).toEqual([{ claim: "More hours", says: "The data do not settle the hypothesis." }]);
    expect(view.numbers.map((n) => n.label)).toEqual(["MAE, comparison 1 of 2", "MAE, comparison 2 of 2"]);
  });

  it("does not call a stage unfinished once a later one took it up", () => {
    const view = closingView(page({ not_done: ["Design: Dry run was not finished"] }));
    expect(view.stages[2].state).toBe("handed_on");
    expect(view.open).toEqual(["Design: Handed on with steps not marked as finished (Dry run)."]);
    const stopped = closingView(
      page({ not_done: ["Design: Dry run was not finished", "Execution: no planned test was run"] }),
    );
    expect(stopped.stages[2].state).toBe("unfinished");
  });

  it("does not miss what comes after a finished run", () => {
    const run = { id: "r", number: 2, title: null, status: "completed", finished_at: null };
    const not_done = ["Design: Critique and lock was not finished", "Execution: no planned test was run"];
    const view = viewOf(page({ run, not_done, why_not_answered: "no planned test was run" }), "design");
    expect(view.why).toBe("This run did its part. The test comes after it.");
    expect(view.stages.map((s) => s.state)).toEqual(["done", "done", "handed_on", "later"]);
  });

  it("does not take what studies say for a test", () => {
    const answer = 'What earlier studies say, not tested here. A study, supports: "x".';
    const view = closingView(page({ answered: true, answer, why_not_answered: null, level: "exploration" }));
    expect(view.standing).toBe("Said by earlier studies, not tested here");
  });
});
