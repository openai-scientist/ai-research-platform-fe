import { describe, expect, it } from "vitest";

import type { ProjectItem, ProjectProgress } from "@/lib/api/services/fetch-project";
import { ProjectStatus } from "@/types/enums";

import { filterProjects, NO_FILTERS } from "./project-filters";

const project = (id: string, day: number, over: Partial<ProjectItem> = {}) =>
  ({
    id,
    name: id,
    owner_user_id: "me",
    status: ProjectStatus.Researching,
    tags: [],
    updated_at: `2026-12-${day}T00:00:00Z`,
    ...over,
  }) as unknown as ProjectItem;
const at = (kind: "data" | "design"): ProjectProgress => ({
  project_id: "p",
  stages: [{ kind, completed: 1, working: 0, open: 0, ended: 0 }],
  people: [],
  people_count: 0,
});

const projects = [
  project("a", 10),
  project("b", 20, { owner_user_id: "other", tags: ["bank"] }),
  project("c", 15, { status: ProjectStatus.Archived }),
];
const known = {
  waiting: new Map([["a", 2]]),
  progress: new Map([
    ["a", at("design")],
    ["b", { ...at("data"), stages: [] }],
  ]),
  userId: "me",
};
const ids = (over: Partial<typeof NO_FILTERS>) =>
  filterProjects(projects, { ...NO_FILTERS, ...over }, known).map(({ id }) => id);

describe("filterProjects", () => {
  it("puts what waits first, then the latest", () => {
    expect(ids({})).toEqual(["a", "b", "c"]);
    expect(ids({ sort: "activity" })).toEqual(["b", "c", "a"]);
  });
  it("shows what waits, what is shared or what is archived", () => {
    expect(ids({ show: "waiting" })).toEqual(["a"]);
    expect(ids({ show: "shared" })).toEqual(["b"]);
    expect(ids({ show: "archived" })).toEqual(["c"]);
  });
  it("goes by the furthest stage, and leaves out a project whose stage is not known", () => {
    expect(ids({ stage: "design" })).toEqual(["a"]);
    expect(ids({ stage: "none" })).toEqual(["b"]);
  });
  it("goes by tag", () => {
    expect(ids({ tag: "bank" })).toEqual(["b"]);
  });
});
