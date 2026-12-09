"use client";

import { useQueries } from "@tanstack/react-query";

import { shouldRetryApiQuery, useApiMutation, useApiQuery } from "@/hooks/use-api";
import { useDatasetsQuery } from "@/hooks/use-datasets-query";
import { workspacesKey } from "@/hooks/use-workspaces-query";
import {
  type DataHandoffSummary,
  fetchDataAsk,
  parseDictionary,
  parseHandoffSummary,
  workspaceState,
} from "@/lib/api/services/fetch-data-ask";
import { fetchDataThreads } from "@/lib/api/services/fetch-data-threads";
import { type DatasetItem, type DatasetVersionItem, fetchDatasets } from "@/lib/api/services/fetch-datasets";
import type { ProjectWorkspace } from "@/lib/api/services/fetch-workspaces";
import { ApiError } from "@/types/api";

export const dataProgressKey = (projectId: string, workspaceId: string) =>
  [...workspacesKey(projectId), workspaceId, "progress"] as const;
export const dictionaryKey = (projectId: string, workspaceId: string) =>
  [...workspacesKey(projectId), workspaceId, "dictionary"] as const;
export const dataHandoffKey = (projectId: string, workspaceId: string) =>
  [...workspacesKey(projectId), workspaceId, "handoff"] as const;
export const dataSchemaKey = (projectId: string, workspaceId: string, versionId: string | null) =>
  [...workspacesKey(projectId), workspaceId, "schema", versionId ?? ""] as const;
export const threadsKey = (projectId: string, workspaceId: string) =>
  [...workspacesKey(projectId), workspaceId, "threads"] as const;
export const threadKey = (projectId: string, workspaceId: string, threadId: string) =>
  [...threadsKey(projectId, workspaceId), threadId] as const;

const SILENT_WORKSPACE_CODES = ["DATA_REFUSED", "NOT_SEALED", "DATASET_FILE_MISSING", "PARENT_UNREADABLE"] as const;

export const WORKSPACE_PROGRESS_POLL_MS = 30_000;

/** True when a workspace data request failed with 409 `DATASET_FILE_MISSING`. */
export function isDatasetFileMissingError(error: unknown): boolean {
  return error instanceof ApiError && error.code === "DATASET_FILE_MISSING";
}

/** Never retries 409 `DATASET_FILE_MISSING` (or other 4xx errors). */
export function shouldRetryProgressQuery(failureCount: number, error: Error): boolean {
  if (isDatasetFileMissingError(error)) return false;
  return shouldRetryApiQuery(failureCount, error);
}

/** Stops polling a workspace's progress once it returns 409 `DATASET_FILE_MISSING` or any 4xx error. */
export function workspaceProgressRefetchInterval(
  error: Error | null,
  intervalMs: number | false = WORKSPACE_PROGRESS_POLL_MS,
): number | false {
  if (intervalMs === false) return false;
  if (isDatasetFileMissingError(error)) return false;
  if (error instanceof ApiError && error.status >= 400 && error.status < 500) return false;
  return intervalMs;
}

/** Shared React Query options for polling a single Data workspace's progress without toasting errors. */
export function buildWorkspaceProgressPollOptions(projectId: string, workspaceId: string) {
  return {
    queryKey: dataProgressKey(projectId, workspaceId),
    queryFn: async ({ signal }: { signal: AbortSignal }) =>
      workspaceState((await fetchDataAsk.getProgress(projectId, workspaceId, signal)).data),
    enabled: typeof window !== "undefined" && Boolean(projectId && workspaceId),
    retry: shouldRetryProgressQuery,
    refetchInterval: (query: { state: { error: Error | null } }) => workspaceProgressRefetchInterval(query.state.error),
    refetchOnWindowFocus: false as const,
    refetchOnReconnect: (query: { state: { error: Error | null } }) => !isDatasetFileMissingError(query.state.error),
  };
}

/** Where a data workspace stands: whether checks ran, and whether it is sealed. */
export function useDataProgressQuery(projectId: string, workspaceId: string) {
  return useApiQuery(
    dataProgressKey(projectId, workspaceId),
    async (signal) => workspaceState((await fetchDataAsk.getProgress(projectId, workspaceId, signal)).data),
    {
      enabled: Boolean(projectId && workspaceId),
      silentErrorCodes: SILENT_WORKSPACE_CODES,
      retry: shouldRetryProgressQuery,
      refetchOnWindowFocus: false,
      refetchOnReconnect: (query) => !isDatasetFileMissingError(query.state.error),
    },
  );
}

/**
 * Polls `/data/progress` per Data workspace without toasting errors.
 * Returns the set of workspace IDs whose progress responded with 409 `DATASET_FILE_MISSING`.
 */
export function useWorkspacesFileMissing(
  projectId: string,
  workspaces: readonly Pick<ProjectWorkspace, "id" | "kind">[],
): ReadonlySet<string> {
  const dataWorkspaces = workspaces.filter((workspace) => workspace.kind === "data");
  const results = useQueries({
    queries: dataWorkspaces.map((workspace) => buildWorkspaceProgressPollOptions(projectId, workspace.id)),
  });

  const missing = new Set<string>();
  results.forEach((result, index) => {
    if (isDatasetFileMissingError(result.error)) {
      missing.add(dataWorkspaces[index].id);
    }
  });
  return missing;
}

/** The column profile; read only once checks ran, as before there is no table. */
export function useDictionaryQuery(projectId: string, workspaceId: string, enabled: boolean) {
  return useApiQuery(
    dictionaryKey(projectId, workspaceId),
    async (signal) => parseDictionary((await fetchDataAsk.getDictionary(projectId, workspaceId, signal)).data),
    { enabled: enabled && Boolean(projectId && workspaceId), silentErrorCodes: SILENT_WORKSPACE_CODES },
  );
}

/** Schema-only columns and types for the loaded dataset version from `GET .../data/schema`. */
export function useWorkspaceSchemaQuery(
  projectId: string,
  workspaceId: string,
  datasetVersionId: string | null,
  enabled: boolean,
) {
  return useApiQuery(
    dataSchemaKey(projectId, workspaceId, datasetVersionId),
    async (signal) => (await fetchDataAsk.getSchema(projectId, workspaceId, datasetVersionId ?? "", signal)).data,
    {
      enabled: enabled && Boolean(projectId && workspaceId && datasetVersionId),
      silentErrorCodes: [...SILENT_WORKSPACE_CODES, "NOT_FOUND", "PLATFORM_STORAGE_REQUIRED"],
    },
  );
}

/** The source version and table dimensions of a checked workspace. */
export function useDataHandoffQuery(projectId: string, workspaceId: string, enabled: boolean) {
  return useApiQuery(
    dataHandoffKey(projectId, workspaceId),
    async (signal) => parseHandoffSummary((await fetchDataAsk.getHandoff(projectId, workspaceId, signal)).data),
    { enabled: enabled && Boolean(projectId && workspaceId), silentErrorCodes: SILENT_WORKSPACE_CODES },
  );
}

export interface WorkspaceDatasetInfo {
  datasetId: string | null;
  versionId: string | null;
  datasetName: string | null;
  versionNumber: number | null;
  filename: string | null;
  sourceType: DatasetVersionItem["source_type"] | null;
  rows: number | null;
  columns: number | null;
  positiveClass: string | null;
}

/** Matches a platform dataset version id against the project's datasets and any older version lists. */
export function matchWorkspaceDatasetVersion(
  datasets: readonly Pick<DatasetItem, "id" | "name" | "latest_version">[],
  olderVersions: ReadonlyMap<
    string,
    readonly Pick<DatasetVersionItem, "id" | "version_number" | "original_filename" | "source_type">[]
  >,
  platformVersionId: string | null,
): Pick<WorkspaceDatasetInfo, "datasetId" | "datasetName" | "versionNumber" | "filename" | "sourceType"> | null {
  if (!platformVersionId) return null;
  for (const dataset of datasets) {
    if (dataset.latest_version?.id === platformVersionId) {
      return {
        datasetId: dataset.id,
        datasetName: dataset.name,
        versionNumber: dataset.latest_version.version_number,
        filename: dataset.latest_version.original_filename,
        sourceType: dataset.latest_version.source_type ?? null,
      };
    }
  }
  for (const dataset of datasets) {
    const versions = olderVersions.get(dataset.id);
    const hit = versions?.find((version) => version.id === platformVersionId);
    if (hit) {
      return {
        datasetId: dataset.id,
        datasetName: dataset.name,
        versionNumber: hit.version_number,
        filename: hit.original_filename,
        sourceType: hit.source_type ?? null,
      };
    }
  }
  return null;
}

/** Resolves the human-readable dataset name and version number for a checked data workspace. */
export function useWorkspaceDatasetInfo(
  projectId: string,
  handoff: DataHandoffSummary | undefined,
  enabled: boolean,
): { data: WorkspaceDatasetInfo | undefined; isPending: boolean } {
  const versionId = handoff?.platformVersionId ?? null;
  const datasetsQuery = useDatasetsQuery(
    projectId,
    { limit: 100 },
    { enabled: enabled && Boolean(projectId && versionId), silentErrorCodes: ["FORBIDDEN", "NOT_FOUND"] },
  );
  const datasets = datasetsQuery.data?.data ?? [];
  const inLatest = Boolean(versionId && datasets.some((dataset) => dataset.latest_version?.id === versionId));

  const olderQuery = useApiQuery(
    ["projects", "detail", projectId, "dataset-version-lookup", versionId],
    async (signal) => {
      const entries = await Promise.all(
        datasets.map(async (dataset) => {
          const response = await fetchDatasets.getVersions(projectId, dataset.id, { limit: 100 }, signal);
          return [dataset.id, response.data] as const;
        }),
      );
      return new Map(entries);
    },
    {
      enabled:
        enabled && Boolean(projectId && versionId) && datasetsQuery.isSuccess && datasets.length > 0 && !inLatest,
      silentErrorCodes: ["FORBIDDEN", "NOT_FOUND"],
    },
  );

  if (!handoff) return { data: undefined, isPending: false };
  const matched = matchWorkspaceDatasetVersion(datasets, olderQuery.data ?? new Map(), versionId);
  return {
    data: {
      datasetId: matched?.datasetId ?? null,
      versionId,
      datasetName: matched?.datasetName ?? null,
      versionNumber: matched?.versionNumber ?? null,
      filename: matched?.filename ?? null,
      sourceType: matched?.sourceType ?? null,
      rows: handoff.rows,
      columns: handoff.columns,
      positiveClass: handoff.positiveClass,
    },
    isPending: Boolean(versionId) && (datasetsQuery.isPending || (!inLatest && olderQuery.isFetching)),
  };
}

export function useThreadsQuery(projectId: string, workspaceId: string) {
  return useApiQuery(
    threadsKey(projectId, workspaceId),
    async (signal) => (await fetchDataThreads.list(projectId, workspaceId, signal)).data,
    { enabled: Boolean(projectId && workspaceId) },
  );
}

export function useThreadQuery(projectId: string, workspaceId: string, threadId: string | null) {
  return useApiQuery(
    threadKey(projectId, workspaceId, threadId ?? ""),
    async (signal) => (await fetchDataThreads.get(projectId, workspaceId, threadId ?? "", signal)).data,
    { enabled: Boolean(projectId && workspaceId && threadId) },
  );
}

export function useCreateThreadMutation(projectId: string, workspaceId: string) {
  return useApiMutation(
    async (title?: string) => (await fetchDataThreads.create(projectId, workspaceId, title)).data,
    [threadsKey(projectId, workspaceId)],
  );
}

export function useRenameThreadMutation(projectId: string, workspaceId: string) {
  return useApiMutation(
    async (input: { threadId: string; title: string }) =>
      (await fetchDataThreads.rename(projectId, workspaceId, input.threadId, input.title)).data,
    [threadsKey(projectId, workspaceId)],
  );
}

export function useDeleteThreadMutation(projectId: string, workspaceId: string) {
  return useApiMutation(
    (threadId: string) => fetchDataThreads.remove(projectId, workspaceId, threadId),
    [threadsKey(projectId, workspaceId)],
  );
}
