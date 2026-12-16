"use client";

import type { QueryClient } from "@tanstack/react-query";

import { useApiQuery } from "@/hooks/use-api";
import { hswApi } from "@/lib/api/services/hsw";

export const hswRootKey = (projectId: string, workspaceId: string) => ["hsw", projectId, workspaceId] as const;

export const invalidateHswWorkspace = async (queryClient: QueryClient, projectId: string, workspaceId: string) => {
  await queryClient.invalidateQueries({ queryKey: hswRootKey(projectId, workspaceId) });
};

const SILENT_CODES = [
  "NOT_FOUND",
  "FORBIDDEN",
  "QUESTION_REFUSED",
  "REVIEW_REQUIRED",
  "NOT_A_QUESTION_WORKSPACE",
] as const;

export function useHswPhases(projectId: string, workspaceId: string) {
  return useApiQuery(
    [...hswRootKey(projectId, workspaceId), "phases"],
    async (signal) => (await hswApi.getPhases(projectId, workspaceId, signal)).data,
    {
      enabled: Boolean(projectId && workspaceId),
      silentErrorCodes: SILENT_CODES,
      refetchOnWindowFocus: false,
    },
  );
}

export function useHswProgress(projectId: string, workspaceId: string) {
  return useApiQuery(
    [...hswRootKey(projectId, workspaceId), "progress"],
    async (signal) => (await hswApi.getProgress(projectId, workspaceId, signal)).data,
    {
      enabled: Boolean(projectId && workspaceId),
      silentErrorCodes: SILENT_CODES,
      refetchOnWindowFocus: false,
    },
  );
}

export function useHswCanvas(projectId: string, workspaceId: string) {
  return useApiQuery(
    [...hswRootKey(projectId, workspaceId), "canvas"],
    async (signal) => (await hswApi.getCanvas(projectId, workspaceId, signal)).data,
    {
      enabled: Boolean(projectId && workspaceId),
      silentErrorCodes: SILENT_CODES,
      refetchOnWindowFocus: false,
    },
  );
}

export function useHswLiterature(projectId: string, workspaceId: string) {
  return useApiQuery(
    [...hswRootKey(projectId, workspaceId), "literature"],
    async (signal) => (await hswApi.getLiterature(projectId, workspaceId, signal)).data,
    {
      enabled: Boolean(projectId && workspaceId),
      silentErrorCodes: SILENT_CODES,
      refetchOnWindowFocus: false,
    },
  );
}

export function useHswEvidence(projectId: string, workspaceId: string) {
  return useApiQuery(
    [...hswRootKey(projectId, workspaceId), "evidence"],
    async (signal) => (await hswApi.getEvidence(projectId, workspaceId, signal)).data,
    {
      enabled: Boolean(projectId && workspaceId),
      silentErrorCodes: SILENT_CODES,
      refetchOnWindowFocus: false,
    },
  );
}

export function useHswHandoff(projectId: string, workspaceId: string) {
  return useApiQuery(
    [...hswRootKey(projectId, workspaceId), "handoff"],
    async (signal) => (await hswApi.getHandoff(projectId, workspaceId, signal)).data,
    {
      enabled: Boolean(projectId && workspaceId),
      silentErrorCodes: SILENT_CODES,
      refetchOnWindowFocus: false,
    },
  );
}

export function useHswRuns(projectId: string, workspaceId: string) {
  return useApiQuery(
    [...hswRootKey(projectId, workspaceId), "runs"],
    async (signal) => (await hswApi.listRuns(projectId, workspaceId, signal)).data,
    {
      enabled: Boolean(projectId && workspaceId),
      silentErrorCodes: SILENT_CODES,
      refetchOnWindowFocus: false,
    },
  );
}
