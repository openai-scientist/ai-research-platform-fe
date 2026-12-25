"use client";

import { useMemo } from "react";

import { useQuery } from "@tanstack/react-query";

import { shouldRetryApiQuery } from "@/hooks/use-api";
import { studyKeys } from "@/lib/api/query-keys";
import type { ProjectItem } from "@/lib/api/services/fetch-project";
import { fetchResearch } from "@/lib/api/services/fetch-research";
import type { WorkspaceKind } from "@/lib/api/services/fetch-workspaces";
import { stageRunUrl, stageUrl, withStageQuery } from "@/lib/projects/project-url";

import { useProjectLinks } from "../../workspaces/_components/data-studio/use-handoffs";
import { useRunRights } from "../../workspaces/_components/use-can-write";
import { nextRunOf, trailOf } from "./trail-model";

/** Which runs belong together. The links it gives are an addition to a page, so a failure stays silent. */
export function useStudies(projectId: string) {
  return useQuery({
    queryKey: studyKeys.list(projectId),
    queryFn: ({ signal }) => fetchResearch.studies(projectId, signal),
    retry: shouldRetryApiQuery,
    staleTime: 30_000,
  });
}

export function useTrail(projectId: string, kind: WorkspaceKind, runId: string) {
  const { data, isPending } = useStudies(projectId);
  const trail = useMemo(() => trailOf(data, kind, runId), [data, kind, runId]);
  return { trail, isPending };
}

const NEXT = {
  data: { kind: "question", name: "Hypothesis", start: "Start a hypothesis run" },
  question: { kind: "design", name: "Design", start: "Start a design run" },
} as const;

export interface NextStage {
  href: string;
  label: string;
  /** A run of the next stage already works on what this one handed on. */
  made: boolean;
}

/** Where a finished run leads: the run made from it, a new run with it already chosen, or the stage. */
export function useNextStage(project: ProjectItem, kind: keyof typeof NEXT, runId: string): NextStage {
  const next = NEXT[kind];
  const { canStart } = useRunRights(project);
  const { trail } = useTrail(project.id, kind, runId);
  const links = useProjectLinks(project.id);
  const run = nextRunOf(trail, kind);
  if (run) {
    return {
      href: stageRunUrl(project, run),
      label: `Open ${next.name} #${String(run.number).padStart(3, "0")}`,
      made: true,
    };
  }
  const stage = stageUrl(project, next.kind);
  // a new run can only start from what was handed on and accepted
  const accepted = links.data?.data.some(
    (link) => link.status === "accepted" && link.source?.run_id === runId && link.target?.kind === next.kind,
  );
  return canStart && accepted
    ? { href: withStageQuery(stage, { new: "1", from: runId }), label: next.start, made: false }
    : { href: stage, label: `Go to ${next.name}`, made: false };
}
