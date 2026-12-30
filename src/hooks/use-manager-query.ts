"use client";

import { projectKeys } from "@/lib/api/query-keys";
import { type AuditListParams, type AuditListResponse, fetchAdmin } from "@/lib/api/services/fetch-admin";

import { type ApiQueryOptions, useApiQuery } from "./use-api";

export function useManagerAuditQuery(
  projectId: string,
  params?: Omit<AuditListParams, "project_id">,
  options?: ApiQueryOptions<AuditListResponse>,
) {
  return useApiQuery(
    [...projectKeys.detail(projectId), "audit", params],
    (signal) => fetchAdmin.getAudit({ ...params, project_id: projectId }, signal),
    { ...options, enabled: Boolean(projectId) && (options?.enabled ?? true) },
  );
}
