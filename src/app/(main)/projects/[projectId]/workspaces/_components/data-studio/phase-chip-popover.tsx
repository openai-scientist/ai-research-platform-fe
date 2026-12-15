"use client";

import { useState } from "react";

import { cn } from "cn";
import { ChevronDown } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";

import { PHASE_META_BY_KEY } from "./workflow/phase-status";
import type { DerivedPhaseState, WorkflowPhaseKey, WorkflowPhaseStatusKind } from "./workflow/types";

const PHASE_DOT_CLASS: Record<WorkflowPhaseStatusKind, string> = {
  done: "bg-emerald-500",
  needs_you: "bg-amber-500",
  in_progress: "bg-sky-500",
  blocked_by_seal: "bg-muted-foreground/35",
  not_started: "bg-muted-foreground/30",
};

/**
 * Compact header phase chip (`02 Intake ●●●●●●●●● n/9 ▾`) with a Popover listing all 9 backend
 * data-stage phases, their status dots (identical to the chip dots), one-line summaries, and unmet
 * exit conditions ("Left: …") straight from `GET /data/progress`.
 */
export function PhaseChipPopover({
  currentPhase,
  viewingPhase,
  states,
  doneCount,
  onSelectPhase,
}: {
  currentPhase: WorkflowPhaseKey;
  viewingPhase?: WorkflowPhaseKey | null;
  states: readonly DerivedPhaseState[];
  doneCount: number;
  onSelectPhase: (phase: WorkflowPhaseKey) => void;
}) {
  const [open, setOpen] = useState(false);
  const currentState = states.find((st) => st.key === currentPhase) ?? states[0];
  const fallbackMeta = PHASE_META_BY_KEY[currentPhase];
  const chipNumber = currentState?.phase ?? fallbackMeta.number;
  const chipTitle = currentState?.title ?? fallbackMeta.shortTitle;
  const totalCount = states.length;

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="outline"
          size="sm"
          aria-label={`Phase ${String(chipNumber).padStart(2, "0")} ${chipTitle}, ${doneCount} of ${totalCount} done`}
          className="h-7 shrink-0 gap-1.5 whitespace-nowrap px-2 text-xs"
        >
          <span className="font-mono text-muted-foreground">{String(chipNumber).padStart(2, "0")}</span>
          <span className="font-semibold text-foreground">{chipTitle}</span>
          <span className="hidden items-center gap-0.5 xl:inline-flex" aria-hidden="true">
            {states.map((st) => (
              <span key={st.key} className={cn("size-1.5 rounded-full", PHASE_DOT_CLASS[st.status])} />
            ))}
          </span>
          <span className="font-mono text-muted-foreground">
            {doneCount}/{totalCount} done
          </span>
          <ChevronDown data-icon="inline-end" className="text-muted-foreground" />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-96 max-w-[calc(100vw-1.5rem)] gap-1 p-2">
        <div className="flex items-center justify-between px-2 py-1">
          <p className="font-semibold text-[11px] text-muted-foreground uppercase tracking-wider">
            Phases of the data stage
          </p>
          <span className="font-mono text-[11px] text-muted-foreground">
            {doneCount}/{totalCount} done
          </span>
        </div>
        <div className="flex max-h-[70vh] flex-col gap-0.5 overflow-y-auto">
          {states.map((st) => {
            const isSelected = viewingPhase ? st.key === viewingPhase : st.key === currentPhase;
            return (
              <Button
                variant="ghost"
                size="sm"
                key={st.key}
                type="button"
                aria-current={isSelected ? "step" : undefined}
                onClick={() => {
                  onSelectPhase(st.key);
                  setOpen(false);
                }}
                className={cn(
                  "h-auto justify-start whitespace-normal flex w-full cursor-pointer items-start gap-2.5 rounded-lg px-2 py-1.5 text-left transition-colors hover:bg-muted/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60",
                  isSelected && "bg-muted",
                )}
              >
                <span className="w-4 shrink-0 pt-0.5 font-mono text-[11px] text-muted-foreground">
                  {String(st.phase).padStart(2, "0")}
                </span>
                <span
                  className={cn("mt-1 size-2 shrink-0 rounded-full", PHASE_DOT_CLASS[st.status])}
                  aria-hidden="true"
                />
                <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <span className="flex items-center justify-between gap-2">
                    <span className="truncate font-medium text-foreground text-xs">{st.title}</span>
                    {st.isCurrent && (
                      <Badge
                        variant="secondary"
                        className="shrink-0 rounded bg-sky-500/12 px-1.5 py-0.5 font-mono text-[10px] text-sky-700 dark:text-sky-300"
                      >
                        Current
                      </Badge>
                    )}
                  </span>
                  <span className="truncate text-[11px] text-muted-foreground">{st.summary}</span>
                  {st.status !== "done" && st.unmetExits.length > 0 && (
                    <span className="line-clamp-2 text-[10.5px] text-amber-800/90 leading-snug dark:text-amber-300/90">
                      Left: {st.unmetExits.join("; ")}
                    </span>
                  )}
                </span>
              </Button>
            );
          })}
        </div>
      </PopoverContent>
    </Popover>
  );
}
