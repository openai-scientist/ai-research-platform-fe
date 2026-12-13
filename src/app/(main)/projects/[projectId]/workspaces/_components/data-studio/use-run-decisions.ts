"use client";

import { useQueries } from "@tanstack/react-query";

import { dswStepsKey } from "@/hooks/use-dsw-workflow";
import { dswStepsParamsVersions, type StepItem } from "@/lib/api/services/dsw";

import type { Decision } from "./dossier-bits";
import { actorName, type RunItem } from "./dossier-model";

const STATE_LABEL: Record<string, string> = {
  approved: "Approved",
  rejected: "Rejected",
  proposed: "Waiting for you",
  in_fold: "Folded in",
};

function words(kind: string) {
  const text = kind.replace(/[_-]+/g, " ").trim();
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function treatment(step: StepItem): Decision {
  const who = actorName(step.reviewer) ?? actorName(step.proposed_by);
  const state = STATE_LABEL[step.state] ?? step.state;
  const why = step.review_reason ? step.review_reason : step.reason ? step.reason : null;
  return {
    key: step.id,
    step: "06 Treat",
    what: words(step.kind) + (step.columns.length ? " · " + step.columns.join(", ") : ""),
    why,
    who: who ? state + " · " + who : state,
    pending: step.state === "proposed",
  };
}

/** The decisions a run recorded: its data choice, the holdout, each treatment step, and what still waits for you. */
export function runDecisions(run: RunItem, steps: readonly StepItem[] | undefined): Decision[] {
  const out: Decision[] = [];
  if (run.named) {
    out.push({
      key: run.run.id + "-choose",
      step: "01 Choose",
      what: "Used " + run.named.datasetName + " v" + run.named.versionNumber,
    });
  }
  if (run.sealed) {
    out.push({
      key: run.run.id + "-seal",
      step: "02 Intake",
      what: "Sealed a holdout",
    });
  }
  for (const step of steps ?? []) out.push(treatment(step));
  if (run.state === "waiting" && run.phase) {
    for (const text of run.open.slice(0, 2)) {
      out.push({
        key: run.run.id + "-open-" + text,
        step: String(run.phase.phase).padStart(2, "0") + " " + run.phase.title,
        what: text,
        who: "Waiting for you",
        pending: true,
      });
    }
  }
  return out;
}

/** Treatment steps per run. A run that never reached the data step answers with an error; that just means no steps. */
export function useRunSteps(projectId: string, runs: readonly RunItem[], enabled: boolean) {
  const results = useQueries({
    queries: runs.map((run) => ({
      queryKey: dswStepsKey(projectId, run.run.id),
      queryFn: async ({ signal }: { signal: AbortSignal }) =>
        (await dswStepsParamsVersions.listSteps(projectId, run.run.id, signal)).data,
      enabled: enabled && !run.loading,
      retry: false,
      staleTime: 30000,
    })),
  });
  return {
    steps: (runId: string) => results[runs.findIndex((run) => run.run.id === runId)]?.data,
    loading: results.some((result) => result.isPending && result.fetchStatus !== "idle"),
  };
}
