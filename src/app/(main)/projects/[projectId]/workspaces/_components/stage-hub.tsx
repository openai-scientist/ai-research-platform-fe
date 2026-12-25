"use client";

import { useEffect, useRef, useState } from "react";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";

import { useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { cn } from "cn";
import {
  ArrowRight,
  BookOpen,
  Calendar,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Database,
  GitBranch,
  GitMerge,
  Layers,
  LayoutGrid,
  Lightbulb,
  List,
  Play,
  Plus,
  Search,
  Send,
  Settings,
  Sparkles,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { dswRootKey } from "@/hooks/use-dsw-workflow";
import { hswRootKey } from "@/hooks/use-hsw-workflow";
import {
  type AgentSessionItem,
  type DataProgressResponse,
  dswAgentChat,
  dswProgressPhase,
} from "@/lib/api/services/dsw";
import type { ExecutionPhases } from "@/lib/api/services/fetch-execution";
import type { ProjectItem } from "@/lib/api/services/fetch-project";
import {
  defaultStageWorkspace,
  type ProjectWorkspace,
  WORKSPACE_KIND_INFO,
  type WorkspaceKind,
} from "@/lib/api/services/fetch-workspaces";
import { type HswPhasesResponse, hswApi, type WorkspaceRunRecord } from "@/lib/api/services/hsw";
import { type RunDataset, type StageRun, stageRuns } from "@/lib/api/services/stage-runs";
import { projectRefOf } from "@/lib/projects/project-ref";
import { stageRunUrl, stageUrl, withStageQuery, workspaceUrl } from "@/lib/projects/project-url";

import { openRunState, STEP_COPY } from "../../_components/execution/execution-model";
import { ReadyToStart } from "../../_components/execution/ready-to-start";
import { useExecutionStage } from "../../_components/execution/use-execution-stage";
import type { HandedDesign } from "../../_components/execution/use-handed-designs";
import { useOpenExecutions } from "../../_components/execution/use-open-executions";
import { RunStarter } from "../../_components/run-starter";
import { deriveAllPhaseStatuses, WORKFLOW_PHASES } from "./data-studio/workflow/phase-status";
import { StageManagement } from "./stage-management";
import { StartRunDialog } from "./start-run-dialog";
import { useCanWrite } from "./use-can-write";

const numFmt = new Intl.NumberFormat("en-US");
const PAGE_SIZE = 5;
const RUNS_VIEW_STORAGE_KEY = "openai-scientist.stage-runs.view.v2";
type RunViewMode = "list" | "card";
const SILENT_PROGRESS_CODES = ["NO_PHASES", "WORKSPACE_NOT_OPENED", "NOT_FOUND", "FORBIDDEN", "DATA_REFUSED"] as const;

function formatRunNumber(number: number): string {
  return `#${String(number).padStart(3, "0")}`;
}

function dateLabel(value: string | null | undefined): string {
  if (!value) return "Date unavailable";
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? "Date unavailable"
    : date.toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric" });
}

function statusMeta(
  status: string,
  waitingGate = false,
  paused = false,
  waitingLabel = "Needs review",
): { label: string; badgeClass: string; dotClass: string; pulse?: boolean; pulseClass?: string } {
  if (status === "running" && waitingGate) {
    return {
      label: waitingLabel,
      badgeClass: "border-amber-500/40 bg-amber-500/12 text-amber-900 dark:border-amber-400/40 dark:text-amber-200",
      dotClass: "bg-amber-500",
      pulse: true,
      pulseClass: "bg-amber-500",
    };
  }
  if (status === "running" && paused) {
    return {
      label: "Paused",
      badgeClass: "border-border bg-muted/70 text-muted-foreground",
      dotClass: "bg-muted-foreground/60",
    };
  }
  if (status === "running") {
    return {
      label: "Active",
      badgeClass: "border-sky-500/30 bg-sky-500/10 text-sky-800 dark:border-sky-400/30 dark:text-sky-300",
      dotClass: "bg-sky-500",
      pulse: true,
      pulseClass: "bg-sky-500",
    };
  }
  if (status === "completed") {
    return {
      label: "Completed",
      badgeClass:
        "border-emerald-600/30 bg-emerald-500/10 text-emerald-800 dark:border-emerald-400/30 dark:text-emerald-300",
      dotClass: "bg-emerald-500",
    };
  }
  if (status === "failed") {
    return {
      label: "Failed",
      badgeClass: "border-rose-500/35 bg-rose-500/10 text-rose-800 dark:border-rose-400/35 dark:text-rose-300",
      dotClass: "bg-rose-500",
    };
  }
  if (status === "stopped") {
    return {
      label: "Stopped",
      badgeClass: "border-amber-500/35 bg-amber-500/10 text-amber-900 dark:border-amber-400/35 dark:text-amber-200",
      dotClass: "bg-amber-500",
    };
  }
  if (status === "abandoned") {
    return {
      label: "Abandoned",
      badgeClass: "border-border bg-muted/60 text-muted-foreground",
      dotClass: "bg-muted-foreground/60",
    };
  }
  const formatted = status.replaceAll("_", " ");
  return {
    label: formatted.charAt(0).toUpperCase() + formatted.slice(1),
    badgeClass: "border-border bg-muted/60 text-muted-foreground",
    dotClass: "bg-muted-foreground/60",
  };
}

type RunFilter = "all" | "active" | "completed" | "ended";

interface RunProgressSegment {
  key: string;
  label: string;
  tone: "done" | "active" | "attention" | "paused" | "failed" | "idle";
}

interface RunProgressInfo {
  label: string;
  counter: string;
  completed: boolean;
  waitingGate: boolean;
  paused: boolean;
  failed?: boolean;
  /** What the run waits for, where "Needs review" does not say it. */
  waitingLabel?: string;
  segments: RunProgressSegment[];
}

function deriveSessionGateState(sessions?: AgentSessionItem[] | null): {
  waitingApproval: boolean;
  activeTurn: boolean;
  knownIdle: boolean;
} {
  if (!sessions) return { waitingApproval: false, activeTurn: false, knownIdle: false };
  const working = sessions.filter((s) => s.role !== "tutor" && s.role !== "critic");
  const waitingApproval = working.some((s) => s.status === "waiting_approval");
  const activeTurn = working.some((s) => s.status === "running");
  const knownIdle = !waitingApproval && !activeTurn;
  return { waitingApproval, activeTurn, knownIdle };
}

/** Five steps, as the Execution phases answer them. */
function deriveExecutionProgress(
  run: StageRun,
  phases: ExecutionPhases | undefined,
  state: ReturnType<typeof openRunState> | undefined,
): RunProgressInfo {
  // as in the studio, a step that does not apply to this run is not counted
  const list = (phases?.phases ?? []).filter((p) => p.state !== "not_applicable");
  const past = (i: number) => list[i]?.state === "done";
  const done = list.filter((_, i) => past(i)).length;
  const total = list.length || 5;
  const current = list.find((p) => p.key === phases?.current);
  const failed = run.status === "failed";
  const allDone = list.length > 0 && done === total;
  let label = "Not read yet";
  if (run.status === "stopped") label = "Stopped";
  else if (failed) label = "Run failed";
  else if (state?.ready) label = "Only finishing the run is left";
  else if (allDone) label = `All ${total} steps complete`;
  else if (current) label = `Step ${list.indexOf(current) + 1} · ${STEP_COPY[current.key].label}`;
  return {
    label,
    counter: list.length ? `${done}/${total}` : "—/5",
    completed: allDone,
    waitingGate: run.status === "running" && Boolean(state?.yours),
    waitingLabel: state?.label,
    paused: false,
    failed,
    segments: Array.from({ length: total }, (_, i) => ({
      key: list[i]?.key ?? `execution-${i + 1}`,
      label: list[i] ? STEP_COPY[list[i].key].label : `Step ${i + 1}`,
      tone: past(i)
        ? "done"
        : run.status === "running" && list[i]?.key === phases?.current
          ? state?.yours
            ? "attention"
            : "active"
          : "idle",
    })),
  };
}

/** A run of Execution reads a handed design, not a dataset. */
function HandedInput({ handed }: { handed: HandedDesign | undefined }) {
  const design = handed?.designs[0];
  if (!design) return <span className="text-muted-foreground text-xs">A handed design</span>;
  const facts = [
    `Version ${design.version}`,
    handed.designRun && `design run #${String(handed.designRun).padStart(3, "0")}`,
    handed.rows && `${numFmt.format(handed.rows)} rows`,
  ].filter(Boolean);
  return (
    <div className="flex min-w-0 flex-col gap-0.5">
      <span className="truncate font-medium text-foreground text-xs" title={design.title}>
        {design.title}
      </span>
      <span className="truncate font-mono text-[10.5px] text-muted-foreground">{facts.join(" · ")}</span>
    </div>
  );
}

function deriveRunProgress(
  run: StageRun,
  dswProgress?: DataProgressResponse,
  hswPhases?: HswPhasesResponse,
  sessions?: AgentSessionItem[] | null,
  executionPhases?: ExecutionPhases,
  executionState?: ReturnType<typeof openRunState>,
): RunProgressInfo {
  const kind = run.workspace.kind;
  if (kind === "execution") return deriveExecutionProgress(run, executionPhases, executionState);
  const isCompleted = run.status === "completed";
  const isRunning = run.status === "running";
  const { waitingApproval, activeTurn, knownIdle } = deriveSessionGateState(sessions);

  if (kind === "data") {
    if (isCompleted) {
      return {
        label: "All 9 steps complete",
        counter: "9/9",
        completed: true,
        waitingGate: false,
        paused: false,
        segments: Array.from({ length: 9 }, (_, idx) => ({
          key: `dsw-done-${idx + 1}`,
          label: `Step ${idx + 1}`,
          tone: "done" as const,
        })),
      };
    }
    if (isRunning && dswProgress && dswProgress.phases.length > 0) {
      const states = deriveAllPhaseStatuses(dswProgress);
      const doneCount = states.filter((s) => s.status === "done").length;
      const current = states.find((s) => s.isCurrent) ?? states.find((s) => s.status !== "done") ?? states[0];
      const allDone = doneCount >= states.length;
      const hasGate = !allDone && (waitingApproval || (!activeTurn && Boolean(current?.needsYou)));
      const isPaused = !allDone && !hasGate && knownIdle;
      return {
        label: allDone ? "All 9 steps complete" : `Step ${current?.phase ?? 1} · ${current?.title ?? "Choose"}`,
        counter: `${doneCount}/${states.length}`,
        completed: allDone,
        waitingGate: hasGate,
        paused: isPaused,
        segments: states.map((s) => ({
          key: s.key,
          label: `${s.title}: ${s.status.replaceAll("_", " ")}`,
          tone:
            allDone || s.status === "done"
              ? "done"
              : (hasGate && (s.isCurrent || s.key === current?.key)) || (!activeTurn && s.needsYou)
                ? "attention"
                : s.status === "in_progress" || s.isCurrent
                  ? isPaused
                    ? "paused"
                    : "active"
                  : "idle",
        })),
      };
    }
    const isFailed = run.status === "failed";
    const isPaused = isRunning && !waitingApproval && knownIdle;
    return {
      label: isRunning ? "Step 1 · Choose" : isFailed ? "Run failed" : run.status === "stopped" ? "Stopped" : "Ended",
      counter: isRunning ? "0/9" : "—/9",
      completed: false,
      waitingGate: isRunning && waitingApproval,
      paused: isPaused,
      failed: isFailed,
      segments: Array.from({ length: 9 }, (_, idx) => ({
        key: `dsw-${idx + 1}`,
        label: `Step ${idx + 1}`,
        tone:
          isFailed && idx === 0
            ? "failed"
            : isRunning && idx === 0
              ? waitingApproval
                ? "attention"
                : isPaused
                  ? "paused"
                  : "active"
              : "idle",
      })),
    };
  }

  if (kind === "question") {
    if (isCompleted) {
      return {
        label: "All 7 steps complete",
        counter: "7/7",
        completed: true,
        waitingGate: false,
        paused: false,
        segments: Array.from({ length: 7 }, (_, idx) => ({
          key: `hsw-done-${idx + 1}`,
          label: `Step ${idx + 1}`,
          tone: "done" as const,
        })),
      };
    }
    if (isRunning && hswPhases && hswPhases.phases.length > 0) {
      const list = hswPhases.phases;
      const doneCount = list.filter((p) => p.state === "done").length;
      const current = list.find((p) => p.current) ?? list.find((p) => p.state !== "done") ?? list[0];
      const allDone = doneCount >= list.length;
      const hasGate = !allDone && waitingApproval;
      const isPaused = !allDone && !hasGate && knownIdle;
      const currentTitle = current ? (current.name.split(":")[0] ?? current.key) : "Context";
      return {
        label: allDone ? `All ${list.length} steps complete` : `Step ${(current?.phase ?? 0) + 1} · ${currentTitle}`,
        counter: `${doneCount}/${list.length}`,
        completed: allDone,
        waitingGate: hasGate,
        paused: isPaused,
        segments: list.map((p) => ({
          key: p.key,
          label: `${p.name}: ${p.state.replaceAll("_", " ")}`,
          tone:
            allDone || p.state === "done"
              ? "done"
              : p.current || p.state === "in_progress"
                ? hasGate
                  ? "attention"
                  : isPaused
                    ? "paused"
                    : "active"
                : "idle",
        })),
      };
    }
    const isFailed = run.status === "failed";
    const isPaused = isRunning && !waitingApproval && knownIdle;
    return {
      label: isRunning ? "Step 1 · Context" : isFailed ? "Run failed" : run.status === "stopped" ? "Stopped" : "Ended",
      counter: isRunning ? "0/7" : "—/7",
      completed: false,
      waitingGate: isRunning && waitingApproval,
      paused: isPaused,
      failed: isFailed,
      segments: Array.from({ length: 7 }, (_, idx) => ({
        key: `hsw-${idx + 1}`,
        label: `Step ${idx + 1}`,
        tone:
          isFailed && idx === 0
            ? "failed"
            : isRunning && idx === 0
              ? waitingApproval
                ? "attention"
                : isPaused
                  ? "paused"
                  : "active"
              : "idle",
      })),
    };
  }

  const isFailed = run.status === "failed";
  const isPaused = isRunning && !waitingApproval && knownIdle;
  return {
    label: isCompleted
      ? "Run completed"
      : isFailed
        ? "Run failed"
        : isRunning
          ? "In progress"
          : run.status.replaceAll("_", " "),
    counter: isCompleted ? "Done" : isFailed ? "Failed" : isRunning ? "Active" : "Ended",
    completed: isCompleted,
    waitingGate: isRunning && waitingApproval,
    paused: isPaused,
    failed: isFailed,
    segments: Array.from({ length: 4 }, (_, idx) => ({
      key: `stage-${idx + 1}`,
      label: `Stage step ${idx + 1}`,
      tone: isCompleted
        ? "done"
        : isFailed && idx === 0
          ? "failed"
          : isRunning && idx === 0
            ? waitingApproval
              ? "attention"
              : isPaused
                ? "paused"
                : "active"
            : "idle",
    })),
  };
}

function MiniRunProgress({ info, loading = false }: { info: RunProgressInfo; loading?: boolean }) {
  if (loading) {
    return (
      <div className="flex flex-col gap-1.5">
        <div className="flex items-center justify-between gap-2">
          <Skeleton className="h-3 w-24" />
          <Skeleton className="h-3 w-8" />
        </div>
        <div className="flex items-center gap-1">
          {info.segments.map((seg) => (
            <Skeleton key={seg.key} className="h-1.5 flex-1 rounded-full" />
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center justify-between gap-2 text-[11px] text-muted-foreground">
        <span
          className={cn(
            "inline-flex min-w-0 items-center gap-1 truncate",
            info.completed
              ? "font-medium text-emerald-700 dark:text-emerald-400"
              : info.failed
                ? "font-medium text-rose-700 dark:text-rose-400"
                : info.waitingGate && "font-medium text-amber-800 dark:text-amber-300",
          )}
        >
          {info.completed && <CheckCircle2 className="size-3 shrink-0" aria-hidden />}
          {info.failed && <XCircle className="size-3 shrink-0" aria-hidden />}
          <span className="truncate">{info.label}</span>
        </span>
        <span className="shrink-0 font-mono tabular-nums">{info.counter}</span>
      </div>
      <div role="img" aria-label={`${info.label} (${info.counter})`} className="flex items-center gap-1">
        {info.segments.map((seg) => (
          <span
            key={seg.key}
            title={seg.label}
            className={cn(
              "h-1.5 flex-1 rounded-full transition-colors",
              seg.tone === "done"
                ? "bg-emerald-500/80"
                : seg.tone === "failed"
                  ? "bg-rose-500/75"
                  : seg.tone === "attention"
                    ? "bg-amber-500"
                    : seg.tone === "paused"
                      ? "bg-muted-foreground/45"
                      : seg.tone === "active"
                        ? "bg-sky-500"
                        : "bg-muted",
            )}
          />
        ))}
      </div>
    </div>
  );
}

function RunCard({
  projectId,
  run,
  progressInfo,
  progressLoading,
  handed,
}: {
  projectId: string;
  run: StageRun;
  progressInfo: RunProgressInfo;
  progressLoading?: boolean;
  handed?: HandedDesign;
}) {
  const current = run.status === "running";
  const hasStudio = ["data", "question", "execution"].includes(run.workspace.kind ?? "");
  const status = statusMeta(run.status, progressInfo.waitingGate, progressInfo.paused, progressInfo.waitingLabel);
  const datasets: RunDataset[] = run.datasets ?? [];
  const primaryInput = datasets.find((item) => item.role === "primary") ?? datasets[0];
  const secondaryInputs = datasets.filter((item) => item !== primaryInput);
  const href = stageRunUrl(projectRefOf(projectId), run);
  const displayTitle = run.title || `Run ${formatRunNumber(run.number)}`;

  return (
    <article
      className={cn(
        "flex min-w-0 flex-col justify-between gap-2.5 rounded-xl border bg-card p-3.5 transition-colors hover:border-foreground/20",
        current
          ? progressInfo.waitingGate
            ? "border-amber-500/40 ring-1 ring-amber-500/15"
            : progressInfo.paused
              ? "border-border"
              : "border-sky-500/35 ring-1 ring-sky-500/15"
          : run.status === "failed" && "border-rose-500/30",
      )}
    >
      <div className="flex flex-col gap-2.5">
        {/* Top row: run number + date + status pill */}
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5 font-mono text-[10.5px] text-muted-foreground">
              <span className="shrink-0">{formatRunNumber(run.number)}</span>
              <span aria-hidden>·</span>
              <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap">
                <Calendar className="size-2.5 shrink-0" aria-hidden />
                {dateLabel(run.started_at)}
              </span>
              <RunStarter projectId={projectId} starterId={run.started_by} />
            </div>
            <h2
              className="mt-0.5 line-clamp-1 break-words font-semibold text-foreground text-[13px] leading-snug"
              title={displayTitle}
            >
              {hasStudio ? (
                <Link
                  href={href}
                  className="hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {displayTitle}
                </Link>
              ) : (
                displayTitle
              )}
            </h2>
          </div>
          <Badge variant="outline" className={cn("h-5 shrink-0 gap-1.5 px-1.5 text-[10px]", status.badgeClass)}>
            <span className="relative flex size-1.5" aria-hidden>
              {status.pulse && (
                <span
                  className={cn(
                    "absolute inline-flex size-full animate-ping rounded-full opacity-75",
                    status.pulseClass ?? "bg-sky-500",
                  )}
                />
              )}
              <span className={cn("relative inline-flex size-1.5 rounded-full", status.dotClass)} />
            </span>
            {status.label}
          </Badge>
        </div>

        {/* Compact dataset / purpose line */}
        {run.workspace.kind === "execution" ? (
          <div className="rounded-lg bg-muted/35 px-2.5 py-2">
            <HandedInput handed={handed} />
          </div>
        ) : primaryInput ? (
          <div className="flex flex-col gap-1.5 rounded-lg bg-muted/35 px-2.5 py-2">
            <div className="flex min-w-0 items-center justify-between gap-2">
              <span className="flex min-w-0 items-center gap-1.5">
                <Database aria-hidden className="size-3 shrink-0 text-muted-foreground" />
                <span className="truncate font-medium text-foreground text-xs">
                  {primaryInput.dataset_name ?? "Dataset"}
                </span>
                <span className="shrink-0 font-mono text-[10.5px] text-muted-foreground">v{primaryInput.number}</span>
              </span>
              {primaryInput.rows != null && (
                <span className="shrink-0 font-mono text-[10.5px] text-muted-foreground tabular-nums">
                  {numFmt.format(primaryInput.rows)} rows
                </span>
              )}
            </div>

            {secondaryInputs.length > 0 && (
              <div className="flex flex-wrap items-center gap-1 border-border/50 border-t pt-1.5">
                {secondaryInputs.slice(0, 2).map((extra) => (
                  <span
                    key={`${extra.version_id}:${extra.role}`}
                    className="inline-flex max-w-full items-center gap-1 rounded border border-border/70 bg-background px-1.5 py-px text-[10px] text-muted-foreground"
                  >
                    {extra.role === "lookup" ? (
                      <GitMerge className="size-2.5 shrink-0 text-violet-600 dark:text-violet-400" aria-hidden />
                    ) : (
                      <Layers className="size-2.5 shrink-0 text-teal-600 dark:text-teal-400" aria-hidden />
                    )}
                    <span className="truncate">
                      {extra.role === "lookup" ? "Lookup" : "Stack"}: {extra.dataset_name ?? `v${extra.number}`}
                    </span>
                  </span>
                ))}
                {secondaryInputs.length > 2 && (
                  <span className="font-mono text-[10px] text-muted-foreground">+{secondaryInputs.length - 2}</span>
                )}
              </div>
            )}
          </div>
        ) : run.workspace.kind === "question" ? (
          <div className="flex flex-col gap-1 rounded-lg bg-muted/35 px-2.5 py-2">
            <span className="inline-flex items-center gap-1.5 font-medium text-foreground text-xs">
              <BookOpen aria-hidden className="size-3 shrink-0 text-muted-foreground" />
              <span>Literature only</span>
            </span>
            {run.purpose?.trim() && (
              <p className="line-clamp-2 text-muted-foreground text-xs leading-snug">{run.purpose}</p>
            )}
          </div>
        ) : (
          <p className="line-clamp-1 text-muted-foreground text-xs">
            {run.purpose?.trim() ? run.purpose : "No input dataset recorded"}
          </p>
        )}

        {/* Step progress strip */}
        <MiniRunProgress info={progressInfo} loading={progressLoading} />
      </div>

      {/* Compact footer */}
      <div className="flex items-center justify-end gap-2 border-border/60 border-t pt-2.5">
        {hasStudio ? (
          <Button asChild variant={current ? "default" : "outline"} size="xs" className="h-6.5">
            <Link href={href}>
              Open studio
              <ArrowRight data-icon="inline-end" className="size-3" />
            </Link>
          </Button>
        ) : (
          <Button asChild variant="outline" size="xs" className="h-6.5">
            <Link href={href}>
              View activity
              <ArrowRight data-icon="inline-end" className="size-3" />
            </Link>
          </Button>
        )}
      </div>
    </article>
  );
}

const runListColumns = "lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)_minmax(10rem,0.65fr)_6.25rem_7rem] lg:gap-4";

function RunListRow({
  projectId,
  run,
  progressInfo,
  progressLoading,
  handed,
}: {
  projectId: string;
  run: StageRun;
  progressInfo: RunProgressInfo;
  progressLoading?: boolean;
  handed?: HandedDesign;
}) {
  const current = run.status === "running";
  const hasStudio = ["data", "question", "execution"].includes(run.workspace.kind ?? "");
  const status = statusMeta(run.status, progressInfo.waitingGate, progressInfo.paused, progressInfo.waitingLabel);
  const datasets: RunDataset[] = run.datasets ?? [];
  const primaryInput = datasets.find((item) => item.role === "primary") ?? datasets[0];
  const secondaryInputs = datasets.filter((item) => item !== primaryInput);
  const href = stageRunUrl(projectRefOf(projectId), run);
  const displayTitle = run.title || `Run ${formatRunNumber(run.number)}`;

  return (
    <article
      className={cn(
        "grid grid-cols-1 items-center gap-3 px-4 py-3 transition-colors hover:bg-muted/25",
        runListColumns,
        current &&
          (progressInfo.waitingGate
            ? "border-l-2 border-l-amber-500/85 pl-[14px]"
            : progressInfo.paused
              ? "border-l-2 border-l-muted-foreground/40 pl-[14px]"
              : "border-l-2 border-l-sky-500/80 pl-[14px]"),
      )}
    >
      {/* Column 1: Run number, title & date */}
      <div className="min-w-0">
        <div className="flex items-center gap-2">
          <span className="shrink-0 font-mono text-[11px] text-muted-foreground">{formatRunNumber(run.number)}</span>
          <h2 className="min-w-0 truncate font-semibold text-foreground text-[13px] leading-snug" title={displayTitle}>
            {hasStudio ? (
              <Link
                href={href}
                className="hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {displayTitle}
              </Link>
            ) : (
              displayTitle
            )}
          </h2>
        </div>
        <div className="mt-0.5 flex items-center gap-1.5 font-mono text-[10.5px] text-muted-foreground">
          <Calendar className="size-2.5 shrink-0" aria-hidden />
          <span className="shrink-0 whitespace-nowrap">{dateLabel(run.started_at)}</span>
          <RunStarter projectId={projectId} starterId={run.started_by} />
          {run.workspace.kind !== "question" && !primaryInput && run.purpose?.trim() && (
            <>
              <span aria-hidden>·</span>
              <span className="min-w-0 truncate font-sans text-[11px]">{run.purpose}</span>
            </>
          )}
        </div>
      </div>

      {/* Column 2: Input dataset or HSW source & brief */}
      <div className="min-w-0">
        {run.workspace.kind === "execution" ? (
          <HandedInput handed={handed} />
        ) : primaryInput ? (
          <div className="flex flex-col gap-0.5">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
              <span className="flex min-w-0 items-center gap-1.5">
                <Database aria-hidden className="size-3 shrink-0 text-muted-foreground" />
                <span className="truncate font-medium text-foreground">{primaryInput.dataset_name ?? "Dataset"}</span>
                <span className="shrink-0 font-mono text-[10.5px] text-muted-foreground">v{primaryInput.number}</span>
              </span>
              {primaryInput.rows != null && (
                <span className="shrink-0 font-mono text-[10.5px] text-muted-foreground tabular-nums">
                  {numFmt.format(primaryInput.rows)} rows
                </span>
              )}
              {secondaryInputs.length > 0 && (
                <span className="shrink-0 rounded border border-border/70 bg-muted/40 px-1.5 py-px font-mono text-[10px] text-muted-foreground">
                  +{secondaryInputs.length} {secondaryInputs.length === 1 ? "join" : "joins"}
                </span>
              )}
            </div>
            {run.workspace.kind === "question" && run.purpose?.trim() && (
              <p className="truncate text-[11px] text-muted-foreground" title={run.purpose}>
                {run.purpose}
              </p>
            )}
          </div>
        ) : run.workspace.kind === "question" ? (
          <div className="flex min-w-0 flex-col gap-0.5">
            <span className="inline-flex items-center gap-1.5 font-medium text-foreground text-xs">
              <BookOpen aria-hidden className="size-3 shrink-0 text-muted-foreground" />
              <span>Literature only</span>
            </span>
            {run.purpose?.trim() && (
              <p className="truncate text-[11px] text-muted-foreground" title={run.purpose}>
                {run.purpose}
              </p>
            )}
          </div>
        ) : (
          <span className="text-muted-foreground text-xs">No input dataset</span>
        )}
      </div>

      {/* Column 3: Step progress */}
      <div className="min-w-0">
        <MiniRunProgress info={progressInfo} loading={progressLoading} />
      </div>

      {/* Column 4: Status badge */}
      <div className="flex items-center lg:justify-start">
        <Badge variant="outline" className={cn("h-5 shrink-0 gap-1.5 px-1.5 text-[10px]", status.badgeClass)}>
          <span className="relative flex size-1.5" aria-hidden>
            {status.pulse && (
              <span
                className={cn(
                  "absolute inline-flex size-full animate-ping rounded-full opacity-75",
                  status.pulseClass ?? "bg-sky-500",
                )}
              />
            )}
            <span className={cn("relative inline-flex size-1.5 rounded-full", status.dotClass)} />
          </span>
          {status.label}
        </Badge>
      </div>

      {/* Column 5: Actions */}
      <div className="flex items-center justify-end gap-1.5">
        {hasStudio ? (
          <Button asChild variant={current ? "default" : "outline"} size="xs" className="h-6.5 whitespace-nowrap">
            <Link href={href}>
              Open studio
              <ArrowRight data-icon="inline-end" className="size-3" />
            </Link>
          </Button>
        ) : (
          <Button asChild variant="outline" size="xs" className="h-6.5 whitespace-nowrap">
            <Link href={href}>
              View activity
              <ArrowRight data-icon="inline-end" className="size-3" />
            </Link>
          </Button>
        )}
      </div>
    </article>
  );
}

type MacroStageState = "done" | "needs" | "working" | "paused" | "failed" | "upcoming";

interface MacroStageItem {
  number: string;
  label: string;
  state: MacroStageState;
}

const MACRO_STAGE_TONE: Record<
  MacroStageState,
  { bar: string; word: string; text: string; num: string; pulse?: boolean }
> = {
  done: {
    bar: "bg-emerald-500 dark:bg-emerald-400",
    word: "Done",
    text: "font-medium text-emerald-700 dark:text-emerald-300",
    num: "text-emerald-700/80 dark:text-emerald-300/80",
  },
  needs: {
    bar: "bg-amber-500 dark:bg-amber-400",
    word: "Needs you",
    text: "font-medium text-amber-700 dark:text-amber-300",
    num: "text-amber-700 dark:text-amber-300",
    pulse: true,
  },
  working: {
    bar: "bg-sky-500 dark:bg-sky-400",
    word: "Working",
    text: "font-medium text-sky-700 dark:text-sky-300",
    num: "text-sky-700 dark:text-sky-300",
    pulse: true,
  },
  paused: {
    bar: "bg-slate-400 dark:bg-slate-500",
    word: "Paused",
    text: "text-muted-foreground",
    num: "text-muted-foreground",
  },
  failed: {
    bar: "bg-rose-500 dark:bg-rose-400",
    word: "Failed",
    text: "font-medium text-rose-700 dark:text-rose-300",
    num: "text-rose-700 dark:text-rose-300",
  },
  upcoming: {
    bar: "bg-muted",
    word: "Upcoming",
    text: "text-muted-foreground/80",
    num: "text-muted-foreground/75",
  },
};

const HSW_STEP_LABELS = [
  "Context",
  "Question",
  "Literature",
  "Synthesis",
  "Hypothesis",
  "Critique",
  "Handoff",
] as const;

function deriveLatestSteps(kind: WorkspaceKind, progressInfo: RunProgressInfo): MacroStageItem[] {
  const labels: readonly string[] =
    kind === "question" ? HSW_STEP_LABELS : WORKFLOW_PHASES.map((phase) => phase.shortTitle);

  return labels.map((label, idx) => {
    const tone = progressInfo.segments[idx]?.tone ?? "idle";
    const state: MacroStageState =
      tone === "done"
        ? "done"
        : tone === "failed"
          ? "failed"
          : tone === "attention"
            ? "needs"
            : tone === "active"
              ? "working"
              : tone === "paused"
                ? "paused"
                : "upcoming";
    return {
      number: String(idx + 1).padStart(2, "0"),
      label,
      state,
    };
  });
}

function LatestStageRunSkeleton({ kind }: { kind: WorkspaceKind }) {
  const isQuestion = kind === "question";
  const count = isQuestion ? HSW_STEP_LABELS.length : WORKFLOW_PHASES.length;
  return (
    <section
      aria-label="Loading latest run"
      className="flex flex-col gap-4 rounded-xl bg-card p-5 ring-1 ring-foreground/10"
    >
      <div className="flex flex-wrap items-center gap-2.5">
        <Skeleton className="h-4 w-12" />
        <Skeleton className="h-5 w-20 rounded-full" />
        <Skeleton className="h-3.5 w-40" />
        <Skeleton className="ml-auto h-8 w-28 rounded-md" />
      </div>
      <Skeleton className="h-6 w-3/4 max-w-2xl" />
      <div className="flex flex-col gap-2">
        <div className="flex justify-between">
          <Skeleton className="h-3 w-24" />
          <Skeleton className="h-3 w-36" />
        </div>
        <div
          className={cn(
            "grid gap-2.5",
            isQuestion ? "grid-cols-2 sm:grid-cols-4 lg:grid-cols-7" : "grid-cols-3 sm:grid-cols-5 lg:grid-cols-9",
          )}
        >
          {Array.from({ length: count }, (_, idx) => (
            <div key={idx} className="flex flex-col gap-1.5">
              <Skeleton className="h-1 w-full rounded-full" />
              <Skeleton className="h-3.5 w-20" />
              <Skeleton className="h-3 w-12" />
            </div>
          ))}
        </div>
      </div>
      <Skeleton className="h-4 w-72 max-w-full" />
    </section>
  );
}

/** Featured latest run card at the top of the Stage Hub (mirrors Experiment Design's LatestDesign). */
function LatestStageRunCard({
  projectId,
  kind,
  run,
  progressInfo,
}: {
  projectId: string;
  kind: WorkspaceKind;
  run: StageRun;
  progressInfo: RunProgressInfo;
}) {
  const status = statusMeta(run.status, progressInfo.waitingGate, progressInfo.paused, progressInfo.waitingLabel);
  const datasets: RunDataset[] = run.datasets ?? [];
  const primaryInput = datasets.find((item) => item.role === "primary") ?? datasets[0];
  const secondaryInputs = datasets.filter((item) => item !== primaryInput);
  const baseHref = stageRunUrl(projectRefOf(projectId), run);
  const href = progressInfo.waitingGate ? withStageQuery(baseHref, { decision: "1" }) : baseHref;
  const hasStudio = run.workspace.kind === "data" || run.workspace.kind === "question";
  const steps = deriveLatestSteps(kind, progressInfo);
  const currentIdx = steps.findIndex((s) => s.state !== "done");
  const at = currentIdx === -1 ? steps.length - 1 : currentIdx;

  const displayTitle = run.title || `Run ${formatRunNumber(run.number)}`;
  const purposeText = run.purpose?.trim() || "";
  const isQuestion = kind === "question";

  const headline = isQuestion && purposeText ? purposeText : displayTitle;
  const subheadline = !isQuestion && purposeText && purposeText !== displayTitle ? purposeText : null;

  const topMetaParts = [
    isQuestion && purposeText ? displayTitle : null,
    primaryInput
      ? `${primaryInput.dataset_name ?? "Dataset"}${primaryInput.number != null ? ` v${primaryInput.number}` : ""}`
      : isQuestion
        ? "Literature only"
        : null,
    primaryInput?.rows != null ? `${numFmt.format(primaryInput.rows)} rows` : null,
    dateLabel(run.started_at),
  ].filter(Boolean);

  const factsParts = [
    progressInfo.label,
    progressInfo.counter && !progressInfo.counter.startsWith("—") ? `${progressInfo.counter} steps` : null,
    secondaryInputs.length > 0
      ? `+${secondaryInputs.length} ${secondaryInputs.length === 1 ? "linked table" : "linked tables"}`
      : null,
    run.workspace.name ? run.workspace.name : null,
  ].filter(Boolean);

  const cardFrameClass = progressInfo.waitingGate
    ? "border-amber-500/35 bg-gradient-to-b from-amber-500/[0.045] via-card to-card ring-1 ring-amber-500/15"
    : run.status === "failed"
      ? "border-rose-500/35 bg-gradient-to-b from-rose-500/[0.045] via-card to-card ring-1 ring-rose-500/15"
      : run.status === "running" && !progressInfo.paused
        ? "border-sky-500/35 bg-gradient-to-b from-sky-500/[0.045] via-card to-card ring-1 ring-sky-500/15"
        : run.status === "completed" || progressInfo.completed
          ? "border-emerald-600/25 bg-gradient-to-b from-emerald-500/[0.04] via-card to-card ring-1 ring-emerald-500/10"
          : "border-border/80 bg-card";

  const stepPillClass =
    steps[at].state === "done"
      ? "border-emerald-600/25 bg-emerald-500/10 text-emerald-800 dark:border-emerald-400/30 dark:text-emerald-300"
      : steps[at].state === "needs"
        ? "border-amber-500/35 bg-amber-500/10 text-amber-900 dark:border-amber-400/35 dark:text-amber-200"
        : steps[at].state === "working"
          ? "border-sky-500/30 bg-sky-500/10 text-sky-800 dark:border-sky-400/30 dark:text-sky-300"
          : steps[at].state === "failed"
            ? "border-rose-500/35 bg-rose-500/10 text-rose-800 dark:border-rose-400/35 dark:text-rose-300"
            : "border-border/80 bg-muted/50 text-muted-foreground";

  return (
    <section
      aria-label="Latest run"
      className={cn("flex flex-col gap-4 rounded-xl border p-5 transition-colors", cardFrameClass)}
    >
      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5">
        <span
          className={cn(
            "inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 font-mono font-semibold text-xs",
            isQuestion
              ? "border-teal-600/25 bg-teal-500/10 text-teal-800 dark:border-teal-400/30 dark:text-teal-300"
              : "border-sky-600/25 bg-sky-500/10 text-sky-800 dark:border-sky-400/30 dark:text-sky-300",
          )}
        >
          {isQuestion ? <Lightbulb className="size-3" aria-hidden /> : <Database className="size-3" aria-hidden />}
          {formatRunNumber(run.number)}
        </span>
        <Badge variant="outline" className={cn("h-5 gap-1.5 px-2 text-[11px]", status.badgeClass)}>
          <span className="relative flex size-1.5" aria-hidden>
            {status.pulse && (
              <span
                className={cn(
                  "absolute inline-flex size-full animate-ping rounded-full opacity-75",
                  status.pulseClass ?? "bg-sky-500",
                )}
              />
            )}
            <span className={cn("relative inline-flex size-1.5 rounded-full", status.dotClass)} />
          </span>
          {status.label}
        </Badge>
        {topMetaParts.length > 0 && <span className="text-muted-foreground text-xs">{topMetaParts.join(" · ")}</span>}
        <RunStarter projectId={projectId} starterId={run.started_by} className="text-muted-foreground text-xs" />
        <Button
          asChild
          size="sm"
          variant={progressInfo.waitingGate ? "default" : "outline"}
          className={cn("ml-auto shrink-0", !progressInfo.waitingGate && "bg-background/80")}
        >
          <Link href={href}>
            {hasStudio ? (progressInfo.waitingGate ? "Review gate" : "Open studio") : "View activity"}
            <ArrowRight data-icon="inline-end" />
          </Link>
        </Button>
      </div>

      <div className="flex flex-col gap-1">
        <h2 className="line-clamp-2 font-(family-name:--font-lora) font-normal text-[21px] text-foreground leading-snug">
          <Link
            href={href}
            className="hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {headline}
          </Link>
        </h2>
        {subheadline && <p className="line-clamp-2 text-muted-foreground text-sm leading-relaxed">{subheadline}</p>}
      </div>

      <div className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center justify-between gap-2 text-muted-foreground text-xs">
          <span className="font-medium text-foreground/80">{isQuestion ? "Hypothesis steps" : "Data steps"}</span>
          <span
            className={cn("inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px]", stepPillClass)}
          >
            <span>
              Step {at + 1} of {steps.length}
            </span>
            <span aria-hidden>·</span>
            <strong className="font-semibold">{steps[at].label}</strong>
          </span>
        </div>
        <ol
          className={cn(
            "grid gap-x-2 gap-y-2.5",
            isQuestion ? "grid-cols-2 sm:grid-cols-4 lg:grid-cols-7" : "grid-cols-3 sm:grid-cols-5 lg:grid-cols-9",
          )}
        >
          {steps.map((s) => {
            const tone = MACRO_STAGE_TONE[s.state];
            return (
              <li key={s.number} className="flex min-w-0 flex-col gap-1">
                <span className={cn("h-1.5 rounded-full transition-colors", tone.bar, tone.pulse && "animate-pulse")} />
                <span className="flex items-center gap-1 text-[13px]">
                  {s.state === "done" && (
                    <CheckCircle2 className="size-3 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden />
                  )}
                  {s.state === "failed" && (
                    <XCircle className="size-3 shrink-0 text-rose-600 dark:text-rose-400" aria-hidden />
                  )}
                  <span className={cn("font-mono text-[11px]", tone.num)}>{s.number}</span>
                  <span className={cn("truncate", s.state === "upcoming" ? "text-muted-foreground" : "font-medium")}>
                    {s.label}
                  </span>
                </span>
                <span className={cn("text-[11px]", tone.text)}>{tone.word}</span>
              </li>
            );
          })}
        </ol>
      </div>

      <p className="text-muted-foreground text-xs sm:text-sm">{factsParts.join(" · ")}</p>
    </section>
  );
}

/** What the first run of a stage does, or what it needs before it can start. */
const EMPTY_RUNS: Record<WorkspaceKind, string> = {
  data: "Pick a dataset. The agent checks and cleans it with you, then publishes a Data Card.",
  question: "Start from a Data Card handed on by Data, with a question. The agent turns them into hypotheses to test.",
  design: "Pick a hypothesis that was handed over. The agent plans with you how to test it.",
  execution: "A run starts from a locked design that was handed on and accepted. Hand one on in Design.",
};

export function StageHub({
  project,
  userId,
  kind,
  workspaces,
}: {
  project: ProjectItem;
  userId: string;
  kind: WorkspaceKind;
  workspaces: ProjectWorkspace[];
}) {
  const router = useRouter();
  const params = useSearchParams();
  const queryClient = useQueryClient();
  const canWrite = useCanWrite(project);
  const workspace = defaultStageWorkspace(workspaces, kind);
  const history = useQuery({
    queryKey: ["stage-history", project.id],
    queryFn: ({ signal }) => stageRuns.history(project.id, signal),
  });
  // `?new=1` opens the new run at once, with `dataset`, the source run (`from`) or an answer of
  // Explore (`finding`) already taken in
  const [preset, setPreset] = useState(() =>
    params.get("new") === "1"
      ? { datasetId: params.get("dataset"), sourceRunId: params.get("from"), finding: params.get("finding") }
      : null,
  );
  const [creating, setCreating] = useState(preset !== null && kind !== "execution");
  useEffect(() => {
    // asked for once: going back or loading the page again does not open it a second time
    if (preset) window.history.replaceState(null, "", window.location.pathname);
  }, [preset]);
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<RunFilter>("all");
  const [page, setPage] = useState(1);
  const [viewMode, setViewMode] = useState<RunViewMode>("list");
  const autoCompletedRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(RUNS_VIEW_STORAGE_KEY);
      if (saved === "card" || saved === "list") setViewMode(saved);
    } catch {
      // Ignore storage access errors.
    }
  }, []);

  const changeViewMode = (next: RunViewMode) => {
    setViewMode(next);
    try {
      window.localStorage.setItem(RUNS_VIEW_STORAGE_KEY, next);
    } catch {
      // Ignore storage access errors.
    }
  };

  useEffect(() => {
    if (history.error) {
      toast.error(history.error instanceof Error ? history.error.message : "Could not load runs.");
    }
  }, [history.error]);

  const runs = (history.data?.data ?? []).filter((run) => run.workspace.kind === kind);
  const owners = workspaces.filter((item) => item.kind === kind);
  const activeRuns = runs.filter((run) => run.status === "running");
  const term = search.trim().toLocaleLowerCase();
  const matches = (value: string) => !term || value.toLocaleLowerCase().includes(term);

  const visible = runs.filter((run) => {
    const match =
      filter === "all" ||
      (filter === "active"
        ? run.status === "running"
        : filter === "completed"
          ? run.status === "completed"
          : !["running", "completed"].includes(run.status));
    return (
      match &&
      matches(
        [run.title, run.purpose, run.workspace.name, ...(run.datasets ?? []).map((dataset) => dataset.dataset_name)]
          .filter(Boolean)
          .join(" "),
      )
    );
  });

  const featuredRun =
    (kind === "data" || kind === "question") && !term && filter === "all" && runs.length > 0 ? runs[0] : null;
  const listRuns = featuredRun ? visible.filter((run) => run.id !== featuredRun.id) : visible;

  const totalPages = Math.max(1, Math.ceil(listRuns.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pageStart = (safePage - 1) * PAGE_SIZE;
  const pageRuns = listRuns.slice(pageStart, pageStart + PAGE_SIZE);

  // Fetch live step progress for the featured run (if running) plus active runs on the current page, scoped by run_id.
  const activePageRuns = [
    ...(featuredRun && featuredRun.status === "running" ? [featuredRun] : []),
    ...pageRuns.filter((r) => r.status === "running" && r.id !== featuredRun?.id),
  ];
  const dswProgressQueries = useQueries({
    queries:
      kind === "data"
        ? activePageRuns.map((r) => ({
            queryKey: [...dswRootKey(project.id, r.workspace_id), "progress", r.id],
            queryFn: async ({ signal }: { signal: AbortSignal }) =>
              (await dswProgressPhase.getProgress(project.id, r.workspace_id, signal, r.id)).data,
            staleTime: 30_000,
            retry: false,
            meta: { silentErrorCodes: SILENT_PROGRESS_CODES },
          }))
        : [],
  });
  const hswPhaseQueries = useQueries({
    queries:
      kind === "question"
        ? activePageRuns.map((r) => ({
            queryKey: [...hswRootKey(project.id, r.workspace_id), "phases", r.id],
            queryFn: async ({ signal }: { signal: AbortSignal }) =>
              (await hswApi.getPhases(project.id, r.workspace_id, signal, r.id)).data,
            staleTime: 30_000,
            retry: false,
            meta: { silentErrorCodes: SILENT_PROGRESS_CODES },
          }))
        : [],
  });
  const sessionQueries = useQueries({
    queries:
      kind === "data" || kind === "question"
        ? activePageRuns.map((r) => ({
            queryKey: ["workspace-sessions", project.id, r.workspace_id, r.id],
            queryFn: async ({ signal }: { signal: AbortSignal }) =>
              dswAgentChat.listSessions(project.id, r.workspace_id, signal, r.id),
            staleTime: 15_000,
            retry: false,
            meta: { silentErrorCodes: SILENT_PROGRESS_CODES },
          }))
        : [],
  });

  const dswProgressByRun = new Map<string, { data?: DataProgressResponse; loading: boolean }>();
  if (kind === "data") {
    activePageRuns.forEach((r, idx) => {
      const q = dswProgressQueries[idx];
      dswProgressByRun.set(r.id, { data: q?.data, loading: Boolean(q?.isPending && !q?.data) });
    });
  }
  const execution = useExecutionStage({
    enabled: kind === "execution" && Boolean(workspace),
    projectId: project.id,
    workspaceId: workspace?.id ?? "",
    runs,
    shown: pageRuns,
  });
  const openExecutions = useOpenExecutions(project.id, kind === "execution" ? pageRuns : []);
  const executionStates = new Map(
    openExecutions.runs.flatMap(({ run, now }) =>
      now ? [[run.id, openRunState(now, !run.started_by || run.started_by === userId)] as const] : [],
    ),
  );
  const hswPhasesByRun = new Map<string, { data?: HswPhasesResponse; loading: boolean }>();
  if (kind === "question") {
    activePageRuns.forEach((r, idx) => {
      const q = hswPhaseQueries[idx];
      hswPhasesByRun.set(r.id, { data: q?.data, loading: Boolean(q?.isPending && !q?.data) });
    });
  }
  const sessionsByRun = new Map<string, AgentSessionItem[] | null | undefined>();
  if (kind === "data" || kind === "question") {
    activePageRuns.forEach((r, idx) => {
      sessionsByRun.set(r.id, sessionQueries[idx]?.data);
    });
  }

  const isRunsHydrating =
    history.isPending ||
    dswProgressQueries.some((q) => q.isPending && q.data === undefined) ||
    hswPhaseQueries.some((q) => q.isPending && q.data === undefined) ||
    sessionQueries.some((q) => q.isPending && q.data === undefined);
  const skeletonCount = pageRuns.length > 0 ? pageRuns.length : PAGE_SIZE;

  // Automatically finalize any active run whose workflow steps have all reached 100% done (e.g. 9/9 Data or 7/7 Question).
  // Execution is finished by the person only: it cannot be undone, and the package comes first.
  const completableRuns =
    canWrite && (kind === "data" || kind === "question")
      ? activePageRuns.filter((run) => {
          const dswData = kind === "data" ? dswProgressByRun.get(run.id)?.data : undefined;
          const hswData = kind === "question" ? hswPhasesByRun.get(run.id)?.data : undefined;
          const info = deriveRunProgress(run, dswData, hswData, sessionsByRun.get(run.id));
          return info.completed;
        })
      : [];
  const completableKey = completableRuns.map((run) => `${run.workspace_id}:${run.id}`).join(",");
  const completableRunsRef = useRef(completableRuns);
  completableRunsRef.current = completableRuns;

  useEffect(() => {
    if (!canWrite || !completableKey) return;
    const byKey = new Map(completableRunsRef.current.map((run) => [`${run.workspace_id}:${run.id}`, run]));
    const targets = completableKey.split(",").filter((entry) => entry && !autoCompletedRef.current.has(entry));
    if (targets.length === 0) return;

    let cancelled = false;
    void (async () => {
      const finishedRuns: StageRun[] = [];
      for (const entry of targets) {
        autoCompletedRef.current.add(entry);
        const [workspaceId, runId] = entry.split(":");
        if (!workspaceId || !runId) continue;
        try {
          await stageRuns.finish(
            project.id,
            workspaceId,
            runId,
            "completed",
            undefined,
            kind === "question" ? { handoff: true } : undefined,
          );
          const matched = byKey.get(entry);
          if (matched) finishedRuns.push(matched);
        } catch {
          // Leave status untouched if the backend still holds an active turn or requires a final review gate.
        }
      }
      if (!cancelled && finishedRuns.length > 0) {
        if (finishedRuns.length === 1) {
          const run = finishedRuns[0];
          const prefix = kind === "question" ? "hsw" : "dsw";
          toast.success(kind === "question" ? "Hypothesis run completed" : "Data run completed", {
            id: `${prefix}-run-completed-${run.id}`,
            description: [formatRunNumber(run.number), run.title || run.workspace.name].filter(Boolean).join(" · "),
          });
        } else {
          toast.success(`${finishedRuns.length} ${kind === "question" ? "hypothesis" : "data"} runs completed.`);
        }
        await queryClient.invalidateQueries({ queryKey: ["stage-history", project.id] });
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [canWrite, completableKey, kind, project.id, queryClient]);

  const info = WORKSPACE_KIND_INFO[kind];
  const requestedTab = params.get("tab");
  const initialTab =
    requestedTab === "settings" ||
    (requestedTab === "versions" && kind === "data") ||
    (requestedTab === "handoffs" && (kind === "data" || kind === "question"))
      ? requestedTab
      : "runs";
  const initialOwnerId = owners.find((item) => item.id === params.get("owner"))?.id;
  const [activeTab, setActiveTab] = useState(initialTab);

  const filters: { value: RunFilter; label: string; count: number }[] = [
    { value: "all", label: "All", count: runs.length },
    { value: "active", label: "Active", count: runs.filter((run) => run.status === "running").length },
    { value: "completed", label: "Completed", count: runs.filter((run) => run.status === "completed").length },
    {
      value: "ended",
      label: "Ended",
      count: runs.filter((run) => !["running", "completed"].includes(run.status)).length,
    },
  ];

  const handleStarted = (run: WorkspaceRunRecord) => {
    router.push(`${workspaceUrl(project, run.workspace_id)}?runId=${encodeURIComponent(run.id)}`);
  };

  return (
    <div className="flex flex-col gap-5">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-1">
          <h1 className="font-heading text-2xl font-semibold tracking-tight sm:text-3xl">{info.label}</h1>
          <p className="max-w-2xl text-muted-foreground text-sm">{info.description}</p>
        </div>
        {canWrite && workspace && kind !== "execution" && (
          <Button
            disabled={history.isPending || history.isError}
            onClick={() => setCreating(true)}
            className="whitespace-nowrap"
          >
            <Plus data-icon="inline-start" />
            New run
          </Button>
        )}
      </header>

      {!workspace && (
        <Empty className="border bg-card">
          <EmptyHeader>
            <EmptyTitle>Stage unavailable</EmptyTitle>
            <EmptyDescription>The stage workspace has not been provisioned yet.</EmptyDescription>
          </EmptyHeader>
        </Empty>
      )}

      <Tabs value={activeTab} onValueChange={setActiveTab} className="min-w-0 gap-4">
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2.5 border-border/80 border-b pb-2">
          <TabsList variant="line" className="h-8 justify-start gap-1 rounded-none bg-transparent p-0">
            <TabsTrigger
              value="runs"
              className="flex-none gap-1.5 rounded-none px-2.5 text-[13px] after:bottom-[-9px] focus-visible:ring-0"
            >
              <Play className="size-3.5" aria-hidden />
              <span>Runs</span>
              {activeRuns.length > 0 && (
                <span role="img" className="relative flex size-1.5" aria-label="Active run">
                  <span className="absolute inline-flex size-full animate-ping rounded-full bg-sky-500 opacity-75" />
                  <span className="relative inline-flex size-1.5 rounded-full bg-sky-500" />
                </span>
              )}
              {runs.length > 0 && (
                <span className="rounded-full bg-muted px-1.5 py-px font-mono text-[10.5px] text-muted-foreground tabular-nums">
                  {runs.length}
                </span>
              )}
            </TabsTrigger>

            {kind === "data" && (
              <TabsTrigger
                value="versions"
                className="flex-none gap-1.5 rounded-none px-2.5 text-[13px] after:bottom-[-9px] focus-visible:ring-0"
              >
                <GitBranch className="size-3.5" aria-hidden />
                <span>Versions</span>
              </TabsTrigger>
            )}

            {(kind === "data" || kind === "question") && (
              <TabsTrigger
                value="handoffs"
                className="flex-none gap-1.5 rounded-none px-2.5 text-[13px] after:bottom-[-9px] focus-visible:ring-0"
              >
                <Send className="size-3.5" aria-hidden />
                <span>Handoffs</span>
                {runs.some((run) => run.status === "completed") && (
                  <span
                    role="img"
                    className="size-1.5 rounded-full bg-emerald-500"
                    aria-label="Completed runs available"
                  />
                )}
              </TabsTrigger>
            )}

            <TabsTrigger
              value="settings"
              className="flex-none gap-1.5 rounded-none px-2.5 text-[13px] after:bottom-[-9px] focus-visible:ring-0"
            >
              <Settings className="size-3.5" aria-hidden />
              <span>Settings</span>
            </TabsTrigger>
          </TabsList>

          {activeTab === "runs" && (
            <div className="flex flex-wrap items-center gap-2">
              <ToggleGroup
                type="single"
                value={filter}
                onValueChange={(value) => {
                  if (value) {
                    setFilter(value as RunFilter);
                    setPage(1);
                  }
                }}
                aria-label="Filter runs"
                className="flex-wrap"
                variant="outline"
                size="sm"
              >
                {filters.map((item) => (
                  <ToggleGroupItem key={item.value} value={item.value} className="h-7 whitespace-nowrap px-2 text-xs">
                    {item.label} ({item.count})
                  </ToggleGroupItem>
                ))}
              </ToggleGroup>
              <div className="relative w-full sm:w-52">
                <Search
                  aria-hidden
                  className="pointer-events-none absolute top-2 left-2.5 size-3.5 text-muted-foreground"
                />
                <Input
                  aria-label="Search runs"
                  placeholder={kind === "question" ? "Search runs or briefs…" : "Search runs or datasets…"}
                  value={search}
                  onChange={(event) => {
                    setSearch(event.target.value);
                    setPage(1);
                  }}
                  className="h-7.5 pl-8 text-xs"
                />
              </div>
              <fieldset
                aria-label="Runs view mode"
                className="inline-flex h-7.5 shrink-0 items-center rounded-lg border border-border/80 bg-muted/60 p-0.5"
              >
                <button
                  type="button"
                  aria-label="List view"
                  aria-pressed={viewMode === "list"}
                  title="List view"
                  onClick={() => changeViewMode("list")}
                  className={cn(
                    "inline-flex h-full w-7.5 cursor-pointer items-center justify-center rounded-md transition-all outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    viewMode === "list"
                      ? "bg-background text-foreground shadow-xs"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  <List className="size-3.5" aria-hidden />
                </button>
                <button
                  type="button"
                  aria-label="Card view"
                  aria-pressed={viewMode === "card"}
                  title="Card view"
                  onClick={() => changeViewMode("card")}
                  className={cn(
                    "inline-flex h-full w-7.5 cursor-pointer items-center justify-center rounded-md transition-all outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    viewMode === "card"
                      ? "bg-background text-foreground shadow-xs"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  <LayoutGrid className="size-3.5" aria-hidden />
                </button>
              </fieldset>
            </div>
          )}
        </div>

        <TabsContent value="runs" className="flex flex-col gap-4">
          {kind === "execution" && workspace && !history.isPending && !history.isError && (
            <ReadyToStart
              projectId={project.id}
              workspaceId={workspace.id}
              links={execution.ready}
              canWrite={canWrite}
            />
          )}
          {kind === "execution" && workspace && !execution.isPending && !execution.ready.length && runs.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-xl border border-border/80 border-dashed px-4 py-3">
              <p className="min-w-0 text-muted-foreground text-sm">
                Every accepted handoff already has its run. To start another, hand on a locked design.
              </p>
              <Button asChild size="sm" variant="outline">
                <Link href={stageUrl(project, "design")}>
                  Go to Design
                  <ArrowRight data-icon="inline-end" />
                </Link>
              </Button>
            </div>
          )}
          {isRunsHydrating ? (
            <>
              {(kind === "data" || kind === "question") && !term && filter === "all" && (
                <LatestStageRunSkeleton kind={kind} />
              )}
              {viewMode === "list" ? (
                <div
                  className="flex flex-col divide-y divide-border/70 overflow-hidden rounded-xl border border-border/80 bg-card"
                  role="status"
                  aria-label="Loading runs"
                >
                  <div
                    className={cn(
                      "hidden bg-muted/25 px-4 py-2 font-mono text-[10.5px] text-muted-foreground uppercase tracking-wider lg:grid",
                      runListColumns,
                    )}
                  >
                    <span>Run</span>
                    <span>{kind === "question" ? "Source & brief" : "Input"}</span>
                    <span>Progress</span>
                    <span>Status</span>
                    <span className="text-right">Action</span>
                  </div>
                  {Array.from({ length: skeletonCount }, (_, idx) => (
                    <div key={idx} className={cn("grid grid-cols-1 items-center gap-3 px-4 py-3.5", runListColumns)}>
                      <div className="flex flex-col gap-1.5">
                        <Skeleton className="h-3.5 w-44" />
                        <Skeleton className="h-2.5 w-24" />
                      </div>
                      <div className="flex flex-col gap-1.5">
                        <Skeleton className="h-3.5 w-36" />
                      </div>
                      <div className="flex flex-col gap-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <Skeleton className="h-3 w-24" />
                          <Skeleton className="h-3 w-8" />
                        </div>
                        <Skeleton className="h-1.5 w-full rounded-full" />
                      </div>
                      <div>
                        <Skeleton className="h-5 w-16 rounded-full" />
                      </div>
                      <div className="flex justify-end">
                        <Skeleton className="h-6.5 w-24 rounded-md" />
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3" role="status" aria-label="Loading runs">
                  {Array.from({ length: skeletonCount }, (_, idx) => (
                    <Skeleton key={idx} className="h-40 w-full rounded-xl" />
                  ))}
                </div>
              )}
            </>
          ) : history.isError ? null : visible.length === 0 ? (
            <Empty className="border bg-card py-10">
              <EmptyHeader>
                <Sparkles className="size-7 text-muted-foreground" aria-hidden />
                <EmptyTitle>
                  {term || filter !== "all" ? "No matching runs" : `No ${info.label.toLowerCase()} runs yet`}
                </EmptyTitle>
                <EmptyDescription>
                  {term || filter !== "all"
                    ? "Try adjusting your search query or status filter."
                    : kind === "execution" && execution.ready.length
                      ? "Start the run above."
                      : EMPTY_RUNS[kind]}
                </EmptyDescription>
              </EmptyHeader>
              {!term && filter === "all" && kind === "execution" && !execution.ready.length && (
                <Button asChild size="sm" variant="outline">
                  <Link href={stageUrl(project, "design")}>
                    Go to Design
                    <ArrowRight data-icon="inline-end" />
                  </Link>
                </Button>
              )}
              {!term && filter === "all" && canWrite && workspace && kind !== "execution" && (
                <Button size="sm" onClick={() => setCreating(true)}>
                  <Plus data-icon="inline-start" />
                  Start first run
                </Button>
              )}
            </Empty>
          ) : (
            <div className="flex flex-col gap-4">
              {featuredRun &&
                (() => {
                  const dswEntry = kind === "data" ? dswProgressByRun.get(featuredRun.id) : undefined;
                  const hswEntry = kind === "question" ? hswPhasesByRun.get(featuredRun.id) : undefined;
                  const latestProgress = deriveRunProgress(
                    featuredRun,
                    dswEntry?.data,
                    hswEntry?.data,
                    sessionsByRun.get(featuredRun.id),
                  );
                  return (
                    <LatestStageRunCard
                      projectId={project.id}
                      kind={kind}
                      run={featuredRun}
                      progressInfo={latestProgress}
                    />
                  );
                })()}
              {pageRuns.length > 0 &&
                (viewMode === "list" ? (
                  <div className="overflow-hidden rounded-xl border border-border/80 bg-card divide-y divide-border/70">
                    <div
                      className={cn(
                        "hidden bg-muted/25 px-4 py-2 font-mono text-[10.5px] text-muted-foreground uppercase tracking-wider lg:grid",
                        runListColumns,
                      )}
                    >
                      <span>Run</span>
                      <span>{kind === "question" ? "Source & brief" : "Input"}</span>
                      <span>Progress</span>
                      <span>Status</span>
                      <span className="text-right">Action</span>
                    </div>
                    {pageRuns.map((run) => {
                      const dswEntry = kind === "data" ? dswProgressByRun.get(run.id) : undefined;
                      const hswEntry = kind === "question" ? hswPhasesByRun.get(run.id) : undefined;
                      const own = execution.of(run);
                      const progressInfo = deriveRunProgress(
                        run,
                        dswEntry?.data,
                        hswEntry?.data,
                        sessionsByRun.get(run.id),
                        own.phases,
                        executionStates.get(run.id),
                      );
                      const progressLoading =
                        own.loading ||
                        (run.status === "running" && (Boolean(dswEntry?.loading) || Boolean(hswEntry?.loading)));
                      return (
                        <RunListRow
                          key={`${run.workspace_id}:${run.id}`}
                          projectId={project.id}
                          run={run}
                          progressInfo={progressInfo}
                          progressLoading={progressLoading}
                          handed={own.handed}
                        />
                      );
                    })}
                  </div>
                ) : (
                  <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                    {pageRuns.map((run) => {
                      const dswEntry = kind === "data" ? dswProgressByRun.get(run.id) : undefined;
                      const hswEntry = kind === "question" ? hswPhasesByRun.get(run.id) : undefined;
                      const own = execution.of(run);
                      const progressInfo = deriveRunProgress(
                        run,
                        dswEntry?.data,
                        hswEntry?.data,
                        sessionsByRun.get(run.id),
                        own.phases,
                        executionStates.get(run.id),
                      );
                      const progressLoading =
                        own.loading ||
                        (run.status === "running" && (Boolean(dswEntry?.loading) || Boolean(hswEntry?.loading)));
                      return (
                        <RunCard
                          key={`${run.workspace_id}:${run.id}`}
                          projectId={project.id}
                          run={run}
                          progressInfo={progressInfo}
                          progressLoading={progressLoading}
                          handed={own.handed}
                        />
                      );
                    })}
                  </div>
                ))}

              {totalPages > 1 && (
                <nav
                  aria-label="Runs pagination"
                  className="flex flex-wrap items-center justify-between gap-3 border-border/60 border-t pt-3 text-muted-foreground text-xs"
                >
                  <span className="font-mono tabular-nums">
                    Showing {pageStart + 1}–{Math.min(pageStart + PAGE_SIZE, listRuns.length)} of {listRuns.length}{" "}
                    {featuredRun ? "earlier runs" : "runs"}
                  </span>
                  <div className="flex items-center gap-1.5">
                    <Button
                      type="button"
                      size="xs"
                      variant="outline"
                      disabled={safePage <= 1}
                      onClick={() => setPage((p) => Math.max(1, p - 1))}
                    >
                      <ChevronLeft data-icon="inline-start" className="size-3.5" />
                      Previous
                    </Button>
                    <span className="px-2 font-mono text-[11px] tabular-nums">
                      Page {safePage} / {totalPages}
                    </span>
                    <Button
                      type="button"
                      size="xs"
                      variant="outline"
                      disabled={safePage >= totalPages}
                      onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                    >
                      Next
                      <ChevronRight data-icon="inline-end" className="size-3.5" />
                    </Button>
                  </div>
                </nav>
              )}
            </div>
          )}
        </TabsContent>

        {kind === "data" && (
          <TabsContent value="versions">
            <StageManagement
              key={initialOwnerId}
              project={project}
              kind={kind}
              workspaces={owners}
              tab="versions"
              canWrite={canWrite}
              initialOwnerId={initialOwnerId}
            />
          </TabsContent>
        )}

        {(kind === "data" || kind === "question") && (
          <TabsContent value="handoffs">
            <StageManagement
              key={initialOwnerId}
              project={project}
              kind={kind}
              workspaces={owners}
              tab="handoffs"
              canWrite={canWrite}
              initialOwnerId={initialOwnerId}
              approveId={params.get("approve")}
            />
          </TabsContent>
        )}

        <TabsContent value="settings">
          <StageManagement
            key={initialOwnerId}
            project={project}
            kind={kind}
            workspaces={owners}
            tab="settings"
            canWrite={canWrite}
            initialOwnerId={initialOwnerId}
          />
        </TabsContent>
      </Tabs>

      {workspace && creating && canWrite && (
        <StartRunDialog
          project={project}
          userId={userId}
          canWrite={canWrite}
          workspace={workspace}
          open={creating}
          initialDatasetId={preset?.datasetId}
          initialSourceRunId={preset?.sourceRunId}
          initialFinding={preset?.finding}
          onOpenChange={(open) => {
            setCreating(open);
            if (!open) setPreset(null);
          }}
          onStarted={handleStarted}
        />
      )}
    </div>
  );
}
