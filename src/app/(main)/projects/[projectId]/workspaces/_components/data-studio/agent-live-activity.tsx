"use client";

import { useEffect, useState } from "react";

import { cn } from "cn";
import { ChevronRight, ShieldAlert, Sparkles } from "lucide-react";

import { Button } from "@/components/ui/button";

import { thinkingElapsed } from "../../../explore/_components/explore-live-activity";
import type { LiveThinkingStep, TimelineActor } from "./timeline-reducer";
import { formatToolDuration } from "./tool-call-group";
import type { WorkflowPhaseKey } from "./workflow/types";

/**
 * Subtle semantic mark for the active agent in the panel header and collapsed rail
 * (replaces the confusing "Me" methodologist initials circle).
 */
export function AgentBrandMark({
  actor,
  working = false,
  className,
}: {
  actor: TimelineActor;
  working?: boolean;
  className?: string;
}) {
  const isCritic = actor === "critic";
  const isSteward = actor === "steward";
  return (
    <span
      aria-hidden="true"
      className={cn(
        "relative grid size-6 shrink-0 place-items-center rounded-md ring-1 ring-inset",
        isCritic
          ? "bg-orange-500/12 text-orange-700 ring-orange-500/25 dark:text-orange-300"
          : isSteward
            ? "bg-teal-500/12 text-teal-700 ring-teal-500/25 dark:text-teal-300"
            : "bg-sky-500/12 text-sky-700 ring-sky-500/25 dark:text-sky-300",
        className,
      )}
    >
      {isCritic ? <ShieldAlert className="size-3.5" /> : <Sparkles className="size-3.5" />}
      {working && (
        <span className="absolute -top-0.5 -right-0.5 flex size-2">
          <span className="absolute inline-flex size-full animate-ping rounded-full bg-sky-500 opacity-75" />
          <span className="relative inline-flex size-2 rounded-full bg-sky-500" />
        </span>
      )}
    </span>
  );
}

function ThinkingGlyph({ active }: { active: boolean }) {
  return (
    <span aria-hidden="true" className={cn("explore-think-grid", active && "explore-think-grid-active")}>
      {Array.from({ length: 9 }, (_, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: fixed 3x3 glyph
        <span key={i} />
      ))}
    </span>
  );
}

/**
 * Live streaming thinking & step timeline matching Explore's `ExploreLiveActivity`:
 * - Pulsing 3x3 glyph + shimmering status ("Thinking" / "Writing") + ticking elapsed timer
 * - Truthful vertical rail streaming real backend steps (reasoning, plan, skills, tools, jobs)
 * - Active step highlights with a pulsing square and shimmer; completed steps settle quietly
 */
export function AgentLiveActivity({
  startedAtMs,
  steps,
  writing = false,
  stopping = false,
  defaultCollapsed = false,
  onSelectPhaseCard,
}: {
  startedAtMs: number;
  steps: readonly LiveThinkingStep[];
  writing?: boolean;
  stopping?: boolean;
  defaultCollapsed?: boolean;
  onSelectPhaseCard?: (phase: WorkflowPhaseKey, sourceId: string) => void;
}) {
  const [nowMs, setNowMs] = useState(() => Math.max(Date.now(), startedAtMs));
  const [collapsed, setCollapsed] = useState(defaultCollapsed);

  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 500);
    return () => window.clearInterval(timer);
  }, []);

  const hasRunningStep = steps.some((step) => step.status === "running");
  let statusTitle = "Thinking";
  if (stopping) statusTitle = "Stopping";
  else if (writing && !hasRunningStep) statusTitle = "Writing";

  const showSteps = steps.length > 0 && !collapsed;

  return (
    <div
      className="explore-message-enter flex min-w-0 flex-col gap-2 text-xs"
      aria-live="polite"
      data-live-progress="true"
    >
      <div className="flex items-center gap-2">
        <ThinkingGlyph active={!stopping} />
        <button
          type="button"
          disabled={steps.length === 0}
          aria-expanded={steps.length > 0 ? !collapsed : undefined}
          onClick={() => {
            if (steps.length > 0) setCollapsed((prev) => !prev);
          }}
          className={cn(
            "inline-flex min-w-0 items-center gap-1.5 rounded-md text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60",
            steps.length > 0 ? "cursor-pointer hover:text-foreground" : "cursor-default",
          )}
        >
          <span className={cn("font-medium text-[13px]", stopping ? "text-muted-foreground" : "explore-title-shimmer")}>
            {statusTitle}
          </span>
          <span className="text-muted-foreground text-xs tabular-nums">{thinkingElapsed(startedAtMs, nowMs)}</span>
          {steps.length > 0 && (
            <ChevronRight
              className={cn("size-3.5 shrink-0 text-muted-foreground transition-transform", !collapsed && "rotate-90")}
              aria-hidden="true"
            />
          )}
        </button>
      </div>

      {showSteps && (
        <ol className="flex min-w-0 flex-col pl-0.5">
          {steps.map((step, index) => {
            const isLast = index === steps.length - 1;
            const isActive = step.status === "running" && !stopping;
            const isError = step.status === "error";
            const timeLabel = formatToolDuration(step.durationMs);
            const canOpen = Boolean(step.clickable && step.phase && step.sourceId && onSelectPhaseCard);

            return (
              <li key={step.id} className="explore-message-enter flex min-w-0 items-stretch gap-2.5">
                <span aria-hidden="true" className="relative flex w-3.5 shrink-0 flex-col items-center">
                  {index > 0 && <span className="h-1.5 w-px bg-border" />}
                  <span
                    className={cn(
                      "shrink-0",
                      index === 0 ? "mt-[7px]" : "mt-[2px]",
                      isActive ? "explore-step-active size-2 rounded-[2px] bg-sky-500" : "size-1.5 rounded-full",
                      !isActive && (isError ? "bg-destructive" : "bg-muted-foreground/50"),
                    )}
                  />
                  {!isLast && <span className="w-px flex-1 bg-border" />}
                </span>

                <div className={cn("flex min-w-0 flex-1 flex-col gap-0.5", !isLast && "pb-2")}>
                  <div className="flex min-w-0 items-baseline justify-between gap-2">
                    <span
                      className={cn(
                        "min-w-0 break-words leading-5",
                        isActive && "explore-title-shimmer font-medium",
                        !isActive && (isError ? "text-destructive" : "text-muted-foreground"),
                      )}
                    >
                      {step.label}
                    </span>
                    <span className="flex shrink-0 items-center gap-1.5">
                      {timeLabel && <span className="text-[11px] text-muted-foreground tabular-nums">{timeLabel}</span>}
                      {canOpen && step.phase && step.sourceId && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="xs"
                          onClick={() => onSelectPhaseCard?.(step.phase as WorkflowPhaseKey, step.sourceId as string)}
                          className="h-auto px-1 py-0 text-[11px] text-sky-700 hover:text-sky-800 dark:text-sky-300"
                        >
                          Open
                        </Button>
                      )}
                    </span>
                  </div>
                  {step.detail && (
                    <span className="line-clamp-2 break-words text-[11.5px] text-muted-foreground/85 leading-snug">
                      {step.detail}
                    </span>
                  )}
                </div>
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}
