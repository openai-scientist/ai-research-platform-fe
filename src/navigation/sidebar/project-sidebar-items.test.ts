import { describe, expect, it } from "vitest";

import { ProjectRole } from "@/types/enums";

import { getProjectSidebarItems } from "./project-sidebar-items";

describe("project sidebar sections", () => {
  it("goes from the sources through the four stages to the report, with Settings last", () => {
    const groups = getProjectSidebarItems("project", ProjectRole.ProjectManager);
    expect(
      groups.map(({ label, items }) => [label, ...items.map((item) => ("url" in item ? item.url : item.title))]),
    ).toEqual([
      [undefined, "/projects/project"],
      ["SOURCES", "/projects/project/datasets", "/projects/project/files", "/projects/project/connections"],
      [
        "RESEARCH",
        "/projects/project/explore",
        "/projects/project/dataset",
        "/projects/project/hypothesis",
        "/projects/project/design",
        "/projects/project/execution",
        "/projects/project/report",
      ],
      ["PROJECT", "/projects/project/settings"],
    ]);
  });
});

describe("the pages of a role", () => {
  const itemsOf = (role: ProjectRole | null) => getProjectSidebarItems("project", role).flatMap(({ items }) => items);

  it.each([
    [ProjectRole.ProjectManager, true],
    [ProjectRole.Researcher, false],
    [null, false],
  ] as const)("shows Settings for %s: %s", (role, visible) => {
    const items = itemsOf(role);
    expect(items.some((item) => item.id === "project-settings")).toBe(visible);
    expect(items.some((item) => item.id === "project-members")).toBe(!visible);
  });

  it.each([
    [ProjectRole.ProjectManager, false],
    [ProjectRole.Researcher, true],
    [null, false],
  ] as const)("shows the Activity page for %s: %s", (role, visible) => {
    const items = itemsOf(role);
    expect(items.some((item) => item.id === "project-activity")).toBe(visible);
  });
});
