"use client";

import { useState } from "react";

import Link from "next/link";
import { useRouter } from "next/navigation";

import { cn } from "cn";
import { ChevronDown, Circle, Database, Flag, GitBranch, Lock, Plus, Send, Settings, Table2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { projectRefOf } from "@/lib/projects/project-ref";
import { workspacesUrl, workspaceUrl } from "@/lib/projects/project-url";

import { PulseDot } from "../../../_components/run-studio/run-bits";
import { STATUS_TONE } from "../../../_components/run-studio/run-meta";
import { dataSteps, StudioSteps } from "../studio-steps";
import type { RunItem } from "./dossier-model";
import { dswTone } from "./studio-tone";
import type { DerivedPhaseState, WorkflowPhaseKey } from "./workflow/types";
import type { QueuedRun } from "./workspace-adapter";
import { displayOf, landingRun, runLine, runUrl, type WorkspaceSummary } from "./workspace-model";

export type WorkspaceView = "setup" | "first" | "run" | "runs" | "versions" | "handoffs" | "settings";

const NAV: readonly { view: WorkspaceView; label: string; icon: typeof Table2 }[] = [
  { view: "runs", label: "Run history", icon: Table2 },
  { view: "versions", label: "Versions", icon: GitBranch },
  { view: "handoffs", label: "Handoffs", icon: Send },
  { view: "settings", label: "Settings", icon: Settings },
];

/** Unified Data Studio sidebar: workspace header & run switcher on top, 9-step journey in the middle, workspace views pinned below. */
export function WorkspaceExplorer({
  projectId,
  summary,
  dataset,
  view,
  openRun,
  activePhase,
  phaseStates,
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
  phaseStates?: readonly DerivedPhaseState[];
  queued: readonly QueuedRun[];
  canWrite: boolean;
  onNewRun: () => void;
  onSelectPhase?: (key: WorkflowPhaseKey) => void;
  /** While setting up, the workspace contract takes the place of the run lists. */
  setupSlot?: React.ReactNode;
}) {
  const router = useRouter();
  const [runsExpanded, setRunsExpanded] = useState(false);

  const base = workspacesUrl(projectRefOf(projectId));
  const home = workspaceUrl(projectRefOf(projectId), summary.home.id);
  // The open run says it waits in its header, steps and sidebar; only the others need a link here.
  const waiting = summary.runs.filter((run) => run.state === "waiting" && run.run.id !== openRun?.run.id);
  const set = summary.setupDone;
  const targetRun = openRun ?? landingRun(summary.runs);
  const hasMultipleRuns = summary.runs.length + queued.length > 1;

  const handleSelectStep = (key: WorkflowPhaseKey) => {
    if ((view === "run" || view === "setup") && onSelectPhase) {
      onSelectPhase(key);
      return;
    }
    if (!targetRun) return;
    const href = runUrl(base, targetRun, summary.home.id);
    router.push(`${href}${targetRun.legacy ? "&" : "?"}phase=${key}`);
  };

  const resolvedStates = (view === "run" || view === "setup") && phaseStates ? phaseStates : targetRun?.states;

  return (
    <nav aria-label="Workspace" className="flex min-h-0 w-[15.5rem] flex-1 flex-col bg-sidebar">
      {/* Top: Workspace identity + Active Run switcher + Waiting decision cue */}
      <div className="flex shrink-0 flex-col gap-1.5 border-b border-border/70 px-2 pt-2.5 pb-2.5">
        <div className="flex items-center gap-2 rounded-lg px-1.5 py-1">
          <span className={cn("grid size-7 shrink-0 place-items-center rounded-md border", dswTone.data)}>
            <Database aria-hidden className="size-3.5" />
          </span>
          <span className="flex min-w-0 flex-1 flex-col">
            <b className="truncate font-semibold text-[13px] leading-tight">{summary.name}</b>
            <span className="truncate text-[11px] text-muted-foreground">
              {dataset ?? (set ? "Workspace dataset" : "Setup required")}
            </span>
          </span>
          {summary.sealed && (
            <Tooltip>
              <TooltipTrigger asChild>
                <span className="shrink-0 text-muted-foreground">
                  <Lock className={`size-3.5 ${dswTone.completeIcon}`} aria-label="Sealed" />
                </span>
              </TooltipTrigger>
              <TooltipContent>
                {summary.inheritedFrom ? `Seal inherited from ${summary.inheritedFrom}` : "Holdout sealed"}
              </TooltipContent>
            </Tooltip>
          )}
        </div>

        {/* Compact Run Switcher (when setup is done and at least one run exists) */}
        {set && targetRun && (
          <div className="flex flex-col gap-1 pt-0.5">
            <div className="flex items-center gap-1">
              <Button
                asChild
                variant="ghost"
                size="xs"
                className={cn(
                  "h-7 min-w-0 flex-1 justify-start gap-1.5 rounded-md border px-2 text-xs",
                  view === "run"
                    ? "border-border/80 bg-background/80 text-foreground shadow-2xs"
                    : "border-transparent bg-secondary/50 text-muted-foreground hover:text-foreground",
                )}
              >
                <Link
                  href={runUrl(base, targetRun, summary.home.id)}
                  aria-current={view === "run" ? "page" : undefined}
                >
                  <PulseDot
                    className={
                      view === "run" && phaseStates?.some((s) => s.status === "in_progress")
                        ? STATUS_TONE.running.dot
                        : STATUS_TONE[displayOf(targetRun) === "paused" ? "paused" : displayOf(targetRun)].dot
                    }
                    pulse={
                      (view === "run" && phaseStates?.some((s) => s.status === "in_progress")) ||
                      targetRun.state === "active" ||
                      targetRun.state === "waiting"
                    }
                  />
                  <span className="shrink-0 font-mono text-[10.5px] text-muted-foreground">{targetRun.tag}</span>
                  <span className="min-w-0 flex-1 truncate font-medium">{targetRun.title}</span>
                </Link>
              </Button>

              {hasMultipleRuns && (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-xs"
                      aria-expanded={runsExpanded}
                      aria-label={runsExpanded ? "Hide other runs" : "Switch run"}
                      onClick={() => setRunsExpanded((prev) => !prev)}
                      className="size-7 shrink-0 text-muted-foreground hover:text-foreground"
                    >
                      <ChevronDown className={cn("size-3.5 transition-transform", runsExpanded && "rotate-180")} />
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent>Switch run ({summary.runs.length + queued.length})</TooltipContent>
                </Tooltip>
              )}

              {canWrite && (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-xs"
                      aria-label="New run"
                      onClick={onNewRun}
                      className="size-7 shrink-0 text-muted-foreground hover:text-foreground"
                    >
                      <Plus className="size-3.5" />
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent>New run</TooltipContent>
                </Tooltip>
              )}
            </div>

            {hasMultipleRuns && runsExpanded && (
              <div className="flex max-h-36 flex-col gap-0.5 overflow-y-auto rounded-md border border-border/60 bg-background/60 p-1">
                {queued.map((item) => (
                  <p
                    key={item.id}
                    className="flex items-center gap-1.5 px-1.5 py-1 text-[11.5px] text-muted-foreground"
                  >
                    <Circle aria-hidden className="size-2.5 shrink-0" />
                    <span className="min-w-0 flex-1 truncate">{item.goal}</span>
                    <span className="font-mono text-[10px]">Queued</span>
                  </p>
                ))}
                {summary.runs.map((run) => {
                  const isCurrent = targetRun.run.id === run.run.id && view === "run";
                  const tone = STATUS_TONE[displayOf(run) === "paused" ? "paused" : displayOf(run)];
                  return (
                    <Button
                      key={run.run.id}
                      asChild
                      variant="ghost"
                      size="xs"
                      className={cn("h-6.5 justify-start gap-1.5 px-1.5 text-xs", isCurrent && dswTone.selected)}
                    >
                      <Link
                        href={runUrl(base, run, summary.home.id)}
                        onClick={() => setRunsExpanded(false)}
                        aria-current={isCurrent ? "page" : undefined}
                      >
                        <PulseDot className={tone.dot} pulse={run.state === "active" || run.state === "waiting"} />
                        <span className="font-mono text-[10.5px] text-muted-foreground">{run.tag}</span>
                        <span className="min-w-0 flex-1 truncate">{run.title}</span>
                      </Link>
                    </Button>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* Compact Needs-you alert chip (single slim line to preserve vertical space) */}
        {set && waiting.length > 0 && (
          <div className="flex flex-col gap-1">
            {waiting.map((run) => {
              const prompt = runLine(run) ?? "Decision waiting";
              return (
                <Link
                  key={run.run.id}
                  title={`${prompt} (Run ${run.tag})`}
                  href={runUrl(base, run, summary.home.id) + (run.legacy ? "&" : "?") + "decision=1"}
                  className="flex items-center gap-1.5 rounded-md border border-amber-500/30 bg-amber-500/8 px-2 py-1 text-left text-amber-900 transition-colors hover:bg-amber-500/14 dark:border-amber-400/30 dark:text-amber-200"
                >
                  <Flag aria-hidden className="size-3 shrink-0 text-amber-600 dark:text-amber-400" />
                  <span className="min-w-0 flex-1 truncate font-medium text-[11px]">{prompt}</span>
                  <span className="shrink-0 font-mono text-[10px] text-amber-700/80 dark:text-amber-300/80">
                    {run.tag}
                  </span>
                </Link>
              );
            })}
          </div>
        )}
      </div>

      {/* Middle: Live 9-step foldable journey (shared across Setup and Run) */}
      <div className="min-h-0 flex-1 overflow-y-auto">
        {resolvedStates ? (
          <StudioSteps
            foldable
            compact
            steps={dataSteps(resolvedStates)}
            active={view === "run" || view === "setup" ? activePhase : null}
            onSelect={handleSelectStep}
          />
        ) : !set ? (
          (setupSlot ?? (
            <div className="flex flex-col gap-1 p-2">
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
            </div>
          ))
        ) : (
          <div className="flex flex-col gap-1 p-2">
            <Button
              asChild
              variant="ghost"
              size="sm"
              className={cn("justify-start", view === "first" && dswTone.selected)}
            >
              <Link href={`${home}?view=first`}>Start the first run</Link>
            </Button>
          </div>
        )}
      </div>

      {/* Bottom: Workspace navigation stacked vertically */}
      {set && (
        <div className="flex shrink-0 flex-col gap-0.5 border-t border-border/70 px-2 py-2.5">
          <h2 className="px-2 pb-1 font-medium text-[10.5px] text-muted-foreground uppercase tracking-wider">
            Workspace
          </h2>
          {NAV.map((item) => (
            <Button
              key={item.view}
              asChild
              variant="ghost"
              size="sm"
              className={cn(
                "h-8 justify-start gap-2.5 px-2 font-medium text-[13px]",
                view === item.view ? dswTone.selected : "text-muted-foreground hover:text-foreground",
              )}
            >
              <Link href={`${home}?view=${item.view}`} aria-current={view === item.view ? "page" : undefined}>
                <item.icon
                  data-icon="inline-start"
                  className={cn("size-4 shrink-0", item.view === "versions" && dswTone.dataIcon)}
                />
                {item.label}
              </Link>
            </Button>
          ))}
        </div>
      )}
    </nav>
  );
}
