"use client";

import { useRunDetailQuery } from "@/hooks/use-runs-query";
import type { DatasetPreviewData } from "@/lib/api/services/fetch-datasets";

import { useDatasetVersionPreview } from "../../dataset-sheet-utils";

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

  const preview = useDatasetVersionPreview(projectId, datasetId, versionId, enabled);

  return {
    data: preview.data,
    versionNumber: run?.dataset_version_number ?? null,
    loading: (runQuery.isLoading && !run) || preview.loading,
  };
}
