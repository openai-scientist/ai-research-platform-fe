import type { ReactNode } from "react";

import { cn } from "cn";
import { ArrowRight, ChevronDown, Flag } from "lucide-react";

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

import { AGENTS, STAGE_SHORT } from "../run-meta";
import { Lane } from "./scene-ui";
import { SCREENS, type Screen, STAGES, screenStatus } from "./screens";

type ViewProps = {
  state: DatasetState;
  view: ScreenKey;
  onView: (key: ScreenKey) => void;
  mode?: DatasetMode;
  evidence: ReadonlySet<ScreenKey>;
  unavailable: boolean;
};
export type PipelineStageKey = "dataset" | "hypothesis" | "experiment_design" | "execution" | "writing";
export type PipelineStages = Partial<Record<PipelineStageKey, string>>;

const parallel = SCREENS.filter((screen) => "lane" in screen);

function dependencyLabel(state: DatasetState, screen: ScreenKey, mode?: DatasetMode) {
  if (mode !== "light") return undefined;
  const decision = decisionDependency(state, screen);
  if (!decision) return undefined;
  const source = SCREENS.find((entry) => entry.key === decision.screen)?.label;
  return decision.status === "asked" ? `Waits for your answer from ${source}` : `Uses your answer from ${source}`;
}

function ScreenButton({ screen, state, view, onView, mode, evidence, unavailable }: ViewProps & { screen: Screen }) {
  const status = screenStatus(state, screen.key, evidence, unavailable);
  const needsYou = status === "Needs you";
  const decision = mode === "light" && state.decisions.findLast((item) => item.screen === screen.key);
  const depends = dependencyLabel(state, screen.key, mode);
  const label = [screen.label, status, depends, decision ? decision.title : undefined].filter(Boolean).join(" · ");
  const selected = view === screen.key;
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
        {"lane" in screen && <Lane lane={screen.lane} />}
        <span className="min-w-0 truncate font-medium">{screen.label}</span>
        {needsYou && <Flag aria-hidden className="ml-auto size-2.5 shrink-0 text-amber-600" />}
        {depends && <ArrowRight aria-hidden className="ml-auto size-3 shrink-0 text-muted-foreground" />}
      </span>
      <span aria-hidden className="block h-1 w-full overflow-hidden rounded-full bg-muted">
        <span
          className={cn(
            "block h-full rounded-full",
            (status === "Recorded" || status === "Evidence available") && "w-full bg-foreground",
            status === "Started" && "w-1 bg-foreground/60",
            status === "Working" && "w-2 bg-sky-500",
            needsYou && "w-2 bg-amber-500",
          )}
        />
      </span>
      {selected && <span aria-hidden className="absolute inset-x-1 bottom-0 h-px bg-foreground" />}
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
  needsYou,
  onClick,
  controls,
}: {
  number: number;
  label: string;
  status?: string;
  selected: boolean;
  disabled: boolean;
  needsYou?: boolean;
  onClick?: () => void;
  controls?: string;
}) {
  const description = `${String(number).padStart(2, "0")} ${label} · ${needsYou ? "Needs you" : statusText(status)}`;
  return (
    <Button
      size="xs"
      variant={selected ? "outline" : "ghost"}
      className={cn("shrink-0 px-0.5 md:px-1.5", selected && needsYou && "border-amber-500/60 bg-amber-500/10")}
      aria-label={description}
      aria-current={selected ? "step" : undefined}
      aria-expanded={selected}
      aria-controls={selected ? controls : undefined}
      title={description}
      disabled={disabled}
      onClick={onClick}
    >
      <span className="font-mono text-muted-foreground">{String(number).padStart(2, "0")}</span>
      {needsYou && <Flag aria-hidden className="text-amber-600" />}
      <span className="whitespace-nowrap">{label}</span>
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
  datasetSteps?: ReactNode;
  hypothesisSteps?: ReactNode;
  platformSteps?: ReactNode;
  onDataset?: () => void;
  onHypothesis?: () => void;
  onStage?: (stage: PipelineStageKey) => void;
}) {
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
      <ol className="flex min-w-0 flex-1 items-center gap-1" aria-label="Available pipeline stages">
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
              <PipelineStagePill
                number={index + 1}
                label={stage.label}
                status={statuses?.[stage.key]}
                selected={selected}
                disabled={!available || (!onStage && (stage.key === "dataset" ? !onDataset : !onHypothesis))}
                needsYou={
                  stage.key === "dataset" ? datasetNeedsYou : stage.key === "hypothesis" ? hypothesisNeedsYou : false
                }
                controls={selected ? `${stage.key}-steps` : undefined}
                onClick={onClick}
              />
              {selected && steps}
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

export function DatasetSteps({ state, view, onView, mode, evidence, unavailable }: ViewProps) {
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
    />
  );
  return (
    <section
      id="dataset-steps"
      aria-label="Steps of the Dataset stage"
      className="flex min-w-0 flex-1 items-center sm:h-full"
    >
      <div className="hidden h-full min-w-0 flex-1 gap-0.5 pt-2 sm:flex">
        {SCREENS.slice(0, 2).map(screenButton)}
        <div className="relative flex min-w-0 flex-[4] gap-0.5 rounded-t-sm border-border/90 border-x border-t">
          <span className="absolute -top-2 left-1 bg-background px-1 font-mono text-[9px] text-muted-foreground uppercase">
            Side by side
          </span>
          {parallel.map(screenButton)}
        </div>
        {SCREENS.slice(6).map(screenButton)}
      </div>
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
          <DropdownMenuContent align="start">
            <DropdownMenuGroup>
              <DropdownMenuRadioGroup
                value={view}
                onValueChange={(key) => {
                  const screen = SCREENS.find((item) => item.key === key);
                  if (screen) onView(screen.key);
                }}
              >
                {SCREENS.map((screen) => (
                  <DropdownMenuRadioItem value={screen.key} key={screen.key}>
                    {"lane" in screen && <Lane lane={screen.lane} />}
                    {screen.label}
                    {screenStatus(state, screen.key, evidence, unavailable) === "Needs you" && (
                      <Flag className="size-3 text-amber-600" aria-label="Needs you" />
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
  const items = state.plan.map((plan, index) => {
    const stage = state.stages[plan.key];
    const live = plan.key === currentKey && !state.completed && state.lifecycle !== "failed";
    const past = stage?.status === "done" || (liveIndex >= 0 && index < liveIndex);
    const waiting = live && Boolean(state.gate);
    const doneSteps = stage?.doneStepIds.length ?? 0;
    const totalSteps = stage?.plan.steps.length ?? 0;
    return {
      key: plan.key,
      label: STAGE_SHORT[plan.stage],
      fullLabel: `${STAGE_SHORT[plan.stage]}${plan.round ? ` · R${plan.round}` : ""}`,
      available: Boolean(stage),
      current: live,
      past,
      waiting,
      gate: Boolean(plan.has_gate),
      selected: plan.key === currentView,
      fill: past ? 100 : live ? Math.max(4, (doneSteps / (totalSteps || 1)) * 100) : 0,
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
            title={item.fullLabel}
            className={cn(
              "flex h-full w-full min-w-0 flex-col justify-center gap-1 rounded-sm px-1 text-left text-xs outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-default",
              item.past || item.current || item.selected ? "text-foreground" : "text-muted-foreground",
              item.selected && "font-semibold",
            )}
          >
            <span className="flex min-w-0 items-center gap-1">
              {item.fullLabel.includes(" · R") && (
                <span className="shrink-0 rounded bg-muted px-1 font-mono text-[9px] text-muted-foreground">
                  R{item.fullLabel.split(" · R")[1]}
                </span>
              )}
              <span className="min-w-0 truncate">{item.label}</span>
              {item.gate && (
                <Flag
                  className={cn("ml-auto size-2.5 shrink-0", item.waiting ? "text-amber-600" : "text-muted-foreground")}
                />
              )}
            </span>
            <span className="relative block h-1 w-full overflow-hidden rounded-full bg-muted">
              <span
                className={cn(
                  "absolute inset-y-0 left-0 rounded-full",
                  item.waiting ? "bg-amber-500" : item.current ? "bg-sky-500" : "bg-foreground",
                )}
                style={{ width: `${item.fill}%` }}
              />
            </span>
          </button>
          {item.selected && <span aria-hidden className="absolute inset-x-1 bottom-0 h-px bg-foreground" />}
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
              <span className="shrink-0 font-mono">
                {items.findIndex((item) => item.key === selected?.key) + 1}/{items.length} ·
              </span>
              <span className="min-w-0 truncate">{selected?.fullLabel}</span>
              {selected?.gate && (
                <Flag className={cn("size-3", selected.waiting ? "text-amber-600" : "text-muted-foreground")} />
              )}
              <ChevronDown data-icon="inline-end" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start">
            <DropdownMenuRadioGroup value={selected?.key ?? ""} onValueChange={onView}>
              {items.map((item) => (
                <DropdownMenuRadioItem value={item.key} key={item.key} disabled={!item.available}>
                  <span className="min-w-0 flex-1 truncate">{item.fullLabel}</span>
                  {item.gate && (
                    <Flag className={cn("size-3", item.waiting ? "text-amber-600" : "text-muted-foreground")} />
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
      datasetSteps={datasetSteps}
      hypothesisSteps={steps}
      platformSteps={platformSteps}
      onDataset={onDataset}
      onStage={onStage}
    />
  );
}
