import { describe, expect, it } from "vitest";

import { ProjectRole } from "@/types/enums";

import { getProjectFooterItems, getProjectSidebarItems, PROJECT_RESEARCH_GROUP_ID } from "./project-sidebar-items";

describe("project sidebar sections", () => {
  it("orders Overview, RESEARCH, and LIBRARY with Documents included", () => {
    const groups = getProjectSidebarItems("project");
    expect(groups.map((group) => group.label ?? "Overview")).toEqual(["Overview", "RESEARCH", "LIBRARY"]);
    expect(groups[1]?.id).toBe(PROJECT_RESEARCH_GROUP_ID);
    expect(
      groups[1]?.items.map((item) => ({ id: item.id, title: item.title, url: "url" in item ? item.url : null })),
    ).toEqual([
      { id: "project-experiments", title: "Research flow", url: "/projects/project/experiments" },
      { id: "project-explore", title: "Explore", url: "/projects/project/explore" },
      { id: "project-data", title: "Data preparation", url: "/projects/project/dataset" },
      { id: "project-hypothesis", title: "Hypothesis", url: "/projects/project/hypothesis" },
      { id: "project-design", title: "Design", url: "/projects/project/design" },
      { id: "project-execution", title: "Execution", url: "/projects/project/execution" },
    ]);

    const items = groups.flatMap((group) => group.items);
    expect(items.some((item) => item.id === "project-files")).toBe(true);
    expect(items.some((item) => item.id === "project-settings")).toBe(false);
    expect(items.some((item) => item.id === "project-members")).toBe(false);
    expect(items.some((item) => item.id === "project-activity")).toBe(false);
  });
});

describe("project footer navigation", () => {
  it.each([
    [ProjectRole.ProjectManager, true],
    [ProjectRole.Researcher, false],
    [ProjectRole.Reviewer, false],
    [null, false],
  ] as const)("shows Settings for %s: %s", (role, visible) => {
    const items = getProjectFooterItems("project", role);
    expect(items.some((item) => item.id === "project-settings")).toBe(visible);
    expect(items.some((item) => item.id === "project-members")).toBe(!visible);
  });

  it.each([
    [ProjectRole.ProjectManager, false],
    [ProjectRole.Researcher, true],
    [ProjectRole.Reviewer, false],
    [null, false],
  ] as const)("shows the Activity page for %s: %s", (role, visible) => {
    const items = getProjectFooterItems("project", role);
    expect(items.some((item) => item.id === "project-activity")).toBe(visible);
  });
});
