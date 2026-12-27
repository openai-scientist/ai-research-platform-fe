import { type ReactNode, useState } from "react";

import { cn } from "cn";
import { ArrowLeft, ArrowRight, Check, ChevronDown, Circle, CircleStop, Lock, Minus } from "lucide-react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";

import { useRunAnswerGate } from "@/components/run-answer-gate";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";

import type { DerivedPhaseState, WorkflowPhaseKey } from "./data-studio/workflow/types";
import { StudioStepHeader } from "./studio-layout";

const statuses = {
  done: "Done",
  needs_you: "Waiting",
  in_progress: "In progress",
  paused: "Waiting",
  not_started: "Not started",
  blocked_by_seal: "Blocked by seal",
  not_applicable: "Not applicable",
  unknown: "Status unavailable",
  left_open: "Stopped here",
};

/** In a run ended early, a step left open is where it stopped, not work to come back to. */
function useSteps<K extends string>(steps: StudioStep<K>[]): StudioStep<K>[] {
  const { ended } = useRunAnswerGate();
  if (!ended) return steps;
  return steps.map((step) =>
    ["in_progress", "needs_you", "paused"].includes(step.status) ? { ...step, status: "left_open" } : step,
  );
}

export type StudioStep<K extends string = string> = {
  key: K;
  stage: string;
  label: string;
  note: string;
  status: keyof typeof statuses;
  disabled?: boolean;
};

/** A step's number as the counts give it: one that is not part of this run takes none. */
function stepNumber(steps: readonly StudioStep[], index: number): string {
  if (steps[index]?.status === "not_applicable") return "–";
  return String(steps.slice(0, index + 1).filter((step) => step.status !== "not_applicable").length);
}

export const dataStages: Record<WorkflowPhaseKey, string> = {
  choose: "Upload & intake",
  intake: "Upload & intake",
  understand: "Prepare data",
  survey: "Prepare data",
  diagnose: "Prepare data",
  treat: "Prepare data",
  explore: "Explore & hand off",
  verify: "Explore & hand off",
  handoff: "Explore & hand off",
};

export const dataOutputs: Record<WorkflowPhaseKey, string> = {
  choose: "Dataset version",
  intake: "Seal decision",
  understand: "Column dictionary",
  survey: "Quality findings",
  diagnose: "Issue classifications",
  treat: "Cleaning recipe",
  explore: "Patterns & features",
  verify: "Verification report",
  handoff: "Published data card",
};
export function dataSteps(states: readonly DerivedPhaseState[]): StudioStep<WorkflowPhaseKey>[] {
  const currentIdx = states.findIndex((s) => s.isCurrent);
  const firstPendingIdx = states.findIndex((s) => s.status !== "done");
  const frontierIdx = Math.max(currentIdx, firstPendingIdx);

  return states.map(({ key, title, status, needsYou, paused }, index) => {
    const isFuture = frontierIdx >= 0 && index > frontierIdx;
    const rawNeedsYou = (needsYou && status !== "done") || status === "needs_you";
    let resolvedStatus: StudioStep["status"] = status;
    if (rawNeedsYou) resolvedStatus = isFuture ? "not_started" : "needs_you";
    else if (paused && status === "in_progress") resolvedStatus = "paused";
    return {
      key,
      label: title,
      note: dataOutputs[key],
      stage: dataStages[key],
      status: resolvedStatus,
      disabled: key === "choose",
    };
  });
}

function StepMark({ status }: { status: StudioStep["status"] }) {
  if (status === "in_progress" || status === "needs_you" || status === "paused")
    return (
      <span
        aria-hidden
        className={cn(
          "size-2 shrink-0 rounded-full",
          status === "in_progress" ? "bg-sky-500 motion-safe:animate-pulse" : "bg-amber-500",
        )}
      />
    );
  const Icon = {
    done: Check,
    blocked_by_seal: Lock,
    not_applicable: Minus,
    unknown: Circle,
    not_started: Circle,
    left_open: CircleStop,
  }[status];
  return (
    <Icon aria-hidden className={cn("size-3.5", status === "done" ? "text-emerald-600" : "text-muted-foreground")} />
  );
}

function StageGroup({
  stage,
  steps,
  active,
  foldable,
  finished,
  compact = false,
  children,
}: {
  stage: string;
  steps: StudioStep[];
  active: string | null;
  foldable: boolean;
  /** The run is over: every step stays in view, there is no current one to point at. */
  finished: boolean;
  compact?: boolean;
  children: ReactNode;
}) {
  const [choice, setChoice] = useState<boolean | null>(null);
  if (!foldable)
    return (
      <section className="flex flex-col">
        <h3 className="mt-3 mb-1 px-2 text-[11px] text-muted-foreground">{stage}</h3>
        {children}
      </section>
    );
  const selected = steps.some((step) => step.key === active);
  const waiting = steps.some((step) => step.status === "needs_you");
  const done = steps.filter((step) => step.status === "done").length;
  const applicable = steps.filter((step) => step.status !== "not_applicable").length;
  const open = selected || waiting || (choice ?? finished);
  return (
    <Collapsible open={open} onOpenChange={setChoice} className={compact ? "mt-1.5" : "mt-2"}>
      <h3>
        <CollapsibleTrigger asChild>
          <Button
            variant="ghost"
            size={compact ? "xs" : "sm"}
            disabled={selected || waiting}
            className={cn(
              "w-full justify-between gap-1 px-2 disabled:opacity-100",
              compact ? "h-7 text-xs" : "text-xs",
            )}
          >
            <span className="truncate">{stage}</span>
            <span className="ml-auto text-muted-foreground tabular-nums">
              {applicable === 0 ? "Skipped" : `${done}/${applicable}`}
            </span>
            {!selected && !waiting && <ChevronDown className={cn("size-3.5", open && "rotate-180")} aria-hidden />}
          </Button>
        </CollapsibleTrigger>
      </h3>
      <CollapsibleContent>{children}</CollapsibleContent>
    </Collapsible>
  );
}
export function StudioSteps<K extends string>({
  foldable = false,
  compact = false,
  steps: given,
  active,
  onSelect,
}: {
  steps: StudioStep<K>[];
  foldable?: boolean;
  compact?: boolean;
  active: K | null;
  onSelect: (key: K) => void;
}) {
  const still = useReducedMotion();
  const { own } = useRunAnswerGate();
  const steps = useSteps(given);
  const done = steps.filter((step) => step.status === "done").length;
  const lastDone = steps.findLastIndex((step) => step.status === "done");
  const applicable = steps.filter((step) => step.status !== "not_applicable").length;
  return (
    <div className={cn("flex shrink-0 flex-col", compact ? "px-2.5 pt-3 pb-4" : "px-3 pt-5 pb-6")}>
      <div className={cn("flex items-baseline justify-between px-2", compact ? "mb-2" : "mb-5 items-end")}>
        <div>
          <span className={cn("font-semibold tabular-nums tracking-tight", compact ? "text-xl" : "text-3xl")}>
            {done}
          </span>
          <span className={cn("text-muted-foreground tabular-nums", compact ? "text-xs" : "text-sm")}>
            {" "}
            / {applicable}
          </span>
        </div>
        <span className={cn("text-muted-foreground", compact ? "text-xs" : "pb-1 text-xs")}>steps done</span>
      </div>
      {Array.from(new Set(steps.map((step) => step.stage))).map((stage) => (
        <StageGroup
          key={stage}
          stage={stage}
          steps={steps.filter((step) => step.stage === stage)}
          active={active}
          foldable={foldable}
          finished={done === applicable}
          compact={compact}
        >
          <ol className="flex flex-col">
            {steps.map((step, i) => {
              if (step.stage !== stage) return null;
              const on = active === step.key,
                filled = i < lastDone,
                needsYou = step.status === "needs_you";
              let note = step.note;
              let mark: ReactNode = stepNumber(steps, i);
              let node = "bg-background text-muted-foreground ring-border";
              switch (step.status) {
                case "done":
                  node = "bg-foreground text-background ring-foreground";
                  mark = <Check className={compact ? "size-3" : "size-3.5"} strokeWidth={3} aria-hidden />;
                  break;
                case "in_progress":
                  node = "bg-sky-500 text-white ring-sky-500";
                  note = "In progress";
                  break;
                case "paused":
                case "needs_you":
                  node = "bg-amber-500 text-white ring-amber-500";
                  note = own ? "Your turn" : "Waiting";
                  break;
                case "left_open":
                  mark = <CircleStop className="size-3" aria-hidden />;
                  note = statuses[step.status];
                  break;
                case "blocked_by_seal":
                  mark = <Lock className="size-3" aria-hidden />;
                  note = statuses[step.status];
                  break;
                case "not_applicable":
                  mark = <Minus className="size-3" aria-hidden />;
                  note = statuses[step.status];
                  break;
              }
              return (
                <li key={step.key} className="relative">
                  {i < steps.length - 1 && (!foldable || steps[i + 1].stage === stage) && (
                    <span
                      aria-hidden
                      className={cn(
                        "absolute rounded-full",
                        compact
                          ? "top-7 bottom-[-4px] left-[20px] w-[1.5px]"
                          : "top-8 bottom-[-6px] left-[23px] w-[2px]",
                        filled ? "bg-foreground" : "bg-border",
                      )}
                    />
                  )}
                  <button
                    type="button"
                    disabled={step.disabled}
                    aria-label={step.label + ", " + statuses[step.status]}
                    title={note}
                    aria-current={on ? "step" : undefined}
                    onClick={() => onSelect(step.key)}
                    className={cn(
                      "relative grid w-full items-center text-left outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-default",
                      compact
                        ? "grid-cols-[26px_minmax(0,1fr)] gap-2 rounded-lg px-2 py-1.5"
                        : "grid-cols-[32px_minmax(0,1fr)] gap-2.5 rounded-xl px-2 py-1.5",
                    )}
                  >
                    {on && (
                      <motion.span
                        layoutId="workspace-step-active"
                        className={cn("absolute inset-0 bg-foreground/[0.07]", compact ? "rounded-lg" : "rounded-xl")}
                        transition={still ? { duration: 0 } : { type: "spring", stiffness: 420, damping: 36 }}
                      />
                    )}
                    <span
                      className={cn(
                        "relative z-10 grid place-items-center justify-self-center rounded-full font-semibold tabular-nums transition-transform",
                        compact ? "size-6 text-[10.5px] ring-[1.5px]" : "size-7 text-[11px] ring-2",
                        node,
                        on && (compact ? "scale-105" : "scale-110"),
                      )}
                    >
                      {mark}
                      {step.status === "in_progress" && !still && (
                        <motion.span
                          aria-hidden
                          className={cn(
                            "absolute inset-0 rounded-full ring-sky-500",
                            compact ? "ring-[1.5px]" : "ring-2",
                          )}
                          animate={{ scale: [1, 1.45], opacity: [0.7, 0] }}
                          transition={{ duration: 1.4, repeat: Number.POSITIVE_INFINITY }}
                        />
                      )}
                    </span>
                    <span className="relative min-w-0">
                      <span
                        className={cn(
                          "block truncate",
                          compact ? "text-[13px] leading-4.5" : "text-[13.5px] leading-5",
                          on ? "font-semibold" : "font-medium",
                          step.status === "not_started" && !on && "text-muted-foreground",
                        )}
                      >
                        {step.label}
                      </span>
                      <span
                        className={cn(
                          "block truncate",
                          compact ? "text-[11px] leading-3.5" : "text-[11.5px] leading-4",
                          needsYou ? "font-medium text-amber-700 dark:text-amber-300" : "text-muted-foreground",
                        )}
                      >
                        {note}
                      </span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ol>
        </StageGroup>
      ))}
    </div>
  );
}
export function StudioSidebar({ children, tools }: { children: ReactNode; tools: ReactNode }) {
  return (
    <nav aria-label="Workspace" className="flex min-h-0 flex-1 flex-col bg-sidebar">
      <div className="min-h-0 flex-1 overflow-y-auto">{children}</div>
      <Collapsible className="shrink-0 border-t p-2">
        <CollapsibleTrigger asChild>
          <Button variant="ghost" className="w-full justify-between" size="sm">
            Workspace <ChevronDown data-icon="inline-end" />
          </Button>
        </CollapsibleTrigger>
        <CollapsibleContent className="flex max-h-[42dvh] flex-col gap-1 overflow-y-auto [&>*]:shrink-0">
          {tools}
        </CollapsibleContent>
      </Collapsible>
    </nav>
  );
}
function resetScroll(node: HTMLDivElement | null) {
  if (node?.parentElement) node.parentElement.scrollTop = 0;
}
const slide = {
  enter: (d: number) => ({ opacity: 0, x: 56 * d }),
  center: { opacity: 1, x: 0 },
  exit: (d: number) => ({ opacity: 0, x: -40 * d }),
};

const stepLink =
  "flex min-w-0 flex-col gap-0.5 rounded-2xl bg-muted/50 px-4 py-3 text-left outline-none transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring";

export function StudioStepPage<K extends string>({
  steps: given,
  active,
  title,
  purpose,
  detail,
  onSelect,
  children,
  actions,
}: {
  steps: StudioStep<K>[];
  active: K;
  title: string;
  purpose: string;
  detail?: string;
  onSelect: (key: K) => void;
  children: ReactNode;
  actions?: ReactNode;
}) {
  const steps = useSteps(given);
  const index = steps.findIndex((step) => step.key === active);
  const [transition, setTransition] = useState({ index, direction: 1 });
  if (transition.index !== index) setTransition({ index, direction: index > transition.index ? 1 : -1 });
  const still = useReducedMotion();
  const step = steps[index];
  // a step that is not part of this run is opened from the list only
  const applies = (item: StudioStep<K>) => item.status !== "not_applicable";
  const beforeAt = steps.slice(0, index).findLastIndex(applies);
  const afterAt = steps.findIndex((item, i) => i > index && applies(item));
  const before = steps[beforeAt]?.disabled ? undefined : steps[beforeAt];
  const after = steps[afterAt]?.disabled ? undefined : steps[afterAt];
  return (
    <div className="min-h-0 min-w-0 flex-1 overflow-x-hidden overflow-y-auto overscroll-contain bg-background">
      <AnimatePresence mode="wait" initial={false} custom={transition.direction}>
        <motion.div
          ref={resetScroll}
          key={active}
          custom={transition.direction}
          variants={slide}
          initial={still ? false : "enter"}
          animate="center"
          exit={still ? { opacity: 0 } : "exit"}
          transition={{ duration: still ? 0 : 0.38, ease: [0.16, 1, 0.3, 1] }}
          className="mx-auto flex w-full min-w-0 max-w-[1200px] flex-col gap-3 px-4 pt-3.5 pb-16 md:px-6 [overflow-wrap:anywhere]"
        >
          {step && (
            <StudioStepHeader
              number={stepNumber(steps, index)}
              stage={
                <>
                  {step.stage}
                  {detail && <span title={detail}> · {detail}</span>}
                </>
              }
              title={title}
              purpose={purpose}
              active={active}
              segments={steps
                .filter((item) => applies(item) || item.key === active)
                .map((item) => ({
                  key: item.key,
                  done: item.status === "done",
                  pending: item.status === "needs_you",
                }))}
              actions={
                <>
                  {/* The header, the step list and the sidebar already say that a step waits on the reader. */}
                  {step.status !== "needs_you" && (
                    <Badge variant="secondary">
                      <StepMark status={step.status} />
                      {statuses[step.status]}
                    </Badge>
                  )}
                  {actions}
                </>
              }
            />
          )}
          {children}
          <nav aria-label="Step before and after" className="mt-4 grid grid-cols-2 gap-3">
            {before ? (
              <button type="button" className={stepLink} onClick={() => onSelect(before.key)}>
                <span className="flex items-center gap-1 text-muted-foreground text-xs">
                  <ArrowLeft className="size-3.5" aria-hidden /> Step {stepNumber(steps, beforeAt)}
                </span>
                <span className="truncate font-medium">{before.label}</span>
              </button>
            ) : (
              <span />
            )}
            {after && (
              <button
                type="button"
                className={cn(stepLink, "items-end text-right")}
                onClick={() => onSelect(after.key)}
              >
                <span className="flex items-center gap-1 text-muted-foreground text-xs">
                  Step {stepNumber(steps, afterAt)} <ArrowRight className="size-3.5" aria-hidden />
                </span>
                <span className="truncate font-medium">{after.label}</span>
              </button>
            )}
          </nav>
        </motion.div>
      </AnimatePresence>
    </div>
  );
}
