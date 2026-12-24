"use client";

import { useSearchParams } from "next/navigation";

import { useQueries, useQuery, useQueryClient } from "@tanstack/react-query";

import { NO_RUN } from "@/app/(main)/projects/[projectId]/_components/design/design-links";
import { designKeys } from "@/lib/api/query-keys";
import { type Design, fetchDesign, type WorkspaceItem } from "@/lib/api/services/fetch-design";
import { type StageRun, stageRuns } from "@/lib/api/services/stage-runs";
import { mergeDesigns, type ProjectDesign } from "@/lib/design-runs";

import { shouldRetryApiQuery, useApiErrorToast, useApiMutation, useApiQuery } from "./use-api";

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

/** The runs of the design workspace, the newest first. */
export function useDesignRunsQuery(projectId: string, workspaceId: string | undefined) {
  const query = useQuery({
    queryKey: ["stage-history", projectId],
    queryFn: ({ signal }) => stageRuns.history(projectId, signal),
    enabled: typeof window !== "undefined" && Boolean(workspaceId),
    retry: shouldRetryApiQuery,
    refetchInterval: 30_000,
  });
  useApiErrorToast(["stage-history", projectId], query.error);
  const runs: StageRun[] = (query.data?.data ?? []).filter(
    (run) => run.workspace.kind === "design" && run.workspace.id === workspaceId,
  );
  return { runs, isPending: query.isPending, isFetching: query.isFetching, isError: query.isError, query };
}

/**
 * Every design of the project: the backend reads one run at a time, so each run's list is read by
 * itself, plus the designs made outside any run. One run that cannot be read hides only its own.
 */
export function useProjectDesignsQuery(projectId: string, workspaceId: string | undefined) {
  const history = useDesignRunsQuery(projectId, workspaceId);
  // should the runs not load, what was made outside them is still shown
  const scopes: (StageRun | null)[] = history.isPending ? [] : [...history.runs, null];
  const lists = useQueries({
    queries: scopes.map((run) => ({
      queryKey: [...designKeys.list(projectId, workspaceId ?? ""), run?.id ?? NO_RUN],
      queryFn: ({ signal }: { signal: AbortSignal }) =>
        fetchDesign.list(projectId, workspaceId ?? "", run?.id ?? NO_RUN, signal),
      enabled: typeof window !== "undefined" && Boolean(workspaceId),
      retry: shouldRetryApiQuery,
    })),
  });
  // one toast, whichever run failed first
  useApiErrorToast(designKeys.list(projectId, workspaceId ?? ""), lists.find((l) => l.error)?.error ?? null);
  const designs: ProjectDesign[] = mergeDesigns(scopes.map((run, i) => ({ run, designs: lists[i]?.data })));
  return {
    designs,
    runs: history.runs,
    runsFailed: history.isError,
    /** The runs whose designs could not be read. */
    failedRuns: new Set(scopes.flatMap((run, i) => (run && lists[i]?.isError ? [run.id] : []))),
    isPending: history.isPending || lists.some((l) => l.isPending),
    isFetching: history.isFetching || lists.some((l) => l.isFetching),
    isError: lists.length > 0 && lists.every((l) => l.isError),
    refetch: async () => {
      await history.query.refetch();
      await Promise.all(lists.map((l) => l.refetch()));
    },
  };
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

/** Two designs of the same run (``none``: both made outside any run). */
export function useCompareQuery(projectId: string, workspaceId: string, runId: string, a: string, b: string) {
  return useApiQuery(
    designKeys.compare(projectId, workspaceId, a, b),
    (signal) => fetchDesign.compare(projectId, workspaceId, runId, a, b, signal),
    { enabled: Boolean(a && b && a !== b) },
  );
}

/** The family of hypotheses a design was made with: each with its design as it stands, and how they combine. */
export function useFamilyQuery(projectId: string, workspaceId: string, key: string | undefined) {
  // two runs may hold designs of the same input: each run's family is its own
  const runId = useSearchParams().get("runId") ?? NO_RUN;
  return useApiQuery(
    [...designKeys.family(projectId, workspaceId, key ?? ""), runId],
    () => fetchDesign.family(projectId, workspaceId, key ?? ""),
    { enabled: Boolean(key) },
  );
}
