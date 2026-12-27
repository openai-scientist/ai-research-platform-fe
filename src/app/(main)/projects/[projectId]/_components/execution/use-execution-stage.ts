"use client";

import { useEffect } from "react";

import { useQueries } from "@tanstack/react-query";
import { toast } from "sonner";

import { type ExecutionRun, fetchExecution } from "@/lib/api/services/fetch-execution";
import type { StageRun } from "@/lib/api/services/stage-runs";

import { isOpenLink } from "../../workspaces/_components/data-studio/handoff-link";
import { useProjectLinks } from "../../workspaces/_components/data-studio/use-handoffs";
import { readyLinks } from "./execution-model";
import { useHandedDesigns } from "./use-handed-designs";

/** What the Execution stage page adds to its runs: the handoffs ready to start, and each run's input and progress. */
export function useExecutionStage({
  enabled,
  projectId,
  workspaceId,
  runs,
  shown,
}: {
  enabled: boolean;
  projectId: string;
  workspaceId: string;
  /** Every run of the stage. */
  runs: StageRun[];
  /** The runs on screen: their progress is read. */
  shown: StageRun[];
}) {
  const links = useProjectLinks(enabled ? projectId : "");
  useEffect(() => {
    if (links.error) toast.error(links.error.message || "Could not load the handoffs.", { id: "handoff-links-error" });
  }, [links.error]);
  const all = enabled ? (links.data?.data ?? []) : [];
  const linkOf = (run: StageRun) => all.find((l) => l.id === (run as ExecutionRun).lineage?.link?.id);
  const handed = useHandedDesigns(projectId, enabled ? shown.map(linkOf) : []);
  const phases = useQueries({
    queries: (enabled ? shown : []).map((run) => ({
      queryKey: ["execution", projectId, run.workspace_id, run.id, "phases"],
      queryFn: ({ signal }: { signal: AbortSignal }) =>
        fetchExecution.phases(projectId, run.workspace_id, run.id, signal),
      refetchInterval: run.status === "running" ? 15_000 : false,
      retry: false,
    })),
  });

  return {
    ready: enabled && links.data ? readyLinks(all, runs as ExecutionRun[], workspaceId) : [],
    /** Handed off to this stage and not accepted yet. */
    waiting: all.filter((l) => isOpenLink(l) && l.target?.workspace_id === workspaceId),
    isPending: enabled && links.isPending,
    of: (run: StageRun) => {
      const i = shown.findIndex((r) => r.id === run.id);
      return {
        handed: i < 0 ? undefined : handed[i],
        phases: i < 0 ? undefined : phases[i]?.data,
        loading: i >= 0 && Boolean(phases[i]?.isPending),
      };
    },
  };
}
