import { describe, expect, it } from "vitest";

import { designSegments, listedDesignUrl, projectUrl, runUrl } from "./project-url";

const project = { id: "6f945618-df72-463c-ab17-a929639c4795", slug: "sleep-study" };
const run = { id: "r1", workspaceId: "w1", kind: "data", number: 3 };

describe("project addresses", () => {
  it("names the project by its slug, by id when it has none", () => {
    expect(projectUrl(project, "/datasets")).toBe("/projects/sleep-study/datasets");
    expect(projectUrl({ id: "p1" })).toBe("/projects/p1");
  });

  it("uses a run's number only in the stage's first Workspace", () => {
    expect(runUrl(project, { ...run, primary: true })).toBe("/projects/sleep-study/dataset/runs/003");
    expect(runUrl(project, { ...run, primary: false })).toBe("/projects/sleep-study/workspaces/w1?runId=r1");
    expect(runUrl(project, run)).toBe("/projects/sleep-study/workspaces/w1?runId=r1");
  });

  it("names designs by hypothesis in the order they were made", () => {
    const designs = [null, "H1", "H2", "H1", null, "D1"].map((hypothesis, i) => ({ id: `${i}`, hypothesis }));
    expect([...designSegments(designs).values()]).toEqual(["d1", "h1", "h2", "h1-2", "d2", "d1-2"]);
  });

  it("counts the designs of one run only", () => {
    const first = { id: "r1", number: 1, workspace: { primary: true } };
    const designs = [
      { id: "a", hypothesis: "H1", run: first },
      { id: "b", hypothesis: "H1", run: null },
    ];
    expect(listedDesignUrl(project, designs[0], designs)).toBe("/projects/sleep-study/design/runs/001/h1");
    expect(listedDesignUrl(project, designs[1], designs)).toBe("/projects/sleep-study/design/outside/h1");
  });
});
