"use client";

import { useEffect, useState } from "react";

import { stripProgressLabelMarkdown } from "./explore-progress-timeline";
import { workingStage } from "./working-stage";

/** Widths (in ch) of the ghost code tokens, one array per line. */
const CODE_LINES: readonly (readonly number[])[] = [
  [3, 1, 8, 6],
  [5, 9, 4],
  [2, 7, 3, 5],
];
const BARS = [38, 72, 54, 90, 63];

/**
 * The node of a step Data Formulator is still answering: ghost code typing itself line by line,
 * a chart rising under it, and what the agent does now with the seconds elapsed. The stages
 * follow the time spent, not a signal from the server (it sends none), so they never claim a
 * count of work done.
 */
export function WorkingNode({ statusLabel }: { statusLabel?: string | null } = {}) {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    const started = Date.now();
    const timer = window.setInterval(() => setSeconds(Math.floor((Date.now() - started) / 1000)), 500);
    return () => window.clearInterval(timer);
  }, []);
  const stage = statusLabel?.trim() ? stripProgressLabelMarkdown(statusLabel) : workingStage(seconds);

  return (
    <div
      role="status"
      aria-live="polite"
      aria-label={`${stage}, ${seconds} seconds`}
      className="ds-working w-full max-w-72 overflow-hidden rounded-lg bg-sky-500/[0.06] p-2.5 ring-1 ring-sky-500/25 dark:bg-sky-400/[0.07] dark:ring-sky-400/25"
    >
      <div aria-hidden="true" className="flex items-end gap-3">
        <div className="flex min-w-0 flex-1 flex-col gap-1.5 font-mono">
          {CODE_LINES.map((tokens, line) => (
            <div
              key={line}
              className="ds-code-line flex items-center gap-1"
              style={{ animationDelay: `${line * 0.7}s` }}
            >
              <span className="w-3 text-[9px] text-muted-foreground/70 tabular-nums">{line + 1}</span>
              {tokens.map((width, index) => (
                <span
                  key={index}
                  className={index === 1 ? "h-1.5 rounded-full bg-sky-500/55" : "h-1.5 rounded-full bg-foreground/20"}
                  style={{ width: `${width * 0.38}rem` }}
                />
              ))}
              <span
                className="ds-caret h-2.5 w-px bg-sky-600 dark:bg-sky-300"
                style={{ animationDelay: `${line * 0.7}s` }}
              />
            </div>
          ))}
        </div>
        <div className="flex h-9 shrink-0 items-end gap-0.5">
          {BARS.map((height, index) => (
            <span
              key={index}
              className="ds-bar w-1.5 rounded-t-sm bg-sky-500/70 dark:bg-sky-400/70"
              style={{ height: `${height}%`, animationDelay: `${index * 0.12}s` }}
            />
          ))}
        </div>
      </div>
      <p className="mt-2 flex items-center justify-between gap-2 text-[12px]">
        <span key={stage} className="ds-stage ds-shimmer">
          {stage}
        </span>
        <span className="shrink-0 font-mono text-[10.5px] text-muted-foreground tabular-nums">{seconds}s</span>
      </p>
    </div>
  );
}
