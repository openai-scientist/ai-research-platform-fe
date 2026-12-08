"use client";

import { useApiQuery } from "@/hooks/use-api";
import { DATA_WORKSPACE_KIND, fetchDataAsk, workspaceState } from "@/lib/api/services/fetch-data-ask";

export const dataWorkspacesKey = (projectId: string) => ["projects", "detail", projectId, "workspaces"] as const;
export const dataProgressKey = (projectId: string, workspaceId: string) =>
  ["projects", "detail", projectId, "workspaces", workspaceId, "progress"] as const;

/** The project's data workspaces: the ones a question about the data can be asked of. */
export function useDataWorkspacesQuery(projectId: string) {
  return useApiQuery(
    dataWorkspacesKey(projectId),
    async (signal) => {
      const result = await fetchDataAsk.getWorkspaces(projectId, signal);
      return result.data.filter((workspace) => workspace.kind === DATA_WORKSPACE_KIND);
    },
    { enabled: Boolean(projectId) },
  );
}

/** Where a data workspace stands: whether checks ran, and whether it is sealed. */
export function useDataProgressQuery(projectId: string, workspaceId: string | undefined) {
  return useApiQuery(
    dataProgressKey(projectId, workspaceId ?? ""),
    async (signal) => workspaceState((await fetchDataAsk.getProgress(projectId, workspaceId ?? "", signal)).data),
    { enabled: Boolean(projectId && workspaceId) },
  );
}
