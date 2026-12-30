"use client";

import { useCallback } from "react";

import { useQueries } from "@tanstack/react-query";

import { dswAgentChat } from "@/lib/api/services/dsw/agent-chat";
import { type ExecutionPhases, type ExecutionState, fetchExecution } from "@/lib/api/services/fetch-execution";
import type { StageRun } from "@/lib/api/services/stage-runs";

import { type Now, whatNow } from "./execution-model";

const REFRESH = 30_000;

/** Where each open run of Execution stands, read as the studio reads it, so a list never says otherwise. */
export function useOpenExecutions<Run extends Pick<StageRun, "id" | "status" | "workspace">>(
  projectId: string,
  runs: readonly Run[],
) {
  const open = runs.filter((run) => run.workspace.kind === "execution" && run.status === "running");
  const queries = useQueries({
    queries: open.flatMap((run) => {
      const key = ["execution", projectId, run.workspace.id, run.id];
      const shared = { refetchInterval: REFRESH, retry: false };
      return [
        {
          ...shared,
          queryKey: [...key, "state"],
          queryFn: ({ signal }: { signal: AbortSignal }): Promise<unknown> =>
            fetchExecution.state(projectId, run.workspace.id, run.id, signal),
        },
        {
          ...shared,
          queryKey: [...key, "phases"],
          queryFn: ({ signal }: { signal: AbortSignal }): Promise<unknown> =>
            fetchExecution.phases(projectId, run.workspace.id, run.id, signal),
        },
        {
          ...shared,
          queryKey: [...key, "sessions"],
          queryFn: ({ signal }: { signal: AbortSignal }): Promise<unknown> =>
            dswAgentChat.listSessions(projectId, run.workspace.id, signal, run.id),
        },
      ];
    }),
  });

  const found = open.map((run, index): { run: Run; now: Now | null } => {
    const [state, phases, sessions] = queries.slice(index * 3, index * 3 + 3);
    if (!state?.data) return { run, now: null };
    return {
      run,
      now: whatNow({
        state: state.data as ExecutionState,
        phases: phases?.data as ExecutionPhases | undefined,
        finished: false,
        sessions: ((sessions?.data ?? []) as { status: string }[]).map((session) => session.status),
      }),
    };
  });
  const refetch = useCallback(() => Promise.all(queries.map((query) => query.refetch())), [queries]);
  return { runs: found, isPending: queries.some((query) => query.isPending), refetch };
}
