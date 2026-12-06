import { describe, expect, it } from "vitest";

import { ProjectRole } from "@/types/enums";

import { getProjectSidebarItems } from "./project-sidebar-items";

describe("project settings navigation", () => {
  it.each([
    [ProjectRole.ProjectManager, true],
    [ProjectRole.Researcher, false],
    [ProjectRole.Reviewer, false],
    [null, false],
  ] as const)("shows Settings for %s: %s", (role, visible) => {
    const items = getProjectSidebarItems("project", role).flatMap((group) => group.items);
    expect(items.some((item) => item.id === "project-settings")).toBe(visible);
  });
});

describe("project documents and activity navigation", () => {
  it.each([ProjectRole.ProjectManager, ProjectRole.Researcher, ProjectRole.Reviewer])(
    "lists Documents for %s",
    (role) => {
      const items = getProjectSidebarItems("project", role).flatMap((group) => group.items);
      expect(items.some((item) => item.id === "project-files")).toBe(true);
    },
  );

  it.each([
    [ProjectRole.ProjectManager, false],
    [ProjectRole.Researcher, true],
    [ProjectRole.Reviewer, false],
  ] as const)("shows the Activity page for %s: %s", (role, visible) => {
    const items = getProjectSidebarItems("project", role).flatMap((group) => group.items);
    expect(items.some((item) => item.id === "project-activity")).toBe(visible);
  });
});
