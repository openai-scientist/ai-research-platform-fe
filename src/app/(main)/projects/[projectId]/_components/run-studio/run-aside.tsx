"use client";

import { useEffect, useRef, useState } from "react";

import { cn } from "cn";
import { Check, ChevronRight, FileText, Flag, Play } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";

import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import type { AgentRole } from "@/lib/run-stream/contract";
import type { DatasetMode, DatasetState, ScreenKey } from "@/lib/run-stream/dataset-model";
import type { RunState } from "@/lib/run-stream/run-state";
import { GATE_TITLE, inSentence, nextStop } from "@/lib/run-stream/selectors";

import { curatedDatasetActivity, DatasetActivity, DatasetNowCard } from "./dataset/dataset-aside";
import { datasetActor, screenPrimaryRole } from "./dataset/screens";
import { AgentAvatar, Caret, TypedLine, WorkOrb } from "./run-bits";
import { AGENTS, RULE_IDS, RULES, TEAM } from "./run-meta";
import type { ExecutionModel, ExecutionView } from "./scenes/execution-model";
import { ExecutionActivity, ExecutionNowTasks } from "./scenes/execution-task-list";
import { ExperimentDesignActivityList, useExperimentDesignActivity } from "./scenes/experiment-design-activity-list";
import { ExperimentDesignNowCard } from "./scenes/experiment-design-aside";
import type { ExperimentDesignAsideState, ExperimentDesignViewKey } from "./scenes/experiment-design-model";

const PLATFORM_STAGE_LABELS: Record<string, string> = {
  dataset: "Dataset",
  hypothesis: "Hypothesis",
  experiment_design: "Experiment design",
  execution: "Execution",
  writing: "Writing",
};

function PlatformNowCard({
  stageKey,
  status,
  stepKey,
}: {
  stageKey: string;
  status?: string;
  stepKey?: string | null;
}) {
  return (
    <div className="flex flex-col gap-2 rounded-xl bg-card p-3.5 shadow-xs ring-1 ring-foreground/10">
      <div className="flex justify-between gap-2 text-muted-foreground text-xs">
        <b className="font-medium text-foreground">{PLATFORM_STAGE_LABELS[stageKey] ?? stageKey}</b>
        <span>{status ?? "No status reported"}</span>
      </div>
      <h3 className="font-semibold text-[15px] tracking-tight">
        {stepKey ? `Platform step · ${stepKey}` : "Limited live view"}
      </h3>
      <p className="text-sm text-muted-foreground">
        The Platform stage record is available; detailed stage activity is not exposed in this sidebar yet.
      </p>
    </div>
  );
}

/** A stage the run has left: what it settled, so its card never looks as if it still works. */
const STAGE_DONE_WORDS: Record<string, { title: string; body: string }> = {
  ACCEPTED: {
    title: "Accepted",
    body: "You accepted this stage, and the next stages work from what it handed off. Use the parts above to look back at how it got there.",
  },
  SUPERSEDED: {
    title: "Replaced by a later round",
    body: "A later round of the run replaced this result. It stays here so you can look back at it.",
  },
};

/** Whether a platform stage status means the stage is finished and the run has moved past it. */
export function stageIsDone(status: string | null | undefined) {
  return Boolean(status && STAGE_DONE_WORDS[status.toUpperCase()]);
}

export function StageDoneCard({
  stageKey,
  status,
  compact = false,
}: {
  stageKey: string;
  status: string;
  /** One line, for the narrow screen where the aside is folded away. */
  compact?: boolean;
}) {
  const words = STAGE_DONE_WORDS[status.toUpperCase()];
  if (!words) return null;
  return (
    <div className="flex flex-col gap-2 rounded-xl bg-card p-3.5 shadow-xs ring-1 ring-foreground/10">
      <div className="flex justify-between gap-2 text-muted-foreground text-xs">
        <b className="font-medium text-foreground">{PLATFORM_STAGE_LABELS[stageKey] ?? stageKey}</b>
        <span>Finished</span>
      </div>
      <h3 className="font-semibold text-[15px] tracking-tight">{words.title}</h3>
      {!compact && <p className="text-muted-foreground text-sm leading-relaxed">{words.body}</p>}
    </div>
  );
}

function OpenGateNotice({ gate }: { gate: { location: string; title: string } }) {
  return (
    <div className="grid grid-cols-[auto_1fr] gap-2.5 rounded-xl border border-amber-500/50 bg-amber-500/10 p-3 text-xs">
      <span className="grid size-7 place-items-center rounded-lg bg-amber-500/20 text-amber-800 dark:text-amber-300">
        <Flag className="size-3.5" />
      </span>
      <span>
        <b className="block font-semibold text-[13px]">Waiting for you · {gate.location}</b>
        <span className="text-muted-foreground">
          {gate.title.replace(/[.?!]$/, "")}. Nothing runs until you answer.
        </span>
      </span>
    </div>
  );
}

function Team({ active, includeSteward = false }: { active: AgentRole | null; includeSteward?: boolean }) {
  const members: AgentRole[] = includeSteward && !TEAM.includes("steward") ? ["steward", ...TEAM] : TEAM;
  return (
    // One row: the speaker's name gives way before the row wraps and the card below jumps.
    <div className="flex gap-px overflow-hidden border-b px-3 py-3">
      {members.map((role) => {
        const on = role === active;
        const agent = AGENTS[role];
        // The avatar already reads "PI"; a name that repeats it is left out.
        const named = on && agent.name !== agent.initials;
        return (
          <motion.span
            key={role}
            layout
            transition={{ type: "spring", stiffness: 400, damping: 32 }}
            className={cn(
              "inline-flex shrink-0 items-center rounded-full p-0.5",
              on && agent.soft.split(" ")[0],
              named && "min-w-0 shrink gap-1.5 pr-2",
            )}
          >
            <span className="relative">
              <AgentAvatar
                agent={role}
                size="sm"
                className={cn(
                  "size-6 transition-colors duration-300",
                  // a waiting agent is grey, not faded: its initials still read at full contrast
                  !on && "bg-muted text-muted-foreground ring-border dark:text-muted-foreground",
                )}
              />
              {on && (
                <span
                  className={cn(
                    "absolute -inset-[3px] animate-ping rounded-full opacity-40 ring-[1.5px] ring-current",
                    agent.text,
                  )}
                />
              )}
            </span>
            <AnimatePresence>
              {named && (
                <motion.span
                  initial={{ width: 0, opacity: 0 }}
                  animate={{ width: "auto", opacity: 1 }}
                  exit={{ width: 0, opacity: 0 }}
                  className={cn("min-w-0 truncate font-semibold text-xs", agent.text)}
                >
                  {agent.name}
                </motion.span>
              )}
            </AnimatePresence>
          </motion.span>
        );
      })}
    </div>
  );
}

/** Without news for this long, the card says the step is still going. */
const QUIET_MS = 3000;

const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;

/** The step is still going though nothing new has come for a while: how long it has run. */
function StillWorking({ since }: { since?: string }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);
  const started = since ? Date.parse(since) : Number.NaN;
  const seconds = Number.isFinite(started) ? Math.max(0, Math.round((now - started) / 1000)) : null;
  return (
    <motion.span
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      className="tabular-nums"
      role="status"
    >
      · Still working{seconds !== null && seconds < 6 * 3600 ? ` ${clock(seconds)}` : ""}
    </motion.span>
  );
}

export function NowCard({
  state,
  holding,
  onContinue,
  compact,
  typing = false,
}: {
  state: RunState;
  holding: boolean;
  onContinue(): void;
  compact?: boolean;
  /** Type out narration that arrives as whole lines (a backend run); a mock run streams it word by word. */
  typing?: boolean;
}) {
  const stage = state.currentStageKey ? state.stages[state.currentStageKey] : undefined;
  const steps = stage?.plan.steps ?? [];
  const step = steps.find((s) => s.id === stage?.currentStepId);
  const index = step ? steps.indexOf(step) : -1;
  const message = state.message;
  const speaker: AgentRole | null = message?.actor ?? step?.actor ?? null;
  // Quiet: nothing new for a while. The engine works in long calls, and the card should not look stuck.
  const [quietAt, setQuietAt] = useState(-1);
  const lastSeq = state.lastSeq;
  useEffect(() => {
    const timer = window.setTimeout(() => setQuietAt(lastSeq), QUIET_MS);
    return () => window.clearTimeout(timer);
  }, [lastSeq]);
  // Paused runs hold still; the orb only moves while work goes on or a stop waits for you.
  const moving = state.lifecycle === "running" || state.lifecycle === "awaiting_review";
  const working = quietAt === lastSeq && Boolean(step) && !step?.gate && !state.gate && state.lifecycle === "running";

  if (state.completed)
    return (
      <div className="flex flex-col gap-2 rounded-xl bg-card p-3.5 ring-1 ring-foreground/10">
        <span className="text-muted-foreground text-xs">Finished</span>
        <h3 className="font-semibold text-[15px]">Run complete</h3>
        <p className="text-muted-foreground text-sm">
          {state.paperTitle
            ? "The paper is published. Use the stages above to look back at any part of the run."
            : "The hypotheses are picked. Experiments are switched off for now; use the stages above to look back."}
        </p>
      </div>
    );

  if (state.lifecycle === "failed")
    return (
      <div className="flex flex-col gap-2 rounded-xl bg-card p-3.5 ring-1 ring-foreground/10">
        <span className="text-muted-foreground text-xs">Stopped</span>
        <h3 className="font-semibold text-[15px]">The run stopped</h3>
        <p className="text-muted-foreground text-sm">
          {state.failure ?? "The agents could not finish this run."} Use the stages above to look back at what was done.
        </p>
      </div>
    );

  return (
    <div className="flex flex-col gap-2 rounded-xl bg-card p-3.5 shadow-xs ring-1 ring-foreground/10">
      <div className="flex justify-between gap-2 text-muted-foreground text-xs">
        <b className="font-medium text-foreground">
          {stage?.plan.title ?? "Starting"}
          {stage?.plan.round ? ` · Round ${stage.plan.round}` : ""}
        </b>
        <span>
          {step
            ? `Step ${index + 1} of ${steps.length}`
            : stage
              ? `${steps.length} ${steps.length === 1 ? "step" : "steps"}`
              : ""}
        </span>
      </div>
      {/* One block: the orb works the way the step does, the narration streams under the step, and a quiet line says
          who is speaking (the team row shows it too, but not on narrow screens). */}
      <div className={cn("grid items-start gap-x-3", moving && "grid-cols-[auto_minmax(0,1fr)]")}>
        {moving && <WorkOrb step={step?.id} waiting={Boolean(state.gate)} size={32} className="mt-0.5" />}
        <div className="min-w-0">
          {/* A new title fades in over the old one; waiting for the old one to leave can strand it when steps change
              in quick succession. */}
          <motion.h3
            key={step?.id ?? stage?.plan.key ?? "start"}
            title={step?.explain ?? stage?.plan.purpose}
            initial={{ opacity: 0, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.22 }}
            className="font-semibold text-[15px] tracking-tight"
          >
            {step?.title ?? stage?.plan.title ?? "Getting the team ready"}
          </motion.h3>
          <p className="mt-1 min-h-5 text-sm leading-relaxed">
            {message ? (
              <>
                <TypedLine text={message.text} typing={typing} />
                {!message.done && <Caret />}
              </>
            ) : (
              !compact && <span className="text-muted-foreground">{step?.explain ?? stage?.plan.purpose}</span>
            )}
          </p>
          {speaker && (
            <p className="mt-1.5 flex flex-wrap items-center gap-x-1.5 text-[11px] text-muted-foreground">
              <span className={cn("size-1.5 rounded-full", AGENTS[speaker].solid)} />
              <span className={cn("font-medium", AGENTS[speaker].text)}>
                {speaker === "code" ? "Code check · no AI" : AGENTS[speaker].name}
              </span>
              <AnimatePresence>{working && <StillWorking since={state.stepStartedAt} />}</AnimatePresence>
            </p>
          )}
        </div>
      </div>
      <AnimatePresence>
        {holding && (
          <motion.div
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: "auto" }}
            exit={{ opacity: 0, height: 0 }}
            className="overflow-hidden"
          >
            <div className="flex flex-col gap-2 rounded-lg bg-muted px-3 py-2.5 text-xs">
              <span>
                Step done. Paused because <b>Pause each step</b> is on.
              </span>
              <Button size="sm" className="w-fit" onClick={onContinue}>
                Continue
                <Play />
              </Button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

function Steps({ state }: { state: RunState }) {
  const stage = state.currentStageKey ? state.stages[state.currentStageKey] : undefined;
  if (!stage || state.completed) return null;
  return (
    <div className="flex flex-col gap-2">
      <p className="flex justify-between font-medium text-muted-foreground text-xs">
        <span>Steps in this part</span>
        <span>
          Part {state.plan.findIndex((s) => s.key === stage.plan.key) + 1} of {state.plan.length}
        </span>
      </p>
      <ol className="flex flex-col">
        {stage.plan.steps.map((step, i) => {
          const done = stage.doneStepIds.includes(step.id);
          // A run that ended works on nothing; a stop waits for you only once its question is open.
          const now = stage.currentStepId === step.id && state.lifecycle !== "failed";
          const asking = now && Boolean(step.gate && state.gate);
          // A gate that was skipped in Auto mode (a later step is already running or done) should not stay amber.
          const skippedGate =
            Boolean(step.gate) &&
            !done &&
            !now &&
            stage.plan.steps
              .slice(i + 1)
              .some((later) => stage.doneStepIds.includes(later.id) || stage.currentStepId === later.id);
          let stepSubtitle = AGENTS[step.actor].name;
          if (step.gate) {
            if (skippedGate) stepSubtitle = state.mode === "auto" ? "Handled automatically" : "Skipped";
            else stepSubtitle = asking ? "Waiting for your decision" : "Decision checkpoint";
          }
          return (
            <li
              key={step.id}
              className={cn(
                "relative grid grid-cols-[18px_1fr] gap-2.5 rounded-lg px-1 pb-3 last:pb-0",
                i < stage.plan.steps.length - 1 &&
                  cn(
                    "before:absolute before:top-[22px] before:bottom-1 before:left-[13px] before:w-px",
                    done || skippedGate ? "before:bg-foreground" : "before:bg-border",
                  ),
              )}
            >
              <span
                className={cn(
                  "mt-0.5 grid size-[18px] place-items-center rounded-full border bg-card transition-colors",
                  done && "border-foreground bg-foreground text-background",
                  skippedGate && "border-muted-foreground/40 bg-muted text-muted-foreground",
                  now && !asking && "border-2 border-sky-500",
                  step.gate && !done && !now && !skippedGate && "border-amber-500 text-amber-700",
                  asking && "border-amber-500 bg-amber-500 text-white",
                )}
              >
                {(done || skippedGate) && <Check className="size-2.5" strokeWidth={3.5} />}
                {!done && !skippedGate && step.gate && (!now || asking) && <Flag className="size-2.5" />}
                {now && !asking && (
                  <motion.span
                    className="size-1.5 rounded-full bg-sky-500"
                    animate={{ scale: [1, 0.6, 1] }}
                    transition={{ duration: 1.2, repeat: Number.POSITIVE_INFINITY }}
                  />
                )}
              </span>
              <span className="min-w-0">
                <b
                  className={cn("block font-medium text-[13px]", !done && !now && "font-normal text-muted-foreground")}
                >
                  {step.title}
                </b>
                <small
                  className={cn(
                    "text-[11.5px]",
                    step.gate && !skippedGate ? "text-amber-700 dark:text-amber-300" : "text-muted-foreground",
                  )}
                >
                  {stepSubtitle}
                  {step.artifact && !step.gate && (
                    <span className="ml-1.5 inline-flex items-center gap-1 text-[11px] text-muted-foreground">
                      <FileText className="size-3" />
                      {step.artifact}
                    </span>
                  )}
                </small>
              </span>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

function NextStop({ state }: { state: RunState }) {
  if (state.completed || state.lifecycle === "failed") return null;
  if (state.gate)
    return (
      <div className="grid grid-cols-[auto_1fr] gap-2.5 rounded-xl border border-amber-500/50 bg-amber-500/10 p-3 text-xs">
        <span className="grid size-7 place-items-center rounded-lg bg-amber-500/20 text-amber-800 dark:text-amber-300">
          <Flag className="size-3.5" />
        </span>
        <span>
          <b className="block font-semibold text-[13px]">Waiting for you now</b>
          <span className="text-muted-foreground">
            {state.gate.title.replace(/[.?!]$/, "")}. Nothing runs until you answer.
          </span>
        </span>
      </div>
    );
  const next = nextStop(state);
  return (
    <div className="grid grid-cols-[auto_1fr] gap-2.5 rounded-xl border border-dashed p-3 text-xs">
      <span
        className={cn(
          "grid size-7 place-items-center rounded-lg",
          next ? "bg-amber-500/15 text-amber-800 dark:text-amber-300" : "bg-muted text-muted-foreground",
        )}
      >
        {next ? <Flag className="size-3.5" /> : <Play className="size-3.5" />}
      </span>
      <span>
        <b className="block font-semibold text-[13px]">
          {next
            ? `Next stop for you: ${inSentence(GATE_TITLE[next.gate])}`
            : state.mode === "auto"
              ? "No stops scheduled"
              : "No more stops"}
        </b>
        <span className="text-muted-foreground">
          {next
            ? `${next.stepsAway !== null ? (next.stepsAway <= 1 ? "Right after this step" : `In ${next.stepsAway} steps, in this stage`) : `In ${next.stage.title}${next.stage.round ? `, round ${next.stage.round}` : ""}`}. Until then the agents work on their own; you can leave and come back.`
            : state.mode === "auto"
              ? "Auto mode: the PI makes every call. Each call is logged in Activity."
              : "The run finishes on its own."}
        </span>
      </span>
    </div>
  );
}

function Rules({ state }: { state: RunState }) {
  const checked = Object.keys(state.rules).length;
  // Logos harness runs report readiness checks inside each scene instead of legacy claim.check rules.
  const isLogosWorkflow = !state.plan.some((s) => s.stage === "map" || s.stage === "scope");
  if (isLogosWorkflow && checked === 0) return null;
  return (
    <Collapsible className="rounded-xl bg-card ring-1 ring-foreground/10">
      <CollapsibleTrigger className="group flex w-full items-center gap-2 px-3 py-2.5 text-left font-medium text-xs outline-none">
        <ChevronRight className="size-3.5 text-muted-foreground transition-transform group-data-[state=open]:rotate-90" />
        Rules the agents never break
        <span className="ml-auto font-mono text-[11px] text-muted-foreground">
          {checked} of {RULE_IDS.length} checked
        </span>
      </CollapsibleTrigger>
      <CollapsibleContent>
        <ul className="flex flex-col gap-1.5 px-3 pb-3 text-xs">
          {RULE_IDS.map((rule) => {
            const s = state.rules[rule];
            return (
              <li
                key={rule}
                className={cn(
                  "grid grid-cols-[14px_1fr] gap-2 rounded px-1 transition-colors duration-500",
                  s ? "text-foreground" : "text-muted-foreground",
                  s === "hit" && "bg-amber-500/12",
                )}
              >
                <span
                  className={cn(
                    "mt-1 size-2 rounded-full border-[1.5px]",
                    s === "pass" && "border-emerald-500 bg-emerald-500",
                    s === "hit" && "border-amber-500 bg-amber-500",
                    !s && "border-foreground/30",
                  )}
                />
                {RULES[rule]}
              </li>
            );
          })}
        </ul>
      </CollapsibleContent>
    </Collapsible>
  );
}

function Activity({ state }: { state: RunState }) {
  const end = useRef<HTMLDivElement>(null);
  const count = state.feed.length;
  useEffect(() => {
    if (count) end.current?.scrollIntoView({ block: "nearest" });
  }, [count]);
  if (!state.feed.length) return <p className="text-muted-foreground text-xs">Nothing yet.</p>;
  return (
    <ol className="flex flex-col gap-3">
      {state.feed.map((item) => {
        const you = item.actor === "you";
        return (
          <motion.li
            key={`${item.seq}-${item.kind}`}
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            className="grid grid-cols-[auto_1fr] gap-2.5 text-xs"
          >
            {you ? (
              <span className="grid size-5 place-items-center rounded-full bg-amber-500/20 font-semibold text-[8.5px] text-amber-800 dark:text-amber-300">
                You
              </span>
            ) : item.actor === "code" ? (
              <span className="inline-flex h-5 items-center rounded-md bg-muted px-1.5 font-mono text-[10px] text-muted-foreground">
                Code
              </span>
            ) : (
              <AgentAvatar agent={item.actor as AgentRole} size="sm" />
            )}
            <div className={cn(item.kind === "event" && "text-muted-foreground")}>
              <b
                className={cn(
                  "font-semibold",
                  you ? "text-amber-800 dark:text-amber-300" : AGENTS[item.actor as AgentRole].text,
                )}
              >
                {you ? "You" : AGENTS[item.actor as AgentRole].name}
              </b>
              <span className="ml-1.5 font-mono text-[10.5px] text-muted-foreground">
                #{String(item.seq).padStart(4, "0")}
              </span>
              <p className={cn("mt-px leading-relaxed", you && "font-medium")}>{item.text}</p>
            </div>
          </motion.li>
        );
      })}
      <div ref={end} />
    </ol>
  );
}

export function RunAside({
  state,
  holding,
  onContinue,
  typing,
  dataset,
  datasetScreen,
  datasetStepStatus,
  datasetMode,
  onDatasetScreenSelect,
  platformStage,
  openGate,
  experimentDesignAside,
  onExperimentDesignViewChange,
  executionAside,
}: {
  state: RunState;
  holding: boolean;
  onContinue(): void;
  typing?: boolean;
  dataset?: DatasetState;
  datasetScreen?: ScreenKey;
  datasetStepStatus?: string;
  datasetMode?: DatasetMode;
  onDatasetScreenSelect?(screen: ScreenKey): void;
  platformStage?: { stageKey: string; status?: string; stepKey?: string | null };
  openGate?: { stageKey: string; location: string; title: string };
  experimentDesignAside?: ExperimentDesignAsideState | null;
  onExperimentDesignViewChange?(view: ExperimentDesignViewKey): void;
  executionAside?: {
    model: ExecutionModel;
    view: ExecutionView;
    live: boolean;
    awaitingAccept?: boolean;
    onViewChange(view: ExecutionView): void;
  } | null;
}) {
  const stage = state.currentStageKey ? state.stages[state.currentStageKey] : undefined;
  const step = stage?.plan.steps.find((s) => s.id === stage.currentStepId);
  const ended = state.completed || state.lifecycle === "failed";
  const experimentDesignActivity = useExperimentDesignActivity(state.runId);
  // the Hypothesis stage the run has left: its last narration is history, not work going on
  const hypothesisDone = platformStage?.stageKey === "hypothesis" && stageIsDone(platformStage.status);
  const currentDatasetActivity = dataset?.progress[dataset.current];
  const activeDesignRole = (() => {
    if (platformStage?.stageKey !== "experiment_design" || !experimentDesignAside) return null;
    if (experimentDesignAside.status?.toUpperCase() !== "RUNNING" || experimentDesignAside.openGate) return null;
    const actor = [...experimentDesignAside.tasks].reverse().find((task) => task.actor && task.actor !== "you")?.actor;
    return actor && actor in AGENTS ? (actor as AgentRole) : null;
  })();
  const active = dataset
    ? dataset.status === "RUNNING" && !dataset.gate && (!datasetScreen || datasetScreen === dataset.current)
      ? currentDatasetActivity
        ? (datasetActor(currentDatasetActivity).role ?? screenPrimaryRole(dataset.current))
        : screenPrimaryRole(dataset.current)
      : null
    : platformStage && platformStage.stageKey !== "hypothesis"
      ? activeDesignRole
      : ended || state.gate || hypothesisDone
        ? null
        : (state.message?.actor ?? step?.actor ?? null);
  const limitedStage = platformStage && platformStage.stageKey !== "hypothesis" && !dataset;
  const activityCount = dataset
    ? curatedDatasetActivity(dataset).length
    : limitedStage && platformStage?.stageKey === "experiment_design"
      ? experimentDesignActivity.items.length
      : limitedStage && platformStage?.stageKey === "execution"
        ? (executionAside?.model.stageEvents.length ?? 0)
        : limitedStage
          ? null
          : state.feed.length;
  return (
    <div className="flex h-full min-h-0 flex-col">
      <Team active={active === "code" ? null : active} includeSteward={Boolean(dataset)} />
      <Tabs defaultValue="now" className="min-h-0 flex-1 gap-0">
        <TabsList variant="line" className="w-full justify-start border-b px-3">
          <TabsTrigger value="now" className="flex-none">
            Now
          </TabsTrigger>
          <TabsTrigger value="activity" className="flex-none">
            Activity
            <motion.span
              key={activityCount ?? "unavailable"}
              initial={platformStage?.stageKey === "execution" ? false : { scale: 1.3 }}
              animate={{ scale: 1 }}
              transition={{ duration: platformStage?.stageKey === "execution" ? 0 : 0.2 }}
              className="rounded-full bg-muted px-1.5 font-mono font-semibold text-[10.5px] text-muted-foreground"
            >
              {activityCount ?? "—"}
            </motion.span>
          </TabsTrigger>
        </TabsList>
        <TabsContent value="now" className="min-h-0 overflow-y-auto">
          <div className="flex flex-col gap-3.5 p-3.5">
            {dataset ? (
              <DatasetNowCard
                state={dataset}
                screenKey={datasetScreen}
                stepStatus={datasetStepStatus}
                mode={datasetMode}
                onSelectScreen={onDatasetScreenSelect}
              />
            ) : platformStage?.stageKey === "experiment_design" && experimentDesignAside ? (
              <ExperimentDesignNowCard
                state={experimentDesignAside}
                onViewChange={onExperimentDesignViewChange ?? (() => undefined)}
              />
            ) : platformStage?.stageKey === "execution" && executionAside ? (
              <ExecutionNowTasks {...executionAside} />
            ) : limitedStage && platformStage ? (
              <PlatformNowCard
                stageKey={platformStage.stageKey}
                status={platformStage.status}
                stepKey={platformStage.stepKey}
              />
            ) : hypothesisDone && platformStage?.status ? (
              <>
                <StageDoneCard stageKey="hypothesis" status={platformStage.status} />
                <Steps state={state} />
              </>
            ) : (
              <>
                <NowCard state={state} holding={holding} onContinue={onContinue} typing={typing} />
                <Steps state={state} />
                <NextStop state={state} />
                <Rules state={state} />
              </>
            )}
            {platformStage && openGate && openGate.stageKey !== platformStage.stageKey && (
              <OpenGateNotice gate={openGate} />
            )}
          </div>
        </TabsContent>
        <TabsContent value="activity" className="min-h-0 overflow-y-auto p-3.5">
          {dataset ? (
            <DatasetActivity state={dataset} />
          ) : limitedStage && platformStage?.stageKey === "experiment_design" ? (
            <ExperimentDesignActivityList {...experimentDesignActivity} />
          ) : limitedStage && platformStage?.stageKey === "execution" && executionAside ? (
            <ExecutionActivity model={executionAside.model} live={executionAside.live} />
          ) : limitedStage && platformStage ? (
            <p className="text-muted-foreground text-xs">
              Detailed activity for {PLATFORM_STAGE_LABELS[platformStage.stageKey] ?? platformStage.stageKey} is not
              exposed in this frontend yet.
            </p>
          ) : (
            <Activity state={state} />
          )}
        </TabsContent>
      </Tabs>
    </div>
  );
}
