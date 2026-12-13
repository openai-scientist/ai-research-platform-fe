import { cn } from "cn";
import { Check, Circle, Flag } from "lucide-react";

import { Button } from "@/components/ui/button";

import type { DerivedPhaseState, WorkflowPhaseKey } from "./workflow/types";

/**
 * Full-screen mode's left rail: it takes the place of the app sidebar and walks the nine steps top to bottom, with the
 * current step opened into what it still needs.
 */
export function RunProgress({
  states,
  active,
  chooseOnly,
  onSelect,
  before,
  runLabel,
  datasetLabel,
}: {
  states: readonly DerivedPhaseState[];
  active: WorkflowPhaseKey;
  chooseOnly: boolean;
  onSelect: (key: WorkflowPhaseKey) => void;
  before: React.ReactNode;
  runLabel: string;
  /** "dataset · v1" once the run has data. */
  datasetLabel?: string | null;
}) {
  const done = states.filter((state) => state.status === "done").length;
  return (
    <nav
      aria-label="Run progress"
      className="flex max-h-52 shrink-0 flex-col overflow-y-auto border-r bg-sidebar lg:max-h-none lg:w-60"
    >
      {before}
      <div className="border-b px-3.5 pt-3.5 pb-2.5">
        <h2 className="font-medium text-muted-foreground text-xs uppercase tracking-[0.08em]">Run progress</h2>
        <p className="mt-1.5 text-[13px]">
          <b className="font-mono font-semibold">{runLabel}</b>{" "}
          <span className="text-muted-foreground tabular-nums">
            · {done} of {states.length} done
          </span>
        </p>
        {datasetLabel && <p className="truncate text-muted-foreground text-xs">{datasetLabel}</p>}
      </div>
      <ol className="flex flex-col px-4 py-3.5">
        {states.map((phase) => {
          const selected = phase.key === active;
          const finished = phase.status === "done";
          const waiting = phase.needsYou;
          const line = finished
            ? "Done"
            : waiting
              ? "Waiting for you"
              : phase.status === "blocked_by_seal"
                ? "Blocked by seal"
                : phase.status === "in_progress"
                  ? "In progress"
                  : "Not started";
          return (
            <li
              key={phase.key}
              className="relative pb-3.5 last:pb-0 before:absolute before:top-5 before:bottom-0.5 before:left-[8.5px] before:w-px before:bg-border last:before:hidden data-[done=true]:before:bg-foreground"
              data-done={finished}
            >
              <Button
                variant="ghost"
                size="sm"
                type="button"
                aria-current={selected ? "step" : undefined}
                disabled={chooseOnly && phase.key !== "choose"}
                onClick={() => onSelect(phase.key)}
                className="grid h-auto w-full grid-cols-[18px_minmax(0,1fr)] items-start gap-2.5 px-0 text-left whitespace-normal"
              >
                <span
                  aria-hidden
                  className={cn(
                    "mt-px grid size-[18px] place-items-center rounded-full border bg-card",
                    finished && "border-foreground bg-foreground text-background",
                    phase.isCurrent && (waiting ? "border-2 border-amber-500" : "border-2 border-sky-500"),
                  )}
                >
                  {finished ? (
                    <Check className="size-3 stroke-[3]" />
                  ) : phase.isCurrent ? (
                    <span
                      className={cn(
                        "size-1.5 rounded-full motion-safe:animate-pulse",
                        waiting ? "bg-amber-500" : "bg-sky-500",
                      )}
                    />
                  ) : null}
                </span>
                <span className="min-w-0">
                  <b
                    className={cn(
                      "block font-medium text-[13px]",
                      !finished && !phase.isCurrent && "font-normal text-muted-foreground",
                      selected && "underline underline-offset-4",
                    )}
                  >
                    <span className="mr-1.5 font-mono text-[10.5px] text-muted-foreground no-underline">
                      {String(phase.phase).padStart(2, "0")}
                    </span>
                    {phase.title}
                  </b>
                  {line && (
                    <small
                      className={cn(
                        "line-clamp-2 block break-words text-[11.5px] text-muted-foreground",
                        waiting && "text-amber-800 dark:text-amber-300",
                      )}
                    >
                      {line}
                    </small>
                  )}
                </span>
              </Button>
              {phase.isCurrent && phase.exitConditions.length > 0 && (
                <ul className="mt-1.5 ml-7 flex flex-col gap-1 text-muted-foreground text-xs">
                  {phase.exitConditions.map((exit, index) => {
                    const next = !exit.met && phase.exitConditions.findIndex((e) => !e.met) === index;
                    return (
                      <li
                        key={exit.key}
                        className={cn("flex items-start gap-1.5", next && "font-medium text-foreground")}
                      >
                        {exit.met ? (
                          <Check className="mt-0.5 size-3 shrink-0" aria-label="Done" />
                        ) : next ? (
                          <Flag className="mt-0.5 size-3 shrink-0 text-amber-600 dark:text-amber-400" aria-hidden />
                        ) : (
                          <Circle className="mt-0.5 size-3 shrink-0 opacity-60" aria-hidden />
                        )}
                        <span className="min-w-0 break-words">{exit.text}</span>
                      </li>
                    );
                  })}
                </ul>
              )}
            </li>
          );
        })}
      </ol>
      <p className="mt-auto border-t px-3.5 py-3 text-muted-foreground text-xs">Esc to exit full screen</p>
    </nav>
  );
}
