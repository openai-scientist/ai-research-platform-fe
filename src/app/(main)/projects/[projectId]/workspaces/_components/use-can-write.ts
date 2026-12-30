"use client";

import { useProjectDetailQuery } from "@/hooks/use-projects-query";
import type { ProjectItem } from "@/lib/api/services/fetch-project";
import { canDecideInRun, getProjectAccess } from "@/lib/auth/project-access";
import { useAppSelector } from "@/lib/redux/hooks";
import { selectAuth } from "@/lib/redux/slices/auth-slice";
import { ProjectStatus } from "@/types/enums";

/** Whether the person may change this project's workspaces: not a reader, not an archived project. */
export function useCanWrite(initial: Pick<ProjectItem, "id" | "my_role" | "status">): boolean {
  return useRunRights(initial).canWrite;
}

/** What the person may do with the project's runs: change them, start one, and decide in one somebody started. */
export function useRunRights(initial: Pick<ProjectItem, "id" | "my_role" | "status">) {
  const query = useProjectDetailQuery(initial.id);
  const viewerId = useAppSelector(selectAuth).user?.id;
  const project = query.data?.data ?? initial;
  const access = getProjectAccess(project.my_role, project.status);
  const canWrite = !query.isError && access.canWrite;
  return {
    canWrite,
    canStart: !query.isError && access.canStartRuns,
    completed: project.status === ProjectStatus.Completed,
    canDecide: (starterId: string | null | undefined) =>
      canWrite && canDecideInRun(project.my_role, starterId, viewerId),
  };
}
