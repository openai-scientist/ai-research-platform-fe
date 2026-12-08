"use client";

import { useApiQuery } from "@/hooks/use-api";
import { DATA_WORKSPACE_KIND, fetchDataAsk } from "@/lib/api/services/fetch-data-ask";

/** The project's data workspaces: the ones a question about the data can be asked of. */
export function useDataWorkspacesQuery(projectId: string) {
  return useApiQuery(
    ["projects", "detail", projectId, "workspaces"],
    async (signal) => {
      const result = await fetchDataAsk.getWorkspaces(projectId, signal);
      return result.data.filter((workspace) => workspace.kind === DATA_WORKSPACE_KIND);
    },
    { enabled: Boolean(projectId) },
  );
}
