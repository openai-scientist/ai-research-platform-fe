"use client";

import { cn } from "cn";
import { Check } from "lucide-react";
import { motion } from "motion/react";

/** The numbered steps under the title of a "New run" dialog; a step already passed can be pressed. */
export function WizardStepper({
  steps,
  step,
  disabled,
  onMove,
}: {
  steps: readonly string[];
  step: number;
  disabled?: boolean;
  onMove: (to: number) => void;
}) {
  return (
    <ol className="mt-4 flex gap-3 border-b">
      {steps.map((stepLabel, i) => {
        const clickable = i < step && !disabled;
        const inner = (
          <>
            <span
              className={cn(
                "grid size-5 shrink-0 place-items-center rounded-full border font-mono font-semibold text-[11px] transition-colors",
                i < step &&
                  "border-teal-600/35 bg-teal-500/15 text-teal-800 dark:border-teal-400/40 dark:text-teal-300",
                i === step &&
                  "border-teal-600 bg-teal-600 text-white dark:border-teal-400 dark:bg-teal-500 dark:text-white",
              )}
            >
              {i < step ? <Check className="size-3" strokeWidth={3} /> : i + 1}
            </span>
            <span className={cn("step-label truncate", steps.length > 3 && i !== step && "max-sm:hidden")}>
              {stepLabel}
            </span>
            <motion.span
              className={cn(
                "absolute inset-x-0 -bottom-px h-0.5 origin-left",
                i < step ? "bg-teal-600/75 dark:bg-teal-400/75" : "bg-teal-600 dark:bg-teal-400",
              )}
              initial={false}
              animate={{ scaleX: i <= step ? 1 : 0 }}
              transition={{ duration: 0.4, ease: [0.16, 1, 0.3, 1] }}
            />
          </>
        );
        return (
          <li
            key={stepLabel}
            className={cn(
              "relative min-w-0 flex-1 pb-3 text-[13px]",
              i === step ? "font-medium text-foreground" : "text-muted-foreground",
              (steps.length > 3 || steps.length === 2) && i === step && "max-sm:flex-[3]",
              (i > step || (steps.length === 2 && i < step)) && "max-sm:[&_.step-label]:hidden",
            )}
          >
            {clickable ? (
              <button
                type="button"
                onClick={() => onMove(i)}
                aria-label={stepLabel}
                className="flex w-full cursor-pointer items-center gap-2 text-left outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
              >
                {inner}
              </button>
            ) : (
              <div className="flex items-center gap-2">{inner}</div>
            )}
          </li>
        );
      })}
    </ol>
  );
}
