"use client";

import { cn } from "cn";
import { ChevronDown, Flag, Lock } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

import { type StepTrackTone, StepTrackVisual } from "../../../../_components/run-studio/step-track-visuals";
import { PHASE_META_BY_NUMBER, WORKFLOW_PHASES } from "./phase-status";
import type { DerivedPhaseState, WorkflowPhaseNumber, WorkflowPhaseStatusKind } from "./types";

function statusToTrackTone(status: WorkflowPhaseStatusKind): StepTrackTone {
  switch (status) {
    case "done":
      return "recorded";
    case "in_progress":
      return "working";
    case "needs_you":
      return "waiting";
    case "blocked_by_seal":
    case "not_started":
      return "quiet";
  }
}

/**
 * Vertical phase navigator (~240px) on desktop (`md+`) with its own scroll area,
 * plus a compact top dropdown selector on narrow screens (`< md`) matching the Research run mobile track.
 */
export function WorkflowPhaseNavigator({
  selectedPhase,
  states,
  onSelectPhase,
}: {
  selectedPhase: WorkflowPhaseNumber;
  states: readonly DerivedPhaseState[];
  onSelectPhase: (phase: WorkflowPhaseNumber) => void;
}) {
  const stateByPhase = new Map(states.map((s) => [s.phase, s]));
  const selectedMeta = PHASE_META_BY_NUMBER[selectedPhase];
  const selectedState = stateByPhase.get(selectedPhase);

  return (
    <>
      {/* Narrow screens: top dropdown selector */}
      <div className="flex shrink-0 items-center justify-between gap-2 border-b bg-background px-3 py-2 md:hidden">
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="outline" size="sm" className="max-w-full justify-between gap-2">
              <span className="shrink-0 font-mono text-muted-foreground text-xs">
                {String(selectedPhase).padStart(2, "0")}/08
              </span>
              <span className="min-w-0 truncate font-medium">{selectedMeta.title}</span>
              {selectedState?.needsYou && (
                <Flag className="size-3 shrink-0 text-amber-700 dark:text-amber-300" aria-label="Needs you" />
              )}
              {selectedState?.status === "blocked_by_seal" && (
                <Lock className="size-3 shrink-0 text-muted-foreground" aria-label="Blocked by seal" />
              )}
              <ChevronDown data-icon="inline-end" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="w-72">
            <DropdownMenuGroup>
              <DropdownMenuRadioGroup
                value={String(selectedPhase)}
                onValueChange={(value) => {
                  const num = Number(value) as WorkflowPhaseNumber;
                  if (num >= 1 && num <= 8) onSelectPhase(num);
                }}
              >
                {WORKFLOW_PHASES.map((phase) => {
                  const st = stateByPhase.get(phase.number);
                  return (
                    <DropdownMenuRadioItem
                      key={phase.number}
                      value={String(phase.number)}
                      className="flex items-center gap-2 py-2"
                    >
                      <span className="shrink-0 font-mono text-muted-foreground text-xs">
                        {String(phase.number).padStart(2, "0")}
                      </span>
                      <span className="flex min-w-0 flex-1 flex-col">
                        <span className="truncate font-medium text-xs">{phase.title}</span>
                        {st && <span className="truncate text-[11px] text-muted-foreground">{st.summary}</span>}
                      </span>
                      {st?.needsYou && (
                        <Flag className="size-3 shrink-0 text-amber-700 dark:text-amber-300" aria-label="Needs you" />
                      )}
                      {st?.status === "blocked_by_seal" && (
                        <Lock className="size-3 shrink-0 text-muted-foreground" aria-label="Blocked by seal" />
                      )}
                    </DropdownMenuRadioItem>
                  );
                })}
              </DropdownMenuRadioGroup>
            </DropdownMenuGroup>
          </DropdownMenuContent>
        </DropdownMenu>

        {selectedState && (
          <span className="min-w-0 truncate text-muted-foreground text-xs">{selectedState.summary}</span>
        )}
      </div>

      {/* Desktop: ~240px vertical sidebar with independent scroll */}
      <aside aria-label="Data workflow phases" className="hidden w-60 shrink-0 flex-col border-r bg-background md:flex">
        <div className="flex items-center justify-between border-b px-3.5 py-2.5">
          <span className="font-semibold text-muted-foreground text-xs uppercase tracking-wider">Data workflow</span>
          <span className="font-mono text-[11px] text-muted-foreground">
            {states.filter((s) => s.status === "done").length}/8 done
          </span>
        </div>

        <nav aria-label="Workflow phase list" className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-2">
          <ol className="flex flex-col gap-1">
            {WORKFLOW_PHASES.map((phase) => {
              const st = stateByPhase.get(phase.number);
              const selected = phase.number === selectedPhase;
              const tone = st ? statusToTrackTone(st.status) : "quiet";
              const isMuted = st?.status === "not_started" || st?.status === "blocked_by_seal";
              return (
                <li key={phase.number} className="relative">
                  <button
                    type="button"
                    aria-current={selected ? "step" : undefined}
                    onClick={() => onSelectPhase(phase.number)}
                    className={cn(
                      "relative flex w-full cursor-pointer flex-col gap-1.5 rounded-lg px-2.5 py-2 text-left outline-none transition-colors hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring",
                      isMuted && !selected ? "text-muted-foreground" : "text-foreground",
                    )}
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      <span
                        className={cn(
                          "shrink-0 font-mono text-[11px]",
                          selected ? "font-semibold text-foreground" : "text-muted-foreground",
                        )}
                      >
                        {String(phase.number).padStart(2, "0")}
                      </span>
                      <span
                        className={cn("min-w-0 flex-1 truncate text-xs", selected ? "font-semibold" : "font-medium")}
                      >
                        {phase.title}
                      </span>
                      {st?.needsYou && (
                        <Flag
                          className="size-3 shrink-0 text-amber-600 dark:text-amber-300"
                          aria-label="Needs your decision"
                        />
                      )}
                      {st?.status === "blocked_by_seal" && (
                        <Lock className="size-3 shrink-0 text-muted-foreground" aria-label="Blocked by seal" />
                      )}
                    </span>

                    <span className="truncate pl-6 text-[11px] text-muted-foreground">
                      {st?.summary ?? "Not started"}
                    </span>

                    <div className="pl-6">
                      <StepTrackVisual
                        tone={tone}
                        selected={selected}
                        progress={st && st.status !== "not_started" ? st.progressPercent : undefined}
                        animateWorking={st?.status === "in_progress"}
                      />
                    </div>
                  </button>
                </li>
              );
            })}
          </ol>
        </nav>
      </aside>
    </>
  );
}
