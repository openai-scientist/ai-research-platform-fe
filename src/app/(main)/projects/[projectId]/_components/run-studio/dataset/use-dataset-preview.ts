"use client";

import { useApiQuery } from "@/hooks/use-api";
import { useRunDetailQuery } from "@/hooks/use-runs-query";
import { type DatasetPreviewData, fetchDatasets } from "@/lib/api/services/fetch-datasets";

export interface DatasetTablePreview {
  data: DatasetPreviewData | null;
  versionNumber: number | null;
  loading: boolean;
}

/**
 * Loads the masked preview rows of the dataset version attached to a run, so the
 * Column profile and Row split scenes can render the interactive spreadsheet view.
 */
export function useDatasetPreview(projectId: string, runId: string, enabled: boolean): DatasetTablePreview {
  const runQuery = useRunDetailQuery(projectId, runId, {
    enabled: Boolean(projectId && runId) && enabled,
    staleTime: 60_000,
    refetchInterval: false,
  });
  const run = runQuery.data?.data;
  const datasetId = run?.dataset_id ?? null;
  const versionId = run?.dataset_version_id ?? null;

  const previewQuery = useApiQuery(
    ["dataset-studio-preview", projectId, datasetId, versionId],
    (signal) => fetchDatasets.preview(projectId, datasetId as string, versionId as string, signal),
    {
      enabled: Boolean(enabled && projectId && datasetId && versionId),
      staleTime: Infinity,
      retry: 0,
      refetchOnWindowFocus: false,
      silentErrorCodes: ["DATASET_IS_LOCAL"],
    },
  );

  return {
    data: previewQuery.data?.data ?? null,
    versionNumber: run?.dataset_version_number ?? null,
    loading: (runQuery.isLoading && !run) || (previewQuery.isLoading && !previewQuery.data),
  };
}
