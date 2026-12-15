"use client";

import { useApiQuery } from "@/hooks/use-api";
import { dswStepsKey, dswVersionsKey } from "@/hooks/use-dsw-workflow";
import { dswStepsParamsVersions } from "@/lib/api/services/dsw";

const SILENT = ["DATA_REFUSED", "NOT_SEALED", "DATASET_FILE_MISSING", "PARENT_UNREADABLE", "NOT_FOUND"] as const;

/** `GET /data/steps`: the steps of the latest Working Revision. */
export function useTreatStepsQuery(projectId: string, workspaceId: string, enabled: boolean) {
  return useApiQuery(
    dswStepsKey(projectId, workspaceId),
    async (signal) => (await dswStepsParamsVersions.listSteps(projectId, workspaceId, signal)).data,
    {
      enabled: enabled && Boolean(projectId && workspaceId),
      silentErrorCodes: SILENT,
      refetchOnWindowFocus: false,
    },
  );
}

/** `GET /data/versions`: clean versions of the latest data version. */
export function useTreatVersionsQuery(projectId: string, workspaceId: string, enabled: boolean) {
  return useApiQuery(
    dswVersionsKey(projectId, workspaceId),
    async (signal) => (await dswStepsParamsVersions.listVersions(projectId, workspaceId, signal)).data,
    {
      enabled: enabled && Boolean(projectId && workspaceId),
      silentErrorCodes: SILENT,
      refetchOnWindowFocus: false,
    },
  );
}
