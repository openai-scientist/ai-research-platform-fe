"use client";

import { useQueryClient } from "@tanstack/react-query";

import { designKeys } from "@/lib/api/query-keys";
import { type Design, fetchDesign, type WorkspaceItem } from "@/lib/api/services/fetch-design";

import { useApiMutation, useApiQuery } from "./use-api";

/** The project's Workspaces: the design screens need the design one and the data ones it can pin. */
export function useProjectWorkspacesQuery(projectId: string) {
  return useApiQuery(designKeys.workspaces(projectId), (signal) => fetchDesign.workspaces(projectId, signal));
}

export function useOpenDesignWorkspace(projectId: string) {
  return useApiMutation<WorkspaceItem, string>(
    (name) => fetchDesign.openWorkspace(projectId, name),
    [designKeys.workspaces(projectId)],
  );
}

export function useDesignStandardQuery(projectId: string, workspaceId: string | undefined) {
  return useApiQuery(
    designKeys.standard(projectId, workspaceId ?? ""),
    (signal) => fetchDesign.standard(projectId, workspaceId ?? "", signal),
    { enabled: Boolean(workspaceId), staleTime: 60 * 60 * 1000 },
  );
}

export function useDesignListQuery(projectId: string, workspaceId: string | undefined) {
  return useApiQuery(
    designKeys.list(projectId, workspaceId ?? ""),
    (signal) => fetchDesign.list(projectId, workspaceId ?? "", signal),
    { enabled: Boolean(workspaceId) },
  );
}

/** One design. While a dry run is running it is read again every few seconds until its result is written. */
export function useDesignQuery(projectId: string, workspaceId: string | undefined, designId: string) {
  return useApiQuery(
    designKeys.detail(projectId, workspaceId ?? "", designId),
    (signal) => fetchDesign.get(projectId, workspaceId ?? "", designId, signal),
    {
      enabled: Boolean(workspaceId),
      refetchInterval: (query) => (query.state.data?.dry_run.running ? 3000 : false),
    },
  );
}

export function useWhyQuery(projectId: string, workspaceId: string, designId: string, field: string | null) {
  return useApiQuery(
    designKeys.why(projectId, workspaceId, designId, field ?? ""),
    (signal) => fetchDesign.why(projectId, workspaceId, designId, field ?? "", signal),
    { enabled: Boolean(field), staleTime: 30_000 },
  );
}

/** The analysis plan as sections: read again whenever the design records a change. */
export function usePlanDocumentQuery(projectId: string, workspaceId: string, designId: string, seq: number) {
  return useApiQuery(
    designKeys.document(projectId, workspaceId, designId, seq),
    (signal) => fetchDesign.document(projectId, workspaceId, designId, signal),
    { staleTime: 30_000 },
  );
}

/** A change to a design: the answer is the design as it is now, written into the cache at once. */
export function useDesignChange<V>(
  projectId: string,
  workspaceId: string,
  designId: string,
  change: (variables: V) => Promise<Design>,
) {
  const queryClient = useQueryClient();
  return useApiMutation<Design, V>(
    async (variables) => {
      const design = await change(variables);
      queryClient.setQueryData(designKeys.detail(projectId, workspaceId, designId), design);
      return design;
    },
    [designKeys.list(projectId, workspaceId)],
  );
}

export function useAssignmentsQuery(projectId: string, workspaceId: string | undefined) {
  return useApiQuery(
    designKeys.assignments(projectId, workspaceId ?? ""),
    (signal) => fetchDesign.assignments(projectId, workspaceId ?? "", signal),
    { enabled: Boolean(workspaceId) },
  );
}

export function useCompareQuery(projectId: string, workspaceId: string, a: string, b: string) {
  return useApiQuery(
    designKeys.compare(projectId, workspaceId, a, b),
    (signal) => fetchDesign.compare(projectId, workspaceId, a, b, signal),
    { enabled: Boolean(a && b && a !== b) },
  );
}

/** The family of hypotheses a design was made with: each with its design as it stands, and how they combine. */
export function useFamilyQuery(projectId: string, workspaceId: string, key: string | undefined) {
  return useApiQuery(
    designKeys.family(projectId, workspaceId, key ?? ""),
    () => fetchDesign.family(projectId, workspaceId, key ?? ""),
    { enabled: Boolean(key) },
  );
}
