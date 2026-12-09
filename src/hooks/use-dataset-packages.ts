"use client";

import { useSyncExternalStore } from "react";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

import { adminKeys, projectKeys } from "@/lib/api/query-keys";
import {
  isPackageRouteUnavailable,
  type PackageExportFormat,
  type PatchPackageRequest,
} from "@/lib/api/services/dataset-package-schemas";
import {
  type CreateDatasetPackageRequest,
  fetchDatasets,
  type PackageVersionDetailResponse,
} from "@/lib/api/services/fetch-datasets";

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

export function usePackageVersionDetailQuery(
  projectId: string,
  datasetId: string,
  versionId: string | undefined,
  enabled: boolean,
) {
  return useQuery<PackageVersionDetailResponse, Error>({
    queryKey: [...projectKeys.dataset(projectId, datasetId), "package-version", versionId],
    queryFn: async ({ signal }) => {
      try {
        return await fetchDatasets.getVersionDetail(projectId, datasetId, versionId as string, signal);
      } catch (error) {
        if (isPackageRouteUnavailable(error)) markPackageFeatureUnavailable();
        throw error;
      }
    },
    enabled: typeof window !== "undefined" && Boolean(projectId && datasetId && versionId && enabled),
    retry: (count, error) => !isPackageRouteUnavailable(error) && shouldRetryApiQuery(count, error),
  });
}

export function useCreateDatasetPackageMutation(projectId: string, onProgress?: (progress: number) => void) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (data: CreateDatasetPackageRequest) => {
      try {
        return await fetchDatasets.createPackage(projectId, data, onProgress);
      } catch (error) {
        if (isPackageRouteUnavailable(error)) markPackageFeatureUnavailable();
        throw error;
      }
    },
    retry: false,
    onSuccess: async () => {
      await Promise.all(
        [projectKeys.detail(projectId), projectKeys.lists(), adminKeys.all].map((queryKey) =>
          queryClient.invalidateQueries({ queryKey }),
        ),
      );
    },
  });
}

export function useCreatePackageVersionMutation(
  projectId: string,
  datasetId: string,
  onProgress?: (progress: number) => void,
) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (files: File[]) => {
      try {
        return await fetchDatasets.createPackageVersion(projectId, datasetId, files, onProgress);
      } catch (error) {
        if (isPackageRouteUnavailable(error)) markPackageFeatureUnavailable();
        throw error;
      }
    },
    retry: false,
    onSuccess: async () => {
      await Promise.all(
        [projectKeys.detail(projectId), projectKeys.dataset(projectId, datasetId), adminKeys.all].map((queryKey) =>
          queryClient.invalidateQueries({ queryKey }),
        ),
      );
    },
  });
}

export function usePatchPackageMutation(projectId: string, datasetId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ versionId, body }: { versionId: string; body: PatchPackageRequest }) => {
      try {
        return await fetchDatasets.patchPackage(projectId, datasetId, versionId, body);
      } catch (error) {
        if (isPackageRouteUnavailable(error)) markPackageFeatureUnavailable();
        throw error;
      }
    },
    retry: false,
    onSuccess: async () => {
      await Promise.all(
        [projectKeys.detail(projectId), projectKeys.dataset(projectId, datasetId), adminKeys.all].map((queryKey) =>
          queryClient.invalidateQueries({ queryKey }),
        ),
      );
    },
    onError: (error) => {
      if (isPackageRouteUnavailable(error)) {
        toast.info("Data Packages are not available on this server yet.");
        return;
      }
      toast.error(error instanceof Error ? error.message : "Could not update the package.");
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
