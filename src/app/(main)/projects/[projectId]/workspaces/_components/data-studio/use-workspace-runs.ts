"use client";

import { useQueries } from "@tanstack/react-query";

import { dataHandoffKey, shouldRetryProgressQuery } from "@/hooks/use-data-studio";
import { dswProgressKey } from "@/hooks/use-dsw-workflow";
import { dswProgressPhase } from "@/lib/api/services/dsw";
import { fetchDataAsk, parseHandoffSummary } from "@/lib/api/services/fetch-data-ask";
import type { ProjectWorkspace } from "@/lib/api/services/fetch-workspaces";

import { runTag } from "./data-runs";
import { parseRunDataset, type RunItem, type RunState } from "./dossier-model";
import { deriveHeaderPhaseSummary } from "./timeline-reducer";

export interface RunRecord {
  run: ProjectWorkspace;
  tag: string;
  legacy: boolean;
}

/** The run records of one workspace, newest first; a workspace that predates runs keeps its own record as the oldest. */
export function runRecords(workspace: ProjectWorkspace, runs: readonly ProjectWorkspace[]): RunRecord[] {
  const history = runs.map((run, index) => ({ run, tag: runTag(workspace, index), legacy: false })).reverse();
  // Creation itself writes the first record. Keep pre-Home work reachable.
  if (workspace.last_seq > 1) history.push({ run: workspace, tag: runTag(workspace, -1), legacy: true });
  return history;
}

/** Every run of a workspace, newest first, with its progress and the dataset version it started from. */
export function useWorkspaceRuns({
  projectId,
  workspace,
  runs,
  hideId,
}: {
  projectId: string;
  workspace: ProjectWorkspace;
  runs: readonly ProjectWorkspace[];
  /** A run being created right now, not shown until it is ready. */
  hideId: string | null;
}) {
  return useRunItems(projectId, runRecords(workspace, runs), hideId);
}

const SILENT_RUN_QUERY_CODES = [
  "DATA_REFUSED",
  "NOT_SEALED",
  "DATASET_FILE_MISSING",
  "PARENT_UNREADABLE",
  "NOT_FOUND",
  "WORKSPACE_NOT_OPENED",
  "RUN_ID_REQUIRED",
  "RUN_MISMATCH",
] as const;

/** Progress and source version for a flat list of run records. */
export function useRunItems(
  projectId: string,
  history: readonly RunRecord[],
  hideId: string | null,
  runId?: string | null,
) {
  const progress = useQueries({
    queries: history.map(({ run }) => ({
      queryKey: [...dswProgressKey(projectId, run.id), runId ?? "default"],
      queryFn: async ({ signal }: { signal: AbortSignal }) =>
        (await dswProgressPhase.getProgress(projectId, run.id, signal, runId)).data,
      retry: shouldRetryProgressQuery,
      staleTime: 15000,
      meta: { silentErrorCodes: SILENT_RUN_QUERY_CODES },
    })),
  });
  const sources = useQueries({
    queries: history.map(({ run }, index) => ({
      queryKey: [...dataHandoffKey(projectId, run.id), runId ?? "default"],
      queryFn: async ({ signal }: { signal: AbortSignal }) =>
        parseHandoffSummary((await fetchDataAsk.getHandoff(projectId, run.id, signal, runId)).data),
      // The handoff names the source dataset version as soon as checks have run, long before a clean version exists.
      enabled: Boolean(progress[index]?.data?.phases?.some((p) => p.key === "choose" && p.state === "done")),
      retry: false,
      staleTime: 60000,
      meta: { silentErrorCodes: SILENT_RUN_QUERY_CODES },
    })),
  });
  const items: RunItem[] = history
    .map((item, index): RunItem => {
      const result = progress[index];
      const summary = deriveHeaderPhaseSummary(result.data);
      const done = summary.totalCount > 0 && summary.doneCount === summary.totalCount;
      const phase = result.data?.phases?.length
        ? summary.states.find((state) => state.key === summary.currentPhase)
        : undefined;
      const needsYou = summary.states.some((state) => state.status === "needs_you");
      const state: RunState = !result.data?.phases?.length
        ? "unknown"
        : done
          ? "done"
          : needsYou
            ? "waiting"
            : "active";
      const number = phase ? String(phase.phase).padStart(2, "0") + " " + phase.title : "";
      const phases = result.data?.phases ?? [];
      return {
        run: item.run,
        tag: item.tag,
        title: item.legacy ? "Initial data preparation" : item.run.name,
        legacy: item.legacy,
        state,
        loading: result.isPending,
        states: result.data ? summary.states : [],
        phase,
        phaseText: !result.data ? "" : done ? "Completed" : number || "Choose",
        action: done ? "View" : result.data?.clean_version ? "Resume" : "Open",
        progress: result.data,
        handedOff: phases.some((p) => p.key === "handoff" && (p.published === true || p.state === "done")),
        verified:
          phases.some((p) => p.key === "verify" && p.state === "done") || result.data?.verification?.clean === true,
        sealed: phases.some((p) => p.key === "intake" && p.sealed === true),
        open: phase && state !== "done" ? phase.unmetExits : [],
        versionId: sources[index].data?.platformVersionId,
        named: parseRunDataset(item.run.name),
      };
    })
    .filter(({ run }) => run.id !== hideId);
  return {
    runs: items,
    /** True until every run's progress has answered once. */
    pending: progress.some((result) => result.isPending),
  };
}
