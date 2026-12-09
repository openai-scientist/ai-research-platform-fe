"use client";

import type { ReactNode } from "react";

import { cn } from "cn";
import { Check, Lock } from "lucide-react";

import { PulseDot } from "../../../../_components/run-studio/run-bits";
import { TOTAL_WORKFLOW_PHASES } from "./phase-status";
import type { DerivedPhaseState, WorkflowPhaseMeta, WorkflowPhaseStatusKind } from "./types";

const STATUS_BADGE: Record<
  WorkflowPhaseStatusKind,
  { label: string; className: string; dot?: string; pulse?: boolean }
> = {
  done: {
    label: "Done",
    className: "bg-emerald-500/12 text-emerald-700 dark:text-emerald-300",
  },
  in_progress: {
    label: "In progress",
    className: "bg-sky-500/12 text-sky-700 dark:text-sky-300",
    dot: "bg-sky-500",
    pulse: true,
  },
  needs_you: {
    label: "Needs you",
    className: "bg-amber-500/15 text-amber-800 dark:text-amber-300",
    dot: "bg-amber-500",
    pulse: true,
  },
  blocked_by_seal: {
    label: "Blocked by seal",
    className: "bg-muted text-muted-foreground",
  },
  not_started: {
    label: "Not started",
    className: "bg-muted text-muted-foreground",
  },
};

export function WorkflowStatusPill({ status, className }: { status: WorkflowPhaseStatusKind; className?: string }) {
  const tone = STATUS_BADGE[status];
  return (
    <span
      className={cn(
        "inline-flex h-6 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 font-medium text-xs",
        tone.className,
        className,
      )}
    >
      {status === "done" && <Check className="size-3" aria-hidden="true" />}
      {status === "blocked_by_seal" && <Lock className="size-3" aria-hidden="true" />}
      {tone.dot && <PulseDot className={tone.dot} pulse={tone.pulse} />}
      {tone.label}
    </span>
  );
}

/**
 * Compact scene header shared by every DSW Workflow phase.
 */
export function WorkflowSceneHeader({
  meta,
  state,
  goalOverride,
  actions,
}: {
  meta: WorkflowPhaseMeta;
  state: DerivedPhaseState;
  goalOverride?: string | null;
  actions?: ReactNode;
}) {
  const isChoose = state.key === "choose";
  const title = isChoose ? "Choose the data" : state.title || meta.title;
  const sentence = isChoose
    ? "Choose a dataset version for this workspace."
    : goalOverride?.trim() || state.goal || meta.purpose;

  return (
    <header className="grid min-w-0 grid-cols-[auto_minmax(0,1fr)_auto] items-start gap-3 border-b pb-4">
      <span className="pt-1 font-mono text-muted-foreground text-xs">
        {String(state.phase).padStart(2, "0")}/{String(TOTAL_WORKFLOW_PHASES).padStart(2, "0")}
      </span>

      <div className="min-w-0">
        <h2 className="font-semibold text-lg tracking-tight">{title}</h2>
        <p className="mt-1 max-w-[68ch] text-muted-foreground text-sm leading-relaxed">{sentence}</p>

        {state.unmetExits.length > 0 && state.status !== "done" && (
          <p className="mt-2 text-[11px] text-muted-foreground">
            <span className="font-medium">Still needed:</span> {state.unmetExits.join("; ")}
          </p>
        )}
      </div>

      <div className="flex min-w-0 flex-wrap items-center justify-end gap-2 pt-0.5">
        <WorkflowStatusPill status={state.status} />
        {actions}
      </div>
    </header>
  );
}
