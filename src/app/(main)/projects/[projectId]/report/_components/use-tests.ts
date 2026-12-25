"use client";

import { useQueries } from "@tanstack/react-query";

import { type ExecutionContents, type ExecutionState, fetchExecution } from "@/lib/api/services/fetch-execution";
import type { StudyRun } from "@/lib/api/services/fetch-research";

export interface TestRead {
  pending: boolean;
  failed: boolean;
  state: ExecutionState | undefined;
  contents: ExecutionContents | undefined;
}

/** What each execution run found, by run. `inFull`: with the plan, which names what was compared. */
export function useTests(projectId: string, runs: readonly StudyRun[], inFull = false): Map<string, TestRead> {
  const shared = { staleTime: 60_000, retry: false };
  const states = useQueries({
    queries: runs.map((run) => ({
      ...shared,
      queryKey: ["execution", projectId, run.workspace.id, run.id, "state"],
      queryFn: ({ signal }: { signal: AbortSignal }) =>
        fetchExecution.state(projectId, run.workspace.id, run.id, signal),
    })),
  });
  const contents = useQueries({
    queries: runs.map((run, i) => ({
      ...shared,
      queryKey: ["execution", projectId, run.workspace.id, run.id, "contents"],
      queryFn: ({ signal }: { signal: AbortSignal }) =>
        fetchExecution.contents(projectId, run.workspace.id, run.id, signal),
      enabled: inFull && Boolean(states[i].data?.family),
    })),
  });
  return new Map(
    runs.map((run, i) => [
      run.id,
      {
        pending: states[i].isPending || (inFull && contents[i].isLoading),
        failed: states[i].isError,
        state: states[i].data,
        contents: contents[i].data,
      },
    ]),
  );
}
