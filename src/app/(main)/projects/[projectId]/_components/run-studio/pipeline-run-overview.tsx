"use client";

import type { ReactNode } from "react";
import { useRef } from "react";

import { cn } from "cn";
import { ArrowRight, ChevronRight, CircleCheck, CircleX, Flag, PauseCircle } from "lucide-react";
import { motion, useReducedMotion } from "motion/react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardAction, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useMembersQuery } from "@/hooks/use-members-query";
import { useRunDetailQuery } from "@/hooks/use-runs-query";
import { isActiveRun } from "@/lib/research-workspace";
import type { AgentRole } from "@/lib/run-stream/contract";
import { type ScreenKey, words } from "@/lib/run-stream/dataset-model";
import type { RunSession } from "@/lib/run-stream/run-store";
import {
  displayStatus,
  GATE_TITLE,
  inSentence,
  latestPlatformStatus,
  liveStageKey,
  nextStop,
  platformDisplayStatus,
  type RunDisplayStatus,
} from "@/lib/run-stream/selectors";
import { RunStatus } from "@/types/enums";

import { SCREEN_PURPOSE, SCREENS, screenStatus } from "./dataset/screens";
import { AgentAvatar, PulseDot, StatusPill, WorkOrb } from "./run-bits";
import { AGENTS } from "./run-meta";
import { compactNumber, PipelineRunCharts, pipelineTotalWorkedMs } from "./run-stats";
import { experimentDesignViewForStepKey } from "./scenes/experiment-design-scene";

const STAGES = [
  ["dataset", "Dataset"],
  ["hypothesis", "Hypothesis"],
  ["experiment_design", "Experiment design"],
  ["execution", "Execution"],
  ["writing", "Writing"],
] as const;

type PipelineKey = (typeof STAGES)[number][0];
type StageState = "complete" | "current" | "upcoming" | "waiting" | "paused" | "failed" | "recorded" | "unknown";

type StepMark = {
  key: string;
  label: string;
  state: StageState;
  status?: string;
  hasGate?: boolean;
  actor?: AgentRole;
};

type KpiItem = {
  key: string;
  label: string;
  value: string;
  unit?: string;
  badge?: ReactNode;
  meter?: { value: number; max: number; toneClass?: string };
  dots?: { label: string; value: number; dotClass: string }[];
  footer?: string;
};

const DESIGN_CANONICAL_STEPS = [
  { key: "draft", label: "Code drafts a plan", gateInLight: false },
  { key: "improve", label: "Agent improves it", gateInLight: false },
  { key: "review-plan", label: "Independent review", gateInLight: true },
  { key: "lock-handoff", label: "Lock & hand off", gateInLight: true },
] as const;

const EXECUTION_CANONICAL_STEPS = [
  { key: "verify", label: "Verify plan" },
  { key: "analyze", label: "Run analyses" },
  { key: "evidence", label: "Evidence" },
  { key: "interpret", label: "Interpret" },
  { key: "report", label: "Report" },
] as const;

function isComplete(status: string | undefined) {
  return status === "ACCEPTED" || status === "COMPLETED";
}

function isFailed(status: string | undefined) {
  return status === "FAILED" || status === "STOPPED";
}

function isOpen(status: string | undefined) {
  return status === "RUNNING" || status === "AWAITING_REVIEW";
}

function isActiveStepState(state: StageState) {
  return state === "current" || state === "waiting" || state === "paused";
}

function activeStateAndStatus(paused: boolean, waiting: boolean): { state: StageState; status: string } {
  if (paused) return { state: "paused", status: "Paused" };
  if (waiting) return { state: "waiting", status: "Waiting for you" };
  return { state: "current", status: "Running now" };
}

function resolveRunStatus(
  waiting: boolean,
  platformStatus: RunStatus | undefined,
  state: RunSession["state"],
): RunDisplayStatus {
  if (waiting) return "waiting";
  if (platformStatus) return platformDisplayStatus(platformStatus);
  return displayStatus(state);
}

function resolveCtaLabel(waiting: boolean, status: RunDisplayStatus, historical: boolean) {
  if (waiting) return "Review now";
  if (status === "completed") return "View results";
  if (historical) return "Open run record";
  return "Open live run";
}

function solidBarClass(state: StageState, recordedTone: string) {
  switch (state) {
    case "complete":
      return "bg-foreground";
    case "waiting":
      return "bg-amber-500";
    case "paused":
      return "bg-amber-500/60";
    case "failed":
      return "bg-destructive";
    default:
      return recordedTone;
  }
}

function kpiGridClass(count: number) {
  if (count === 1) return "grid-cols-1";
  if (count === 2) return "grid-cols-1 md:grid-cols-2 md:divide-x md:divide-y-0";
  if (count === 3) return "grid-cols-1 md:grid-cols-3 md:divide-x md:divide-y-0";
  return "grid-cols-1 md:grid-cols-2 md:divide-x md:divide-y-0 xl:grid-cols-4";
}

function stepLabelToneClass(state: StageState) {
  if (state === "waiting") return "text-amber-700 dark:text-amber-300";
  if (state === "current") return "text-sky-700 dark:text-sky-300";
  return "text-foreground";
}

function stageLabelClass(state: StageState) {
  if (state === "current" || state === "waiting" || state === "paused") return "font-semibold text-foreground";
  if (state === "complete" || state === "recorded") return "font-medium text-foreground";
  if (state === "failed") return "font-semibold text-destructive";
  return "text-muted-foreground";
}

function stageStatusClass(state: StageState) {
  if (state === "current") return "font-medium text-sky-700 dark:text-sky-300";
  if (state === "waiting") return "font-medium text-amber-700 dark:text-amber-300";
  if (state === "failed") return "font-medium text-destructive";
  return "text-muted-foreground";
}

function resolveHypothesisStepId(
  steps: readonly { id: string; gate?: string }[],
  doneIds: ReadonlySet<string>,
  detailStepKey: string | null | undefined,
  currentStepId: string | null | undefined,
  phase: string | null | undefined,
  waiting: boolean,
  active: boolean,
): string | undefined {
  if (!steps.length) return undefined;
  const has = (id: string) => steps.some((step) => step.id === id);

  if (detailStepKey) {
    if (has(detailStepKey) && !doneIds.has(detailStepKey)) return detailStepKey;
    if (detailStepKey === "review") {
      if (waiting && has("stage_review") && !doneIds.has("stage_review")) return "stage_review";
      if ((phase === "reviewing" || !waiting) && has("independent_review") && !doneIds.has("independent_review")) {
        return "independent_review";
      }
      if (has("review") && !doneIds.has("review")) return "review";
    }
    if (detailStepKey === "accept") {
      if (has("stage_outcome") && !doneIds.has("stage_outcome")) return "stage_outcome";
      if (has("accept") && !doneIds.has("accept")) return "accept";
    }
  }

  if (currentStepId && has(currentStepId) && !doneIds.has(currentStepId)) {
    return currentStepId;
  }

  if (waiting) {
    const openGateStep = steps.find((step) => Boolean(step.gate) && !doneIds.has(step.id));
    if (openGateStep) return openGateStep.id;
  }

  if (active) {
    return steps.find((step) => !doneIds.has(step.id))?.id;
  }

  return currentStepId && has(currentStepId) ? currentStepId : undefined;
}

function executionStepKeyFor(value?: string | null): (typeof EXECUTION_CANONICAL_STEPS)[number]["key"] | null {
  const step = value?.toLowerCase() ?? "";
  if (!step) return null;
  if (/report|finding/.test(step)) return "report";
  if (/interpret/.test(step)) return "interpret";
  if (/evidence|record/.test(step)) return "evidence";
  if (/release|unseal/.test(step)) return "evidence";
  if (/analy|run|exec|program/.test(step)) return "analyze";
  if (/verify|lock|plan/.test(step)) return "verify";
  return null;
}

function executionActorFor(key: (typeof EXECUTION_CANONICAL_STEPS)[number]["key"]): AgentRole {
  if (key === "interpret") return "interpreter";
  if (key === "report") return "reporter";
  return "code";
}

function durationText(ms: number) {
  const seconds = Math.max(0, Math.round(ms / 1000));
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ${String(seconds % 60).padStart(2, "0")}s`;
  return `${Math.floor(minutes / 60)}h ${String(minutes % 60).padStart(2, "0")}m`;
}

function resolveStageMeta({
  isCurrent,
  waiting,
  paused,
  stageStatus,
  active,
  activeStepIndex,
  stepCount,
  currentStageIndex,
  index,
}: {
  isCurrent: boolean;
  waiting: boolean;
  paused: boolean;
  stageStatus: string | undefined;
  active: boolean;
  activeStepIndex: number;
  stepCount: number;
  currentStageIndex: number;
  index: number;
}): { state: StageState; label: string } {
  if (isCurrent && waiting) return { state: "waiting", label: "Waiting for you" };
  if (isCurrent && paused) return { state: "paused", label: "Paused" };
  if (isComplete(stageStatus)) return { state: "complete", label: "Done" };
  if (isFailed(stageStatus)) return { state: "failed", label: words(stageStatus?.toLowerCase() ?? "stopped") };
  if (isCurrent && active) {
    const label = activeStepIndex >= 0 && stepCount > 0 ? `Step ${activeStepIndex + 1} of ${stepCount}` : "In progress";
    return { state: "current", label };
  }
  if (stageStatus) return { state: "recorded", label: words(stageStatus.toLowerCase()) };
  if (active && currentStageIndex >= 0 && index === currentStageIndex + 1) {
    return { state: "upcoming", label: "Up next" };
  }
  return { state: "upcoming", label: "Upcoming" };
}

function StageProgressBar({
  state,
  fillPercent,
  animate,
}: {
  state: StageState;
  fillPercent?: number;
  animate: boolean;
}) {
  if (state === "upcoming" || state === "unknown") {
    return <span aria-hidden="true" className="mt-[2px] block h-0 border-foreground/15 border-t-2 border-dashed" />;
  }

  if (state === "current") {
    const width = fillPercent === undefined ? 28 : Math.min(92, Math.max(12, fillPercent));
    return (
      <span aria-hidden="true" className="relative block h-1.5 overflow-hidden rounded-full bg-sky-500/20">
        <span className="absolute inset-y-0 left-0 rounded-full bg-sky-500" style={{ width: `${width}%` }} />
        {animate && (
          <motion.span
            className="absolute inset-y-0 w-2/5 rounded-full bg-sky-400/80"
            animate={{ x: ["-100%", "260%"] }}
            transition={{ duration: 1.5, repeat: Number.POSITIVE_INFINITY, ease: "easeInOut" }}
          />
        )}
      </span>
    );
  }

  return (
    <span aria-hidden="true" className={cn("block h-1.5 rounded-full", solidBarClass(state, "bg-foreground/50"))} />
  );
}

function StageStateIcon({ state, index, animate }: { state: StageState; index: number; animate: boolean }) {
  switch (state) {
    case "complete":
      return <CircleCheck aria-hidden="true" className="size-4 shrink-0 text-emerald-700 dark:text-emerald-400" />;
    case "current":
      return <PulseDot className="bg-sky-500" pulse={animate} />;
    case "waiting":
      return (
        <Flag aria-hidden="true" className="size-4 shrink-0 fill-amber-500/25 text-amber-700 dark:text-amber-400" />
      );
    case "paused":
      return <PauseCircle aria-hidden="true" className="size-4 shrink-0 text-amber-700 dark:text-amber-400" />;
    case "failed":
      return <CircleX aria-hidden="true" className="size-4 shrink-0 text-destructive" />;
    default:
      return (
        <span className="shrink-0 font-mono text-muted-foreground text-xs tabular-nums">
          {String(index + 1).padStart(2, "0")}
        </span>
      );
  }
}

function trailItemClass(state: StageState) {
  if (state === "current") {
    return "rounded-full bg-sky-500/12 px-3 py-1 font-semibold text-sky-700 ring-1 ring-sky-500/25 dark:text-sky-300";
  }
  if (state === "waiting") {
    return "rounded-full bg-amber-500/15 px-3 py-1 font-semibold text-amber-800 ring-1 ring-amber-500/35 dark:text-amber-300";
  }
  if (state === "paused") {
    return "rounded-full bg-muted px-3 py-1 font-semibold text-foreground ring-1 ring-border";
  }
  if (state === "complete" || state === "recorded") {
    return "px-1 py-0.5 font-medium text-foreground";
  }
  return "px-1 py-0.5 text-muted-foreground";
}

function TrailStepLeading({ state, index, animate }: { state: StageState; index: number; animate: boolean }) {
  if (state === "current") return <PulseDot className="bg-sky-500" pulse={animate} />;
  if (state === "waiting") return <Flag aria-hidden="true" className="size-3.5 shrink-0 fill-amber-500/25" />;
  if (state === "paused") {
    return <PauseCircle aria-hidden="true" className="size-3.5 shrink-0 text-amber-700 dark:text-amber-400" />;
  }
  if (state === "complete" || state === "recorded") {
    return <CircleCheck aria-hidden="true" className="size-3.5 shrink-0 text-emerald-700 dark:text-emerald-400" />;
  }
  return <span className="font-mono text-muted-foreground text-xs tabular-nums">{index + 1}.</span>;
}

function trailActiveTag(state: StageState) {
  if (state === "current") return "Running";
  if (state === "waiting") return "Waiting for you";
  if (state === "paused") return "Paused";
  return undefined;
}

function StageStepTrack({
  stage,
  subStage,
  steps,
  animate,
}: {
  stage: string;
  subStage?: string;
  steps: StepMark[];
  animate: boolean;
}) {
  if (!steps.length) return null;

  const activeIndex = steps.findIndex((step) => isActiveStepState(step.state));
  const activeStep = activeIndex >= 0 ? steps[activeIndex] : undefined;
  const completedCount = steps.filter((step) => step.state === "complete" || step.state === "recorded").length;

  return (
    <section className="flex min-w-0 flex-col gap-2.5 border-border/60 border-t pt-3.5" aria-label={`${stage} steps`}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div className="flex min-w-0 flex-wrap items-center gap-1.5">
          <h3 className="font-semibold text-foreground text-sm">{stage} steps</h3>
          {subStage && (
            <span className="truncate text-[13px] text-muted-foreground">
              <span aria-hidden="true">·</span> {subStage}
            </span>
          )}
        </div>
        <span className="flex items-center gap-1.5 text-[13px] text-muted-foreground tabular-nums">
          {activeStep ? (
            <>
              <span>
                Step {activeIndex + 1} of {steps.length}
              </span>
              <span aria-hidden="true">·</span>
              <span className={cn("font-semibold", stepLabelToneClass(activeStep.state))}>{activeStep.label}</span>
            </>
          ) : (
            <span>
              {completedCount} of {steps.length} completed
            </span>
          )}
        </span>
      </div>

      <ol className="flex flex-wrap items-center gap-x-1 gap-y-2">
        {steps.map((step, index) => {
          const isDone = step.state === "complete" || step.state === "recorded";
          const isWaiting = step.state === "waiting";
          const activeStepItem = isActiveStepState(step.state);
          const tag = trailActiveTag(step.state);

          return (
            <li
              key={step.key}
              aria-current={activeStepItem ? "step" : undefined}
              aria-label={`Step ${index + 1}: ${step.label}${step.status ? ` · ${step.status}` : ""}`}
              className="inline-flex min-w-0 max-w-full items-center gap-1"
            >
              {index > 0 && <ChevronRight aria-hidden="true" className="size-3.5 shrink-0 text-muted-foreground" />}
              <span
                title={step.status ? `${step.label} · ${step.status}` : step.label}
                className={cn(
                  "inline-flex min-w-0 max-w-full items-center gap-1.5 text-[13px] leading-snug transition-colors",
                  trailItemClass(step.state),
                )}
              >
                <TrailStepLeading state={step.state} index={index} animate={animate} />
                <span className="truncate">{step.label}</span>
                {tag && <span className="shrink-0 font-medium text-xs">· {tag}</span>}
                {step.hasGate && !isWaiting && !isDone && (
                  <Flag
                    aria-hidden="true"
                    className="size-3 shrink-0 fill-amber-500/20 text-amber-700/80 dark:text-amber-400/80"
                  />
                )}
              </span>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

function StatusCallout({
  status,
  problem,
  waiting,
  paused,
  gateHeadline,
  currentStageLabel,
  stagePositionLine,
  activeStep,
  activeActor,
  liveNarration,
  pickedHypotheses,
}: {
  status: RunDisplayStatus;
  problem?: string | null;
  waiting: boolean;
  paused: boolean;
  gateHeadline?: string;
  currentStageLabel?: string;
  stagePositionLine?: string;
  activeStep?: StepMark;
  activeActor?: AgentRole;
  liveNarration: string;
  pickedHypotheses: number;
}) {
  if (status === "failed" || status === "stopped" || problem) {
    let heading = "Attention needed";
    if (status === "failed") heading = "The run failed";
    else if (status === "stopped") heading = "The run stopped";

    return (
      <div className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-3 rounded-lg bg-muted/70 px-4 py-3.5 text-sm">
        <CircleX className="size-5 shrink-0 text-destructive" />
        <span className="min-w-0">
          <b className="block font-semibold text-sm">{heading}</b>
          <span className="mt-0.5 block break-words text-[13px] text-muted-foreground">
            {problem ?? "Open the run record to inspect what happened."}
          </span>
        </span>
      </div>
    );
  }

  if (status === "completed") {
    return (
      <div className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-3 rounded-lg bg-muted/70 px-4 py-3.5 text-sm">
        <CircleCheck className="size-5 shrink-0 text-emerald-700 dark:text-emerald-400" />
        <span className="min-w-0">
          <b className="block font-semibold text-sm">Research run completed</b>
          <span className="mt-0.5 block text-[13px] text-muted-foreground">
            {pickedHypotheses > 0
              ? `${pickedHypotheses} ${pickedHypotheses === 1 ? "hypothesis" : "hypotheses"} recorded. Open the run to view full results.`
              : "All recorded stages finished. Open the run to view the full record."}
          </span>
        </span>
      </div>
    );
  }

  if (waiting) {
    const waitTopic = gateHeadline
      ? inSentence(gateHeadline)
      : `review ${currentStageLabel ? inSentence(currentStageLabel) : "this stage"}`;

    return (
      <div className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-3 rounded-lg bg-amber-500/10 px-4 py-3.5 text-sm">
        <Flag className="size-4.5 shrink-0 fill-amber-500/25 text-amber-700 dark:text-amber-300" />
        <span className="min-w-0">
          <b className="block truncate font-semibold text-sm">Waiting for you: {waitTopic}</b>
          <span className="mt-0.5 block text-[13px] text-muted-foreground">
            {stagePositionLine ? `${stagePositionLine} · ` : ""}Nothing runs until you answer.
          </span>
        </span>
      </div>
    );
  }

  if (paused) {
    return (
      <div className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-3 rounded-lg bg-muted/70 px-4 py-3.5 text-sm">
        <PauseCircle className="size-5 shrink-0 text-muted-foreground" />
        <span className="min-w-0">
          <b className="block truncate font-semibold text-sm">
            Paused{currentStageLabel ? ` in ${currentStageLabel}` : ""}
            {activeStep ? ` · ${activeStep.label}` : ""}
          </b>
          <span className="mt-0.5 block text-[13px] text-muted-foreground">
            Paused by you. Open the live run whenever you are ready to resume.
          </span>
        </span>
      </div>
    );
  }

  return (
    <div className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-3 rounded-lg bg-muted/70 px-4 py-3.5 text-sm">
      {activeActor && activeActor !== "code" ? (
        <AgentAvatar agent={activeActor} size="md" />
      ) : (
        <WorkOrb step={activeStep?.key} size={20} />
      )}
      <span className="min-w-0">
        <b className="block truncate font-semibold text-sm">
          {activeActor && (
            <>
              <span className={AGENTS[activeActor].text}>
                {activeActor === "code" ? "Code" : AGENTS[activeActor].name}
              </span>{" "}
              <span aria-hidden="true">·</span>{" "}
            </>
          )}
          {currentStageLabel ?? "Starting run"}
          {activeStep ? ` — ${activeStep.label}` : ""}
        </b>
        <span className="mt-0.5 block truncate text-[13px] text-muted-foreground">{liveNarration}</span>
      </span>
    </div>
  );
}

function KpiMeter({ value, max, toneClass }: { value: number; max: number; toneClass?: string }) {
  const width = max > 0 ? Math.min(100, (value / max) * 100) : 0;
  return (
    <div className="h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden="true">
      <div
        className={cn("h-full rounded-full bg-primary transition-[width] duration-700", toneClass)}
        style={{ width: `${width}%` }}
      />
    </div>
  );
}

function PipelineKpiStrip({ items }: { items: KpiItem[] }) {
  if (!items.length) return null;

  return (
    <div className="overflow-hidden rounded-xl bg-card shadow-xs ring-1 ring-foreground/10">
      <div
        className={cn(
          "grid divide-y *:data-[slot=card]:rounded-none *:data-[slot=card]:ring-0",
          kpiGridClass(items.length),
        )}
      >
        {items.map((item) => (
          <Card key={item.key}>
            <CardHeader className="rounded-none">
              <CardTitle className="font-normal text-muted-foreground text-sm">{item.label}</CardTitle>
              {item.badge && <CardAction>{item.badge}</CardAction>}
            </CardHeader>
            <CardContent className="flex flex-1 flex-col justify-between gap-4">
              <p className="text-3xl tabular-nums leading-none tracking-tight">
                {item.value}
                {item.unit && <span className="ml-1.5 text-base text-muted-foreground">{item.unit}</span>}
              </p>
              <div className="flex flex-col gap-2">
                {item.meter && (
                  <KpiMeter value={item.meter.value} max={item.meter.max} toneClass={item.meter.toneClass} />
                )}
                {item.dots && item.dots.length > 0 && (
                  <ul className="flex flex-wrap gap-x-3.5 gap-y-1 text-muted-foreground text-xs">
                    {item.dots.map((dot) => (
                      <li key={dot.label} className="flex items-center gap-1.5">
                        <span aria-hidden="true" className={cn("size-2 shrink-0 rounded-full", dot.dotClass)} />
                        <span className="font-medium text-foreground tabular-nums">{dot.value}</span>
                        {dot.label}
                      </li>
                    ))}
                  </ul>
                )}
                {item.footer && <p className="text-muted-foreground text-xs">{item.footer}</p>}
              </div>
            </CardContent>
          </Card>
        ))}
      </div>
    </div>
  );
}

function resolveCanonicalStepState({
  done,
  isCurrent,
  paused,
  waiting,
  isNext,
}: {
  done: boolean;
  isCurrent: boolean;
  paused: boolean;
  waiting: boolean;
  isNext: boolean;
}): { state: StageState; status: string } {
  if (done) return { state: "complete", status: "Done" };
  if (isCurrent) return activeStateAndStatus(paused, waiting);
  return { state: "upcoming", status: isNext ? "Up next" : "Upcoming" };
}

export function PipelineRunOverview({
  session,
  onOpen,
}: {
  session: RunSession;
  onOpen: (from: HTMLElement | null) => void;
}) {
  const anchor = useRef<HTMLElement>(null);
  const reducedMotion = useReducedMotion();
  const detail = useRunDetailQuery(session.projectId, session.runId).data?.data;
  const members = useMembersQuery(session.projectId, undefined, { silentErrorCodes: ["ROLE_REQUIRED"] });

  const platformStatus = latestPlatformStatus(session.platformStatus, session.platformStatusSeq, detail);
  const active = platformStatus
    ? isActiveRun(platformStatus)
    : !(session.state.completed || session.state.lifecycle === "failed" || session.state.stopped);
  const dataset = session.dataset;
  const current = detail?.current_stage;

  const stageStatuses = STAGES.map(
    ([key]) => [key, session.pipelineStages?.[key] ?? (key === "dataset" ? dataset?.status : undefined)] as const,
  );
  const activeStageKey = active
    ? (session.currentStageKey ?? stageStatuses.findLast(([, stageStatus]) => isOpen(stageStatus))?.[0])
    : undefined;
  const currentStageKey = (current?.stage_key ?? activeStageKey) as PipelineKey | undefined;
  const currentStageIndex = STAGES.findIndex(([key]) => key === currentStageKey);
  const currentStageLabel = STAGES.find(([key]) => key === currentStageKey)?.[1];

  const mode = detail?.interaction_mode ?? session.interactionMode;
  const problem = detail?.recovery?.state === "needs_you" ? detail.recovery.reason : detail?.failure_message;
  const paused =
    platformStatus === RunStatus.Paused ||
    session.pipelinePaused === true ||
    current?.phase === "paused" ||
    session.state.lifecycle === "paused";
  const gate = current?.open_gate;
  const gateOpen = Boolean(gate ?? dataset?.gate ?? session.state.gate);
  const waiting = platformStatus === RunStatus.AwaitingReview || (gateOpen && active && !paused);
  const status = resolveRunStatus(waiting, platformStatus, session.state);
  const historical = platformStatus ? !isActiveRun(platformStatus) : session.state.completed;
  const animate = reducedMotion === false;

  const gateHeadline =
    (typeof gate?.header === "string" && gate.header.trim()) ||
    (typeof gate?.prompt === "string" && gate.prompt.trim()) ||
    dataset?.gate?.header ||
    dataset?.gate?.prompt ||
    session.state.gate?.title;

  const starter = members.data?.data.find((member) => member.user_id === session.startedBy);
  const startedIso = detail?.started_at ?? detail?.created_at ?? session.state.startedAt ?? session.createdAt;
  const startedLabel = `${
    startedIso
      ? `started ${new Date(startedIso).toLocaleDateString("en-US", { month: "short", day: "numeric" })}`
      : "starting"
  }${starter ? ` by ${starter.display_name ?? starter.email}` : ""}`;

  const detailStepKey = current && current.stage_key === currentStageKey ? current.step_key : undefined;

  // --- Dataset steps ---
  const currentDatasetStepKey =
    (currentStageKey === "dataset" && detailStepKey
      ? SCREENS.find((screen) => screen.key === detailStepKey)?.key
      : undefined) ??
    (currentStageKey === "dataset" &&
    dataset &&
    (dataset.startedScreens[dataset.current] ||
      dataset.progress[dataset.current] ||
      dataset.gate?.screen === dataset.current)
      ? dataset.current
      : undefined);

  const datasetEvidence = new Set<ScreenKey>();
  const datasetSteps: StepMark[] = (() => {
    if (currentStageKey !== "dataset") return [];
    const statuses = SCREENS.map((screen) => ({
      screen,
      recorded: dataset
        ? screenStatus(dataset, screen.key, datasetEvidence, session.datasetStream === "unavailable")
        : undefined,
    }));

    // Pick one authoritative active step so two dataset screens never appear "Running now" at once.
    const needsYouIdx = statuses.findIndex(({ recorded }) => recorded === "Needs you");
    const detailIdx = currentDatasetStepKey
      ? statuses.findIndex(({ screen }) => screen.key === currentDatasetStepKey)
      : -1;
    const workingIdx = statuses.findIndex(({ recorded }) => recorded === "Working");
    let activeIdx = -1;
    if (active) {
      if (needsYouIdx >= 0) activeIdx = needsYouIdx;
      else if (workingIdx >= 0) activeIdx = workingIdx;
      else if (detailIdx >= 0) activeIdx = detailIdx;
      else
        activeIdx = statuses.findIndex(({ recorded }) => recorded !== "Recorded" && recorded !== "Evidence available");
    }

    return statuses.map(({ screen, recorded }, index) => {
      const isCurrent = active && index === activeIdx;
      let stepState: StageState = "upcoming";
      let stepStatus: string | undefined;

      if (isCurrent) {
        const resolved = activeStateAndStatus(paused, waiting || recorded === "Needs you");
        stepState = resolved.state;
        stepStatus = resolved.status;
      } else if (recorded === "Recorded" || recorded === "Evidence available") {
        stepState = "complete";
        stepStatus = "Done";
      } else if (active && activeIdx >= 0 && index > activeIdx) {
        stepState = "upcoming";
        stepStatus = index === activeIdx + 1 ? "Up next" : "Upcoming";
      } else if (recorded === "Started" || recorded === "Working") {
        stepState = "complete";
        stepStatus = "Done";
      } else if (!active && (recorded === "Evidence unavailable" || recorded === "No published evidence")) {
        stepState = "recorded";
        stepStatus = recorded === "Evidence unavailable" ? "Unavailable" : "No evidence";
      } else {
        stepState = "upcoming";
        stepStatus = activeIdx >= 0 && index === activeIdx + 1 ? "Up next" : "Upcoming";
      }

      return {
        key: screen.key,
        label: screen.label,
        state: stepState,
        status: stepStatus,
        hasGate: screen.key === "review" && mode === "light",
        actor: screen.primaryRole,
      };
    });
  })();

  // --- Hypothesis steps ---
  const internalHypothesisStageKey = currentStageKey === "hypothesis" ? liveStageKey(session.state) : null;
  const internalHypothesisStage = internalHypothesisStageKey
    ? session.state.stages[internalHypothesisStageKey]
    : undefined;
  const hypothesisPlanSteps = internalHypothesisStage?.plan.steps ?? [];
  const hypothesisDoneIds = new Set(internalHypothesisStage?.doneStepIds ?? []);
  const hypothesisActiveStepId =
    currentStageKey === "hypothesis"
      ? resolveHypothesisStepId(
          hypothesisPlanSteps,
          hypothesisDoneIds,
          detailStepKey,
          internalHypothesisStage?.currentStepId,
          current?.phase,
          waiting,
          active,
        )
      : undefined;
  const hypothesisCurrentStepIndex = hypothesisPlanSteps.findIndex((step) => step.id === hypothesisActiveStepId);

  const hypothesisSteps: StepMark[] =
    currentStageKey === "hypothesis"
      ? hypothesisPlanSteps.map((step, index) => {
          const isCurrent = step.id === hypothesisActiveStepId;
          const complete = internalHypothesisStage?.status === "done" || hypothesisDoneIds.has(step.id);
          const future = active && hypothesisCurrentStepIndex >= 0 && index > hypothesisCurrentStepIndex;
          let stepState: StageState = "upcoming";
          let stepStatus = "Upcoming";

          if (complete) {
            stepState = "complete";
            stepStatus = "Done";
          } else if (isCurrent && paused) {
            stepState = "paused";
            stepStatus = "Paused";
          } else if (isCurrent && waiting) {
            stepState = "waiting";
            stepStatus = "Waiting for you";
          } else if (isCurrent && active) {
            stepState = "current";
            stepStatus = "Running now";
          } else if (future && index === hypothesisCurrentStepIndex + 1) {
            stepStatus = "Up next";
          }

          return {
            key: step.id,
            label: step.title,
            state: stepState,
            status: stepStatus,
            hasGate: Boolean(step.gate),
            actor: step.actor,
          };
        })
      : [];

  const hypothesisSubStageLabel = (() => {
    if (currentStageKey !== "hypothesis" || !internalHypothesisStage) return undefined;
    const title = internalHypothesisStage.plan.title;
    if (!title || title.toLowerCase() === "hypothesize") return undefined;
    const stagePlanIndex = session.state.plan.findIndex((item) => item.key === internalHypothesisStageKey);
    if (stagePlanIndex >= 0 && session.state.plan.length > 1) {
      return `${title} (${stagePlanIndex + 1}/${session.state.plan.length})`;
    }
    return title;
  })();

  // --- Experiment design steps ---
  const designSteps: StepMark[] = (() => {
    if (currentStageKey !== "experiment_design") return [];
    const designEvents = (session.pipelineEvents ?? []).filter((event) => event.stage_key === "experiment_design");
    const observedViews = new Set<string>();
    for (const event of designEvents) {
      const mapped = experimentDesignViewForStepKey(event.step_key);
      if (mapped) observedViews.add(mapped);
      if (event.type === "artifact.delivered") {
        const schema = String(event.payload.schema ?? "");
        if (schema === "experiment_design.plan/v1") observedViews.add("improve");
        if (schema === "experiment_design.lock/v1") observedViews.add("lock-handoff");
      }
      if (event.type === "review.completed" || event.type === "experiment_design.review")
        observedViews.add("review-plan");
      if (event.type === "experiment_design.span") observedViews.add("draft");
      if (event.type === "experiment_design.agent.tool") observedViews.add("improve");
    }
    const detailMapped = experimentDesignViewForStepKey(detailStepKey);
    if (detailMapped) observedViews.add(detailMapped);

    let activeIdx = detailMapped
      ? DESIGN_CANONICAL_STEPS.findIndex((step) => step.key === detailMapped)
      : DESIGN_CANONICAL_STEPS.findLastIndex((step) => observedViews.has(step.key));
    if (activeIdx === -1 && active) activeIdx = 0;

    return DESIGN_CANONICAL_STEPS.map((step, index) => {
      const isCurrent = active && index === activeIdx;
      const done = active
        ? activeIdx > index
        : observedViews.has(step.key) || isComplete(session.pipelineStages?.experiment_design);
      const { state, status: stepStatus } = resolveCanonicalStepState({
        done,
        isCurrent,
        paused,
        waiting,
        isNext: activeIdx >= 0 && index === activeIdx + 1,
      });
      return {
        key: step.key,
        label: step.label,
        state,
        status: stepStatus,
        hasGate: step.gateInLight && mode === "light",
        actor: "methodologist",
      };
    });
  })();

  // --- Execution steps ---
  const executionSteps: StepMark[] = (() => {
    if (currentStageKey !== "execution") return [];
    const execEvents = (session.pipelineEvents ?? []).filter((event) => event.stage_key === "execution");
    const observed = new Set<string>();
    for (const event of execEvents) {
      const mapped = executionStepKeyFor(event.step_key);
      if (mapped) observed.add(mapped);
      if (event.type === "execution.progress") observed.add("analyze");
      if (event.type === "execution.unsealed") observed.add("evidence");
      if (event.type === "artifact.delivered") {
        const schema = String(event.payload.schema ?? "");
        if (schema === "evidence.records/v1") observed.add("evidence");
        if (schema === "execution.results/v1" || schema === "execution.finding_markdown/v1") observed.add("report");
      }
    }
    const detailMapped = executionStepKeyFor(detailStepKey);
    if (detailMapped) observed.add(detailMapped);

    let activeIdx = detailMapped
      ? EXECUTION_CANONICAL_STEPS.findIndex((step) => step.key === detailMapped)
      : EXECUTION_CANONICAL_STEPS.findLastIndex((step) => observed.has(step.key));
    if (activeIdx === -1 && active) activeIdx = 0;

    return EXECUTION_CANONICAL_STEPS.map((step, index) => {
      const isCurrent = active && index === activeIdx;
      const done = active ? activeIdx > index : observed.has(step.key) || isComplete(session.pipelineStages?.execution);
      const { state, status: stepStatus } = resolveCanonicalStepState({
        done,
        isCurrent,
        paused,
        waiting,
        isNext: activeIdx >= 0 && index === activeIdx + 1,
      });
      return {
        key: step.key,
        label: step.label,
        state,
        status: stepStatus,
        actor: executionActorFor(step.key),
      };
    });
  })();

  const fallbackSteps: StepMark[] = (() => {
    if (!currentStageKey || !detailStepKey || currentStageKey === "dataset" || currentStageKey === "hypothesis") {
      return [];
    }
    const resolved = active ? activeStateAndStatus(paused, waiting) : { state: "recorded" as const, status: "Done" };
    return [{ key: detailStepKey, label: words(detailStepKey.toLowerCase()), ...resolved }];
  })();

  const stageSteps = (() => {
    if (currentStageKey === "dataset") return datasetSteps;
    if (currentStageKey === "hypothesis") return hypothesisSteps.length ? hypothesisSteps : fallbackSteps;
    if (currentStageKey === "experiment_design") return designSteps.length ? designSteps : fallbackSteps;
    if (currentStageKey === "execution") return executionSteps.length ? executionSteps : fallbackSteps;
    return fallbackSteps;
  })();

  const activeStepIndex = stageSteps.findIndex((step) => isActiveStepState(step.state));
  const activeStep = activeStepIndex >= 0 ? stageSteps[activeStepIndex] : undefined;
  const completedStepCount = stageSteps.filter((step) => step.state === "complete" || step.state === "recorded").length;
  const currentStageProgress =
    stageSteps.length > 0 ? Math.round(((completedStepCount + (activeStep ? 0.35 : 0)) / stageSteps.length) * 100) : 25;

  // --- Live narration & actor for the status callout ---
  const activeActor: AgentRole | undefined =
    currentStageKey === "hypothesis" ? (session.state.message?.actor ?? activeStep?.actor) : activeStep?.actor;
  const upcomingGate = currentStageKey === "hypothesis" ? nextStop(session.state) : null;

  const liveNarration = (() => {
    if (currentStageKey === "hypothesis") {
      if (session.state.message?.text) return session.state.message.text;
      if (upcomingGate) return `Next stop for you: ${inSentence(GATE_TITLE[upcomingGate.gate])}.`;
      return mode === "auto" ? "Auto mode: runs without stopping for approval." : "Working through this stage.";
    }
    if (currentStageKey === "dataset" && activeStep && activeStep.key in SCREEN_PURPOSE) {
      return SCREEN_PURPOSE[activeStep.key as ScreenKey];
    }
    return mode === "auto" ? "Auto mode: runs without stopping for approval." : "Working through this step.";
  })();

  // --- Bottom KPI Strip items (from real recorded data only) ---
  const checks = Object.values(dataset?.items ?? {});
  const passedChecks = checks.filter((item) => item.state === "green" || item.state === "not_applicable").length;
  const openChecks = checks.filter((item) => item.state === "red" || item.state === "needs_you").length;

  const latestHypKey = [...session.state.stageOrder]
    .reverse()
    .find((key) => session.state.stages[key]?.content.stage === "hypothesize");
  const latestHypContent = latestHypKey ? session.state.stages[latestHypKey]?.content : undefined;
  const hypothesisDrafts = latestHypContent?.stage === "hypothesize" ? Object.values(latestHypContent.drafts) : [];
  const pickedHypotheses =
    latestHypContent?.stage === "hypothesize"
      ? hypothesisDrafts.filter((draft) => draft.selected && !latestHypContent.dropped.includes(draft.hypothesis.id))
          .length
      : 0;

  const datasetDecisions =
    dataset?.decisions.filter(({ status: decisionStatus }) => decisionStatus === "answered").length ?? 0;
  const totalDecisions = datasetDecisions + session.state.decisions.length;

  const workedMs = pipelineTotalWorkedMs(session);

  const kpiItems: KpiItem[] = [];

  if (checks.length > 0) {
    const findingsCount = dataset?.review?.findings;
    const checkDots: { label: string; value: number; dotClass: string }[] = [
      { label: "passed", value: passedChecks, dotClass: "bg-emerald-500" },
    ];
    if (openChecks > 0) {
      checkDots.push({ label: "open", value: openChecks, dotClass: "bg-amber-500" });
    } else if (hypothesisDrafts.length > 0 && findingsCount !== undefined && findingsCount > 0) {
      checkDots.push({
        label: findingsCount === 1 ? "review finding" : "review findings",
        value: findingsCount,
        dotClass: "bg-sky-500",
      });
    }
    kpiItems.push({
      key: "dataset-checks",
      label: "Dataset checks",
      value: checks.length.toLocaleString("en-US"),
      unit: checks.length === 1 ? "check" : "checks",
      badge:
        openChecks > 0 ? (
          <Badge className="bg-amber-500/15 text-amber-800 dark:text-amber-300">{openChecks} open</Badge>
        ) : (
          <Badge variant="secondary">All passed</Badge>
        ),
      dots: checkDots,
    });
  }

  if (hypothesisDrafts.length > 0) {
    const hypRounds = session.state.stageOrder.filter(
      (key) => session.state.stages[key]?.content.stage === "hypothesize",
    ).length;
    kpiItems.push({
      key: "hypotheses",
      label: "Hypotheses",
      value: (pickedHypotheses || hypothesisDrafts.length).toLocaleString("en-US"),
      unit: pickedHypotheses > 0 ? "picked" : "drafted",
      footer: `${hypothesisDrafts.length} written · ${hypRounds} review ${hypRounds === 1 ? "round" : "rounds"}`,
    });
  } else if (dataset?.review?.findings !== undefined) {
    const findings = dataset.review.findings;
    let reviewBadge: ReactNode;
    if (dataset.review.blocking && dataset.review.blocking > 0) {
      reviewBadge = (
        <Badge className="bg-amber-500/15 text-amber-800 dark:text-amber-300">{dataset.review.blocking} blocking</Badge>
      );
    } else if (dataset.review.passed) {
      reviewBadge = <Badge variant="secondary">Passed</Badge>;
    }
    kpiItems.push({
      key: "dataset-findings",
      label: "Dataset review findings",
      value: findings.toLocaleString("en-US"),
      unit: findings === 1 ? "finding" : "findings",
      badge: reviewBadge,
      footer: dataset.review.round ? `Round ${dataset.review.round} dataset review` : "Recorded by dataset review",
    });
  }

  if (totalDecisions > 0 || (waiting && kpiItems.length < 3)) {
    let decisionFooter = "Recorded during this run";
    if (waiting) decisionFooter = "Waiting for your decision now";
    else if (mode === "light") decisionFooter = "Answered at Light mode checkpoints";

    kpiItems.push({
      key: "decisions",
      label: "Researcher decisions",
      value: totalDecisions.toLocaleString("en-US"),
      unit: totalDecisions === 1 ? "decision" : "decisions",
      badge: waiting ? (
        <Badge className="bg-amber-500/15 text-amber-800 dark:text-amber-300">1 waiting</Badge>
      ) : undefined,
      footer: decisionFooter,
    });
  }

  if (detail?.tokens_used !== undefined) {
    const used = detail.tokens_used;
    const budget = detail.token_budget ?? 0;
    const ratio = budget > 0 ? used / budget : 0;
    const budgetText = budget > 0 ? `${Math.round(ratio * 100)}% of the budget` : "No budget limit";
    const workText = workedMs > 0 ? ` · ${durationText(workedMs)} of work` : "";
    kpiItems.push({
      key: "tokens",
      label: "Tokens",
      value: compactNumber(used),
      unit: budget > 0 ? `of ${compactNumber(budget)}` : "used",
      meter:
        budget > 0
          ? {
              value: used,
              max: budget,
              toneClass: ratio >= 0.8 ? "bg-amber-500" : undefined,
            }
          : undefined,
      footer: `${budgetText}${workText}`,
    });
  }

  const stagePositionLine =
    currentStageIndex >= 0 && currentStageLabel
      ? `Stage ${currentStageIndex + 1} of ${STAGES.length} (${currentStageLabel})${activeStep ? ` · ${activeStep.label}` : ""}`
      : undefined;

  let currentStageTone = "text-foreground";
  if (waiting) currentStageTone = "text-amber-700 dark:text-amber-300";
  else if (active && !paused) currentStageTone = "text-sky-700 dark:text-sky-300";

  const ctaVariant = !waiting && historical ? "outline" : "default";
  const ctaLabel = resolveCtaLabel(waiting, status, historical);

  return (
    <div className="flex min-w-0 flex-col gap-4">
      <motion.section
        ref={anchor}
        initial={animate ? { opacity: 0, y: 8 } : false}
        animate={{ opacity: 1, y: 0 }}
        className={cn(
          "flex min-w-0 flex-col gap-4 rounded-xl bg-card p-5 ring-1 ring-foreground/10 transition-shadow duration-300",
          waiting && "shadow-[0_0_0_3px] shadow-amber-500/20 ring-amber-500/60",
        )}
      >
        <div className="flex flex-wrap items-center gap-2.5">
          <b className="font-mono font-semibold text-sm">{session.label}</b>
          <StatusPill status={status} />
          <span className="text-[13px] text-muted-foreground">
            {(mode === "light" || mode === "auto") && `${mode === "light" ? "Light" : "Auto"} mode · `}
            {startedLabel}
          </span>
          <Button
            size="sm"
            variant={ctaVariant}
            className={cn(
              "ml-auto shrink-0 whitespace-nowrap",
              waiting && "bg-amber-500 text-amber-950 hover:bg-amber-500/85",
            )}
            title={waiting ? (gateHeadline ?? "Review the run") : undefined}
            aria-label={waiting && gateHeadline ? `Review run: ${gateHeadline}` : undefined}
            onClick={() => onOpen(anchor.current)}
          >
            {ctaLabel}
            <ArrowRight data-icon="inline-end" />
          </Button>
        </div>

        {session.state.topic && (
          <p className="font-(family-name:--font-lora) text-[21px] leading-snug">{session.state.topic}</p>
        )}

        <div className="flex min-w-0 flex-col gap-2.5">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <span className="font-semibold text-muted-foreground text-xs uppercase tracking-wider">
              Pipeline stages
            </span>
            {currentStageIndex >= 0 && currentStageLabel && (
              <span className="text-[13px] text-muted-foreground tabular-nums">
                Stage {currentStageIndex + 1} of {STAGES.length} <span aria-hidden="true">·</span>{" "}
                <strong className={cn("font-semibold", currentStageTone)}>{currentStageLabel}</strong>
              </span>
            )}
          </div>

          <ol className="grid grid-cols-2 gap-x-2.5 gap-y-3 sm:grid-cols-5 sm:gap-x-2" aria-label="Research pipeline">
            {STAGES.map(([key, label], index) => {
              const fromDetail = current?.stage_key === key ? current.status : undefined;
              const stageStatus =
                fromDetail ?? session.pipelineStages?.[key] ?? (key === "dataset" ? dataset?.status : undefined);
              const isCurrent = currentStageKey === key;
              const { state: stageState, label: stageLabel } = resolveStageMeta({
                isCurrent,
                waiting,
                paused,
                stageStatus,
                active,
                activeStepIndex,
                stepCount: stageSteps.length,
                currentStageIndex,
                index,
              });

              return (
                <li
                  key={key}
                  aria-current={isCurrent ? "step" : undefined}
                  aria-label={`Stage ${index + 1} ${label}: ${stageLabel}`}
                  className="flex min-w-0 flex-col gap-1.5"
                >
                  <StageProgressBar
                    state={stageState}
                    fillPercent={isCurrent ? currentStageProgress : undefined}
                    animate={animate && stageState === "current"}
                  />
                  <div className="flex min-w-0 items-center gap-1.5">
                    <StageStateIcon state={stageState} index={index} animate={animate} />
                    <span className={cn("truncate text-sm leading-snug", stageLabelClass(stageState))}>{label}</span>
                  </div>
                  <span className={cn("truncate pl-5 text-xs leading-tight", stageStatusClass(stageState))}>
                    {stageLabel}
                  </span>
                </li>
              );
            })}
          </ol>
        </div>

        <StageStepTrack
          stage={currentStageLabel ?? words(currentStageKey ?? "Research")}
          subStage={hypothesisSubStageLabel}
          steps={stageSteps}
          animate={animate}
        />

        <StatusCallout
          status={status}
          problem={problem}
          waiting={waiting}
          paused={paused}
          gateHeadline={gateHeadline}
          currentStageLabel={currentStageLabel}
          stagePositionLine={stagePositionLine}
          activeStep={activeStep}
          activeActor={activeActor}
          liveNarration={liveNarration}
          pickedHypotheses={pickedHypotheses}
        />
      </motion.section>

      <PipelineKpiStrip items={kpiItems} />
      <PipelineRunCharts session={session} />
    </div>
  );
}
