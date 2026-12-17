"use client";

import { useQueryClient } from "@tanstack/react-query";

import { adminKeys, projectKeys } from "@/lib/api/query-keys";
import { requestContentName } from "@/lib/api/services/content-name-suggestion";
import {
  type CreateDatasetRequest,
  type DatasetDetailResponse,
  type DatasetItem,
  type DatasetListParams,
  type DatasetListResponse,
  type DatasetVersionItem,
  type DatasetVersionListResponse,
  type DatasetVersionUsageResponse,
  fetchDatasets,
  type UpdateDatasetRequest,
} from "@/lib/api/services/fetch-datasets";
import type { ListParams } from "@/lib/api/types";

import { type ApiQueryOptions, useApiMutation, useApiQuery } from "./use-api";
import { type InfiniteFilters, type InfiniteQueryOptions, useInfinityScroll } from "./use-infinity-scroll";
import { isNamePending, usePendingNameRefresh } from "./use-pending-name-refresh";
import { useDatasetAccessRefresh } from "./use-project-access";

export function useInfiniteDatasets(
  projectId: string,
  options?: InfiniteQueryOptions<DatasetItem> & { filters?: InfiniteFilters<DatasetListParams> },
) {
  const { filters, ...rest } = options ?? {};
  const query = useInfinityScroll<DatasetItem, DatasetListParams>({
    ...rest,
    filters,
    queryKey: projectKeys.datasets(projectId),
    fetchPage: (params, signal) => fetchDatasets.getList(projectId, params, signal),
    enabled: Boolean(projectId) && (options?.enabled ?? true),
  });
  useDatasetAccessRefresh(projectId, query.error);
  usePendingNameRefresh(
    projectId,
    query.items.flatMap((item) =>
      item.latest_version && isNamePending(item.latest_version.name_suggestion) ? [item.latest_version.id] : [],
    ),
    projectKeys.datasetLists(projectId),
  );
  return { ...query, datasets: query.items };
}

export function useInfiniteDatasetVersions(
  projectId: string,
  datasetId: string,
  options?: InfiniteQueryOptions<DatasetVersionItem> & { kind?: "original" | "intake" | "published" | "all" },
) {
  const { kind, ...rest } = options ?? {};
  const query = useInfinityScroll<
    DatasetVersionItem,
    ListParams & { kind?: "original" | "intake" | "published" | "all" }
  >({
    ...rest,
    filters: kind ? { kind } : undefined,
    queryKey: projectKeys.datasetVersions(projectId, datasetId),
    fetchPage: (params, signal) => fetchDatasets.getVersions(projectId, datasetId, params, signal),
    enabled: Boolean(projectId && datasetId) && (options?.enabled ?? true),
  });
  useDatasetAccessRefresh(projectId, query.error);
  return { ...query, versions: query.items };
}

export function useDatasetsQuery(
  projectId: string,
  params?: ListParams,
  options?: ApiQueryOptions<DatasetListResponse>,
) {
  const query = useApiQuery(
    projectKeys.datasets(projectId, params),
    (signal) => fetchDatasets.getList(projectId, params, signal),
    { ...options, enabled: Boolean(projectId) && (options?.enabled ?? true) },
  );
  usePendingNameRefresh(
    projectId,
    (query.data?.data ?? []).flatMap((item) =>
      item.latest_version && isNamePending(item.latest_version.name_suggestion) ? [item.latest_version.id] : [],
    ),
    projectKeys.datasetLists(projectId),
  );
  return query;
}
export function useDatasetDetailQuery(
  projectId: string,
  datasetId: string,
  options?: ApiQueryOptions<DatasetDetailResponse>,
) {
  const query = useApiQuery(
    projectKeys.dataset(projectId, datasetId),
    (signal) => fetchDatasets.getById(projectId, datasetId, signal),
    { ...options, enabled: Boolean(projectId && datasetId) && (options?.enabled ?? true) },
  );
  useDatasetAccessRefresh(projectId, query.error);
  return query;
}
export function useDatasetVersionsQuery(
  projectId: string,
  datasetId: string,
  params?: ListParams,
  options?: ApiQueryOptions<DatasetVersionListResponse>,
) {
  return useApiQuery(
    projectKeys.datasetVersions(projectId, datasetId, params),
    (signal) => fetchDatasets.getVersions(projectId, datasetId, params, signal),
    { ...options, enabled: Boolean(projectId && datasetId) && (options?.enabled ?? true) },
  );
}
/** Which research runs used each version of the dataset; read-only. */
export function useDatasetVersionUsageQuery(
  projectId: string,
  datasetId: string,
  options?: ApiQueryOptions<DatasetVersionUsageResponse>,
) {
  return useApiQuery(
    [...projectKeys.dataset(projectId, datasetId), "version-usage"],
    (signal) => fetchDatasets.getVersionUsage(projectId, datasetId, signal),
    { ...options, enabled: Boolean(projectId && datasetId) && (options?.enabled ?? true) },
  );
}
/** Which columns hold personal data, as decided by a person or guessed from the header. */
export function usePersonalColumnsQuery(projectId: string, datasetId: string, enabled: boolean) {
  return useApiQuery(
    [...projectKeys.dataset(projectId, datasetId), "personal-columns"],
    (signal) => fetchDatasets.getPersonalColumns(projectId, datasetId, signal),
    { enabled: Boolean(projectId && datasetId) && enabled },
  );
}
export function useSavePersonalColumnsMutation(projectId: string, datasetId: string) {
  return useApiMutation(
    (columns: { column: string; personal: boolean }[]) =>
      fetchDatasets.savePersonalColumns(projectId, datasetId, columns),
    [projectKeys.dataset(projectId, datasetId)],
  );
}
/** A Project Manager approves or rejects a dataset a member uploaded. */
export function useDecideDatasetMutation(projectId: string, datasetId: string) {
  return useApiMutation(
    (variables: { decision: "approve" | "reject"; note?: string }) =>
      fetchDatasets.decide(projectId, datasetId, variables.decision, variables.note),
    [projectKeys.detail(projectId), adminKeys.all],
  );
}
export function useCreateDatasetMutation(projectId: string, onProgress?: (progress: number) => void) {
  const queryClient = useQueryClient();
  return useApiMutation(
    async (data: CreateDatasetRequest) => {
      const result = await fetchDatasets.create(projectId, data, onProgress);
      if (!result.data.latest_version?.name_suggestion)
        void requestContentName(projectId, "dataset", result.meta.upload.version_id, result.data.id).then((ok) => {
          if (ok) void queryClient.invalidateQueries({ queryKey: projectKeys.detail(projectId) });
        });
      return result;
    },
    [projectKeys.detail(projectId), projectKeys.lists(), adminKeys.all],
  );
}
export function useUpdateDatasetMutation(projectId: string, datasetId: string) {
  return useApiMutation(
    (data: UpdateDatasetRequest) => fetchDatasets.update(projectId, datasetId, data),
    [projectKeys.detail(projectId), adminKeys.all],
  );
}
export function useCreateDatasetVersionMutation(
  projectId: string,
  datasetId: string,
  onProgress?: (progress: number) => void,
) {
  const queryClient = useQueryClient();
  return useApiMutation(
    async (file: File) => {
      const result = await fetchDatasets.createVersion(projectId, datasetId, file, onProgress);
      if (!result.data.name_suggestion)
        void requestContentName(projectId, "dataset", result.data.id, datasetId).then((ok) => {
          if (ok) void queryClient.invalidateQueries({ queryKey: projectKeys.detail(projectId) });
        });
      return result;
    },
    [projectKeys.detail(projectId), adminKeys.all],
  );
}
export function useDownloadDatasetVersionMutation(projectId: string, datasetId: string) {
  return useApiMutation((versionId: string) => fetchDatasets.downloadVersion(projectId, datasetId, versionId));
}
