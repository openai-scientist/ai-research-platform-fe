import { cn } from "cn";
import { ChevronDown, Flag } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

import { PulseDot } from "../run-bits";
import { StepTrackVisual } from "../step-track-visuals";

export type StageViewStep = {
  key: string;
  label: string;
  recorded?: boolean;
  active?: boolean;
  waiting?: boolean;
  gate?: boolean;
  progress?: number;
};

export function StageViewTrack({
  id,
  label,
  contentId,
  selected,
  steps,
  onSelect,
  stageNumber,
}: {
  id: string;
  label: string;
  contentId: string;
  selected: string;
  steps: readonly StageViewStep[];
  onSelect(key: string): void;
  /** The stage's place in the run: steps read as 3.1, 3.2 so they never share a number with a stage. */
  stageNumber?: number;
}) {
  const numberOf = (index: number) =>
    stageNumber ? `${stageNumber}.${index + 1}` : String(index + 1).padStart(2, "0");
  const selectedIndex = Math.max(
    0,
    steps.findIndex((step) => step.key === selected),
  );
  const currentStep = steps[selectedIndex] ?? steps[0];

  return (
    <section id={id} aria-label={label} className="flex min-w-0 flex-1 items-center sm:h-full">
      <ol className="hidden h-full min-w-0 flex-1 items-center gap-0.5 pt-2 sm:flex">
        {steps.map((step, index) => {
          const isSelected = step.key === selected;
          const stepTitle = `${numberOf(index)} ${step.label}`;
          return (
            <li key={step.key} className="relative h-full min-w-0 flex-1 basis-0">
              <button
                type="button"
                title={stepTitle}
                aria-current={isSelected ? "step" : undefined}
                aria-controls={isSelected ? contentId : undefined}
                onClick={() => onSelect(step.key)}
                className={cn(
                  "flex h-full w-full min-w-0 flex-col justify-center gap-1 rounded-sm px-1 text-left text-xs outline-none hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                  step.recorded || step.active || step.waiting || isSelected
                    ? "text-foreground"
                    : "text-muted-foreground",
                  isSelected && "font-semibold",
                )}
              >
                <span className="flex min-w-0 items-center gap-1">
                  {step.active ? (
                    <PulseDot className="bg-sky-500" />
                  ) : (
                    <span className="shrink-0 font-mono text-[10px] text-muted-foreground">{numberOf(index)}</span>
                  )}
                  <span className="min-w-0 truncate">{step.label}</span>
                  {(step.waiting || (step.gate && !step.recorded)) && (
                    <Flag
                      className={cn(
                        "ml-auto size-2.5 shrink-0",
                        step.waiting ? "text-amber-700" : "text-muted-foreground",
                      )}
                      aria-label={step.waiting ? "Waiting for you" : "Decision step"}
                    />
                  )}
                </span>
                <StepTrackVisual
                  tone={step.waiting ? "waiting" : step.active ? "working" : step.recorded ? "recorded" : "quiet"}
                  selected={isSelected}
                  progress={step.progress}
                  animateWorking={Boolean(step.active)}
                />
              </button>
            </li>
          );
        })}
      </ol>

      {currentStep && (
        <div className="min-w-0 sm:hidden">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button size="xs" variant="ghost" className="max-w-full">
                <span className="shrink-0 font-mono">
                  {selectedIndex + 1}/{steps.length} ·
                </span>
                <span className="min-w-0 truncate">{currentStep.label}</span>
                {currentStep.waiting && <Flag className="size-3 text-amber-700" aria-label="Waiting for you" />}
                <ChevronDown data-icon="inline-end" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="w-auto min-w-52">
              <DropdownMenuGroup>
                <DropdownMenuRadioGroup value={selected} onValueChange={onSelect}>
                  {steps.map((step, index) => (
                    <DropdownMenuRadioItem value={step.key} key={step.key}>
                      <span className="font-mono text-muted-foreground text-xs">{numberOf(index)}</span>
                      <span className="min-w-0 flex-1 whitespace-nowrap">{step.label}</span>
                      {step.waiting && <Flag className="size-3 text-amber-700" aria-label="Waiting for you" />}
                    </DropdownMenuRadioItem>
                  ))}
                </DropdownMenuRadioGroup>
              </DropdownMenuGroup>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      )}
    </section>
  );
}
