"use client";

import type { QueryClient } from "@tanstack/react-query";

import { useApiQuery } from "@/hooks/use-api";
import { useWorkspaceRunId } from "@/hooks/use-data-run-scope";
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
  dswEdaFeaturesPatternsOutcome,
  dswFindingsCoverageCardsCritique,
  dswHandoff,
  dswProgressPhase,
  dswStepsParamsVersions,
  dswStudioSummary,
  type FindingSource,
} from "@/lib/api/services/dsw";
import { extractRunRecipeRevision, stageRuns } from "@/lib/api/services/stage-runs";
import { ApiError } from "@/types/api";

const SILENT_DSW_CODES = [
  "DATA_REFUSED",
  "NOT_SEALED",
  "DATASET_FILE_MISSING",
  "PARENT_UNREADABLE",
  "NOT_FOUND",
  "RUN_ID_REQUIRED",
  "RUN_MISMATCH",
] as const;

/** True for a failed read that is not just "this run has nothing here yet". */
export function isDswReadFailure(error: Error | null): boolean {
  if (!error) return false;
  const waiting: readonly string[] = [...SILENT_DSW_CODES, "WORKSPACE_NOT_OPENED"];
  return !(error instanceof ApiError && waiting.includes(error.code));
}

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

export const dswStudioSummaryKey = (projectId: string, workspaceId: string) =>
  [...dswRootKey(projectId, workspaceId), "studio-summary"] as const;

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
export function useDswProgressQuery(
  projectId: string,
  workspaceId: string,
  enabled = true,
  explicitRunId?: string | null,
) {
  const studioRunId = useWorkspaceRunId(projectId, workspaceId);
  const runId = explicitRunId ?? studioRunId;
  return useApiQuery(
    [...dswProgressKey(projectId, workspaceId), runId ?? "default"],
    async (signal) => (await dswProgressPhase.getProgress(projectId, workspaceId, signal, runId)).data,
    {
      enabled: enabled && Boolean(projectId && workspaceId),
      silentErrorCodes: SILENT_DSW_CODES,
      retry: shouldRetryProgressQuery,
      refetchInterval: ({ state }) => {
        const progress = state.data;
        const critique = progress?.phases?.find((phase) => phase.key === "verify")?.critique ?? progress?.critique;
        const reviewing = critique === "running" || progress?.publication_review?.code === "REVIEW_RUNNING";
        return !state.error && reviewing ? 3000 : false;
      },
      refetchOnWindowFocus: false,
      refetchOnReconnect: (query) => !isDatasetFileMissingError(query.state.error),
    },
  );
}

/** Full typed `/data/handoff` document (dataset hashes, constraints, readiness, verification). */
export function useDswHandoffQuery(
  projectId: string,
  workspaceId: string,
  enabled: boolean,
  explicitRunId?: string | null,
) {
  const studioRunId = useWorkspaceRunId(projectId, workspaceId);
  const runId = explicitRunId ?? studioRunId;
  return useApiQuery(
    [...dswHandoffKey(projectId, workspaceId), runId ?? "default"],
    async (signal) => (await dswHandoff.getHandoff(projectId, workspaceId, signal, runId)).data,
    {
      enabled: enabled && Boolean(projectId && workspaceId),
      silentErrorCodes: SILENT_DSW_CODES,
      refetchOnWindowFocus: false,
    },
  );
}

/** Full typed `/data/dictionary` response (column meanings, source documents, extracts). */
export function useDswDictionaryQuery(
  projectId: string,
  workspaceId: string,
  enabled: boolean,
  explicitRunId?: string | null,
) {
  const studioRunId = useWorkspaceRunId(projectId, workspaceId);
  const runId = explicitRunId ?? studioRunId;
  return useApiQuery(
    [...dswDictionaryKey(projectId, workspaceId), runId ?? "default"],
    async (signal) => (await dswDictionaryContextDocuments.getDictionary(projectId, workspaceId, signal, runId)).data,
    {
      enabled: enabled && Boolean(projectId && workspaceId),
      silentErrorCodes: SILENT_DSW_CODES,
      refetchOnWindowFocus: false,
    },
  );
}

/** Full typed `/data/context` response (`DataContextItem | null`). */
export function useDswContextQuery(
  projectId: string,
  workspaceId: string,
  enabled: boolean,
  explicitRunId?: string | null,
) {
  const studioRunId = useWorkspaceRunId(projectId, workspaceId);
  const runId = explicitRunId ?? studioRunId;
  return useApiQuery(
    [...dswContextKey(projectId, workspaceId), runId ?? "default"],
    async (signal) => (await dswDictionaryContextDocuments.getContext(projectId, workspaceId, signal, runId)).data,
    {
      enabled: enabled && Boolean(projectId && workspaceId),
      silentErrorCodes: SILENT_DSW_CODES,
      refetchOnWindowFocus: false,
    },
  );
}

/** Full typed `/data/params` response (thresholds, change history, integrity bounds). */
export function useDswParamsQuery(
  projectId: string,
  workspaceId: string,
  enabled: boolean,
  explicitRunId?: string | null,
) {
  const studioRunId = useWorkspaceRunId(projectId, workspaceId);
  const runId = explicitRunId ?? studioRunId;
  return useApiQuery(
    [...dswParamsKey(projectId, workspaceId), runId ?? "default"],
    async (signal) => (await dswStepsParamsVersions.getParams(projectId, workspaceId, signal, runId)).data,
    {
      enabled: enabled && Boolean(projectId && workspaceId),
      silentErrorCodes: SILENT_DSW_CODES,
      refetchOnWindowFocus: false,
    },
  );
}

/** Typed `/data/findings` list (optionally filtered by source). */
export function useDswFindingsQuery(
  projectId: string,
  workspaceId: string,
  enabled: boolean,
  source?: FindingSource,
  explicitRunId?: string | null,
) {
  const studioRunId = useWorkspaceRunId(projectId, workspaceId);
  const runId = explicitRunId ?? studioRunId;
  return useApiQuery(
    [...dswFindingsKey(projectId, workspaceId, source), runId ?? "default"],
    async (signal) =>
      (await dswFindingsCoverageCardsCritique.listFindings(projectId, workspaceId, source, signal, runId)).data,
    {
      enabled: enabled && Boolean(projectId && workspaceId),
      silentErrorCodes: SILENT_DSW_CODES,
      refetchOnWindowFocus: false,
    },
  );
}

/** How the outcome changes along each column, in groups of rows. A picture beside the recorded links: no toast without it. */
export function useDswOutcomeShapesQuery(
  projectId: string,
  workspaceId: string,
  runId: string | null | undefined,
  enabled: boolean,
) {
  return useApiQuery(
    [...dswRootKey(projectId, workspaceId), "outcome-shapes", runId ?? "default"],
    async (signal) =>
      (await dswEdaFeaturesPatternsOutcome.getOutcomeShapes(projectId, workspaceId, signal, runId)).data,
    {
      enabled: Boolean(enabled && projectId && workspaceId),
      silentErrorCodes: [...SILENT_DSW_CODES, "WORKSPACE_NOT_OPENED"],
      refetchOnWindowFocus: false,
      staleTime: 5 * 60_000,
    },
  );
}

/** Consolidated read-only Data Studio V2 summary scoped by (projectId, workspaceId, runId). */
export function useDswStudioSummaryQuery(
  projectId: string,
  workspaceId: string,
  enabled: boolean,
  explicitRunId?: string | null,
) {
  const studioRunId = useWorkspaceRunId(projectId, workspaceId);
  const runId = explicitRunId ?? studioRunId;
  return useApiQuery(
    [...dswStudioSummaryKey(projectId, workspaceId), runId ?? "default"],
    async (signal) => (await dswStudioSummary.getSummary(projectId, workspaceId, signal, runId)).data,
    {
      enabled: Boolean(enabled && projectId && workspaceId && runId),
      silentErrorCodes: [...SILENT_DSW_CODES, "WORKSPACE_NOT_OPENED"],
      retry: false,
      refetchOnWindowFocus: false,
    },
  );
}

/**
 * Resolves the latest Working Revision number for a Data Workspace run.
 * When `runId` is known, reads `GET .../runs/{runId}?limit=1` directly so concurrent
 * active runs never trigger 409 `RUN_ID_REQUIRED` on `/datasets/.../lineage`.
 */
export function useDswWorkingRevisionQuery({
  projectId,
  workspaceId,
  datasetId,
  versionId,
  enabled,
  explicitRunId,
}: {
  projectId: string;
  workspaceId: string;
  datasetId?: string | null;
  versionId?: string | null;
  enabled: boolean;
  explicitRunId?: string | null;
}) {
  const studioRunId = useWorkspaceRunId(projectId, workspaceId);
  const runId = explicitRunId ?? studioRunId;
  const query = useApiQuery(
    [
      ...dswRootKey(projectId, workspaceId),
      "working-revision",
      runId ?? "default",
      runId ? "" : `${datasetId ?? ""}:${versionId ?? ""}`,
    ],
    async (signal): Promise<number | null> => {
      if (runId) {
        const res = await stageRuns.detail(projectId, workspaceId, runId, 0, signal, 1);
        return extractRunRecipeRevision(res.data);
      }
      if (!datasetId || !versionId) return null;
      const res = await dswHandoff.getDatasetVersionLineage(projectId, datasetId, versionId, signal);
      const match = (res.data?.workspaces ?? []).find((w) => w.workspace_id === workspaceId);
      return match?.revision ?? null;
    },
    {
      enabled: Boolean(enabled && projectId && workspaceId) && (Boolean(runId) || Boolean(datasetId && versionId)),
      silentErrorCodes: [...SILENT_DSW_CODES, "FORBIDDEN", "WORKSPACE_NOT_OPENED", "RUN_ID_REQUIRED"],
      refetchOnWindowFocus: false,
    },
  );
  return {
    revisionNumber: query.data ?? null,
    isPending: query.isPending,
    isFetching: query.isFetching,
    runId,
  };
}
