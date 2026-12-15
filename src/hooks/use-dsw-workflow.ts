"use client";

import type { QueryClient } from "@tanstack/react-query";

import { useApiQuery } from "@/hooks/use-api";
import {
  dataHandoffKey,
  dataProgressKey,
  dictionaryKey,
  isDatasetFileMissingError,
  shouldRetryProgressQuery,
} from "@/hooks/use-data-studio";
import { workspacesKey } from "@/hooks/use-workspaces-query";
import {
  dswDictionaryContextDocuments,
  dswFindingsCoverageCardsCritique,
  dswHandoff,
  dswProgressPhase,
  dswStepsParamsVersions,
  type FindingSource,
} from "@/lib/api/services/dsw";

const SILENT_DSW_CODES = [
  "DATA_REFUSED",
  "NOT_SEALED",
  "DATASET_FILE_MISSING",
  "PARENT_UNREADABLE",
  "NOT_FOUND",
] as const;

export const dswRootKey = (projectId: string, workspaceId: string) =>
  [...workspacesKey(projectId), workspaceId, "dsw"] as const;

export const dswProgressKey = (projectId: string, workspaceId: string) =>
  [...dswRootKey(projectId, workspaceId), "progress"] as const;

export const dswHandoffKey = (projectId: string, workspaceId: string) =>
  [...dswRootKey(projectId, workspaceId), "handoff"] as const;

export const dswDictionaryKey = (projectId: string, workspaceId: string) =>
  [...dswRootKey(projectId, workspaceId), "dictionary"] as const;

export const dswContextKey = (projectId: string, workspaceId: string) =>
  [...dswRootKey(projectId, workspaceId), "context"] as const;

export const dswParamsKey = (projectId: string, workspaceId: string) =>
  [...dswRootKey(projectId, workspaceId), "params"] as const;

export const dswFindingsKey = (projectId: string, workspaceId: string, source?: FindingSource) =>
  [...dswRootKey(projectId, workspaceId), "findings", source ?? "all"] as const;

export const dswCoverageKey = (projectId: string, workspaceId: string) =>
  [...dswRootKey(projectId, workspaceId), "coverage"] as const;

export const dswCardsKey = (projectId: string, workspaceId: string) =>
  [...dswRootKey(projectId, workspaceId), "cards"] as const;

export const dswCritiqueKey = (projectId: string, workspaceId: string) =>
  [...dswRootKey(projectId, workspaceId), "critique"] as const;

export const dswStepsKey = (projectId: string, workspaceId: string) =>
  [...dswRootKey(projectId, workspaceId), "steps"] as const;

export const dswVersionsKey = (projectId: string, workspaceId: string) =>
  [...dswRootKey(projectId, workspaceId), "versions"] as const;

export const dswFeaturesKey = (projectId: string, workspaceId: string) =>
  [...dswRootKey(projectId, workspaceId), "features"] as const;

export const dswPatternsKey = (projectId: string, workspaceId: string) =>
  [...dswRootKey(projectId, workspaceId), "patterns"] as const;

export const dswTimingQuestionsKey = (projectId: string, workspaceId: string) =>
  [...dswRootKey(projectId, workspaceId), "timing-questions"] as const;

export const dswSkillsKey = (projectId: string, workspaceId: string) =>
  [...dswRootKey(projectId, workspaceId), "skills"] as const;

/** Invalidates both DSW Workflow queries and legacy Explore summary queries for a workspace. */
export async function invalidateDswWorkspace(
  queryClient: QueryClient,
  projectId: string,
  workspaceId: string,
): Promise<void> {
  await Promise.all([
    queryClient.invalidateQueries({ queryKey: dswRootKey(projectId, workspaceId) }),
    queryClient.invalidateQueries({ queryKey: dataProgressKey(projectId, workspaceId) }),
    queryClient.invalidateQueries({ queryKey: dataHandoffKey(projectId, workspaceId) }),
    queryClient.invalidateQueries({ queryKey: dictionaryKey(projectId, workspaceId) }),
  ]);
}

/** Full typed `/data/progress` response for the Workflow shell and phase navigator. */
export function useDswProgressQuery(projectId: string, workspaceId: string, enabled = true) {
  return useApiQuery(
    dswProgressKey(projectId, workspaceId),
    async (signal) => (await dswProgressPhase.getProgress(projectId, workspaceId, signal)).data,
    {
      enabled: enabled && Boolean(projectId && workspaceId),
      silentErrorCodes: SILENT_DSW_CODES,
      retry: shouldRetryProgressQuery,
      refetchOnWindowFocus: false,
      refetchOnReconnect: (query) => !isDatasetFileMissingError(query.state.error),
    },
  );
}

/** Full typed `/data/handoff` document (dataset hashes, constraints, readiness, verification). */
export function useDswHandoffQuery(projectId: string, workspaceId: string, enabled: boolean) {
  return useApiQuery(
    dswHandoffKey(projectId, workspaceId),
    async (signal) => (await dswHandoff.getHandoff(projectId, workspaceId, signal)).data,
    {
      enabled: enabled && Boolean(projectId && workspaceId),
      silentErrorCodes: SILENT_DSW_CODES,
      refetchOnWindowFocus: false,
    },
  );
}

/** Full typed `/data/dictionary` response (column meanings, source documents, extracts). */
export function useDswDictionaryQuery(projectId: string, workspaceId: string, enabled: boolean) {
  return useApiQuery(
    dswDictionaryKey(projectId, workspaceId),
    async (signal) => (await dswDictionaryContextDocuments.getDictionary(projectId, workspaceId, signal)).data,
    {
      enabled: enabled && Boolean(projectId && workspaceId),
      silentErrorCodes: SILENT_DSW_CODES,
      refetchOnWindowFocus: false,
    },
  );
}

/** Full typed `/data/context` response (`DataContextItem | null`). */
export function useDswContextQuery(projectId: string, workspaceId: string, enabled: boolean) {
  return useApiQuery(
    dswContextKey(projectId, workspaceId),
    async (signal) => (await dswDictionaryContextDocuments.getContext(projectId, workspaceId, signal)).data,
    {
      enabled: enabled && Boolean(projectId && workspaceId),
      silentErrorCodes: SILENT_DSW_CODES,
      refetchOnWindowFocus: false,
    },
  );
}

/** Full typed `/data/params` response (thresholds, change history, integrity bounds). */
export function useDswParamsQuery(projectId: string, workspaceId: string, enabled: boolean) {
  return useApiQuery(
    dswParamsKey(projectId, workspaceId),
    async (signal) => (await dswStepsParamsVersions.getParams(projectId, workspaceId, signal)).data,
    {
      enabled: enabled && Boolean(projectId && workspaceId),
      silentErrorCodes: SILENT_DSW_CODES,
      refetchOnWindowFocus: false,
    },
  );
}

/** Typed `/data/findings` list (optionally filtered by source). */
export function useDswFindingsQuery(projectId: string, workspaceId: string, enabled: boolean, source?: FindingSource) {
  return useApiQuery(
    dswFindingsKey(projectId, workspaceId, source),
    async (signal) =>
      (await dswFindingsCoverageCardsCritique.listFindings(projectId, workspaceId, source, signal)).data,
    {
      enabled: enabled && Boolean(projectId && workspaceId),
      silentErrorCodes: SILENT_DSW_CODES,
      refetchOnWindowFocus: false,
    },
  );
}
