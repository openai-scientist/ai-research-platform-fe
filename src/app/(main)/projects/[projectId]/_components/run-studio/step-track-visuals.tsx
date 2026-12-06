"use client";

import { cn } from "cn";
import { motion, useReducedMotion } from "motion/react";

export type StepTrackTone = "recorded" | "started" | "working" | "waiting" | "quiet";

export function StepTrackVisual({
  tone,
  selected,
  animateWorking = false,
  progress,
}: {
  tone: StepTrackTone;
  selected: boolean;
  animateWorking?: boolean;
  /** A real completed-step share, when the workflow provides one. */
  progress?: number;
}) {
  const reducedMotion = useReducedMotion();
  const animate = tone === "working" && animateWorking && !reducedMotion;
  const recordedProgress = progress === undefined ? undefined : `${Math.min(100, Math.max(0, progress))}%`;

  return (
    <>
      <span aria-hidden="true" className="relative block h-1 w-full overflow-hidden rounded-full bg-muted">
        {tone === "recorded" && <span className="absolute inset-0 rounded-full bg-foreground" />}
        {tone === "started" && (
          <span
            className={cn(
              "absolute inset-y-0 left-0 rounded-full",
              progress === undefined ? "w-1 bg-foreground/60" : "bg-sky-500/70",
            )}
            style={recordedProgress === undefined ? undefined : { width: recordedProgress }}
          />
        )}
        {tone === "waiting" && <span className="absolute inset-y-0 left-0 w-2 rounded-full bg-amber-500" />}
        {tone === "working" && (
          <>
            <span className="absolute inset-0 rounded-full bg-sky-500/20" />
            {recordedProgress !== undefined ? (
              <>
                <span
                  className="absolute inset-y-0 left-0 rounded-full bg-sky-500"
                  style={{ width: recordedProgress }}
                />
                {animate && (
                  <motion.span
                    initial={{ left: "-35%" }}
                    animate={{ left: "100%" }}
                    transition={{ duration: 1.5, ease: "easeInOut", repeat: Number.POSITIVE_INFINITY }}
                    className="absolute inset-y-0 w-1/3 rounded-full bg-gradient-to-r from-transparent via-white/80 to-transparent dark:via-sky-200/80"
                  />
                )}
              </>
            ) : animate ? (
              <motion.span
                initial={{ left: "-40%" }}
                animate={{ left: "100%" }}
                transition={{ duration: 1.4, ease: "easeInOut", repeat: Number.POSITIVE_INFINITY }}
                className="absolute inset-y-0 w-2/5 rounded-full bg-sky-500"
              />
            ) : (
              <span className="absolute inset-y-0 left-0 w-1/3 rounded-full bg-sky-500" />
            )}
          </>
        )}
      </span>
      {/* The chosen tab is a lit box, not a second line: a finished step's bar is already a dark
          line, and a dark underline under it read as a double rule. */}
      {selected && (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 inset-y-1 rounded-md bg-foreground/5 ring-1 ring-foreground/25"
        />
      )}
    </>
  );
}
