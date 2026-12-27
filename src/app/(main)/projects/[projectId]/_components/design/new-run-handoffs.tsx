"use client";

import { cn } from "cn";

import { Checkbox } from "@/components/ui/checkbox";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";

import type { HandoffCard } from "./new-run-model";

export interface CardHypothesis {
  id: string;
  label: string;
  statement: string;
  checked: boolean;
  /** The run this is added to holds a design of it already. */
  inRun: boolean;
  /** An explanation the main hypothesis is tested against. */
  rival: boolean;
}

/** Step 1: the accepted handoffs, newest first. The chosen one opens to its hypotheses. */
export function HandoffCards({
  cards,
  selected,
  focusSelected,
  acceptedLine,
  disabled,
  onSelect,
  onToggle,
  children,
  hypotheses,
}: {
  cards: readonly HandoffCard[];
  selected: string;
  /** Coming back from the next step. */
  focusSelected: boolean;
  acceptedLine: (card: HandoffCard) => string;
  disabled: boolean;
  onSelect: (id: string) => void;
  onToggle: (hypothesisId: string, checked: boolean) => void;
  /** What is said of the chosen card while, or instead of, its hypotheses. */
  children?: React.ReactNode;
  hypotheses: readonly CardHypothesis[];
}) {
  return (
    <RadioGroup aria-label="Accepted handoffs" value={selected} onValueChange={onSelect} disabled={disabled}>
      {cards.map((card) => {
        const on = card.id === selected;
        const run = card.runNumber === null ? "Hypothesis handoff" : `Hypothesis run ${numbered(card.runNumber)}`;
        const meta = [
          card.count === null ? null : `${card.count} ${card.count === 1 ? "hypothesis" : "hypotheses"}`,
          acceptedLine(card),
        ].filter(Boolean);
        return (
          <div
            key={card.id}
            className={cn(
              "min-w-0 rounded-xl border transition-colors",
              on && "border-teal-600/40 bg-teal-500/[0.035] dark:border-teal-400/35",
            )}
          >
            <label htmlFor={`nr-card-${card.id}`} className="flex cursor-pointer items-start gap-3 p-3.5">
              <RadioGroupItem
                id={`nr-card-${card.id}`}
                value={card.id}
                autoFocus={on && focusSelected}
                className="mt-0.5"
              />
              <span className="flex min-w-0 flex-1 flex-col gap-1">
                <span className="font-mono text-[11px] text-muted-foreground">
                  {run}
                  {card.parts > 1 && ` · Part ${card.part + 1} of ${card.parts}`}
                </span>
                {card.question && (
                  <span
                    className="font-(family-name:--font-lora) break-words font-normal text-base leading-snug sm:text-[17px]"
                    title={card.question}
                  >
                    {card.question}
                  </span>
                )}
                <span className="text-muted-foreground text-xs">{meta.join(" · ")}</span>
                {card.usedIn.length > 0 && (
                  <span className="text-amber-800 text-xs dark:text-amber-300">
                    Already used in Design run {card.usedIn.map(numbered).join(", ")}
                  </span>
                )}
              </span>
            </label>
            {on && (
              <div className="flex flex-col gap-3 border-border/70 border-t px-3.5 py-3">
                {children}
                {hypotheses.length > 0 && (
                  <fieldset className="flex min-w-0 flex-col gap-3">
                    <legend className="sr-only">Hypotheses to test</legend>
                    {hypotheses.map((h) => (
                      <div key={h.id} className="flex items-start gap-3">
                        <Checkbox
                          id={`nr-use-${h.id}`}
                          className="mt-0.5"
                          checked={h.checked}
                          disabled={disabled}
                          onCheckedChange={(next) => onToggle(h.id, next === true)}
                        />
                        <label htmlFor={`nr-use-${h.id}`} className="min-w-0 break-words text-sm leading-snug">
                          <span className="mr-2 font-semibold">{h.label}</span>
                          <span className="font-(family-name:--font-lora)">{h.statement}</span>
                          {h.rival && (
                            <span className="mt-0.5 block text-muted-foreground text-xs">
                              Rival explanation: the main design already names it. Choose it to test it on its own too.
                            </span>
                          )}
                          {h.inRun && (
                            <span className="mt-0.5 block text-muted-foreground text-xs">Already in this run</span>
                          )}
                        </label>
                      </div>
                    ))}
                  </fieldset>
                )}
              </div>
            )}
          </div>
        );
      })}
    </RadioGroup>
  );
}

const numbered = (number: number) => `#${String(number).padStart(3, "0")}`;
