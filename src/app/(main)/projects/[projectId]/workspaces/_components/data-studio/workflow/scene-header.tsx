"use client";

import type { ReactNode } from "react";

import { cn } from "cn";
import { ArrowRight, Check, FileText, Flag, Lock } from "lucide-react";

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
 * Research-run style scene header for every DSW Workflow phase:
 * `01/09 · Title · one-sentence goal from /progress · Reads → Writes chips · Status pill`.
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
  const isDone = state.status === "done";
  const isWorking = state.status === "in_progress";
  const isNeedsYou = state.status === "needs_you";

  let writesIcon = <FileText className="size-3" aria-hidden="true" />;
  if (isDone) writesIcon = <Check className="size-3" aria-hidden="true" />;
  else if (isNeedsYou) writesIcon = <Flag className="size-3" aria-hidden="true" />;

  return (
    <header className="grid min-w-0 grid-cols-[auto_minmax(0,1fr)] items-start gap-x-3.5 gap-y-2 border-b pb-3.5 sm:grid-cols-[auto_minmax(0,1fr)_auto]">
      <span className="pt-1 font-mono text-muted-foreground text-xs">
        {String(state.phase).padStart(2, "0")}/{String(TOTAL_WORKFLOW_PHASES).padStart(2, "0")}
      </span>

      <div className="min-w-0">
        <h2 className="flex min-w-0 flex-wrap items-center gap-2 font-semibold text-lg tracking-tight">
          <span>{state.title || meta.title}</span>
          {state.isCurrent && (
            <span className="inline-flex h-5 items-center rounded-md bg-muted px-1.5 font-mono font-normal text-[10px] text-muted-foreground">
              Current phase
            </span>
          )}
        </h2>

        <p className="mt-1 max-w-[68ch] text-muted-foreground text-sm leading-relaxed">
          {goalOverride?.trim() || state.goal || meta.purpose}
        </p>

        <div className="mt-2.5 flex flex-wrap items-center gap-x-2 gap-y-1.5 text-xs">
          <span className="text-muted-foreground">Reads</span>
          <span className="inline-flex h-6 items-center rounded-md bg-muted px-2 text-foreground/80">{meta.reads}</span>
          <ArrowRight className="size-3.5 text-muted-foreground" aria-hidden="true" />
          <span className="text-muted-foreground">Writes</span>
          <span
            className={cn(
              "inline-flex h-6 items-center gap-1 rounded-md border px-2 transition-colors",
              isDone && "border-emerald-500/30 bg-emerald-500/10 text-emerald-800 dark:text-emerald-300",
              isWorking && "border-sky-500/50 text-foreground",
              isNeedsYou && "border-amber-500/40 bg-amber-500/10 text-amber-900 dark:text-amber-200",
              !isDone && !isWorking && !isNeedsYou && "border-foreground/20 border-dashed text-muted-foreground",
            )}
          >
            {writesIcon}
            <span>{meta.writes}</span>
          </span>
        </div>

        {state.unmetExits.length > 0 && !isDone && (
          <p className="mt-2 text-[11.5px] text-muted-foreground">
            <span className="font-medium text-foreground/80">Still needed:</span> {state.unmetExits.join("; ")}
          </p>
        )}
      </div>

      <div className="col-start-2 flex min-w-0 flex-wrap items-center gap-2 sm:col-start-3 sm:justify-end sm:pt-0.5">
        <WorkflowStatusPill status={state.status} />
        {actions}
      </div>
    </header>
  );
}
