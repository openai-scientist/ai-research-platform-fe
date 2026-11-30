"use client";

import { adminKeys, inboxKeys, projectKeys } from "@/lib/api/query-keys";
import {
  type CreateDatasetRequest,
  type DatasetDetailResponse,
  type DatasetItem,
  type DatasetListResponse,
  type DatasetVersionItem,
  type DatasetVersionListResponse,
  type DatasetVersionUsageResponse,
  fetchDatasets,
  type UpdateDatasetRequest,
} from "@/lib/api/services/fetch-datasets";
import type { ListParams } from "@/lib/api/types";

import { type ApiQueryOptions, useApiMutation, useApiQuery } from "./use-api";
import { type InfiniteQueryOptions, useInfinityScroll } from "./use-infinity-scroll";
import { useDatasetAccessRefresh } from "./use-project-access";

export function useInfiniteDatasets(projectId: string, options?: InfiniteQueryOptions<DatasetItem>) {
  const query = useInfinityScroll<DatasetItem, ListParams>({
    ...options,
    queryKey: projectKeys.datasets(projectId),
    fetchPage: (params, signal) => fetchDatasets.getList(projectId, params, signal),
    enabled: Boolean(projectId) && (options?.enabled ?? true),
  });
  useDatasetAccessRefresh(projectId, query.error);
  return { ...query, datasets: query.items };
}

export function useInfiniteDatasetVersions(
  projectId: string,
  datasetId: string,
  options?: InfiniteQueryOptions<DatasetVersionItem>,
) {
  const query = useInfinityScroll<DatasetVersionItem, ListParams>({
    ...options,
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
  return useApiQuery(
    projectKeys.datasets(projectId, params),
    (signal) => fetchDatasets.getList(projectId, params, signal),
    { ...options, enabled: Boolean(projectId) && (options?.enabled ?? true) },
  );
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
const dataUseKeys = (projectId: string, datasetId: string) =>
  [...projectKeys.dataset(projectId, datasetId), "data-use"] as const;

/** The caller's standing for using the dataset, and who its steward is. */
export function useUseGrantQuery(projectId: string, datasetId: string) {
  return useApiQuery([...dataUseKeys(projectId, datasetId), "grant"], (signal) =>
    fetchDatasets.getUseGrant(projectId, datasetId, signal),
  );
}
export function useUseRequestsQuery(projectId: string, datasetId: string, enabled: boolean) {
  return useApiQuery(
    [...dataUseKeys(projectId, datasetId), "requests"],
    (signal) => fetchDatasets.getUseRequests(projectId, datasetId, signal),
    { enabled },
  );
}
export function useRequestUseMutation(projectId: string, datasetId: string) {
  return useApiMutation(
    (purpose: string) => fetchDatasets.requestUse(projectId, datasetId, purpose),
    [dataUseKeys(projectId, datasetId), inboxKeys.all],
  );
}
export function useAnswerUseRequestMutation(projectId: string, datasetId: string) {
  return useApiMutation(
    (variables: { requestId: string; answer: "approve" | "reject" | "cancel"; note?: string }) =>
      fetchDatasets.answerUseRequest(projectId, datasetId, variables.requestId, variables.answer, variables.note),
    [dataUseKeys(projectId, datasetId), inboxKeys.all],
  );
}
export function useCreateDatasetMutation(projectId: string, onProgress?: (progress: number) => void) {
  return useApiMutation(
    (data: CreateDatasetRequest) => fetchDatasets.create(projectId, data, onProgress),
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
  return useApiMutation(
    (file: File) => fetchDatasets.createVersion(projectId, datasetId, file, onProgress),
    [projectKeys.detail(projectId), adminKeys.all],
  );
}
export function useDownloadDatasetVersionMutation(projectId: string, datasetId: string) {
  return useApiMutation((versionId: string) => fetchDatasets.downloadVersion(projectId, datasetId, versionId));
}
