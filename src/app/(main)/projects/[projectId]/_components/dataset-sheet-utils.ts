"use client";

import { useApiQuery } from "@/hooks/use-api";
import { type DatasetPreviewData, fetchDatasets } from "@/lib/api/services/fetch-datasets";

/** Maximum masked preview rows ever displayed in a spreadsheet surface. */
export const MAX_PREVIEW_ROWS = 40;

/** Canonical cell identifier (`rowIndex:columnName`). */
export const cellKey = (row: number, column: string) => `${row}:${column}`;

/** True when a raw preview cell represents an empty or missing value. */
export function isBlankCell(raw: string | undefined | null): boolean {
  if (raw === undefined || raw === null) return true;
  const trimmed = raw.trim().toLowerCase();
  return (
    trimmed === "" ||
    trimmed === "na" ||
    trimmed === "n/a" ||
    trimmed === "nan" ||
    trimmed === "null" ||
    trimmed === "none"
  );
}

/** Scrolls a spreadsheet container horizontally so the target column header is clearly in view. */
export function scrollGridToColumn(grid: HTMLDivElement | null, columnName: string, stickyOffset = 44): void {
  if (!grid || typeof CSS === "undefined" || typeof CSS.escape !== "function") return;
  const th = grid.querySelector<HTMLElement>(`th[data-cursor="${CSS.escape(`col:${columnName}`)}"]`);
  if (!th) return;
  const thLeft = th.offsetLeft;
  const thRight = thLeft + th.offsetWidth;
  const visibleLeft = grid.scrollLeft + stickyOffset;
  const visibleRight = grid.scrollLeft + grid.clientWidth;
  const maxScrollLeft = Math.max(0, grid.scrollWidth - grid.clientWidth);

  if (thRight > visibleRight - 16) {
    const targetLeft = Math.min(maxScrollLeft, thRight - grid.clientWidth + 24);
    grid.scrollTo({ left: targetLeft, behavior: "smooth" });
  } else if (thLeft < visibleLeft + 8) {
    const targetLeft = Math.max(0, thLeft - stickyOffset - 12);
    grid.scrollTo({ left: targetLeft, behavior: "smooth" });
  }
}

export interface DatasetVersionPreviewResult {
  data: DatasetPreviewData | null;
  loading: boolean;
  error: Error | null;
}

/**
 * Loads the masked preview rows of a dataset version (`GET /datasets/{id}/versions/{vid}/preview`).
 * Always requests the masked preview (`reveal = false`), shared by both Research Run and Data Studio.
 */
export function useDatasetVersionPreview(
  projectId: string,
  datasetId: string | null | undefined,
  versionId: string | null | undefined,
  enabled: boolean,
): DatasetVersionPreviewResult {
  const previewQuery = useApiQuery(
    ["dataset-studio-preview", projectId, datasetId ?? null, versionId ?? null],
    (signal) => fetchDatasets.preview(projectId, datasetId as string, versionId as string, signal, false),
    {
      enabled: Boolean(enabled && projectId && datasetId && versionId),
      staleTime: Number.POSITIVE_INFINITY,
      retry: 0,
      refetchOnWindowFocus: false,
      silentErrorCodes: ["DATASET_IS_LOCAL", "DATASET_FILE_MISSING", "NOT_FOUND", "FORBIDDEN"],
    },
  );

  return {
    data: previewQuery.data?.data ?? null,
    loading: previewQuery.isLoading && !previewQuery.data,
    error: previewQuery.error ?? null,
  };
}
