"use client";

import { useEffect, useRef } from "react";

import { useQueries } from "@tanstack/react-query";

import { shouldRetryApiQuery, useApiQuery } from "@/hooks/use-api";
import { useWorkspaceRunId } from "@/hooks/use-data-run-scope";
import { useDatasetsQuery } from "@/hooks/use-datasets-query";
import { workspacesKey } from "@/hooks/use-workspaces-query";
import {
  type DataHandoffSummary,
  fetchDataAsk,
  parseDictionary,
  parseHandoffSummary,
  workspaceState,
} from "@/lib/api/services/fetch-data-ask";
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

const SILENT_WORKSPACE_CODES = [
  "DATA_REFUSED",
  "NOT_SEALED",
  "DATASET_FILE_MISSING",
  "PARENT_UNREADABLE",
  "PACKAGE_NOT_SUPPORTED",
] as const;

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
export function useDataProgressQuery(projectId: string, workspaceId: string, explicitRunId?: string | null) {
  const studioRunId = useWorkspaceRunId(projectId, workspaceId);
  const runId = explicitRunId ?? studioRunId;
  return useApiQuery(
    [...dataProgressKey(projectId, workspaceId), runId ?? "default"],
    async (signal) => workspaceState((await fetchDataAsk.getProgress(projectId, workspaceId, signal, runId)).data),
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
export function useDictionaryQuery(
  projectId: string,
  workspaceId: string,
  enabled: boolean,
  explicitRunId?: string | null,
) {
  const studioRunId = useWorkspaceRunId(projectId, workspaceId);
  const runId = explicitRunId ?? studioRunId;
  return useApiQuery(
    [...dictionaryKey(projectId, workspaceId), runId ?? "default"],
    async (signal) => parseDictionary((await fetchDataAsk.getDictionary(projectId, workspaceId, signal, runId)).data),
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
export function useDataHandoffQuery(
  projectId: string,
  workspaceId: string,
  enabled: boolean,
  explicitRunId?: string | null,
) {
  const studioRunId = useWorkspaceRunId(projectId, workspaceId);
  const runId = explicitRunId ?? studioRunId;
  return useApiQuery(
    [...dataHandoffKey(projectId, workspaceId), runId ?? "default"],
    async (signal) => parseHandoffSummary((await fetchDataAsk.getHandoff(projectId, workspaceId, signal, runId)).data),
    { enabled: enabled && Boolean(projectId && workspaceId), silentErrorCodes: SILENT_WORKSPACE_CODES },
  );
}

export interface WorkspaceDatasetInfo {
  datasetId: string | null;
  versionId: string | null;
  /** Original raw version ID for `/datasets/{id}/versions/{vid}/preview` when `versionId` is an `intake` version. */
  previewVersionId?: string | null;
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
    readonly Pick<
      DatasetVersionItem,
      "id" | "version_number" | "original_filename" | "source_type" | "kind" | "parent_version_id"
    >[]
  >,
  platformVersionId: string | null,
): Pick<
  WorkspaceDatasetInfo,
  "datasetId" | "previewVersionId" | "datasetName" | "versionNumber" | "filename" | "sourceType"
> | null {
  if (!platformVersionId) return null;
  for (const dataset of datasets) {
    if (dataset.latest_version?.id === platformVersionId) {
      const latest = dataset.latest_version;
      return {
        datasetId: dataset.id,
        previewVersionId: latest.kind === "intake" && latest.parent_version_id ? latest.parent_version_id : latest.id,
        datasetName: dataset.name,
        versionNumber: latest.version_number,
        filename: latest.original_filename,
        sourceType: latest.source_type ?? null,
      };
    }
  }
  for (const dataset of datasets) {
    const versions = olderVersions.get(dataset.id);
    const hit = versions?.find((version) => version.id === platformVersionId);
    if (hit) {
      const previewId =
        hit.kind === "intake"
          ? (hit.parent_version_id ??
            versions?.find((v) => v.kind === "original" && v.version_number === hit.version_number)?.id ??
            dataset.latest_version?.id ??
            hit.id)
          : hit.id;
      return {
        datasetId: dataset.id,
        previewVersionId: previewId,
        datasetName: dataset.name,
        versionNumber: hit.version_number,
        filename: hit.original_filename,
        sourceType: hit.source_type ?? null,
      };
    }
  }
  return null;
}

function extractCatalogueTag(source: string | null | undefined): string | null {
  if (!source) return null;
  const match = /(uci|openml):\d+/i.exec(source);
  return match ? match[0].toLowerCase() : null;
}

function matchDatasetBySchema(
  datasets: readonly DatasetItem[],
  schemaColumns: readonly string[] | undefined,
  rows: number | null,
): DatasetItem | null {
  if (!schemaColumns || schemaColumns.length === 0) return null;
  const candidates = datasets.filter((dataset) => {
    const v = dataset.latest_version;
    if (!v || v.column_names.length !== schemaColumns.length) return false;
    if (rows !== null && v.row_count !== null && v.row_count !== rows) return false;
    return v.column_names.every((col, index) => col === schemaColumns[index]);
  });
  return candidates[0] ?? null;
}

/** Resolves the human-readable dataset name and version number for a checked data workspace. */
export function useWorkspaceDatasetInfo(
  projectId: string,
  handoff: DataHandoffSummary | undefined,
  enabled: boolean,
  schemaFallback?: { rows?: number | null; columns?: readonly { name: string }[] } | null,
): { data: WorkspaceDatasetInfo | undefined; isPending: boolean } {
  const versionId = handoff?.platformVersionId ?? null;
  const catalogueTag = !versionId ? extractCatalogueTag(handoff?.source) : null;
  const schemaColumns = schemaFallback?.columns?.map((c) => c.name);
  const resolvedRows = handoff?.rows ?? schemaFallback?.rows ?? null;
  const resolvedCols = handoff?.columns ?? schemaColumns?.length ?? null;
  const lookupKey = versionId ?? catalogueTag ?? (schemaColumns?.length ? `schema:${schemaColumns.join(",")}` : null);
  const datasetsQuery = useDatasetsQuery(
    projectId,
    { limit: 100 },
    { enabled: enabled && Boolean(projectId && lookupKey), silentErrorCodes: ["FORBIDDEN", "NOT_FOUND"] },
  );
  const datasets = datasetsQuery.data?.data ?? [];
  const inLatest = Boolean(versionId && datasets.some((dataset) => dataset.latest_version?.id === versionId));
  const fallbackDataset = !versionId
    ? ((catalogueTag
        ? (datasets.find((dataset) => dataset.name.toLowerCase().includes(`(${catalogueTag})`)) ??
          datasets.find((dataset) => dataset.name.toLowerCase().includes(catalogueTag)))
        : null) ?? matchDatasetBySchema(datasets, schemaColumns, resolvedRows))
    : null;
  const refetchedKeyRef = useRef<string | null>(null);
  const { isSuccess: datasetsLoaded, isFetching: datasetsFetching, refetch: refetchDatasets } = datasetsQuery;

  // When a tool like data_intake creates a new dataset version, the cached project dataset list
  // may not include it yet; trigger one refresh per unseen lookupKey so datasetId & preview rows resolve.
  useEffect(() => {
    if (!enabled || !lookupKey || !datasetsLoaded || inLatest || fallbackDataset || datasetsFetching) return;
    if (refetchedKeyRef.current === lookupKey) return;
    refetchedKeyRef.current = lookupKey;
    void refetchDatasets();
  }, [datasetsFetching, datasetsLoaded, enabled, fallbackDataset, inLatest, lookupKey, refetchDatasets]);

  const olderQuery = useApiQuery(
    ["projects", "detail", projectId, "dataset-version-lookup", versionId, "all"],
    async (signal) => {
      const settled = await Promise.allSettled(
        datasets.map(async (dataset) => {
          const response = await fetchDatasets.getVersions(projectId, dataset.id, { limit: 100, kind: "all" }, signal);
          return [dataset.id, response.data] as const;
        }),
      );
      const entries: (readonly [string, DatasetVersionItem[]])[] = [];
      for (const result of settled) {
        if (result.status === "fulfilled") entries.push(result.value);
      }
      return new Map(entries);
    },
    {
      enabled:
        enabled && Boolean(projectId && versionId) && datasetsQuery.isSuccess && datasets.length > 0 && !inLatest,
      silentErrorCodes: ["FORBIDDEN", "NOT_FOUND"],
    },
  );

  if (!handoff && !fallbackDataset) return { data: undefined, isPending: false };
  const matched = matchWorkspaceDatasetVersion(datasets, olderQuery.data ?? new Map(), versionId);
  const resolvedVersionId = versionId ?? fallbackDataset?.latest_version?.id ?? null;
  return {
    data: {
      datasetId: matched?.datasetId ?? fallbackDataset?.id ?? null,
      versionId: resolvedVersionId,
      previewVersionId: matched?.previewVersionId ?? resolvedVersionId,
      datasetName: matched?.datasetName ?? fallbackDataset?.name ?? null,
      versionNumber: matched?.versionNumber ?? fallbackDataset?.latest_version?.version_number ?? null,
      filename: matched?.filename ?? fallbackDataset?.latest_version?.original_filename ?? null,
      sourceType: matched?.sourceType ?? fallbackDataset?.latest_version?.source_type ?? null,
      rows: resolvedRows,
      columns: resolvedCols,
      positiveClass: handoff?.positiveClass ?? null,
    },
    isPending:
      Boolean(lookupKey) && (datasetsQuery.isPending || (Boolean(versionId) && !inLatest && olderQuery.isFetching)),
  };
}
