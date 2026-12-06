"use client";

import { useMemo, useRef } from "react";

import { cn } from "cn";
import { ArrowRight, Check, ChevronRight, FileText, Flag, Play } from "lucide-react";
import { motion, useReducedMotion } from "motion/react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";

import { WorkOrb } from "../run-bits";
import { useReveal, useWorkspace } from "../workspace-context";
import { executionStepTitle, executionTasks, resolveExecutionStepStates } from "./execution-activity";
import { type ExecutionModel, type ExecutionView, executionViews } from "./execution-model";

const STEP_SUMMARY: Record<ExecutionView, string> = {
  verify: "Confirm the locked specification and hypotheses before reading results.",
  analyze: "Track each planned program from start to Platform receipt.",
  evidence: "Open the sealed results, then compare estimates, verdicts, reruns, and checks.",
  interpret: "Review recorded interpretations, claim decisions, and limitations.",
  report: "Read the published Results and Findings documents linked to evidence.",
  explore: "Every analysis tried on the exploration rows, next to the planned one.",
};

/** An exploratory run's steps: what the team tries, which tries go on, and the report on them. */
const EXPLORE_SUMMARY: Partial<Record<ExecutionView, string>> = {
  interpret: "Which tries are carried forward to be tested again.",
  report: "What the exploration found, with links back to each try.",
};

const EXPLORE_META: Partial<Record<ExecutionView, { actor: string; artifact: string }>> = {
  interpret: { actor: "Interpreter", artifact: "Chosen findings" },
};

const STEP_META: Record<ExecutionView, { actor: string; artifact: string }> = {
  verify: { actor: "Code check", artifact: "Locked spec" },
  analyze: { actor: "Platform", artifact: "Programs" },
  evidence: { actor: "Interpreter", artifact: "Evidence records" },
  interpret: { actor: "Interpreter", artifact: "Claim decisions" },
  report: { actor: "Reporter", artifact: "Results & findings" },
  explore: { actor: "Engineer", artifact: "Tries & estimates" },
};

const ORB_STEP: Record<ExecutionView, string> = {
  verify: "check",
  analyze: "solving",
  evidence: "evaluate",
  interpret: "reasoning",
  report: "write",
  explore: "searching",
};

function formatStageStatus(value: string | null) {
  const normalized = value?.toUpperCase();
  if (normalized === "RUNNING") return "In progress";
  if (normalized === "COMPLETED" || normalized === "ACCEPTED") return "Complete";
  if (normalized === "STOPPED" || normalized === "CANCELLED" || normalized === "CANCELED") return "Stopped";
  if (normalized === "FAILED") return "Failed";
  if (normalized === "PENDING") return "Not started";
  return value
    ? value
        .replaceAll("_", " ")
        .toLowerCase()
        .replace(/\b\w/g, (c) => c.toUpperCase())
    : "Pending";
}

export function ExecutionNowTasks({
  model,
  view,
  live,
  awaitingAccept = false,
  onViewChange,
}: {
  model: ExecutionModel;
  view: ExecutionView;
  live: boolean;
  awaitingAccept?: boolean;
  onViewChange(view: ExecutionView): void;
}) {
  const reduceMotion = useReducedMotion();
  const views = executionViews(model.explore);
  const stepIndex = views.indexOf(view);
  const stepTitle = executionStepTitle(model, view);
  const { steps: stepStates, workingView, waitingView, sessionFinished } = resolveExecutionStepStates(model, live);
  const effectiveLive = live && !sessionFinished;
  const tasks = executionTasks(model, view, effectiveLive);
  const gate = model.openGate;
  // the platform names the stage that makes what Writing still lacks: the handoff then sends back
  const sendBackTarget = useMemo(() => {
    const need = model.stageEvents.findLast(
      (event) => event.type === "attention.required" && event.payload.reason === "next_stage_input_missing",
    );
    const target = need?.payload.target_stage_key;
    return target === "experiment_design" ? "Experiment design" : typeof target === "string" ? target : null;
  }, [model.stageEvents]);
  const gateView = waitingView;
  const gateIsHere = gateView === view;
  const normalizedStatus = model.status?.toUpperCase() ?? "";
  const ended = ["COMPLETED", "ACCEPTED", "STOPPED", "CANCELLED", "CANCELED", "FAILED"].includes(normalizedStatus);
  const activeHere = effectiveLive && workingView === view;
  const waitingHere = gateIsHere || awaitingAccept;
  const showOrb = !reduceMotion && (Boolean(waitingHere) || activeHere);
  const description =
    view === "analyze" && model.progress
      ? `${model.progress.hypothesisId} · ${model.progress.kind.replaceAll("_", " ")} (${model.progress.place} of ${model.progress.total})`
      : ((model.explore && EXPLORE_SUMMARY[view]) ?? STEP_SUMMARY[view]);

  const completedTasks = tasks.filter((task) => task.tone === "complete" || task.tone === "recorded").length;
  const releaseIndex = views.indexOf("evidence");
  const stepsToRelease =
    !model.explore && !model.releasedAt && releaseIndex >= 0 && stepIndex >= 0
      ? Math.max(0, releaseIndex - stepIndex)
      : null;

  return (
    <>
      <div className="flex flex-col gap-2 rounded-xl bg-card p-3.5 shadow-xs ring-1 ring-foreground/10">
        <div className="flex justify-between gap-2 text-muted-foreground text-xs">
          <b className="truncate font-medium text-foreground">Execution · {stepTitle}</b>
          <span className="shrink-0">{stepIndex >= 0 ? `Step ${stepIndex + 1} of ${views.length}` : ""}</span>
        </div>

        <div className={cn("grid items-start gap-x-3", showOrb && "grid-cols-[auto_minmax(0,1fr)]")}>
          {showOrb && <WorkOrb step={ORB_STEP[view]} waiting={waitingHere} size={32} className="mt-0.5" />}
          <div className="min-w-0">
            <h3 className="font-semibold text-[15px] tracking-tight">{stepTitle}</h3>
            <p className="mt-1 min-h-5 text-muted-foreground text-sm leading-relaxed">{description}</p>
            <p className="mt-1.5 flex flex-wrap items-center gap-x-1.5 text-[11px] text-muted-foreground">
              <span className="size-1.5 rounded-full bg-foreground/70" />
              <span className="font-medium text-foreground">
                {model.explore ? "Exploratory run" : model.exploratoryLock ? "Exploratory lock" : "Confirmatory run"}
              </span>
            </p>
          </div>
        </div>
      </div>

      <div className="flex flex-col gap-2">
        <p className="flex justify-between font-medium text-muted-foreground text-xs">
          <span>Steps in this stage</span>
          <span>Stage 4 of 5</span>
        </p>
        <ol className="flex flex-col">
          {stepStates.map((stepState, i) => {
            const itemView = stepState.key;
            const itemTitle = stepState.label;
            const waiting = stepState.waiting;
            const itemActive = stepState.active;
            const done = stepState.done;
            const gateStep = waiting || stepState.gate;
            const meta = (model.explore && EXPLORE_META[itemView]) || STEP_META[itemView];
            const selected = view === itemView;
            return (
              <li
                key={itemView}
                className={cn(
                  "relative grid grid-cols-[18px_1fr] gap-2.5 rounded-lg px-1 pb-3 last:pb-0",
                  i < stepStates.length - 1 &&
                    cn(
                      "before:absolute before:top-[22px] before:bottom-1 before:left-[13px] before:w-px",
                      done ? "before:bg-foreground" : "before:bg-border",
                    ),
                )}
              >
                <span
                  className={cn(
                    "mt-0.5 grid size-[18px] place-items-center rounded-full border bg-card transition-colors",
                    done && "border-foreground bg-foreground text-background",
                    itemActive && "border-2 border-sky-500",
                    gateStep && !done && !itemActive && !waiting && "border-amber-500 text-amber-700",
                    waiting && "border-amber-500 bg-amber-500 text-white",
                  )}
                >
                  {done && <Check className="size-2.5" strokeWidth={3.5} />}
                  {!done && gateStep && (!itemActive || waiting) && <Flag className="size-2.5" />}
                  {itemActive && (
                    <motion.span
                      className="size-1.5 rounded-full bg-sky-500"
                      animate={reduceMotion ? undefined : { scale: [1, 0.6, 1] }}
                      transition={{ duration: 1.2, repeat: Number.POSITIVE_INFINITY }}
                    />
                  )}
                </span>
                <button
                  type="button"
                  onClick={() => onViewChange(itemView)}
                  aria-current={selected ? "step" : undefined}
                  className="min-w-0 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <b
                    className={cn(
                      "block font-medium text-[13px]",
                      !done && !itemActive && !waiting && !selected && "font-normal text-muted-foreground",
                      selected && "text-foreground underline decoration-foreground/30 underline-offset-2",
                    )}
                  >
                    {itemTitle}
                  </b>
                  <small
                    className={cn(
                      "block text-[11.5px]",
                      gateStep && !done ? "text-amber-700 dark:text-amber-300" : "text-muted-foreground",
                    )}
                  >
                    {gateStep && !done ? "You decide · Execution waits" : meta.actor}
                    {(!gateStep || done) && (
                      <span className="ml-1.5 inline-flex items-center gap-1 text-[11px] text-muted-foreground">
                        <FileText className="size-3" />
                        {meta.artifact}
                      </span>
                    )}
                  </small>
                </button>
              </li>
            );
          })}
        </ol>
      </div>

      {gate ? (
        <div className="grid grid-cols-[auto_1fr] gap-2.5 rounded-xl border border-amber-500/50 bg-amber-500/10 p-3 text-xs">
          <span className="grid size-7 place-items-center rounded-lg bg-amber-500/20 text-amber-800 dark:text-amber-300">
            <Flag className="size-3.5" aria-hidden />
          </span>
          <div className="min-w-0">
            <b className="block font-semibold text-[13px]">Waiting for you now</b>
            <p className="mt-0.5 whitespace-pre-wrap break-words text-muted-foreground leading-relaxed">
              {gate.header ?? gate.prompt ?? "A researcher decision is open"}. Nothing runs until you answer.
            </p>
            {gate.options.length > 0 && (
              <ul className="mt-2 flex flex-wrap gap-1.5" aria-label="Gate options">
                {gate.options.map((option) => (
                  <li key={option.id} className="flex items-center gap-1.5 rounded-md bg-background/70 px-2 py-1">
                    <span>{option.label}</span>
                    {option.badge && <Badge variant="secondary">{option.badge}</Badge>}
                  </li>
                ))}
              </ul>
            )}
            {gateView && !gateIsHere && (
              <Button type="button" variant="outline" size="xs" className="mt-2" onClick={() => onViewChange(gateView)}>
                Open gate step <ArrowRight aria-hidden />
              </Button>
            )}
          </div>
        </div>
      ) : awaitingAccept ? (
        <div className="grid grid-cols-[auto_1fr] gap-2.5 rounded-xl border border-amber-500/50 bg-amber-500/10 p-3 text-xs">
          <span className="grid size-7 place-items-center rounded-lg bg-amber-500/20 text-amber-800 dark:text-amber-300">
            <Flag className="size-3.5" aria-hidden />
          </span>
          <div className="min-w-0">
            <b className="block font-semibold text-[13px]">Waiting for you now</b>
            <p className="mt-0.5 text-muted-foreground leading-relaxed">
              {sendBackTarget
                ? `This round chose findings to confirm. Send the stage back to ${sendBackTarget} to lock them; the next round tests them on the sealed rows.`
                : "Execution is complete. Accept the stage handoff to continue to Writing."}
            </p>
          </div>
        </div>
      ) : !ended ? (
        <div className="grid grid-cols-[auto_1fr] gap-2.5 rounded-xl border border-dashed p-3 text-xs">
          <span
            className={cn(
              "grid size-7 place-items-center rounded-lg",
              stepsToRelease !== null
                ? "bg-amber-500/15 text-amber-800 dark:text-amber-300"
                : "bg-muted text-muted-foreground",
            )}
          >
            {stepsToRelease !== null ? <Flag className="size-3.5" /> : <Play className="size-3.5" />}
          </span>
          <span>
            <b className="block font-semibold text-[13px]">
              {stepsToRelease !== null ? "Next stop for you: open confirmatory results" : "No more stops"}
            </b>
            <span className="text-muted-foreground">
              {stepsToRelease !== null
                ? `${stepsToRelease <= 1 ? "Right after this step" : `In ${stepsToRelease} steps, in this stage`}. Until then the agents work on their own; you can leave and come back.`
                : "The execution stage finishes on its own."}
            </span>
          </span>
        </div>
      ) : null}

      {tasks.length > 0 && (
        <Collapsible className="rounded-xl bg-card ring-1 ring-foreground/10">
          <CollapsibleTrigger className="group flex w-full items-center gap-2 px-3 py-2.5 text-left font-medium text-xs outline-none">
            <ChevronRight className="size-3.5 text-muted-foreground transition-transform group-data-[state=open]:rotate-90" />
            Step tasks
            <span className="ml-auto font-mono text-[11px] text-muted-foreground">
              {completedTasks} of {tasks.length} complete
            </span>
          </CollapsibleTrigger>
          <CollapsibleContent>
            <ul className="flex flex-col gap-1.5 px-3 pb-3 text-xs">
              {tasks.map((task) => (
                <li
                  key={task.id}
                  className={cn(
                    "grid grid-cols-[14px_1fr] gap-2 rounded px-1 transition-colors duration-500",
                    task.tone === "waiting" && "bg-amber-500/12",
                  )}
                >
                  <span
                    className={cn(
                      "mt-1 size-2 rounded-full border-[1.5px]",
                      (task.tone === "complete" || task.tone === "recorded") && "border-emerald-500 bg-emerald-500",
                      task.tone === "active" && "border-sky-500 bg-sky-500",
                      task.tone === "waiting" && "border-amber-500 bg-amber-500",
                      task.tone === "quiet" && "border-foreground/30",
                    )}
                  />
                  <span className="min-w-0 break-words">{task.title}</span>
                </li>
              ))}
            </ul>
          </CollapsibleContent>
        </Collapsible>
      )}
    </>
  );
}

function activityEntry(event: ExecutionModel["stageEvents"][number]): {
  actor: "you" | "platform";
  source: string;
  description: string;
} | null {
  const payload = event.payload;
  if (event.type === "execution.progress") {
    const phase = typeof payload.phase === "string" ? payload.phase.replaceAll("_", " ") : "analysis";
    const hid = typeof payload.hypothesis_id === "string" ? payload.hypothesis_id : "Hypothesis";
    const place =
      typeof payload.place === "number" && typeof payload.total === "number"
        ? ` · ${payload.place} of ${payload.total}`
        : "";
    return { actor: "platform", source: "Execution", description: `${hid} · ${phase} program started${place}` };
  }
  if (event.type === "execution.unsealed") {
    return {
      actor: "platform",
      source: "Platform",
      description: "Sealed results released for inspection.",
    };
  }
  if (event.type === "execution.exploration.node_added") {
    return {
      actor: "platform",
      source: "Exploration",
      description: typeof payload.line === "string" ? payload.line : "An exploratory analysis node was recorded.",
    };
  }
  if (event.type === "run.gate_opened") {
    return {
      actor: "platform",
      source: "Decision gate",
      description:
        typeof payload.header === "string" ? `Decision requested · ${payload.header}` : "A researcher decision opened.",
    };
  }
  if (event.type === "run.gate_closed" || event.type === "decision.recorded") {
    return {
      actor: "you",
      source: "You",
      description: "Researcher decision recorded.",
    };
  }
  if (event.type === "artifact.delivered") {
    return {
      actor: "platform",
      source: "Execution",
      description: "Execution artifact published.",
    };
  }
  if (event.type === "stage.status_changed") {
    const status = typeof payload.status === "string" ? formatStageStatus(payload.status) : "Updated";
    return {
      actor: "platform",
      source: "Execution",
      description: `Stage status · ${status}`,
    };
  }
  return null;
}

export function ExecutionActivity({ model, live }: { model: ExecutionModel; live: boolean }) {
  const end = useRef<HTMLDivElement | null>(null);
  const { session } = useWorkspace();
  const entries = model.stageEvents.flatMap((event) => {
    const parsed = activityEntry(event);
    return parsed ? [{ event, ...parsed }] : [];
  });
  useReveal(end, entries.at(-1)?.event.seq, live && Boolean(session.followed));
  if (!entries.length) {
    return <p className="text-muted-foreground text-xs">No Execution activity has been recorded for this attempt.</p>;
  }
  return (
    <ol className="flex flex-col gap-3">
      {entries.map(({ event, actor, source, description }) => {
        const you = actor === "you";
        return (
          <li key={event.seq} className="grid grid-cols-[auto_1fr] gap-2.5 text-xs">
            {you ? (
              <span className="grid size-5 place-items-center rounded-full bg-amber-500/20 font-semibold text-[8.5px] text-amber-800 dark:text-amber-300">
                You
              </span>
            ) : (
              <span className="grid size-5 place-items-center rounded-full bg-muted font-mono text-[8.5px] text-muted-foreground">
                P
              </span>
            )}
            <div className="min-w-0">
              <b className={cn("font-semibold", you && "text-amber-800 dark:text-amber-300")}>{source}</b>
              <span className="ml-1.5 font-mono text-[10.5px] text-muted-foreground">
                #{String(event.seq).padStart(4, "0")}
              </span>
              <p className="mt-px leading-relaxed">{description}</p>
            </div>
          </li>
        );
      })}
      <div ref={end} />
    </ol>
  );
}
