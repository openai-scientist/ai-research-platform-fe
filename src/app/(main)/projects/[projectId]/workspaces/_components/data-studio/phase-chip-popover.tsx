"use client";

import { useState } from "react";

import { cn } from "cn";
import { ChevronDown } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";

import { PHASE_META_BY_NUMBER, WORKFLOW_PHASES } from "./workflow/phase-status";
import type { DerivedPhaseState, WorkflowPhaseNumber, WorkflowPhaseStatusKind } from "./workflow/types";

const PHASE_DOT_CLASS: Record<WorkflowPhaseStatusKind, string> = {
  done: "bg-emerald-500",
  needs_you: "bg-amber-500",
  in_progress: "bg-sky-500",
  blocked_by_seal: "bg-muted-foreground/35",
  not_started: "bg-muted-foreground/30",
};

/**
 * Compact header phase chip (`02 Understand ●●●●●●●● n/8 ▾`) with a Popover listing all 8 data
 * workflow phases, their status dots and one-line summaries. Picking any phase jumps the canvas.
 */
export function PhaseChipPopover({
  activePhase,
  states,
  onSelectPhase,
}: {
  activePhase: WorkflowPhaseNumber;
  states: readonly DerivedPhaseState[];
  onSelectPhase: (phase: WorkflowPhaseNumber) => void;
}) {
  const [open, setOpen] = useState(false);
  const stateByPhase = new Map(states.map((state) => [state.phase, state]));
  const meta = PHASE_META_BY_NUMBER[activePhase];
  const doneCount = states.filter((state) => state.status === "done").length;

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="outline"
          size="sm"
          aria-label={`Phase ${String(meta.number).padStart(2, "0")} ${meta.title}, ${doneCount} of 8 done`}
          className="h-7 shrink-0 gap-2 whitespace-nowrap px-2.5 text-xs"
        >
          <span className="font-mono text-muted-foreground">{String(meta.number).padStart(2, "0")}</span>
          <span className="font-semibold text-foreground">{meta.shortTitle}</span>
          <span className="hidden items-center gap-0.5 sm:inline-flex" aria-hidden="true">
            {WORKFLOW_PHASES.map((phase) => {
              const status = stateByPhase.get(phase.number)?.status ?? "not_started";
              return <span key={phase.number} className={cn("size-1.5 rounded-full", PHASE_DOT_CLASS[status])} />;
            })}
          </span>
          <span className="font-mono text-muted-foreground">{doneCount}/8</span>
          <ChevronDown data-icon="inline-end" className="text-muted-foreground" />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-80 max-w-[calc(100vw-1.5rem)] gap-1 p-2">
        <p className="px-2 py-1 font-semibold text-[11px] text-muted-foreground uppercase tracking-wider">
          Phases of the data stage
        </p>
        <div className="flex flex-col gap-0.5">
          {WORKFLOW_PHASES.map((phase) => {
            const st = stateByPhase.get(phase.number);
            const status = st?.status ?? "not_started";
            const isSelected = phase.number === activePhase;
            return (
              <button
                key={phase.number}
                type="button"
                aria-current={isSelected ? "step" : undefined}
                onClick={() => {
                  onSelectPhase(phase.number);
                  setOpen(false);
                }}
                className={cn(
                  "flex w-full cursor-pointer items-center gap-2.5 rounded-lg px-2 py-1.5 text-left transition-colors hover:bg-muted/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60",
                  isSelected && "bg-muted",
                )}
              >
                <span className="w-4 shrink-0 font-mono text-[11px] text-muted-foreground">
                  {String(phase.number).padStart(2, "0")}
                </span>
                <span className={cn("size-2 shrink-0 rounded-full", PHASE_DOT_CLASS[status])} aria-hidden="true" />
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate font-medium text-foreground text-xs">{phase.title}</span>
                  <span className="truncate text-[11px] text-muted-foreground">{st?.summary ?? "Not started"}</span>
                </span>
              </button>
            );
          })}
        </div>
      </PopoverContent>
    </Popover>
  );
}
