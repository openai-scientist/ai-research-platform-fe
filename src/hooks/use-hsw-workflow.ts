"use client";

import { type QueryClient, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

import { useApiQuery } from "@/hooks/use-api";
import { useWorkspaceRunId } from "@/hooks/use-data-run-scope";
import { hswApi, hswStudioSummaryApi } from "@/lib/api/services/hsw";
import { ApiError } from "@/types/api";

export const hswRootKey = (projectId: string, workspaceId: string) => ["hsw", projectId, workspaceId] as const;

export const invalidateHswWorkspace = async (queryClient: QueryClient, projectId: string, workspaceId: string) => {
  await queryClient.invalidateQueries({ queryKey: hswRootKey(projectId, workspaceId) });
};

/** Scope mutations only to the run selected in this workspace's studio URL or enclosing scope. */
export function useHswMutationScope(projectId: string, workspaceId: string) {
  const runId = useWorkspaceRunId(projectId, workspaceId);
  const queryClient = useQueryClient();

  const reportError = (error: unknown, fallback: string) => {
    if (error instanceof ApiError && (error.code === "RUN_MISMATCH" || error.code === "RUN_ID_REQUIRED")) {
      toast.error(error.message || "Select an active run to continue.", {
        id: error.code === "RUN_MISMATCH" ? "workspace-run-mismatch" : "workspace-run-required",
        description:
          error.code === "RUN_ID_REQUIRED"
            ? "Multiple runs are active in this workspace. Choose one run explicitly."
            : "Select an active run from the stage before trying again.",
      });
      void invalidateHswWorkspace(queryClient, projectId, workspaceId);
      void queryClient.invalidateQueries({ queryKey: ["stage-history", projectId] });
      void queryClient.invalidateQueries({ queryKey: ["stage-run-detail", projectId, workspaceId] });
      return;
    }
    toast.error(error instanceof Error && error.message ? error.message : fallback);
  };

  return { runId, reportError };
}

const SILENT_CODES = [
  "NOT_FOUND",
  "FORBIDDEN",
  "QUESTION_REFUSED",
  "REVIEW_REQUIRED",
  "NOT_A_QUESTION_WORKSPACE",
  "RUN_ID_REQUIRED",
  "RUN_MISMATCH",
] as const;

function useHswRunId(projectId: string, workspaceId: string, explicitRunId?: string | null): string | null {
  const scoped = useWorkspaceRunId(projectId, workspaceId);
  return explicitRunId ?? scoped;
}

export function useHswPhases(projectId: string, workspaceId: string, explicitRunId?: string | null, enabled = true) {
  const runId = useHswRunId(projectId, workspaceId, explicitRunId);
  return useApiQuery(
    [...hswRootKey(projectId, workspaceId), "phases", runId ?? "default"],
    async (signal) => (await hswApi.getPhases(projectId, workspaceId, signal, runId)).data,
    {
      enabled: enabled && Boolean(projectId && workspaceId),
      silentErrorCodes: SILENT_CODES,
      refetchOnWindowFocus: false,
    },
  );
}

export function useHswProgress(projectId: string, workspaceId: string, explicitRunId?: string | null, enabled = true) {
  const runId = useHswRunId(projectId, workspaceId, explicitRunId);
  return useApiQuery(
    [...hswRootKey(projectId, workspaceId), "progress", runId ?? "default"],
    async (signal) => (await hswApi.getProgress(projectId, workspaceId, signal, runId)).data,
    {
      enabled: enabled && Boolean(projectId && workspaceId),
      silentErrorCodes: SILENT_CODES,
      refetchOnWindowFocus: false,
    },
  );
}

export function useHswCanvas(projectId: string, workspaceId: string, explicitRunId?: string | null, enabled = true) {
  const runId = useHswRunId(projectId, workspaceId, explicitRunId);
  return useApiQuery(
    [...hswRootKey(projectId, workspaceId), "canvas", runId ?? "default"],
    async (signal) => (await hswApi.getCanvas(projectId, workspaceId, signal, runId)).data,
    {
      enabled: enabled && Boolean(projectId && workspaceId),
      silentErrorCodes: SILENT_CODES,
      refetchOnWindowFocus: false,
    },
  );
}

export function useHswLiterature(
  projectId: string,
  workspaceId: string,
  explicitRunId?: string | null,
  enabled = true,
) {
  const runId = useHswRunId(projectId, workspaceId, explicitRunId);
  return useApiQuery(
    [...hswRootKey(projectId, workspaceId), "literature", runId ?? "default"],
    async (signal) => (await hswApi.getLiterature(projectId, workspaceId, signal, runId)).data,
    {
      enabled: enabled && Boolean(projectId && workspaceId),
      silentErrorCodes: SILENT_CODES,
      refetchOnWindowFocus: false,
    },
  );
}

export function useHswEvidence(projectId: string, workspaceId: string, explicitRunId?: string | null, enabled = true) {
  const runId = useHswRunId(projectId, workspaceId, explicitRunId);
  return useApiQuery(
    [...hswRootKey(projectId, workspaceId), "evidence", runId ?? "default"],
    async (signal) => (await hswApi.getEvidence(projectId, workspaceId, signal, runId)).data,
    {
      enabled: enabled && Boolean(projectId && workspaceId),
      silentErrorCodes: SILENT_CODES,
      refetchOnWindowFocus: false,
    },
  );
}

export function useHswHandoff(projectId: string, workspaceId: string, explicitRunId?: string | null, enabled = true) {
  const runId = useHswRunId(projectId, workspaceId, explicitRunId);
  return useApiQuery(
    [...hswRootKey(projectId, workspaceId), "handoff", runId ?? "default"],
    async (signal) => (await hswApi.getHandoff(projectId, workspaceId, signal, runId)).data,
    {
      enabled: enabled && Boolean(projectId && workspaceId),
      silentErrorCodes: SILENT_CODES,
      refetchOnWindowFocus: false,
    },
  );
}

export const hswStudioSummaryKey = (projectId: string, workspaceId: string, runId: string | null | undefined) =>
  [...hswRootKey(projectId, workspaceId), "studio-summary", runId ?? "none"] as const;

export function useHswStudioSummary(projectId: string, workspaceId: string, explicitRunId?: string | null) {
  const runId = useHswRunId(projectId, workspaceId, explicitRunId);
  return useApiQuery(
    hswStudioSummaryKey(projectId, workspaceId, runId),
    async (signal) => {
      if (!runId) throw new Error("Run ID is required");
      return (await hswStudioSummaryApi.getSummary(projectId, workspaceId, runId, signal)).data;
    },
    {
      enabled: Boolean(projectId && workspaceId && runId),
      silentErrorCodes: SILENT_CODES,
      refetchOnWindowFocus: false,
      retry: (failureCount, error) => {
        if (error instanceof ApiError && (error.code === "RUN_MISMATCH" || error.code === "RUN_ID_REQUIRED")) {
          return false;
        }
        return failureCount < 1;
      },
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
