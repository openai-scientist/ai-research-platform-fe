"use client";

import { useMemo } from "react";

import { useWorkspaceDatasetInfo } from "@/hooks/use-data-studio";
import { useDatasetVersionsQuery, useDatasetVersionUsageQuery } from "@/hooks/use-datasets-query";
import type { DatasetVersionItem } from "@/lib/api/services/fetch-datasets";

import type { WorkspaceSummary } from "./workspace-model";

/** The dataset lineage a workspace studies and its versions, from the datasets endpoints. */
export function useWorkspaceDataset(projectId: string, summary: WorkspaceSummary | undefined) {
  const handoff = useMemo(
    () =>
      summary?.versionId
        ? { platformVersionId: summary.versionId, rows: summary.rows, columns: summary.columns, positiveClass: null }
        : undefined,
    [summary?.versionId, summary?.rows, summary?.columns],
  );
  const info = useWorkspaceDatasetInfo(projectId, handoff, Boolean(handoff));
  const datasetId = info.data?.datasetId ?? "";
  const versions = useDatasetVersionsQuery(projectId, datasetId, { limit: 100 }, { silentErrorCodes: ["FORBIDDEN"] });
  const usage = useDatasetVersionUsageQuery(projectId, datasetId, { silentErrorCodes: ["FORBIDDEN"] });
  const list: DatasetVersionItem[] = useMemo(
    () => [...(versions.data?.data ?? [])].sort((a, b) => b.version_number - a.version_number),
    [versions.data],
  );
  return {
    info: info.data,
    versions: list,
    usage: usage.data?.data ?? [],
    pending: info.isPending || versions.isPending,
  };
}
