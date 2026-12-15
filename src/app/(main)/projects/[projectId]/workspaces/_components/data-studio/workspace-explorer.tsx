"use client";

import Link from "next/link";

import { cn } from "cn";
import {
  Check,
  ChevronDown,
  ChevronLeft,
  Circle,
  Database,
  Flag,
  GitBranch,
  Lock,
  Plus,
  Send,
  Settings,
  Table2,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";

import { PulseDot } from "../../../_components/run-studio/run-bits";
import { STATUS_TONE } from "../../../_components/run-studio/run-meta";
import { workspacesUrl, workspaceUrl } from "../workspace-links";
import type { RunItem } from "./dossier-model";
import { dswTone } from "./studio-tone";
import type { DerivedPhaseState, WorkflowPhaseKey } from "./workflow/types";
import type { QueuedRun } from "./workspace-adapter";
import { displayOf, RUN_PHASE_LABELS, runLine, runUrl, type WorkspaceSummary } from "./workspace-model";

export type WorkspaceView = "setup" | "first" | "run" | "runs" | "versions" | "handoffs" | "settings";

const NAV: readonly { view: WorkspaceView; label: string; icon: typeof Table2 }[] = [
  { view: "runs", label: "Run history", icon: Table2 },
  { view: "versions", label: "Versions", icon: GitBranch },
  { view: "handoffs", label: "Handoffs", icon: Send },
  { view: "settings", label: "Settings", icon: Settings },
];

const PHASE_TEXT: Record<string, string> = {
  done: "Done",
  needs_you: "Waiting for you",
  in_progress: "In progress",
  not_started: "Not started",
  blocked_by_seal: "Not started",
};

function PhaseStepper({
  states,
  active,
  onSelect,
}: {
  states: readonly DerivedPhaseState[];
  active: WorkflowPhaseKey | null;
  onSelect: (key: WorkflowPhaseKey) => void;
}) {
  const phases = states;
  const firstPendingIndex = phases.findIndex((phase) => phase.status !== "done");
  const doneCount = phases.filter((phase) => phase.status === "done").length;
  const normalized = phases.map((phase, index) => {
    const isFuture = firstPendingIndex !== -1 && index > firstPendingIndex;
    const waiting = !isFuture && phase.needsYou;
    const status = phase.status === "done" ? "done" : isFuture ? "not_started" : waiting ? "needs_you" : phase.status;
    return { phase, status };
  });
  const activeItem = normalized.find((item) => item.phase.key === active) ?? normalized[Math.max(0, firstPendingIndex)];
  const activeLabel = activeItem
    ? `${activeItem.phase.phase} · ${
        RUN_PHASE_LABELS[activeItem.phase.key as keyof typeof RUN_PHASE_LABELS] ?? activeItem.phase.title
      }`
    : "9-step workflow";

  return (
    <div className="mt-1 ml-2 pl-2">
      <Popover>
        <PopoverTrigger asChild>
          <button
            type="button"
            className="flex w-full cursor-pointer flex-col gap-1.5 rounded-lg border bg-background/70 px-2.5 py-2 text-left transition-colors hover:bg-muted/60"
          >
            <div className="flex items-center justify-between gap-2 text-[11px]">
              <span className="truncate font-medium text-foreground">{activeLabel}</span>
              <span className="inline-flex shrink-0 items-center gap-1 font-mono text-muted-foreground tabular-nums">
                {doneCount}/{phases.length} done
                <ChevronDown className="size-3" aria-hidden />
              </span>
            </div>
            <div
              role="img"
              className="flex h-1.5 w-full gap-0.5"
              aria-label={`${doneCount} of ${phases.length} steps done`}
            >
              {normalized.map(({ phase, status }) => (
                <span
                  key={phase.key}
                  className={cn(
                    "h-full flex-1 rounded-full transition-colors",
                    status === "done"
                      ? "bg-emerald-500"
                      : status === "needs_you"
                        ? "bg-amber-500"
                        : status === "in_progress"
                          ? "bg-sky-500"
                          : "bg-muted-foreground/20",
                  )}
                />
              ))}
            </div>
          </button>
        </PopoverTrigger>
        <PopoverContent side="right" align="start" className="w-64 p-2">
          <div className="flex items-center justify-between px-2 py-1.5">
            <span className="font-semibold text-xs text-foreground">9-step workflow</span>
            <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
              {doneCount} / {phases.length} done
            </span>
          </div>
          <ol aria-label="Run phases" className="flex flex-col gap-0.5">
            {normalized.map(({ phase, status }) => (
              <li key={phase.key}>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => onSelect(phase.key)}
                  aria-current={active === phase.key ? "step" : undefined}
                  className={cn(
                    "h-auto w-full justify-start gap-2 px-2 py-1.5 text-left hover:bg-muted/60",
                    active === phase.key && "bg-sky-500/12 ring-1 ring-sky-500/30 dark:bg-sky-400/15",
                  )}
                >
                  <span aria-hidden className="grid size-4 shrink-0 place-items-center">
                    {status === "done" ? (
                      <Check className="size-3.5 text-emerald-600 dark:text-emerald-400" />
                    ) : status === "needs_you" ? (
                      <PulseDot className={STATUS_TONE.waiting.dot} />
                    ) : status === "in_progress" ? (
                      <PulseDot className={STATUS_TONE.running.dot} />
                    ) : (
                      <Circle className="size-3 text-muted-foreground" />
                    )}
                  </span>
                  <span className="flex min-w-0 flex-1 items-center justify-between gap-2">
                    <span className="truncate text-xs">
                      {phase.phase} · {RUN_PHASE_LABELS[phase.key as keyof typeof RUN_PHASE_LABELS] ?? phase.title}
                    </span>
                    <span
                      className={cn(
                        "shrink-0 font-normal text-[10.5px] text-muted-foreground",
                        status === "needs_you" && dswTone.attentionIcon,
                        status === "done" && dswTone.completeIcon,
                        status === "in_progress" && dswTone.analysisIcon,
                      )}
                    >
                      {PHASE_TEXT[status] ?? "Not started"}
                    </span>
                  </span>
                </Button>
              </li>
            ))}
          </ol>
        </PopoverContent>
      </Popover>
    </div>
  );
}

/** The workspace's own navigation: needs you, runs with the open run's stepper, and the workspace views. */
export function WorkspaceExplorer({
  projectId,
  summary,
  dataset,
  view,
  openRun,
  activePhase,
  queued,
  canWrite,
  onNewRun,
  onSelectPhase,
  setupSlot,
}: {
  projectId: string;
  summary: WorkspaceSummary;
  dataset: string | null;
  view: WorkspaceView;
  openRun: RunItem | null;
  activePhase: WorkflowPhaseKey | null;
  queued: readonly QueuedRun[];
  canWrite: boolean;
  onNewRun: () => void;
  onSelectPhase: (key: WorkflowPhaseKey) => void;
  /** While setting up, the workspace contract takes the place of the run lists. */
  setupSlot?: React.ReactNode;
}) {
  const base = workspacesUrl(projectId);
  const home = workspaceUrl(projectId, summary.home.id);
  const waiting = summary.runs.filter((run) => run.state === "waiting");
  const set = summary.setupDone;
  return (
    <nav aria-label="Workspace" className="flex min-h-0 w-60 flex-1 flex-col gap-1 overflow-y-auto bg-sidebar p-2">
      <Button asChild variant="ghost" size="sm" className="justify-start text-muted-foreground">
        <Link href={base}>
          <ChevronLeft data-icon="inline-start" />
          Data workspaces
        </Link>
      </Button>
      <div className="flex items-center gap-2.5 rounded-lg px-2 py-2">
        <span className={cn("grid size-8 shrink-0 place-items-center rounded-md border", dswTone.data)}>
          <Database aria-hidden className="size-4" />
        </span>
        <span className="flex min-w-0 flex-1 flex-col">
          <b className="truncate font-medium text-sm">{summary.name}</b>
          <span className="truncate text-muted-foreground text-xs">
            {dataset ?? (set ? "Workspace dataset" : "Setup required")}
          </span>
        </span>
        {summary.sealed && (
          <Tooltip>
            <TooltipTrigger asChild>
              <span className="text-muted-foreground">
                <Lock className={`size-4 ${dswTone.completeIcon}`} aria-label="Sealed" />
              </span>
            </TooltipTrigger>
            <TooltipContent>
              {summary.inheritedFrom ? `Seal inherited from ${summary.inheritedFrom}` : "Sealed"}
            </TooltipContent>
          </Tooltip>
        )}
      </div>

      {!set ? (
        (setupSlot ?? (
          <>
            <Button
              asChild
              variant="ghost"
              size="sm"
              className={cn("justify-start", view === "setup" && dswTone.selected)}
            >
              <Link href={`${home}?view=setup`} aria-current={view === "setup" ? "page" : undefined}>
                <Circle data-icon="inline-start" />
                Setup
              </Link>
            </Button>
            <p className="px-2 text-muted-foreground text-xs">Choose the dataset and seal it to unlock runs.</p>
          </>
        ))
      ) : (
        <>
          {waiting.length > 0 && (
            <>
              <h2 className="flex items-center justify-between px-2 pt-3 font-medium text-[11px] text-muted-foreground uppercase tracking-wider">
                Needs you
                <span className="tabular-nums">{waiting.length}</span>
              </h2>
              {waiting.map((run) => (
                <Button
                  key={run.run.id}
                  asChild
                  variant="ghost"
                  size="sm"
                  className="h-auto items-start justify-start gap-2 whitespace-normal py-1.5 text-left"
                >
                  <Link href={runUrl(base, run, summary.home.id) + (run.legacy ? "&" : "?") + "decision=1"}>
                    <Flag data-icon="inline-start" className="mt-0.5 text-amber-600 dark:text-amber-400" />
                    <span className="flex min-w-0 flex-col">
                      <span className="line-clamp-3 text-[13px]">{runLine(run) ?? "A decision is waiting"}</span>
                      <span className="font-normal text-[11px] text-muted-foreground">Run {run.tag}</span>
                    </span>
                  </Link>
                </Button>
              ))}
            </>
          )}
          <h2 className="flex items-center justify-between px-2 pt-3 font-medium text-[11px] text-muted-foreground uppercase tracking-wider">
            Runs
            {canWrite && (
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button variant="ghost" size="icon-xs" aria-label="New run" onClick={onNewRun}>
                    <Plus />
                  </Button>
                </TooltipTrigger>
                <TooltipContent>New run</TooltipContent>
              </Tooltip>
            )}
          </h2>
          {summary.runs.length === 0 && queued.length === 0 && (
            <Button
              asChild
              variant="ghost"
              size="sm"
              className={cn("justify-start", view === "first" && dswTone.selected)}
            >
              <Link href={`${home}?view=first`}>Start the first run</Link>
            </Button>
          )}
          {queued.map((item) => (
            <p key={item.id} className="flex items-center gap-2 px-2 py-1.5 text-[13px] text-muted-foreground">
              <Circle aria-hidden className="size-3 shrink-0" />
              <span className="min-w-0 flex-1 truncate">{item.goal}</span>
              <span className="text-[11px]">Queued</span>
            </p>
          ))}
          {summary.runs.map((run) => {
            const open = openRun?.run.id === run.run.id && view === "run";
            const tone = STATUS_TONE[displayOf(run) === "paused" ? "paused" : displayOf(run)];
            return (
              <div key={run.run.id} className="flex flex-col">
                <Button
                  asChild
                  variant="ghost"
                  size="sm"
                  className={cn("h-auto justify-start gap-2 py-1.5", open && dswTone.selected)}
                >
                  <Link href={runUrl(base, run, summary.home.id)} aria-current={open ? "page" : undefined}>
                    <PulseDot className={tone.dot} pulse={run.state === "active" || run.state === "waiting"} />
                    <span className="font-mono text-[11px] text-muted-foreground">{run.tag}</span>
                    <span className="min-w-0 flex-1 truncate text-[13px]">{run.title}</span>
                  </Link>
                </Button>
                {open && <PhaseStepper states={run.states} active={activePhase} onSelect={onSelectPhase} />}
              </div>
            );
          })}
        </>
      )}

      {set && (
        <>
          <h2 className="px-2 pt-3 font-medium text-[11px] text-muted-foreground uppercase tracking-wider">
            Workspace
          </h2>
          {NAV.map((item) => (
            <Button
              key={item.view}
              asChild
              variant="ghost"
              size="sm"
              className={cn("justify-start", view === item.view && dswTone.selected)}
            >
              <Link href={`${home}?view=${item.view}`} aria-current={view === item.view ? "page" : undefined}>
                <item.icon
                  data-icon="inline-start"
                  className={item.view === "versions" ? dswTone.dataIcon : undefined}
                />
                {item.label}
              </Link>
            </Button>
          ))}
        </>
      )}
    </nav>
  );
}
