"use client";

import type { QueryClient } from "@tanstack/react-query";

import { useApiQuery } from "@/hooks/use-api";
import { workspacesKey } from "@/hooks/use-workspaces-query";
import { workspaceConfigurationApi } from "@/lib/api/services/workspace-configuration";

const SILENT_CONFIG_CODES = ["NOT_FOUND", "FORBIDDEN"] as const;

/** A null `projectId` is the Platform's configuration. */
export const workspaceConfigKey = (projectId: string | null, workspaceId: string | null) =>
  projectId
    ? ([...workspacesKey(projectId), workspaceId ?? "project", "configuration"] as const)
    : (["admin", "configuration"] as const);

export const workspaceConfigVersionsKey = (projectId: string | null, workspaceId: string | null) =>
  [...workspaceConfigKey(projectId, workspaceId), "versions"] as const;

export function useWorkspaceConfigQuery(projectId: string | null, workspaceId: string | null, enabled = true) {
  return useApiQuery(
    workspaceConfigKey(projectId, workspaceId),
    async (signal) => (await workspaceConfigurationApi.get(projectId, workspaceId, signal)).data,
    {
      enabled,
      silentErrorCodes: SILENT_CONFIG_CODES,
      refetchOnWindowFocus: false,
    },
  );
}

export function useWorkspaceConfigVersionsQuery(projectId: string | null, workspaceId: string | null, enabled = true) {
  return useApiQuery(
    workspaceConfigVersionsKey(projectId, workspaceId),
    async (signal) => (await workspaceConfigurationApi.listVersions(projectId, workspaceId, signal)).data,
    {
      enabled,
      silentErrorCodes: SILENT_CONFIG_CODES,
      refetchOnWindowFocus: false,
    },
  );
}

export async function invalidateWorkspaceConfig(
  queryClient: QueryClient,
  projectId: string | null,
  workspaceId: string | null,
) {
  await queryClient.invalidateQueries({ queryKey: workspaceConfigKey(projectId, workspaceId) });
}
