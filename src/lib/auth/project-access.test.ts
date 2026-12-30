import { describe, expect, it } from "vitest";

import { ProjectRole, ProjectStatus } from "@/types/enums";

import {
  ASSIGNABLE_PROJECT_ROLES,
  canChangeProjectMemberRole,
  canDecideInRun,
  canManageProjectMember,
  getLeaveProjectBlock,
  getProjectAccess,
  isAssignableProjectRole,
} from "./project-access";

describe("project access follows the project's membership", () => {
  it.each([
    [ProjectRole.ProjectManager, true, true, true],
    [ProjectRole.Researcher, true, true, false],
    [null, false, false, false],
    [undefined, false, false, false],
  ] as const)("%s has the expected read, write and manage access", (role, canRead, canWrite, canManage) => {
    expect(getProjectAccess(role, ProjectStatus.Draft)).toEqual({
      canRead,
      canWrite,
      canStartRuns: canWrite,
      canManage,
      canAccessSettings: role === ProjectRole.ProjectManager,
      canViewActivity: role === ProjectRole.ProjectManager || role === ProjectRole.Researcher,
    });
  });

  it.each(Object.values(ProjectRole))("makes archived projects read-only for %s", (role) => {
    expect(getProjectAccess(role, ProjectStatus.Archived)).toEqual({
      canRead: true,
      canWrite: false,
      canStartRuns: false,
      canManage: false,
      canAccessSettings: role === ProjectRole.ProjectManager,
      canViewActivity: role === ProjectRole.ProjectManager || role === ProjectRole.Researcher,
    });
  });

  it.each(Object.values(ProjectRole))("lets a %s finish work of a completed project, but start no run", (role) => {
    expect(getProjectAccess(role, ProjectStatus.Completed)).toMatchObject({ canWrite: true, canStartRuns: false });
  });

  it("lets only the starter and the Project Managers decide in a run", () => {
    expect(canDecideInRun(ProjectRole.Researcher, "me", "me")).toBe(true);
    expect(canDecideInRun(ProjectRole.Researcher, "linh", "me")).toBe(false);
    expect(canDecideInRun(ProjectRole.ProjectManager, "linh", "me")).toBe(true);
    // runs from before a starter was recorded
    expect(canDecideInRun(ProjectRole.Researcher, null, "me")).toBe(true);
  });

  it("does not treat a platform Admin as a project membership", () => {
    expect(getProjectAccess("platform_admin" as ProjectRole, ProjectStatus.Draft)).toEqual({
      canRead: false,
      canAccessSettings: false,
      canViewActivity: false,
      canWrite: false,
      canStartRuns: false,
      canManage: false,
    });
  });
});

describe("only Researcher can be assigned", () => {
  it("excludes PM from member assignment", () => {
    expect(ASSIGNABLE_PROJECT_ROLES).toEqual([ProjectRole.Researcher]);
    expect(isAssignableProjectRole("reviewer")).toBe(false);
    expect(isAssignableProjectRole(ProjectRole.ProjectManager)).toBe(false);
    expect(isAssignableProjectRole("platform_admin")).toBe(false);
  });

  it.each(ASSIGNABLE_PROJECT_ROLES)("allows an ordinary %s member to be managed", (role) => {
    expect(
      canManageProjectMember({ owner_user_id: "owner", status: ProjectStatus.Draft }, { user_id: "member", role }),
    ).toBe(true);
  });

  it.each(Object.values(ProjectRole))("protects the creator even when their recorded role is %s", (role) => {
    expect(
      canManageProjectMember({ owner_user_id: "owner", status: ProjectStatus.Draft }, { user_id: "owner", role }),
    ).toBe(false);
  });

  it("protects existing PM memberships", () => {
    expect(
      canManageProjectMember(
        { owner_user_id: "owner", status: ProjectStatus.Draft },
        { user_id: "another-pm", role: ProjectRole.ProjectManager },
      ),
    ).toBe(false);
  });

  it("lets the owner, and only the owner, change another PM's role", () => {
    const project = { owner_user_id: "owner", status: ProjectStatus.Draft };
    const otherPm = { user_id: "another-pm", role: ProjectRole.ProjectManager };
    expect(canChangeProjectMemberRole(project, otherPm, "owner")).toBe(true);
    expect(canChangeProjectMemberRole(project, otherPm, "third-pm")).toBe(false);
    expect(canChangeProjectMemberRole(project, { user_id: "owner", role: ProjectRole.ProjectManager }, "owner")).toBe(
      false,
    );
    expect(canChangeProjectMemberRole({ ...project, status: ProjectStatus.Archived }, otherPm, "owner")).toBe(false);
  });

  it("blocks member management in an archived project", () => {
    expect(
      canManageProjectMember(
        { owner_user_id: "owner", status: ProjectStatus.Archived },
        { user_id: "member", role: ProjectRole.Researcher },
      ),
    ).toBe(false);
  });
});

describe("the activity log is for people who do the work", () => {
  it.each([
    [ProjectRole.ProjectManager, true],
    [ProjectRole.Researcher, true],
    [null, false],
  ] as const)("%s may view it: %s", (role, allowed) => {
    expect(getProjectAccess(role, ProjectStatus.Researching).canViewActivity).toBe(allowed);
    expect(getProjectAccess(role, ProjectStatus.Archived).canViewActivity).toBe(allowed);
  });
});

describe("who may leave a project", () => {
  const project = { owner_user_id: "owner" };

  it("blocks the owner", () => {
    expect(getLeaveProjectBlock(project, { user_id: "owner", role: ProjectRole.ProjectManager }, 2)).toMatch(/own/);
  });

  it("blocks the only Project Manager but not one of two", () => {
    expect(getLeaveProjectBlock(project, { user_id: "pm", role: ProjectRole.ProjectManager }, 1)).toMatch(/only/);
    expect(getLeaveProjectBlock(project, { user_id: "pm", role: ProjectRole.ProjectManager }, 2)).toBeNull();
  });

  it("lets a Researcher leave", () => {
    expect(getLeaveProjectBlock(project, { user_id: "someone", role: ProjectRole.Researcher }, 1)).toBeNull();
  });
});
