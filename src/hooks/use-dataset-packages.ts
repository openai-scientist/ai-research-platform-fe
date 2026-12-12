"use client";

import { useSyncExternalStore } from "react";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

import { adminKeys, projectKeys } from "@/lib/api/query-keys";
import { requestContentName } from "@/lib/api/services/content-name-suggestion";
import {
  formatPackageError,
  hasRelationSuggestionResources,
  isPackageRouteUnavailable,
  type PackageExportFormat,
  type PatchPackageRequest,
} from "@/lib/api/services/dataset-package-schemas";
import {
  type CreateDatasetPackageRequest,
  fetchDatasets,
  type PackageRelationSuggestionResponse,
  type PackageVersionDetailResponse,
} from "@/lib/api/services/fetch-datasets";
import { ApiError } from "@/types/api";

import { shouldRetryApiQuery } from "./use-api";

/**
 * Tracks whether the backend exposes the BE-1 Data Package routes.
 * Any 404/405 on a package route flips this to `false` so package creation UI hides gracefully.
 */
let packageFeatureAvailable = true;
const listeners = new Set<() => void>();

function subscribeAvailability(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function getAvailabilitySnapshot() {
  return packageFeatureAvailable;
}

export function markPackageFeatureUnavailable() {
  if (!packageFeatureAvailable) return;
  packageFeatureAvailable = false;
  for (const listener of listeners) listener();
}

/** Test-only helper to reset the session availability flag. */
export function resetPackageFeatureAvailability() {
  packageFeatureAvailable = true;
  for (const listener of listeners) listener();
}

export function usePackageFeatureAvailable(): boolean {
  return useSyncExternalStore(subscribeAvailability, getAvailabilitySnapshot, () => true);
}

export function packageVersionDetailQueryKey(projectId: string, datasetId: string, versionId: string | undefined) {
  return [...projectKeys.dataset(projectId, datasetId), "package-version", versionId] as const;
}

export function packageRelationSuggestionsQueryKey(
  projectId: string,
  datasetId: string,
  versionId: string | undefined,
) {
  return [...projectKeys.dataset(projectId, datasetId), "package-relations-suggest", versionId] as const;
}

/**
 * Fetches `GET .../versions/{id}/relations/suggest`.
 * Defensively keeps the package feature available when this newer route 404/405s so older backends keep the manual flow.
 */
export function usePackageRelationSuggestionsQuery(
  projectId: string,
  datasetId: string,
  versionId: string | undefined,
  enabled: boolean,
) {
  return useQuery<PackageRelationSuggestionResponse, Error>({
    queryKey: packageRelationSuggestionsQueryKey(projectId, datasetId, versionId),
    queryFn: ({ signal }) => fetchDatasets.suggestRelations(projectId, datasetId, versionId as string, signal),
    enabled: typeof window !== "undefined" && Boolean(projectId && datasetId && versionId && enabled),
    staleTime: 5 * 60_000,
    retry: (count, error) =>
      !isPackageRouteUnavailable(error) &&
      !(error instanceof ApiError && error.code === "NOT_A_PACKAGE") &&
      shouldRetryApiQuery(count, error),
  });
}

export function usePackageVersionDetailQuery(
  projectId: string,
  datasetId: string,
  versionId: string | undefined,
  enabled: boolean,
) {
  return useQuery<PackageVersionDetailResponse, Error>({
    queryKey: packageVersionDetailQueryKey(projectId, datasetId, versionId),
    queryFn: async ({ signal }) => {
      try {
        return await fetchDatasets.getVersionDetail(projectId, datasetId, versionId as string, signal);
      } catch (error) {
        if (isPackageRouteUnavailable(error)) markPackageFeatureUnavailable();
        throw error;
      }
    },
    enabled: typeof window !== "undefined" && Boolean(projectId && datasetId && versionId && enabled),
    retry: (count, error) =>
      !isPackageRouteUnavailable(error) &&
      !(error instanceof ApiError && error.code === "NOT_A_PACKAGE") &&
      shouldRetryApiQuery(count, error),
  });
}

export function useCreateDatasetPackageMutation(
  projectId: string,
  onProgress?: (progress: number) => void,
  onState?: (state: import("@/lib/api/services/fetch-datasets").CollectionProgress | null) => void,
) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({
      name,
      name_edited,
      description,
      files,
      signal,
    }: CreateDatasetPackageRequest & { signal?: AbortSignal }) => {
      try {
        return await fetchDatasets.createPackage(
          projectId,
          { name, name_edited, description, files },
          onProgress,
          signal,
          onState,
        );
      } catch (error) {
        if (isPackageRouteUnavailable(error)) markPackageFeatureUnavailable();
        throw error;
      }
    },
    retry: false,
    onSuccess: async (response) => {
      if (!response.data.latest_version?.name_suggestion)
        void requestContentName(projectId, "dataset", response.meta.upload.version_id, response.data.id).then((ok) => {
          if (ok) void queryClient.invalidateQueries({ queryKey: projectKeys.detail(projectId) });
        });
      await Promise.all(
        [
          projectKeys.detail(projectId),
          projectKeys.lists(),
          projectKeys.dataset(projectId, response.data.id),
          adminKeys.all,
        ].map((queryKey) => queryClient.invalidateQueries({ queryKey })),
      );
    },
  });
}

export function useCreatePackageVersionMutation(
  projectId: string,
  onProgress?: (progress: number) => void,
  onState?: (state: import("@/lib/api/services/fetch-datasets").CollectionProgress | null) => void,
) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ datasetId, files, signal }: { datasetId: string; files: File[]; signal?: AbortSignal }) => {
      try {
        return await fetchDatasets.createPackageVersion(projectId, datasetId, files, onProgress, signal, onState);
      } catch (error) {
        if (isPackageRouteUnavailable(error)) markPackageFeatureUnavailable();
        throw error;
      }
    },
    retry: false,
    onSuccess: async (response, variables) => {
      if (!response.data.name_suggestion)
        void requestContentName(projectId, "dataset", response.data.id, variables.datasetId).then((ok) => {
          if (ok) void queryClient.invalidateQueries({ queryKey: projectKeys.detail(projectId) });
        });
      await Promise.all(
        [
          projectKeys.detail(projectId),
          projectKeys.lists(),
          projectKeys.dataset(projectId, variables.datasetId),
          adminKeys.all,
        ].map((queryKey) => queryClient.invalidateQueries({ queryKey })),
      );
      if (hasRelationSuggestionResources(response.data.relations)) {
        queryClient.setQueryData<PackageRelationSuggestionResponse>(
          packageRelationSuggestionsQueryKey(projectId, variables.datasetId, response.data.id),
          {
            success: true,
            message: response.message,
            meta: response.meta,
            data: response.data.relations,
          },
        );
      }
    },
  });
}

export function usePatchPackageMutation(projectId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({
      datasetId,
      versionId,
      body,
    }: {
      datasetId: string;
      versionId: string;
      body: PatchPackageRequest;
    }) => {
      try {
        return await fetchDatasets.patchPackage(projectId, datasetId, versionId, body);
      } catch (error) {
        if (isPackageRouteUnavailable(error)) markPackageFeatureUnavailable();
        throw error;
      }
    },
    retry: false,
    onSuccess: async (response, variables) => {
      await Promise.all(
        [
          projectKeys.detail(projectId),
          projectKeys.lists(),
          projectKeys.dataset(projectId, variables.datasetId),
          adminKeys.all,
        ].map((queryKey) => queryClient.invalidateQueries({ queryKey })),
      );
      if (hasRelationSuggestionResources(response.data.relations)) {
        queryClient.setQueryData<PackageRelationSuggestionResponse>(
          packageRelationSuggestionsQueryKey(projectId, variables.datasetId, response.data.id),
          {
            success: true,
            message: response.message,
            meta: response.meta,
            data: response.data.relations,
          },
        );
      }
    },
    onError: (error) => {
      if (isPackageRouteUnavailable(error)) {
        toast.info(formatPackageError(error));
        return;
      }
      toast.error(formatPackageError(error, "Could not update the package."));
    },
  });
}

export function useExportPackageMutation(projectId: string, datasetId: string) {
  return useMutation({
    mutationFn: async ({ versionId, format }: { versionId: string; format: PackageExportFormat }) => {
      try {
        return await fetchDatasets.exportVersion(projectId, datasetId, versionId, format);
      } catch (error) {
        if (isPackageRouteUnavailable(error)) markPackageFeatureUnavailable();
        throw error;
      }
    },
    retry: false,
  });
}
