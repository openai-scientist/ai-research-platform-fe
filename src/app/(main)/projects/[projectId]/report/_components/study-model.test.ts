import { describe, expect, it } from "vitest";

import type { ExecutionState } from "@/lib/api/services/fetch-execution";
import type { Study, StudyLine, StudyRun } from "@/lib/api/services/fetch-research";
import type { WorkspaceKind } from "@/lib/api/services/fetch-workspaces";

import {
  conclusionsOf,
  findingsOf,
  findLine,
  findStudy,
  lineAtWork,
  openStages,
  resultOf,
  stageRunsOf,
  standingOf,
  studyUrl,
  titleOf,
} from "./study-model";

const run = (kind: WorkspaceKind, number: number, status = "completed", primary = true): StudyRun => ({
  id: `${kind}-id-${number}`,
  number,
  title: `${kind} ${number}`,
  status,
  started_at: "2026-12-25T00:00:00Z",
  started_by: null,
  finished_at: null,
  workspace: { id: kind, kind, name: kind, primary },
});

const line = (design: StudyRun, execution: StudyRun | null = null): StudyLine => ({
  id: (execution ?? design).id,
  design,
  execution,
});

const study = (extra: Partial<Study> = {}): Study => ({
  id: "question-id-6",
  question: null,
  data: run("data", 4),
  hypothesis: run("question", 6),
  lines: [],
  last_started_at: "2026-12-25T00:00:00Z",
  ...extra,
});

describe("the address of a study", () => {
  const project = { id: "p", slug: "sleep" };
  const twice = study({
    lines: [line(run("design", 4), run("execution", 2)), line(run("design", 1), run("execution", 1))],
  });

  it("names the hypothesis run, and the test when it is not the first one", () => {
    expect(studyUrl(project, twice)).toBe("/projects/sleep/report/006");
    expect(studyUrl(project, twice, twice.lines[0])).toBe("/projects/sleep/report/006");
    expect(studyUrl(project, twice, twice.lines[1])).toBe("/projects/sleep/report/006?result=execution-001");
    expect(findLine(twice, "execution-001")).toBe(twice.lines[1]);
    // as older addresses wrote it
    expect(findLine(twice, "execution-1")).toBe(twice.lines[1]);
    expect(findLine(twice, "execution-9")).toBe(twice.lines[0]);
    expect(findLine(study(), null)).toBeNull();
  });

  it("uses the id where a number could name two runs, or the study has no hypothesis run", () => {
    const old = study({ id: "old", hypothesis: run("question", 6, "completed", false) });
    const typed = study({ id: "design-id-1", hypothesis: null, lines: [line(run("design", 1))] });
    expect(studyUrl(project, old)).toBe("/projects/sleep/report/old");
    expect(studyUrl(project, typed)).toBe("/projects/sleep/report/design-id-1");
    expect(findStudy([old, study(), typed], "006")?.id).toBe("question-id-6");
    expect(findStudy([old, study(), typed], "6")?.id).toBe("question-id-6");
    expect(findStudy([old, study()], "old")).toBe(old);
    expect(titleOf(typed)).toBe("design 1");
    expect(titleOf(study({ question: "Does sleep help?" }))).toBe("Does sleep help?");
  });
});

describe("how far a study is", () => {
  const says = (s: Study, open?: { label: string; yours: boolean }) => {
    const { kind, label, passed } = standingOf(s, s.lines[0] ?? null, open);
    return [kind, label, passed];
  };

  it("names the stage it reached and what comes next", () => {
    expect(says(study({ hypothesis: run("question", 6, "running") }))).toEqual(["question", "In progress", 1]);
    expect(says(study())).toEqual(["question", "Next: Design", 2]);
    expect(says(study({ hypothesis: run("question", 6, "stopped") }))).toEqual(["question", "Stopped", 1]);
    expect(says(study({ lines: [line(run("design", 1))] }))).toEqual(["design", "Next: Execution", 3]);
    expect(says(study({ lines: [line(run("design", 1), run("execution", 1))] }))).toEqual(["execution", "Finished", 4]);
  });

  it("calls an open execution run what its own screens call it", () => {
    const waiting = study({ lines: [line(run("design", 1), run("execution", 1, "running"))] });
    expect(says(waiting, { label: "Ready to finish", yours: true })).toEqual(["execution", "Ready to finish", 3]);
    expect([...openStages(stageRunsOf(waiting, waiting.lines[0]))]).toEqual(["execution"]);
  });

  it("stays open while one of its tests is", () => {
    const finished = line(run("design", 4), run("execution", 2));
    const waiting = line(run("design", 1), run("execution", 1, "running"));
    expect(lineAtWork(study({ lines: [finished, waiting] }))).toBe(waiting);
    expect(lineAtWork(study({ lines: [finished] }))).toBe(finished);
    expect(lineAtWork(study())).toBeNull();
  });
});

describe("what came out", () => {
  it("says an answer once, and names the hypotheses only when they differ", () => {
    const same = resultOf([
      { answer: "yes", level: "exploration" },
      { answer: "yes", level: "exploration" },
    ]);
    expect(same.answers.map((a) => [a.label, a.tags])).toEqual([["Fits so far", []]]);
    expect(same.worth?.label).toBe("Lead, not proof");
    const mixed = resultOf([
      { answer: "yes", level: "exploration" },
      { answer: "inconclusive", level: "confirmation" },
    ]);
    expect(mixed.answers.map((a) => [a.label, a.tags])).toEqual([
      ["Fits so far", ["H1"]],
      ["Not settled", ["H2"]],
    ]);
    expect(mixed.worth).toBeNull();
    expect(resultOf([])).toEqual({ answers: [], worth: null });
  });
});

describe("what a test compared", () => {
  const reading = (design: string, part: string, estimate: number) => ({
    design,
    member: design,
    part,
    key: `${design}/${part}/C2-C1`,
    decision: { conclusion: "worse", estimate, interval: [0.4, 1.7] },
  });
  const state = (extra: object) =>
    ({
      family: {
        members: [
          { member: "a", title: "H1: Sleep" },
          { member: "b", title: "H3: Sleep" },
        ],
      },
      reading: { readings: [reading("a", "development", 1.9), reading("a", "sealed", 1), reading("b", "sealed", 1)] },
      answers: [
        { member: "a", answer: "no", results: [{ key: "a/sealed/C2-C1" }] },
        { member: "b", answer: "no", results: [{ key: "b/sealed/C2-C1" }] },
      ],
      initial: {},
      conclusions: {},
      ...extra,
    }) as unknown as ExecutionState;

  it("draws one comparison once, from the reading the answer rests on", () => {
    const found = findingsOf(state({}), undefined);
    expect(found.map((f) => [f.reading.part, f.reading.decision?.estimate, f.tags])).toEqual([["sealed", 1, []]]);
    const apart = findingsOf(
      state({ reading: { readings: [reading("a", "sealed", 1), reading("b", "sealed", 2)] } }),
      undefined,
    );
    expect(apart.map((f) => f.tags)).toEqual([["H1"], ["H3"]]);
  });

  it("keeps the last conclusion of each hypothesis, under its own name", () => {
    const written = state({
      initial: { a: { text: "First." } },
      conclusions: { b: { text: "It does not hold." }, a: { text: "Sleep adds nothing." } },
    });
    expect(conclusionsOf(written)).toEqual([
      { text: "Sleep adds nothing.", tags: ["H1"] },
      { text: "It does not hold.", tags: ["H3"] },
    ]);
    expect(conclusionsOf(state({ initial: { a: { text: "A lead." } } }))).toEqual([{ text: "A lead.", tags: [] }]);
    const kept = state({ conclusions: { a: { text: "A lead." } }, drafts: { a: { text: "A lead. " } } });
    expect(conclusionsOf(kept)).toEqual([{ text: "A lead.", tags: [], draft: true }]);
  });
});
