import { describe, expect, it } from "vitest";

import type { Study, StudyRun } from "@/lib/api/services/fetch-research";
import type { WorkspaceKind } from "@/lib/api/services/fetch-workspaces";

import { toRows } from "./overview-questions";

const project = { id: "p", slug: "sleep" };

const run = (kind: WorkspaceKind, number: number, status = "completed"): StudyRun => ({
  id: `${kind}-${number}`,
  number,
  title: `${kind} ${number}`,
  status,
  started_at: "2026-12-25T00:00:00Z",
  started_by: null,
  finished_at: null,
  workspace: { id: kind, kind, name: kind, primary: true },
});

const study = (number: number, status: string, lines: Study["lines"] = []): Study => ({
  id: `study-${number}`,
  question: `Question ${number}?`,
  data: run("data", 1),
  hypothesis: run("question", number, status),
  lines,
  last_started_at: "2026-12-25T00:00:00Z",
});

const rows = (studies: Study[], unused: StudyRun[] = [], waiting = new Map(), canStart = true) =>
  toRows(project, { studies, unused_data: unused }, waiting, canStart);

describe("the list of research questions", () => {
  it("puts the question that waits for the reader first", () => {
    const found = rows(
      [study(1, "running"), study(2, "failed"), study(3, "running")],
      [],
      new Map([["question-3", { label: "Waiting for you", mine: true }]]),
    );
    expect(found.map((row) => [row.source, row.state, row.passed, row.mine])).toEqual([
      ["Hypothesis #003", "Waiting for you", 1, true],
      ["Hypothesis #002", "Failed", 1, false],
      ["Hypothesis #001", "Running", 1, false],
    ]);
  });

  it("leads from a finished stage to the next one, which only a writer can start", () => {
    const [row] = rows([study(3, "completed")]);
    expect(row).toMatchObject({ state: "Ready for Design", source: "Hypothesis #003 is done", passed: 2 });
    expect(row.href).toMatch(/\/design$/);
    expect(rows([study(3, "completed")], [], new Map(), false)[0].href).toMatch(/\/hypothesis\//);
  });

  it("opens the report of a tested question", () => {
    const design = run("design", 2);
    const found = rows([study(1, "completed", [{ id: "l", design, execution: run("execution", 2) }])]);
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ state: "Finished", tone: "emerald", passed: 4 });
    expect(found[0].href).toMatch(/\/report\/001$/);
  });

  it("shows data without a question after the questions", () => {
    const found = rows([study(1, "completed")], [run("data", 2)]);
    expect(found.map((row) => row.state)).toEqual(["Ready for Design", "Ask a question"]);
    expect(found[1]).toMatchObject({ study: null, passed: 1 });
    expect(rows([], [run("data", 2)], new Map(), false)[0].state).toBe("No question yet");
    expect(rows([], [run("data", 2, "running")])[0]).toMatchObject({ state: "Running", passed: 0 });
  });
});
