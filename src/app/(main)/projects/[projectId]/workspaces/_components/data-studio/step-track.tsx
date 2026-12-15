"use client";

import { useEffect, useRef } from "react";

import { cn } from "cn";
import { Check, Flag } from "lucide-react";

import { Button } from "@/components/ui/button";

import type { DerivedPhaseState, WorkflowPhaseKey } from "./workflow/types";

/**
 * The nine steps as pills under the header, the way Research Run shows its stages: a check once a step is done,
 * a flag where the run waits for you, the step on screen outlined. Scrolls sideways instead of wrapping.
 */
export function StepTrack({
  states,
  active,
  chooseOnly,
  onSelect,
  className,
}: {
  states: readonly DerivedPhaseState[];
  active: WorkflowPhaseKey;
  chooseOnly: boolean;
  onSelect: (key: WorkflowPhaseKey) => void;
  className?: string;
}) {
  const scroller = useRef<HTMLElement>(null);
  useEffect(() => {
    scroller.current
      ?.querySelector<HTMLElement>(`[data-phase="${active}"]`)
      ?.scrollIntoView({ inline: "center", block: "nearest", behavior: "smooth" });
  }, [active]);
  return (
    <nav
      ref={scroller}
      aria-label="Run steps"
      className={cn("flex h-12 shrink-0 items-center gap-1 overflow-x-auto border-b px-3 md:px-4", className)}
    >
      {states.map((state) => {
        const selected = state.key === active;
        const done = state.status === "done";
        const waiting = state.needsYou;
        const untouched = !done && !state.isCurrent && !selected;
        return (
          <Button
            variant="ghost"
            size="sm"
            key={state.key}
            type="button"
            data-phase={state.key}
            aria-current={selected ? "step" : undefined}
            disabled={chooseOnly && state.key !== "choose"}
            onClick={() => onSelect(state.key)}
            title={state.summary}
            className={cn(
              "shrink-0 justify-start text-muted-foreground",
              done && "text-foreground",
              waiting && "bg-amber-500/10 text-foreground ring-1 ring-amber-500/40",
              state.isCurrent && !waiting && "text-foreground",
              selected && "border-border bg-card text-foreground shadow-xs",
              untouched && "opacity-80",
            )}
          >
            {done ? (
              <Check className="size-3.5 text-emerald-600 dark:text-emerald-400" aria-hidden />
            ) : waiting ? (
              <Flag className="size-3.5 text-amber-600 dark:text-amber-400" aria-hidden />
            ) : null}
            <span className="font-mono text-[11px] text-muted-foreground">{String(state.phase).padStart(2, "0")}</span>
            {state.title}
          </Button>
        );
      })}
    </nav>
  );
}
