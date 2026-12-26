"use client";

import { type ReactNode, useEffect, useState } from "react";

import { cn } from "cn";
import { Check } from "lucide-react";
import { useReducedMotion } from "motion/react";

import { STAGES, type StageKey } from "../scene-model";

/* ---- the line of stages ----------------------------------------------------------------------------------------- */

/** The four things a run does, with the one it is at. `at` null: all of them are done. */
export function StageLine({ at }: { at: StageKey | null }) {
  const now = at === null ? STAGES.length : STAGES.findIndex((s) => s.key === at);
  return (
    <ol className="flex flex-wrap items-center gap-x-6 gap-y-1.5" aria-label="What the run goes through">
      {STAGES.map((stage, i) => (
        <li
          key={stage.key}
          aria-current={i === now ? "step" : undefined}
          className={cn(
            "flex items-center gap-1.5 whitespace-nowrap text-xs",
            i === now && "font-semibold text-foreground",
            i !== now && "text-muted-foreground",
          )}
        >
          {i < now ? (
            <Check className="size-3.5 text-teal-700 dark:text-teal-400" aria-hidden />
          ) : (
            <span className="relative grid size-3.5 place-items-center" aria-hidden>
              {i === now && <span className="absolute size-3.5 animate-ping rounded-full bg-sky-500/40" />}
              <span className={cn("size-2 rounded-full", i === now ? "bg-sky-500" : "bg-muted-foreground/35")} />
            </span>
          )}
          {stage.label}
        </li>
      ))}
    </ol>
  );
}

/* ---- the turns --------------------------------------------------------------------------------------------------- */

/** Which part is the test, turn by turn: how it works, not how far it is. */
export function useTurn(on: boolean, parts: number): number | null {
  const still = useReducedMotion();
  const [turn, setTurn] = useState(0);
  useEffect(() => {
    if (!on || still || parts < 2) return;
    const timer = window.setInterval(() => setTurn((t) => (t + 1) % parts), 1100);
    return () => window.clearInterval(timer);
  }, [on, still, parts]);
  return on && !still && parts > 1 ? turn : null;
}

/* ---- the frame ------------------------------------------------------------------------------------------------------- */

/** What happens now, in one sentence, over the picture of it. */
export function Scene({
  line,
  now,
  aside,
  children,
}: {
  line?: ReactNode;
  now: ReactNode;
  aside?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="flex min-w-0 flex-col gap-4">
      {(line || aside) && (
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">{line}</div>
          {aside}
        </div>
      )}
      <p
        className="text-balance font-heading font-semibold text-[15px] text-foreground leading-snug"
        aria-live="polite"
      >
        {now}
      </p>
      {children}
    </div>
  );
}
