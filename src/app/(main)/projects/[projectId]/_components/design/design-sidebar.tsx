"use client";

import type { ReactNode } from "react";

import { cn } from "cn";
import { Check, Lock } from "lucide-react";
import { motion, useReducedMotion } from "motion/react";

import type { Design } from "@/lib/api/services/fetch-design";

import { type DesignView, locked, STAGES, type StepState, stepState } from "./design-meta";

/* The steps as one vertical rail: a node per step on a single line, the line filled as far as the work is done, the
   current step marked by a pill that slides to it. Each step says one thing under its name: what you must do now, or
   what it hands on. */

const NODE: Record<StepState | "you", string> = {
  done: "bg-foreground text-background ring-foreground",
  running: "bg-sky-500 text-white ring-sky-500",
  open: "bg-background text-foreground ring-foreground/40",
  gate: "bg-amber-500 text-white ring-amber-500",
  you: "bg-amber-500 text-white ring-amber-500",
  waiting: "bg-background text-muted-foreground ring-border",
};

export function DesignSidebar({
  design,
  view,
  onView,
}: {
  design: Design;
  view: DesignView;
  onView(view: DesignView): void;
}) {
  const still = useReducedMotion();
  const steps = STAGES.flatMap((s) => s.steps);
  const states = new Map(steps.map((s) => [s.key, stepState(design, s.key)]));
  const done = steps.filter((s) => states.get(s.key) === "done").length;
  const lastDone = steps.reduce((at, s, i) => (states.get(s.key) === "done" ? i : at), -1);
  let index = 0;
  return (
    <nav aria-label="Steps of the design" className="flex min-h-0 flex-col overflow-y-auto px-3 pt-5 pb-6">
      <div className="mb-5 flex items-end justify-between px-2">
        <div>
          <span className="font-semibold text-3xl tabular-nums tracking-tight">{done}</span>
          <span className="text-muted-foreground text-sm tabular-nums"> / {steps.length}</span>
        </div>
        <span className="pb-1 text-muted-foreground text-xs">steps done</span>
      </div>
      {STAGES.map((stage) => (
        <section key={stage.key} className="flex flex-col">
          <h3 className="mt-3 mb-1 px-2 text-[11px] text-muted-foreground">{stage.label}</h3>
          <ol className="flex flex-col">
            {stage.steps.map((step) => {
              const i = index++;
              const state = states.get(step.key) ?? "waiting";
              const shut = locked(design, step.key);
              const needsYou = !shut && (state === "gate" || (state === "open" && step.waitsFor === "you"));
              const on = step.key === view;
              const filled = i < lastDone;
              let note = step.writes;
              if (shut) note = "Locked until the step before is done";
              else if (needsYou) note = step.waitsFor === "pm" ? "Waiting for the Project Manager" : "Your turn";
              else if (state === "running") note = "Working…";
              let mark: ReactNode = step.number;
              if (state === "done") mark = <Check className="size-3.5" strokeWidth={3} aria-hidden />;
              else if (shut) mark = <Lock className="size-3" aria-hidden />;
              let node: keyof typeof NODE = state;
              if (shut) node = "waiting";
              else if (needsYou) node = "you";
              return (
                <li key={step.key} className="relative">
                  {i < steps.length - 1 && (
                    <span
                      aria-hidden
                      className={cn(
                        "absolute top-8 bottom-[-6px] left-[23px] w-[2px] rounded-full",
                        filled ? "bg-foreground" : "bg-border",
                      )}
                    />
                  )}
                  <button
                    type="button"
                    data-cursor={`step:${step.key}`}
                    aria-current={on ? "step" : undefined}
                    disabled={shut}
                    onClick={() => onView(step.key)}
                    className="relative grid w-full grid-cols-[32px_minmax(0,1fr)] items-center gap-2.5 rounded-xl px-2 py-1.5 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-55"
                  >
                    {on && (
                      <motion.span
                        layoutId="design-step-active"
                        className="absolute inset-0 rounded-xl bg-foreground/[0.07]"
                        transition={still ? { duration: 0 } : { type: "spring", stiffness: 420, damping: 36 }}
                      />
                    )}
                    <span
                      className={cn(
                        "relative z-10 grid size-7 place-items-center justify-self-center rounded-full font-semibold text-[11px] tabular-nums ring-2 transition-transform",
                        NODE[node],
                        on && "scale-110",
                      )}
                    >
                      {mark}
                      {state === "running" && !still && (
                        <motion.span
                          aria-hidden
                          className="absolute inset-0 rounded-full ring-2 ring-sky-500"
                          animate={{ scale: [1, 1.45], opacity: [0.7, 0] }}
                          transition={{ duration: 1.4, repeat: Number.POSITIVE_INFINITY }}
                        />
                      )}
                    </span>
                    <span className="relative min-w-0">
                      <span
                        className={cn(
                          "block truncate text-[13.5px] leading-5",
                          on ? "font-semibold" : "font-medium",
                          state === "waiting" && !on && "text-muted-foreground",
                        )}
                      >
                        {step.label}
                      </span>
                      <span
                        className={cn(
                          "block truncate text-[11.5px] leading-4",
                          needsYou ? "font-medium text-amber-700 dark:text-amber-300" : "text-muted-foreground",
                        )}
                      >
                        {note}
                      </span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ol>
        </section>
      ))}
    </nav>
  );
}
