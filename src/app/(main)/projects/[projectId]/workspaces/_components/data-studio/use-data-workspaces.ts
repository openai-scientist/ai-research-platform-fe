"use client";

import { useMemo } from "react";

import { useQueries } from "@tanstack/react-query";

import { dataHandoffKey, dictionaryKey, shouldRetryProgressQuery } from "@/hooks/use-data-studio";
import { useWorkspacesQuery } from "@/hooks/use-workspaces-query";
import { fetchDataAsk, parseDictionary, parseHandoffSummary } from "@/lib/api/services/fetch-data-ask";
import type { ProjectWorkspace } from "@/lib/api/services/fetch-workspaces";

import { groupDataRuns } from "./data-runs";
import { type RunRecord, runRecords, useRunItems } from "./use-workspace-runs";
import { useInheritedSeals } from "./workspace-adapter";
import { hasRunWork, numberRuns, setupStateOf, statusOf, type WorkspaceSummary } from "./workspace-model";

/**
 * Group legacy Data records for the gallery. A direct management link can target
 * a specific legacy record, whose dataset must be read from that record itself.
 */
export function useDataWorkspaces(projectId: string, ownerId?: string, runId?: string | null) {
  const query = useWorkspacesQuery(projectId);
  const { homes, runsByHome, parents } = useMemo(() => {
    const items = query.data ?? [];
    const grouped = groupDataRuns(items);
    const owner = ownerId && grouped.parents.has(ownerId) ? items.find((item) => item.id === ownerId) : undefined;
    return {
      homes: owner
        ? [owner]
        : grouped.visible.filter((item) => item.kind === "data" && (!ownerId || item.id === ownerId)),
      runsByHome: grouped.runs,
      parents: grouped.parents,
    };
  }, [query.data, ownerId]);

  // The workspace's own record is always read: it carries setup (seal) state even before it holds any run work.
  const records: RunRecord[] = useMemo(
    () =>
      homes.flatMap((home) => {
        const own = runRecords(home, runsByHome.get(home.id) ?? []);
        return own.some((record) => record.legacy) ? own : [...own, { run: home, tag: "", legacy: true }];
      }),
    [homes, runsByHome],
  );
  const { runs: items, pending } = useRunItems(projectId, records, null, runId);
  const inherited = useInheritedSeals(projectId);

  const handoffs = useQueries({
    queries: homes.map((home) => {
      const scopedRunId = ownerId && home.id === ownerId ? runId : null;
      return {
        queryKey: [...dataHandoffKey(projectId, home.id), scopedRunId ?? "default"],
        queryFn: async ({ signal }: { signal: AbortSignal }) =>
          parseHandoffSummary((await fetchDataAsk.getHandoff(projectId, home.id, signal, scopedRunId)).data),
        enabled: items.some((item) => item.run.id === home.id && setupStateOf(item.progress).checked),
        retry: false,
        staleTime: 60000,
      };
    }),
  });
  const dictionaries = useQueries({
    queries: homes.map((home) => {
      const scopedRunId = ownerId && home.id === ownerId ? runId : null;
      return {
        queryKey: [...dictionaryKey(projectId, home.id), scopedRunId ?? "default"],
        queryFn: async ({ signal }: { signal: AbortSignal }) =>
          parseDictionary((await fetchDataAsk.getDictionary(projectId, home.id, signal, scopedRunId)).data),
        enabled: items.some((item) => item.run.id === home.id && setupStateOf(item.progress).checked),
        retry: shouldRetryProgressQuery,
        staleTime: 60000,
      };
    }),
  });

  const summaries: WorkspaceSummary[] = homes.map((home, index) => {
    const own = items.filter(
      (item) => item.run.id === home.id || runsByHome.get(home.id)?.some((r) => r.id === item.run.id),
    );
    const record = own.find((item) => item.legacy);
    const state = setupStateOf(record?.progress);
    const realRuns = numberRuns(own.filter((item) => !item.legacy || hasRunWork(item)));
    const inheritedFrom = inherited[home.id]?.fromName ?? null;
    const sealed = state.sealed || inheritedFrom !== null;
    const setupDone = state.checked && sealed;
    const handoff = handoffs[index].data;
    const handedOff = realRuns.filter((run) => run.handedOff).length;
    const profile = dictionaries[index].data;
    return {
      home,
      name: home.name,
      runs: realRuns,
      setupDone,
      checked: state.checked,
      sealed,
      inheritedFrom,
      status: statusOf(setupDone, realRuns),
      versionId: handoff?.platformVersionId ?? null,
      rows: handoff?.rows ?? null,
      columns: handoff?.columns ?? null,
      description: realRuns.find((run) => run.progress?.label)?.progress?.label ?? null,
      versionChip: handedOff > 0 ? `published v${handedOff}` : state.checked ? "intake v1" : null,
      profile: profile && profile.some((c) => c.missing !== null) ? profile : null,
      loading: !record || record.loading,
    };
  });

  return {
    summaries,
    parents,
    homes: homes as readonly ProjectWorkspace[],
    isPending: query.isPending || pending,
    isError: query.isError,
    refetch: query.refetch,
  };
}
