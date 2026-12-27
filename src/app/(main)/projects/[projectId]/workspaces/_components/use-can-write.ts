"use client";

import { useProjectDetailQuery } from "@/hooks/use-projects-query";
import type { ProjectItem } from "@/lib/api/services/fetch-project";
import { getProjectAccess } from "@/lib/auth/project-access";

/** Whether the person may change this project's workspaces: not a reader, not an archived project. */
export function useCanWrite(initial: Pick<ProjectItem, "id" | "my_role" | "status">): boolean {
  const query = useProjectDetailQuery(initial.id);
  const project = query.data?.data ?? initial;
  return !query.isError && getProjectAccess(project.my_role, project.status).canWrite;
}

/** Whether the person runs this project: gives datasets to members, decides hand-ons. */
export function useCanManage(initial: Pick<ProjectItem, "id" | "my_role" | "status">): boolean {
  const query = useProjectDetailQuery(initial.id);
  const project = query.data?.data ?? initial;
  return !query.isError && getProjectAccess(project.my_role, project.status).canManage;
}
