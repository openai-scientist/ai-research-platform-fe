import { describe, expect, it } from "vitest";

import type { ProjectProgress, StageProgress } from "@/lib/api/services/fetch-project";

import { reachedStages, standing } from "./project-progress";

const stage = (kind: StageProgress["kind"], over: Partial<StageProgress> = {}): StageProgress => ({
  kind,
  completed: 0,
  working: 0,
  open: 0,
  ended: 0,
  ...over,
});
const project = (...stages: StageProgress[]): ProjectProgress => ({
  project_id: "p",
  stages,
  people: [],
  people_count: 0,
});

describe("reachedStages", () => {
  it("is done from the first finished run on, whatever else is open", () => {
    const found = reachedStages(project(stage("data", { completed: 1, working: 1, open: 2 })));
    expect(found).toEqual([{ kind: "data", state: "done" }]);
  });
  it("tells a run the agent works in from one that waits", () => {
    const found = reachedStages(project(stage("data", { working: 1, open: 1 }), stage("question", { open: 1 })));
    expect(found.map(({ state }) => state)).toEqual(["working", "started"]);
  });
  it("leaves out a stage without runs and one whose runs all ended early", () => {
    expect(reachedStages(project(stage("data"), stage("question", { ended: 2 })))).toEqual([]);
  });
});

describe("standing", () => {
  it("names the furthest stage", () => {
    const found = reachedStages(project(stage("data", { completed: 1 }), stage("design", { open: 1 })));
    expect(standing(found)).toBe("Design in progress");
  });
  it("says when nothing has begun", () => {
    expect(standing([])).toBe("Not started");
  });
});
