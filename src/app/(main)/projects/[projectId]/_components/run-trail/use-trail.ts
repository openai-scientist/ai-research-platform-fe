"use client";

import { useMemo } from "react";

import { useQuery } from "@tanstack/react-query";

import { shouldRetryApiQuery } from "@/hooks/use-api";
import { studyKeys } from "@/lib/api/query-keys";
import type { ProjectItem } from "@/lib/api/services/fetch-project";
import { fetchResearch } from "@/lib/api/services/fetch-research";
import type { WorkspaceKind } from "@/lib/api/services/fetch-workspaces";
import { projectUrl, stageRunUrl, stageUrl, withStageQuery } from "@/lib/projects/project-url";

import { studyUrl } from "../../report/_components/study-model";
import { isOpenLink } from "../../workspaces/_components/data-studio/handoff-link";
import { handoffNext } from "../../workspaces/_components/data-studio/handoff-next";
import { useHandingOn, useHandoffViewer, useProjectLinks } from "../../workspaces/_components/data-studio/use-handoffs";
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

/** The address of the report that tells of a run; null while there is none. */
export function useReportHref(project: ProjectItem, kind: WorkspaceKind, runId: string): string | null {
  const { trail } = useTrail(project.id, kind, runId);
  if (trail?.report) return studyUrl(project, trail.report.study, trail.report.line ?? undefined);
  return trail && trail.studyCount > 1 ? projectUrl(project, "/report") : null;
}

const NEXT = {
  data: {
    kind: "question",
    name: "Hypothesis",
    start: "Start a hypothesis run",
    about: "Turn what this data shows into a question and hypotheses you can test.",
    works: "A hypothesis run already works on this data.",
  },
  question: {
    kind: "design",
    name: "Design",
    start: "Start a design run",
    about: "Choose how to test the hypothesis on the rows kept aside.",
    works: "A design run already plans how to test it.",
  },
} as const;

export interface NextStage {
  href: string;
  label: string;
  /** One sentence over the button. */
  text: string;
  /** The run has to be handed on first: the button opens its handoff instead of the address. */
  handoff?: { waiting: boolean };
  /** A run of the next stage already works on what this one handed on. */
  made: boolean;
}

/** Where a finished run leads: the run made from it, a new run with it already chosen, its handoff, or the stage. */
export function useNextStage(
  project: ProjectItem,
  kind: keyof typeof NEXT,
  runId: string,
  finishing = false,
): NextStage {
  const next = NEXT[kind];
  const { canStart } = useRunRights(project);
  const { trail } = useTrail(project.id, kind, runId);
  const links = useProjectLinks(project.id);
  const viewer = useHandoffViewer(project.id);
  const handingOn = useHandingOn(runId) || finishing;
  const run = nextRunOf(trail, kind);
  if (run) {
    return {
      href: stageRunUrl(project, run),
      label: `Open ${next.name} #${String(run.number).padStart(3, "0")}`,
      text: next.works,
      made: true,
    };
  }
  const stage = stageUrl(project, next.kind);
  // a new run can only start from what was handed on and accepted
  const sent = links.data?.data.filter((link) => link.source?.run_id === runId && link.target?.kind === next.kind);
  const accepted = sent?.some((link) => link.status === "accepted");
  if (canStart && accepted) {
    return {
      href: withStageQuery(stage, { new: "1", from: runId }),
      label: next.start,
      text: next.about,
      made: false,
    };
  }
  // the decision that finished the run is still handing it on: nothing to press meanwhile
  if (handingOn) {
    return { href: stage, label: `Go to ${next.name}`, text: `Handing this run off to ${next.name}…`, made: false };
  }
  const handoff =
    sent && !accepted && !viewer.isPending ? handoffNext(sent.find(isOpenLink) ?? sent[0], viewer, next.name) : null;
  if (handoff) {
    return {
      href: stage,
      label: handoff.label,
      text: handoff.text,
      handoff: { waiting: handoff.waiting },
      made: false,
    };
  }
  return { href: stage, label: `Go to ${next.name}`, text: next.about, made: false };
}
