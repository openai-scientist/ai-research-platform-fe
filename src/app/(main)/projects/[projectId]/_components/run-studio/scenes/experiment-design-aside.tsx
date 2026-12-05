"use client";

import { cn } from "cn";
import { ArrowRight, Check, ChevronRight, FileText, Flag, Play } from "lucide-react";
import { motion, useReducedMotion } from "motion/react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import type { AgentRole } from "@/lib/run-stream/contract";

import { parseGatePrompt } from "../gate-prompt";
import { WorkOrb } from "../run-bits";
import { AGENTS } from "../run-meta";
import type { ExperimentDesignAsideState, ExperimentDesignViewKey } from "./experiment-design-model";

const VIEW_ORDER: readonly ExperimentDesignViewKey[] = [
  "read-inputs",
  "define-estimands",
  "build-plan",
  "validate-design",
  "review-plan",
  "lock-handoff",
];

const VIEW_META: Record<
  ExperimentDesignViewKey,
  { label: string; purpose: string; orbStep: string; actor: string; artifact: string }
> = {
  "read-inputs": {
    label: "Read inputs",
    purpose: "Review the accepted hypotheses and dataset snapshot this design builds on.",
    orbStep: "extract",
    actor: "Methodologist",
    artifact: "Inputs",
  },
  "define-estimands": {
    label: "Define what to estimate",
    purpose: "Link each accepted hypothesis to its exposure, contrast, and outcome.",
    orbStep: "decompose",
    actor: "Methodologist",
    artifact: "Estimands",
  },
  "build-plan": {
    label: "Build the test plan",
    purpose: "Map each hypothesis to its statistical test, row partition, and decision rule.",
    orbStep: "write",
    actor: "Methodologist",
    artifact: "Test plan",
  },
  "validate-design": {
    label: "Validate the design",
    purpose: "Check program readiness and twin rehearsals before running the real analysis.",
    orbStep: "check",
    actor: "Code check",
    artifact: "Rehearsal",
  },
  "review-plan": {
    label: "Review the plan",
    purpose: "Inspect independent review rounds and any findings before locking.",
    orbStep: "review",
    actor: "Reviewer",
    artifact: "Review findings",
  },
  "lock-handoff": {
    label: "Lock & hand off",
    purpose: "Confirm the locked specification and supporting documents for Execution.",
    orbStep: "select",
    actor: "PI",
    artifact: "Locked spec",
  },
};

const KNOWN_ROLES = new Set<AgentRole>([
  "steward",
  "strategist",
  "librarian",
  "theorist",
  "methodologist",
  "skeptic",
  "pi",
  "interpreter",
  "reporter",
  "reviewer",
  "code",
]);

function actorMeta(actor?: string, source?: string): { role?: AgentRole; name: string } {
  if (actor === "you") return { name: "You" };
  if (actor && KNOWN_ROLES.has(actor as AgentRole)) {
    const role = actor as AgentRole;
    return { role, name: AGENTS[role].name };
  }
  return { name: source && source.trim().length > 0 ? source : "Platform" };
}

export function ExperimentDesignNowCard({
  state,
  onViewChange,
}: {
  state: ExperimentDesignAsideState;
  onViewChange(view: ExperimentDesignViewKey): void;
}) {
  const reduceMotion = useReducedMotion();
  const stepIndex = VIEW_ORDER.indexOf(state.view);
  const meta = VIEW_META[state.view];
  const latest = [...state.tasks].reverse().find((task) => task.seq !== undefined) ?? state.tasks.at(-1);
  const waitingHere = Boolean(state.openGate && (!state.gateView || state.gateView === state.view));
  const normalizedStatus = state.status?.toUpperCase() ?? "";
  const ended = ["COMPLETED", "ACCEPTED", "STOPPED", "CANCELLED", "CANCELED", "FAILED"].includes(normalizedStatus);
  const stageRunning = normalizedStatus === "RUNNING" && !state.openGate;
  const currentWorkingView = stageRunning
    ? (state.workingView ?? VIEW_ORDER.find((view) => !state.evidenceViews.includes(view)) ?? null)
    : null;
  const activeHere = stageRunning && currentWorkingView === state.view;
  const showOrb = !reduceMotion && (waitingHere || activeHere);
  const latestActor = latest ? actorMeta(latest.actor, latest.source) : null;
  const gatePreview = state.openGate?.prompt ? parseGatePrompt(state.openGate.prompt).preview : "";
  const summaryLine = waitingHere
    ? gatePreview || `Your answer will resume ${meta.label.toLowerCase()}.`
    : latest?.detail || meta.purpose;

  const currentIdx = currentWorkingView ? VIEW_ORDER.indexOf(currentWorkingView) : stepIndex;
  const stepsAway = currentIdx >= 0 ? Math.max(0, VIEW_ORDER.length - 1 - currentIdx) : null;

  return (
    <>
      <div className="flex flex-col gap-2 rounded-xl bg-card p-3.5 shadow-xs ring-1 ring-foreground/10">
        <div className="flex justify-between gap-2 text-muted-foreground text-xs">
          <b className="truncate font-medium text-foreground">Experiment design · {meta.label}</b>
          <span className="shrink-0">{stepIndex >= 0 ? `Step ${stepIndex + 1} of ${VIEW_ORDER.length}` : ""}</span>
        </div>

        <div className={cn("grid items-start gap-x-3", showOrb && "grid-cols-[auto_minmax(0,1fr)]")}>
          {showOrb && <WorkOrb step={meta.orbStep} waiting={waitingHere} size={32} className="mt-0.5" />}
          <div className="min-w-0">
            <h3 className="font-semibold text-[15px] tracking-tight">{meta.label}</h3>
            <p
              className={cn(
                "mt-1 min-h-5 text-muted-foreground text-sm leading-relaxed",
                waitingHere && "line-clamp-3",
              )}
            >
              {summaryLine}
            </p>
            <p className="mt-1.5 flex flex-wrap items-center gap-x-1.5 text-[11px] text-muted-foreground">
              <span
                className={cn(
                  "size-1.5 rounded-full",
                  latestActor?.role
                    ? AGENTS[latestActor.role].solid
                    : latestActor?.name === "You"
                      ? "bg-amber-500"
                      : "bg-foreground/70",
                )}
              />
              <span
                className={cn(
                  "font-medium",
                  latestActor?.role
                    ? AGENTS[latestActor.role].text
                    : latestActor?.name === "You"
                      ? "text-amber-800 dark:text-amber-300"
                      : "text-foreground",
                )}
              >
                {latestActor?.name ?? meta.actor}
              </span>
            </p>
          </div>
        </div>
      </div>

      <div className="flex flex-col gap-2">
        <p className="flex justify-between font-medium text-muted-foreground text-xs">
          <span>Steps in this stage</span>
          <span>Stage 3 of 5</span>
        </p>
        <ol className="flex flex-col">
          {VIEW_ORDER.map((viewKey, i) => {
            const viewMeta = VIEW_META[viewKey];
            const waiting = Boolean(state.openGate && state.gateView === viewKey);
            const done = !waiting && (state.evidenceViews.includes(viewKey) || normalizedStatus === "ACCEPTED");
            const now = !done && !waiting && currentWorkingView === viewKey;
            const gateStep = waiting || viewKey === "lock-handoff";
            const selected = state.view === viewKey;
            return (
              <li
                key={viewKey}
                className={cn(
                  "relative grid grid-cols-[18px_1fr] gap-2.5 rounded-lg px-1 pb-3 last:pb-0",
                  i < VIEW_ORDER.length - 1 &&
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
                    now && "border-2 border-sky-500",
                    gateStep && !done && !now && !waiting && "border-amber-500 text-amber-600",
                    waiting && "border-amber-500 bg-amber-500 text-white",
                  )}
                >
                  {done && <Check className="size-2.5" strokeWidth={3.5} />}
                  {!done && gateStep && (!now || waiting) && <Flag className="size-2.5" />}
                  {now && (
                    <motion.span
                      className="size-1.5 rounded-full bg-sky-500"
                      animate={reduceMotion ? undefined : { scale: [1, 0.6, 1] }}
                      transition={{ duration: 1.2, repeat: Number.POSITIVE_INFINITY }}
                    />
                  )}
                </span>
                <button
                  type="button"
                  onClick={() => onViewChange(viewKey)}
                  aria-current={selected ? "step" : undefined}
                  className="min-w-0 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <b
                    className={cn(
                      "block font-medium text-[13px]",
                      !done && !now && !waiting && !selected && "font-normal text-muted-foreground",
                      selected && "text-foreground underline decoration-foreground/30 underline-offset-2",
                    )}
                  >
                    {viewMeta.label}
                  </b>
                  <small
                    className={cn(
                      "block text-[11.5px]",
                      gateStep && !done ? "text-amber-700 dark:text-amber-300" : "text-muted-foreground",
                    )}
                  >
                    {gateStep && !done ? "You decide · Design waits" : viewMeta.actor}
                    {(!gateStep || done) && (
                      <span className="ml-1.5 inline-flex items-center gap-1 text-[11px] text-muted-foreground/80">
                        <FileText className="size-3" />
                        {viewMeta.artifact}
                      </span>
                    )}
                  </small>
                </button>
              </li>
            );
          })}
        </ol>
      </div>

      {state.openGate ? (
        <div className="grid grid-cols-[auto_1fr] gap-2.5 rounded-xl border border-amber-500/50 bg-amber-500/10 p-3 text-xs">
          <span className="grid size-7 place-items-center rounded-lg bg-amber-500/20 text-amber-800 dark:text-amber-300">
            <Flag className="size-3.5" aria-hidden />
          </span>
          <div className="min-w-0">
            <b className="block font-semibold text-[13px]">Waiting for you now</b>
            <p className="mt-0.5 line-clamp-2 break-words text-muted-foreground leading-relaxed">
              {state.openGate.header ?? (gatePreview || "A researcher decision is open")}. Nothing runs until you
              answer.
            </p>
            {state.openGate.options.length > 0 && (
              <ul className="mt-2 flex flex-wrap gap-1.5" aria-label="Gate options">
                {state.openGate.options.map((option) => (
                  <li key={option.id} className="flex items-center gap-1.5 rounded-md bg-background/70 px-2 py-1">
                    <span>{option.label}</span>
                    {option.badge && <Badge variant="secondary">{option.badge}</Badge>}
                  </li>
                ))}
              </ul>
            )}
            {state.gateView && state.view !== state.gateView && (
              <Button
                type="button"
                variant="outline"
                size="xs"
                className="mt-2"
                onClick={() => onViewChange(state.gateView as ExperimentDesignViewKey)}
              >
                Open gate step <ArrowRight aria-hidden />
              </Button>
            )}
          </div>
        </div>
      ) : !ended ? (
        <div className="grid grid-cols-[auto_1fr] gap-2.5 rounded-xl border border-dashed p-3 text-xs">
          <span className="grid size-7 place-items-center rounded-lg bg-amber-500/15 text-amber-800 dark:text-amber-300">
            {stepsAway === 0 ? <Play className="size-3.5" /> : <Flag className="size-3.5" />}
          </span>
          <span>
            <b className="block font-semibold text-[13px]">Next stop for you: lock & hand off</b>
            <span className="text-muted-foreground">
              {stepsAway !== null
                ? stepsAway <= 1
                  ? "Right after this step"
                  : `In ${stepsAway} steps, in this stage`
                : "At the end of this stage"}
              . Until then the agents work on their own; you can leave and come back.
            </span>
          </span>
        </div>
      ) : null}

      {state.tasks.length > 0 && (
        <Collapsible className="rounded-xl bg-card ring-1 ring-foreground/10">
          <CollapsibleTrigger className="group flex w-full items-center gap-2 px-3 py-2.5 text-left font-medium text-xs outline-none">
            <ChevronRight className="size-3.5 text-muted-foreground transition-transform group-data-[state=open]:rotate-90" />
            Step tasks
            <span className="ml-auto font-mono text-[11px] text-muted-foreground">{state.tasks.length} recorded</span>
          </CollapsibleTrigger>
          <CollapsibleContent>
            <ul className="flex flex-col gap-1.5 px-3 pb-3 text-xs">
              {state.tasks.map((task, index) => (
                <li
                  key={`${task.seq ?? task.title}-${index}`}
                  className={cn(
                    "grid grid-cols-[14px_1fr] gap-2 rounded px-1 transition-colors duration-500",
                    task.statusVariant === "destructive" && "bg-rose-500/10",
                  )}
                >
                  <span
                    className={cn(
                      "mt-1 size-2 rounded-full border-[1.5px]",
                      task.statusVariant === "destructive"
                        ? "border-rose-500 bg-rose-500"
                        : "border-emerald-500 bg-emerald-500",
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
