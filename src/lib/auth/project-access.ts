import { isAnothersRun } from "@/lib/runs/answer-gate";
import { ProjectRole, ProjectStatus } from "@/types/enums";

export const ASSIGNABLE_PROJECT_ROLES = [ProjectRole.Researcher] as const;
export type AssignableProjectRole = (typeof ASSIGNABLE_PROJECT_ROLES)[number];

export const PROJECT_ROLE_LABELS: Record<ProjectRole, string> = {
  [ProjectRole.ProjectManager]: "Project Manager",
  [ProjectRole.Researcher]: "Researcher",
};

export function isAssignableProjectRole(role: string): role is AssignableProjectRole {
  return role === ProjectRole.Researcher;
}

export function canManageProjectMember(
  project: { owner_user_id: string; status: ProjectStatus },
  member: { user_id: string; role: ProjectRole },
) {
  return (
    project.status !== ProjectStatus.Archived &&
    member.user_id !== project.owner_user_id &&
    member.role !== ProjectRole.ProjectManager
  );
}

/** A role change also reaches another Project Manager when the person making it owns the project. */
export function canChangeProjectMemberRole(
  project: { owner_user_id: string; status: ProjectStatus },
  member: { user_id: string; role: ProjectRole },
  viewerId: string,
) {
  if (canManageProjectMember(project, member)) return true;
  return (
    project.status !== ProjectStatus.Archived &&
    viewerId === project.owner_user_id &&
    member.user_id !== project.owner_user_id
  );
}

export function getProjectAccess(role: ProjectRole | null | undefined, status: ProjectStatus) {
  const writable = status !== ProjectStatus.Archived;
  const member = role === ProjectRole.ProjectManager || role === ProjectRole.Researcher;
  return {
    canRead: role === ProjectRole.ProjectManager || role === ProjectRole.Researcher,
    canAccessSettings: role === ProjectRole.ProjectManager,
    canViewActivity: role === ProjectRole.ProjectManager || role === ProjectRole.Researcher,
    canManage: writable && role === ProjectRole.ProjectManager,
    canWrite: writable && member,
    /** What is open in a completed project can be finished; a new run needs it reopened first. */
    canStartRuns: writable && member && status !== ProjectStatus.Completed,
  };
}

/** Only who started a run and the Project Managers decide in it; everyone else reads it. */
export function canDecideInRun(
  role: ProjectRole | null | undefined,
  starterId: string | null | undefined,
  viewerId: string | undefined,
) {
  return role === ProjectRole.ProjectManager || !isAnothersRun(starterId, viewerId);
}

/**
 * Why the signed-in member cannot leave a project right now, or null when they can.
 * The owner hands the project over first; the last Project Manager stays so the project is never left unmanaged.
 */
export function getLeaveProjectBlock(
  project: { owner_user_id: string },
  me: { user_id: string; role: ProjectRole },
  activeManagerCount: number,
): string | null {
  if (me.user_id === project.owner_user_id) return "You own this project. Transfer ownership before you leave.";
  if (me.role === ProjectRole.ProjectManager && activeManagerCount <= 1)
    return "You are the only Project Manager, so the project needs you.";
  return null;
}
