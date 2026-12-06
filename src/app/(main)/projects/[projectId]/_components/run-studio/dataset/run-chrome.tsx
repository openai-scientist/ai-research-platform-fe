import type { ReactNode } from "react";

import { cn } from "cn";
import { ArrowRight, ChevronDown, Flag, Lock } from "lucide-react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";

import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  type DatasetMode,
  type DatasetState,
  decisionDependency,
  type ScreenKey,
  words,
} from "@/lib/run-stream/dataset-model";
import type { RunState } from "@/lib/run-stream/run-state";
import { liveStageKey } from "@/lib/run-stream/selectors";

import { PulseDot } from "../run-bits";
import { AGENTS, STAGE_SHORT } from "../run-meta";
import { type StepTrackTone, StepTrackVisual } from "../step-track-visuals";
import { SCREENS, type Screen, STAGES, screenStatus } from "./screens";

type ViewProps = {
  state: DatasetState;
  view: ScreenKey;
  onView: (key: ScreenKey) => void;
  mode?: DatasetMode;
  evidence: ReadonlySet<ScreenKey>;
  unavailable: boolean;
  liveWork?: boolean;
};
export type PipelineStageKey = "dataset" | "hypothesis" | "experiment_design" | "execution" | "writing";
export type PipelineStages = Partial<Record<PipelineStageKey, string>>;

function dependencyLabel(state: DatasetState, screen: ScreenKey, mode?: DatasetMode) {
  if (mode !== "light") return undefined;
  const decision = decisionDependency(state, screen);
  if (!decision) return undefined;
  const source = SCREENS.find((entry) => entry.key === decision.screen)?.label;
  return decision.status === "asked" ? `Waits for your answer from ${source}` : `Uses your answer from ${source}`;
}

function ScreenButton({
  screen,
  state,
  view,
  onView,
  mode,
  evidence,
  unavailable,
  liveWork = false,
}: ViewProps & { screen: Screen }) {
  const status = screenStatus(state, screen.key, evidence, unavailable);
  const needsYou = status === "Needs you";
  const paused = state.phase === "paused";
  const gateOpen = Boolean(state.gate);
  const runningAttempt = state.status === "RUNNING" && !paused && !gateOpen;
  const currentWork = liveWork && status === "Working" && !paused && !gateOpen;
  const parallelWork =
    liveWork && runningAttempt && state.progress[screen.key]?.running === true && status !== "Needs you";
  const working = Boolean(currentWork) || Boolean(parallelWork);
  const displayStatus =
    paused && status === "Working" ? "Paused" : working ? "Working" : status === "Working" ? "Started" : status;
  const decision = mode === "light" && state.decisions.findLast((item) => item.screen === screen.key);
  const depends = dependencyLabel(state, screen.key, mode);
  const label = [screen.label, displayStatus, depends, decision ? decision.title : undefined]
    .filter(Boolean)
    .join(" · ");
  const selected = view === screen.key;
  let tone: StepTrackTone = "quiet";
  if (needsYou) tone = "waiting";
  else if (working) tone = "working";
  else if (status === "Working" || status === "Started") tone = "started";
  else if (status === "Recorded" || status === "Evidence available") tone = "recorded";
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      aria-current={selected ? "step" : undefined}
      onClick={() => onView(screen.key)}
      className={cn(
        "relative flex h-full min-w-0 flex-1 flex-col justify-center gap-1 rounded-sm px-1 text-left text-xs outline-none hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring",
        !evidence.has(screen.key) && status === "Awaiting result" && "text-muted-foreground",
      )}
    >
      <span className="flex min-w-0 items-center gap-1">
        <span className={cn("min-w-0 truncate", selected ? "font-semibold" : "font-medium")}>{screen.label}</span>
        {needsYou && <Flag aria-hidden className="ml-auto size-2.5 shrink-0 text-amber-700" />}
        {depends && <ArrowRight aria-hidden className="ml-auto size-3 shrink-0 text-muted-foreground" />}
      </span>
      <StepTrackVisual tone={tone} selected={selected} animateWorking={liveWork && working} />
    </button>
  );
}

function statusText(status?: string) {
  return status ? words(status.toLowerCase()) : "No status recorded";
}

function PipelineStagePill({
  number,
  label,
  status,
  selected,
  disabled,
  locked,
  needsYou,
  onClick,
  controls,
}: {
  number: number;
  label: string;
  status?: string;
  selected: boolean;
  disabled: boolean;
  locked: boolean;
  needsYou?: boolean;
  onClick?: () => void;
  controls?: string;
}) {
  const reducedMotion = useReducedMotion();
  const normalized = status?.toUpperCase();
  const running =
    !locked && !needsYou && (normalized === "RUNNING" || normalized === "IN_PROGRESS" || normalized === "ACTIVE");
  const collapsedRunning = !selected && running;
  const collapsedNeedsYou = !selected && Boolean(needsYou);
  const stageStatus = locked ? "Locked" : needsYou ? "Needs you" : statusText(status);
  const description = `${String(number).padStart(2, "0")} ${label} · ${stageStatus}`;
  return (
    <Button
      size="xs"
      variant={selected ? "outline" : "ghost"}
      className={cn(
        "relative shrink-0 px-1.5",
        selected && needsYou && "border-amber-500/60 bg-amber-500/10",
        collapsedNeedsYou &&
          "bg-amber-500/12 text-amber-900 ring-1 ring-amber-500/40 hover:bg-amber-500/20 dark:text-amber-200",
        collapsedRunning && "bg-sky-500/10 text-sky-900 ring-1 ring-sky-500/35 hover:bg-sky-500/15 dark:text-sky-200",
        locked && "px-0.5 text-muted-foreground disabled:opacity-100 md:px-1.5",
      )}
      aria-label={description}
      aria-current={selected ? "step" : undefined}
      aria-expanded={selected}
      aria-controls={selected ? controls : undefined}
      title={description}
      disabled={disabled}
      onClick={onClick}
    >
      <span className={cn("font-mono", collapsedRunning ? "text-sky-700 dark:text-sky-300" : "text-muted-foreground")}>
        {String(number).padStart(2, "0")}
      </span>
      {locked && <Lock aria-hidden />}
      {collapsedRunning && <PulseDot className="bg-sky-500" />}
      {needsYou && <Flag aria-hidden className="text-amber-700" />}
      <span className="whitespace-nowrap">{label}</span>
      {locked && <span aria-hidden className="absolute inset-x-1 -bottom-1 border-b border-dashed border-current" />}
      {collapsedRunning && (
        <span
          aria-hidden
          className="pointer-events-none absolute inset-x-1.5 -bottom-[3px] h-0.5 overflow-hidden rounded-full bg-sky-500/25"
        >
          {!reducedMotion && (
            <motion.span
              className="absolute inset-y-0 left-0 w-1/2 rounded-full bg-gradient-to-r from-transparent via-sky-500 to-transparent"
              animate={{ x: ["-100%", "240%"] }}
              transition={{ duration: 1.5, repeat: Number.POSITIVE_INFINITY, ease: "easeInOut" }}
            />
          )}
        </span>
      )}
    </Button>
  );
}

function PipelineStageTrack({
  selectedStage,
  statuses,
  datasetAvailable,
  hypothesisAvailable,
  datasetNeedsYou,
  hypothesisNeedsYou,
  experimentDesignNeedsYou,
  executionNeedsYou,
  datasetSteps,
  hypothesisSteps,
  platformSteps,
  onDataset,
  onHypothesis,
  onStage,
}: {
  selectedStage: PipelineStageKey;
  statuses?: PipelineStages;
  datasetAvailable: boolean;
  hypothesisAvailable: boolean;
  datasetNeedsYou?: boolean;
  hypothesisNeedsYou?: boolean;
  experimentDesignNeedsYou?: boolean;
  executionNeedsYou?: boolean;
  datasetSteps?: ReactNode;
  hypothesisSteps?: ReactNode;
  platformSteps?: ReactNode;
  onDataset?: () => void;
  onHypothesis?: () => void;
  onStage?: (stage: PipelineStageKey) => void;
}) {
  const reducedMotion = useReducedMotion();
  const stages: { key: PipelineStageKey; label: string }[] = [
    { key: "dataset", label: STAGES[0] },
    { key: "hypothesis", label: STAGES[1] },
    { key: "experiment_design", label: STAGES[2] },
    { key: "execution", label: STAGES[3] },
    { key: "writing", label: STAGES[4] },
  ];
  const steps =
    selectedStage === "dataset" ? datasetSteps : selectedStage === "hypothesis" ? hypothesisSteps : platformSteps;
  return (
    <nav
      aria-label="Pipeline stages"
      className="flex h-12 min-w-0 shrink-0 items-center gap-1 overflow-x-auto overflow-y-hidden border-b px-2 md:gap-2 md:px-4"
    >
      <ol className="flex h-full min-w-0 flex-1 items-center gap-1" aria-label="Available pipeline stages">
        {stages.map((stage, index) => {
          const selected = selectedStage === stage.key;
          const available =
            stage.key === "dataset"
              ? datasetAvailable
              : stage.key === "hypothesis"
                ? hypothesisAvailable
                : Boolean(statuses?.[stage.key]);
          const onClick = () => {
            if (stage.key === "dataset") onDataset?.();
            else if (stage.key === "hypothesis") onHypothesis?.();
            onStage?.(stage.key);
          };
          return (
            <li key={stage.key} className="contents">
              <motion.span
                layout={reducedMotion ? false : "position"}
                transition={{ type: "spring", stiffness: 420, damping: 36 }}
                className="inline-flex shrink-0 items-center"
              >
                <PipelineStagePill
                  number={index + 1}
                  label={stage.label}
                  status={statuses?.[stage.key]}
                  selected={selected}
                  disabled={!available || (!onStage && (stage.key === "dataset" ? !onDataset : !onHypothesis))}
                  locked={!available && !selected}
                  needsYou={
                    stage.key === "dataset"
                      ? datasetNeedsYou
                      : stage.key === "hypothesis"
                        ? hypothesisNeedsYou
                        : stage.key === "experiment_design"
                          ? experimentDesignNeedsYou
                          : stage.key === "execution"
                            ? executionNeedsYou
                            : false
                  }
                  controls={selected ? `${stage.key}-steps` : undefined}
                  onClick={onClick}
                />
              </motion.span>
              <AnimatePresence initial={false}>
                {selected && steps && (
                  <motion.div
                    key={`${stage.key}-steps`}
                    initial={reducedMotion ? false : { flexGrow: 0.001, opacity: 0, x: -8 }}
                    animate={{ flexGrow: 1, opacity: 1, x: 0 }}
                    exit={reducedMotion ? { opacity: 0 } : { flexGrow: 0.001, opacity: 0, x: -6 }}
                    transition={
                      reducedMotion
                        ? { duration: 0 }
                        : {
                            flexGrow: { duration: 0.34, ease: [0.16, 1, 0.3, 1] },
                            opacity: { duration: 0.2 },
                            x: { duration: 0.3, ease: [0.16, 1, 0.3, 1] },
                          }
                    }
                    className="flex h-full min-w-0 basis-0 items-center overflow-hidden max-sm:min-w-max"
                  >
                    {steps}
                  </motion.div>
                )}
              </AnimatePresence>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

type DatasetTrackProps = ViewProps & {
  onRun?: () => void;
  hypothesisAvailable: boolean;
  pipelineStages?: PipelineStages;
};

export function DatasetTrack({
  state,
  view,
  onView,
  mode,
  evidence,
  unavailable,
  onRun,
  hypothesisAvailable,
  pipelineStages,
}: DatasetTrackProps) {
  const needsYou = Boolean(state.gate) || state.status === "COMPLETED";
  const datasetSteps = <DatasetSteps {...{ state, view, onView, mode, evidence, unavailable }} />;

  return (
    <PipelineStageTrack
      selectedStage="dataset"
      statuses={{ ...pipelineStages, dataset: state.status ?? pipelineStages?.dataset }}
      datasetAvailable={Boolean(state.stageId)}
      hypothesisAvailable={hypothesisAvailable}
      datasetNeedsYou={needsYou}
      datasetSteps={datasetSteps}
      onDataset={() => onView(state.current)}
      onHypothesis={onRun}
    />
  );
}

export function DatasetSteps({ state, view, onView, mode, evidence, unavailable, liveWork = false }: ViewProps) {
  const index = SCREENS.findIndex((screen) => screen.key === view);
  const screenButton = (screen: Screen) => (
    <ScreenButton
      key={screen.key}
      screen={screen}
      state={state}
      view={view}
      onView={onView}
      mode={mode}
      evidence={evidence}
      unavailable={unavailable}
      liveWork={liveWork}
    />
  );
  return (
    <section
      id="dataset-steps"
      aria-label="Steps of the Dataset stage"
      className="flex min-w-0 flex-1 items-center sm:h-full"
    >
      <div className="hidden h-full min-w-0 flex-1 gap-1 pt-2 sm:flex">{SCREENS.map(screenButton)}</div>
      <div className="min-w-0 sm:hidden">
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button size="xs" variant="ghost" className="max-w-full">
              <span className="shrink-0 font-mono">
                {index + 1}/{SCREENS.length} ·
              </span>
              <span className="min-w-0 truncate">{SCREENS[index].label}</span>
              <ChevronDown data-icon="inline-end" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="w-max min-w-48">
            <DropdownMenuGroup>
              <DropdownMenuRadioGroup
                value={view}
                onValueChange={(key) => {
                  const screen = SCREENS.find((item) => item.key === key);
                  if (screen) onView(screen.key);
                }}
              >
                {SCREENS.map((screen) => (
                  <DropdownMenuRadioItem value={screen.key} key={screen.key} className="whitespace-nowrap">
                    {screen.label}
                    {screenStatus(state, screen.key, evidence, unavailable) === "Needs you" && (
                      <Flag className="size-3 text-amber-700" aria-label="Needs you" />
                    )}
                  </DropdownMenuRadioItem>
                ))}
              </DropdownMenuRadioGroup>
            </DropdownMenuGroup>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </section>
  );
}

function isParallelHypothesisStepWorking(stage: RunState["stages"][string] | undefined, lastSeq: number): boolean {
  if (!stage) return false;
  const c = stage.content;
  if (c.stage === "screen" && c.progress) {
    return (
      c.progress.running > 0 ||
      c.progress.looking_up > 0 ||
      (c.progress.total > 0 && c.progress.done < c.progress.total)
    );
  }
  if (c.stage === "read" && c.progress) {
    const { extract, support, appraise } = c.progress;
    return Boolean(
      (extract && extract.total > 0 && extract.done < extract.total) ||
        (support && support.total > 0 && support.done < support.total) ||
        (appraise && ((appraise.total > 0 && appraise.done < appraise.total) || appraise.pending > 0)),
    );
  }
  if (c.stage === "search" && c.rounds.length > 0) {
    const searchCheckOpen = c.checks.some((item) => item.key === "search_log" && item.state !== "green");
    return Boolean(
      (stage.lastUpdatedSeq !== undefined && stage.lastUpdatedSeq >= lastSeq) ||
        (c.rounds.length > 1 && searchCheckOpen),
    );
  }
  return false;
}

function HypothesisSteps({
  state,
  viewKey,
  onView,
}: {
  state: RunState;
  viewKey: string | null;
  onView: (key: string) => void;
}) {
  const currentKey = liveStageKey(state);
  const liveIndex = state.plan.findIndex((step) => step.key === currentKey);
  const currentView = viewKey ?? currentKey;
  const runActive = !state.completed && state.lifecycle === "running" && !state.gate && !state.stopped;
  const items = state.plan.map((plan, index) => {
    const stage = state.stages[plan.key];
    const live = plan.key === currentKey && !state.completed && state.lifecycle !== "failed";
    const parallelWorking = runActive && !live && isParallelHypothesisStepWorking(stage, state.lastSeq);
    const past = !parallelWorking && (stage?.status === "done" || (liveIndex >= 0 && index < liveIndex));
    const waiting = live && Boolean(state.gate);
    const doneSteps = stage?.doneStepIds.length ?? 0;
    const totalSteps = stage?.plan.steps.length ?? 0;
    const searchRounds = stage?.content.stage === "search" ? stage.content.rounds.length : 0;
    const roundBadge = plan.round ? `R${plan.round}` : searchRounds > 1 ? `R${searchRounds}` : null;
    const baseWorking =
      live &&
      runActive &&
      stage?.status === "active" &&
      Boolean(stage.currentStepId && !stage.doneStepIds.includes(stage.currentStepId));
    const working = baseWorking || parallelWorking;
    return {
      key: plan.key,
      label: STAGE_SHORT[plan.stage],
      roundBadge,
      // numbered under the Hypothesis stage, as 3.1 is under Experiment design
      number: `2.${index + 1}`,
      fullLabel: `${STAGE_SHORT[plan.stage]}${roundBadge ? ` · ${roundBadge}` : ""}`,
      available: Boolean(stage),
      current: live,
      past,
      waiting,
      gate: Boolean(plan.has_gate),
      selected: plan.key === currentView,
      working,
      fill: past ? 100 : totalSteps > 0 ? (doneSteps / totalSteps) * 100 : 0,
    };
  });
  const selected = items.find((item) => item.selected) ?? items.find((item) => item.key === currentKey) ?? items[0];
  if (!items.length) return null;

  const desktop = (
    <ol className="hidden h-full min-w-0 flex-1 items-center gap-0.5 pt-2 sm:flex">
      {items.map((item) => (
        <li key={item.key} className="relative h-full min-w-0 flex-1 basis-0">
          <button
            type="button"
            disabled={!item.available}
            onClick={() => onView(item.key)}
            aria-current={item.selected ? "step" : undefined}
            title={`${item.number} ${item.fullLabel}`}
            className={cn(
              "flex h-full w-full min-w-0 cursor-pointer flex-col justify-center gap-1 rounded-sm px-1 text-left text-xs outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-default",
              item.past || item.current || item.selected ? "text-foreground" : "text-muted-foreground",
              item.selected && "font-semibold",
            )}
          >
            <span className="flex min-w-0 items-center gap-1">
              <span className="shrink-0 font-mono text-[10px] text-muted-foreground">{item.number}</span>
              {item.roundBadge && (
                <span className="shrink-0 rounded bg-muted px-1 font-mono text-[9px] text-muted-foreground">
                  {item.roundBadge}
                </span>
              )}
              <span className="min-w-0 truncate">{item.label}</span>
              {item.gate && (
                <Flag
                  className={cn("ml-auto size-2.5 shrink-0", item.waiting ? "text-amber-700" : "text-muted-foreground")}
                />
              )}
            </span>
            <StepTrackVisual
              tone={
                item.waiting
                  ? "waiting"
                  : item.working
                    ? "working"
                    : item.past
                      ? "recorded"
                      : item.current
                        ? "started"
                        : "quiet"
              }
              selected={item.selected}
              progress={item.current || item.working ? item.fill : undefined}
              animateWorking={item.working}
            />
          </button>
        </li>
      ))}
    </ol>
  );

  return (
    <section
      id="hypothesis-steps"
      aria-label="Steps of the Hypothesis stage"
      className="flex min-w-0 flex-1 items-center sm:h-full"
    >
      {desktop}
      <div className="min-w-0 sm:hidden">
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button size="xs" variant="ghost" className="max-w-full">
              <span className="shrink-0 font-mono">{selected?.number}</span>
              <span className="min-w-0 truncate">{selected?.fullLabel}</span>
              {selected?.gate && (
                <Flag className={cn("size-3", selected.waiting ? "text-amber-700" : "text-muted-foreground")} />
              )}
              <ChevronDown data-icon="inline-end" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start">
            <DropdownMenuRadioGroup value={selected?.key ?? ""} onValueChange={onView}>
              {items.map((item) => (
                <DropdownMenuRadioItem value={item.key} key={item.key} disabled={!item.available}>
                  <span className="shrink-0 font-mono text-muted-foreground text-xs">{item.number}</span>
                  <span className="min-w-0 flex-1 truncate">{item.fullLabel}</span>
                  {item.gate && (
                    <Flag className={cn("size-3", item.waiting ? "text-amber-700" : "text-muted-foreground")} />
                  )}
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </section>
  );
}

export function HypothesisTrack({
  state,
  viewKey,
  onView,
  datasetAvailable,
  onDataset,
  pipelineStages,
  selectedStage = "hypothesis",
  hypothesisAvailable = true,
  experimentDesignNeedsYou = false,
  executionNeedsYou = false,
  datasetSteps,
  platformSteps,
  onStage,
}: {
  state: RunState;
  viewKey: string | null;
  onView: (key: string) => void;
  datasetAvailable: boolean;
  onDataset?: () => void;
  pipelineStages?: PipelineStages;
  selectedStage?: PipelineStageKey;
  hypothesisAvailable?: boolean;
  experimentDesignNeedsYou?: boolean;
  executionNeedsYou?: boolean;
  datasetSteps?: ReactNode;
  platformSteps?: ReactNode;
  onStage?: (stage: PipelineStageKey) => void;
}) {
  const steps = <HypothesisSteps state={state} viewKey={viewKey} onView={onView} />;
  return (
    <PipelineStageTrack
      selectedStage={selectedStage}
      statuses={pipelineStages}
      datasetAvailable={datasetAvailable}
      hypothesisAvailable={hypothesisAvailable}
      hypothesisNeedsYou={Boolean(state.gate)}
      experimentDesignNeedsYou={experimentDesignNeedsYou}
      executionNeedsYou={executionNeedsYou}
      datasetSteps={datasetSteps}
      hypothesisSteps={steps}
      platformSteps={platformSteps}
      onDataset={onDataset}
      onStage={onStage}
    />
  );
}
