"use client";

import { cn } from "cn";
import { Flag } from "lucide-react";
import { useReducedMotion } from "motion/react";

import type { RunState, StageState } from "@/lib/run-stream/run-state";

import { AgentAvatar, Caret, TypedLine, WorkOrb } from "../run-bits";
import { AGENTS, STAGE_SHORT } from "../run-meta";

function taskStatus(
  stage: StageState,
  stepId: string,
  index: number,
  currentIndex: number,
  selectedStageIsCurrent: boolean,
  selectedStageIsLive: boolean,
  waitingForUser: boolean,
  paused: boolean,
  terminal: boolean,
) {
  if (stage.doneStepIds.includes(stepId)) return "Complete";
  if (stage.currentStepId === stepId) {
    if (waitingForUser) return "Waiting for you";
    if (selectedStageIsCurrent && paused) return "Paused";
    return selectedStageIsLive && !terminal ? "Working" : "Unknown";
  }
  if (
    stage.status === "active" &&
    ((selectedStageIsLive && currentIndex === -1 && stage.doneStepIds.length === 0) ||
      (currentIndex >= 0 && index > currentIndex))
  ) {
    return "Not started";
  }
  return "Unknown";
}

export function HypothesisNowCard({ state, viewKey }: { state: RunState; viewKey: string | null }) {
  const reduceMotion = useReducedMotion();
  const stage = viewKey ? state.stages[viewKey] : undefined;
  const plan = stage?.plan ?? state.plan.find((item) => item.key === viewKey);
  const title = plan ? `${STAGE_SHORT[plan.stage]}${plan.round ? ` · Round ${plan.round}` : ""}` : "Hypothesis";
  const terminal = state.completed || state.lifecycle === "failed";
  const selectedStageIsCurrent = Boolean(stage && viewKey === state.currentStageKey && stage.status === "active");
  const selectedStageIsLive = selectedStageIsCurrent && state.lifecycle === "running" && !state.gate;
  const currentIndex = stage?.plan.steps.findIndex((step) => step.id === stage.currentStepId) ?? -1;
  const currentStep = stage?.plan.steps.find((step) => step.id === stage.currentStepId);
  const waitingForUser = Boolean(selectedStageIsCurrent && state.gate);
  const currentStatus = !stage
    ? plan
      ? "Not started"
      : "Unknown"
    : stage.status === "done"
      ? "Completed"
      : waitingForUser
        ? "Needs you"
        : selectedStageIsCurrent
          ? state.lifecycle === "paused"
            ? "Paused"
            : selectedStageIsLive && currentStep
              ? "In progress"
              : "Unknown"
          : "Unknown";

  return (
    <section className="flex flex-col gap-3 rounded-xl bg-card p-3.5 shadow-xs ring-1 ring-foreground/10">
      <div className="flex justify-between gap-2 text-muted-foreground text-xs">
        <b className="font-medium text-foreground">Hypothesis · {title}</b>
        <span>{currentStatus}</span>
      </div>
      <div className="flex flex-col gap-2">
        <div
          className={cn(
            "grid items-start gap-x-3",
            (selectedStageIsLive || waitingForUser) && currentStep && "grid-cols-[auto_minmax(0,1fr)]",
          )}
        >
          {(selectedStageIsLive || waitingForUser) && currentStep && !reduceMotion && (
            <WorkOrb step={currentStep.id} waiting={waitingForUser} size={32} className="mt-0.5" />
          )}
          <div className="min-w-0">
            <h3 className="font-semibold text-[15px] tracking-tight">
              {stage?.plan.title ?? plan?.title ?? "Selected view"}
            </h3>
            <p className="mt-1 text-sm text-muted-foreground">
              {stage?.plan.purpose ?? "The stage plan is not recorded for this view yet."}
            </p>
          </div>
        </div>

        {selectedStageIsCurrent && state.message?.text && (
          <div className="flex items-start gap-2.5 rounded-lg bg-muted/50 px-2.5 py-2 text-xs">
            <AgentAvatar agent={state.message.actor} size="sm" />
            <div className="min-w-0 flex-1">
              <span className={cn("font-medium", AGENTS[state.message.actor].text)}>
                {AGENTS[state.message.actor].name}
              </span>
              <p className="mt-0.5 leading-relaxed text-foreground/90">
                <TypedLine text={state.message.text} typing={!state.message.done && !reduceMotion} />
                {!state.message.done && !reduceMotion && <Caret className="text-muted-foreground" />}
              </p>
            </div>
          </div>
        )}

        {stage?.plan.steps.length ? (
          <div className="border-t pt-3">
            <p className="mb-2 font-medium text-muted-foreground text-xs">Tasks in this view</p>
            <ol className="flex flex-col gap-2.5">
              {stage.plan.steps.map((step, index) => {
                const status = taskStatus(
                  stage,
                  step.id,
                  index,
                  currentIndex,
                  selectedStageIsCurrent,
                  selectedStageIsLive,
                  waitingForUser && step.gate !== undefined,
                  state.lifecycle === "paused",
                  terminal,
                );
                const active = status === "Working";
                const isCode = step.actor === "code";
                return (
                  <li key={step.id} className="grid grid-cols-[auto_minmax(0,1fr)] gap-2.5 text-xs">
                    {isCode ? (
                      <span className="mt-0.5 grid size-6 place-items-center rounded-md bg-muted font-mono text-[10px] text-muted-foreground">
                        {"{}"}
                      </span>
                    ) : (
                      <AgentAvatar agent={step.actor} size="sm" />
                    )}
                    <div className="min-w-0">
                      <div className="flex items-start justify-between gap-2">
                        <b className={cn("min-w-0 font-medium", status === "Unknown" && "text-muted-foreground")}>
                          {step.title}
                        </b>
                        <span
                          className={cn(
                            "shrink-0 text-[10.5px]",
                            active
                              ? isCode
                                ? "text-sky-600 dark:text-sky-400"
                                : AGENTS[step.actor].text
                              : "text-muted-foreground",
                          )}
                        >
                          {status}
                        </span>
                      </div>
                      <p className="mt-0.5 text-muted-foreground">
                        <span className={cn("font-medium", isCode ? "text-muted-foreground" : AGENTS[step.actor].text)}>
                          {isCode ? "Code" : AGENTS[step.actor].name}
                        </span>
                        {" · "}
                        {step.explain}
                      </p>
                    </div>
                  </li>
                );
              })}
            </ol>
          </div>
        ) : (
          <p className="border-t pt-3 text-xs text-muted-foreground">
            {stage
              ? "No tasks are recorded for this view."
              : "Task status is unknown until the stage plan is recorded."}
          </p>
        )}
        {state.gate && (
          <div className="grid grid-cols-[auto_1fr] gap-2.5 rounded-xl border border-amber-500/50 bg-amber-500/10 p-3 text-xs">
            <span className="grid size-7 place-items-center rounded-lg bg-amber-500/20 text-amber-800 dark:text-amber-300">
              <Flag className="size-3.5" />
            </span>
            <span>
              <b className="block font-semibold text-[13px]">
                Waiting for you · {state.stages[state.currentStageKey ?? ""]?.plan.title ?? "Hypothesis"}
              </b>
              <span className="text-muted-foreground">{state.gate.title}. Nothing runs until you answer.</span>
            </span>
          </div>
        )}
      </div>
    </section>
  );
}
