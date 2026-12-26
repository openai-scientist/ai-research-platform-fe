import { describe, expect, it } from "vitest";

import type { Studies, Study, StudyRun } from "@/lib/api/services/fetch-research";
import type { WorkspaceKind } from "@/lib/api/services/fetch-workspaces";

import { nextRunOf, trailOf } from "./trail-model";

const run = (kind: WorkspaceKind, number: number): StudyRun => ({
  id: `${kind}-${number}`,
  number,
  title: null,
  status: "completed",
  started_at: `2026-12-${String(10 + number)}T00:00:00Z`,
  started_by: null,
  finished_at: null,
  workspace: { id: `w-${kind}`, kind, name: null, primary: true },
});

const study = (
  id: string,
  data: number,
  question: number,
  lines: [design: number, execution: number | null][],
): Study => ({
  id,
  question: null,
  data: run("data", data),
  hypothesis: run("question", question),
  lines: lines.map(([design, execution]) => ({
    id: `${id}-${design}-${execution}`,
    design: run("design", design),
    execution: execution === null ? null : run("execution", execution),
  })),
  last_started_at: "2026-12-20T00:00:00Z",
});

const found: Studies = {
  studies: [
    study("a", 1, 1, [
      [4, 2],
      [1, 1],
      [4, null],
    ]),
    study("b", 1, 2, []),
  ],
  unused_data: [run("data", 3)],
};
const names = (kind: WorkspaceKind, id: string) =>
  trailOf(found, kind, id)?.stops.map((stop) => stop.runs.map((item) => item.id));

describe("trailOf", () => {
  it("follows an execution run back to its own design, not to every design of the question", () => {
    expect(names("execution", "execution-1")).toEqual([["data-1"], ["question-1"], ["design-1"], ["execution-1"]]);
  });

  it("lists every run made from a data run once, the newest first", () => {
    expect(names("data", "data-1")).toEqual([
      ["data-1"],
      ["question-2", "question-1"],
      ["design-4", "design-1"],
      ["execution-2", "execution-1"],
    ]);
  });

  it("points at a report only when the run belongs to one study", () => {
    expect(trailOf(found, "data", "data-1")).toMatchObject({ report: null, studyCount: 2 });
    expect(trailOf(found, "question", "question-1")?.report).toMatchObject({ study: { id: "a" }, line: null });
    expect(trailOf(found, "execution", "execution-1")?.report?.line?.id).toBe("a-1-1");
  });

  it("shows a data run no question was asked of yet, and nothing for a run left out", () => {
    expect(names("data", "data-3")).toEqual([["data-3"], [], [], []]);
    expect(trailOf(found, "design", "design-9")).toBeNull();
    expect(trailOf(undefined, "data", "data-1")).toBeNull();
  });
});

describe("nextRunOf", () => {
  it("gives the newest run of the next stage", () => {
    expect(nextRunOf(trailOf(found, "question", "question-1"), "question")?.id).toBe("design-4");
    expect(nextRunOf(trailOf(found, "question", "question-2"), "question")).toBeNull();
    expect(nextRunOf(trailOf(found, "execution", "execution-1"), "execution")).toBeNull();
  });

  it("passes over a run that ended early", () => {
    const trail = trailOf(found, "question", "question-1");
    const newest = trail?.stops.find((stop) => stop.kind === "design")?.runs[0];
    if (newest) newest.status = "stopped";
    expect(nextRunOf(trail, "question")?.id).not.toBe("design-4");
  });
});
