"use client";

import { useApiMutation, useApiQuery } from "@/hooks/use-api";
import { fetchWorkspaces, type ProjectWorkspace, type WorkspaceKind } from "@/lib/api/services/fetch-workspaces";

export const workspacesKey = (projectId: string) => ["projects", "detail", projectId, "workspaces"] as const;

/** Every workspace of the project, in all four stages. */
export function useWorkspacesQuery(projectId: string) {
  return useApiQuery(
    workspacesKey(projectId),
    async (signal) => (await fetchWorkspaces.getList(projectId, signal)).data,
    {
      enabled: Boolean(projectId),
    },
  );
}

export function useCreateWorkspaceMutation(projectId: string) {
  return useApiMutation(
    async (input: { kind: WorkspaceKind; name: string }): Promise<ProjectWorkspace> =>
      (await fetchWorkspaces.create(projectId, input.kind, input.name)).data,
    [workspacesKey(projectId)],
  );
}

/** The Project Manager gives a workspace, and the dataset it studies, to the member who runs it. */
export function useAssignWorkspaceMutation(projectId: string) {
  return useApiMutation(
    async (input: { workspaceId: string; assignee: string | null; due: string | null }): Promise<ProjectWorkspace> =>
      (await fetchWorkspaces.assign(projectId, input.workspaceId, { assignee_user_id: input.assignee, due: input.due }))
        .data,
    [workspacesKey(projectId)],
  );
}
