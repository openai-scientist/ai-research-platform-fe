"use client";

import { cn } from "cn";
import { motion } from "motion/react";

import { signed } from "./execution-model";
import { useDrawing } from "./live";

export interface IntervalRow {
  label: string;
  estimate: number;
  low: number | null;
  high: number | null;
  /** Quieter: a lead or an exploration, not the confirmed finding. */
  faint?: boolean;
  /** Optional semantic emphasis for verdicts. */
  tone?: "good" | "bad" | "warn" | "neutral";
}

function barColors(row: IntervalRow) {
  if (row.faint && !row.tone) {
    return {
      bar: "bg-foreground/40",
      dot: "bg-foreground/75 ring-2 ring-background",
    };
  }
  switch (row.tone) {
    case "good":
      return {
        bar: row.faint ? "bg-teal-600/65 dark:bg-teal-400/65" : "bg-teal-600 dark:bg-teal-400",
        dot: "bg-teal-600 ring-2 ring-background dark:bg-teal-400",
      };
    case "bad":
      return {
        bar: row.faint ? "bg-rose-600/65 dark:bg-rose-400/65" : "bg-rose-600 dark:bg-rose-400",
        dot: "bg-rose-600 ring-2 ring-background dark:bg-rose-400",
      };
    case "warn":
      return {
        bar: row.faint ? "bg-amber-500/65 dark:bg-amber-400/65" : "bg-amber-500 dark:bg-amber-400",
        dot: "bg-amber-500 ring-2 ring-background dark:bg-amber-400",
      };
    default:
      return {
        bar: "bg-foreground",
        dot: "bg-foreground ring-2 ring-background",
      };
  }
}

/** Differences with their intervals on one axis, with the zero line and the margin that matters. */
export function IntervalPlot({
  rows,
  margin,
  unit,
  edge: shared,
  higherIsBetter,
}: {
  rows: IntervalRow[];
  margin?: number | null;
  /** What the difference is measured in, for the axis caption. */
  unit: string;
  /** Half the axis, when several plots are read side by side. */
  edge?: number;
  /** Optional direction hint so readers know which side of zero favors the compared model. */
  higherIsBetter?: boolean;
}) {
  const values = rows.flatMap((r) => [r.estimate, r.low ?? r.estimate, r.high ?? r.estimate]);
  const own = Math.max(...values.map(Math.abs), margin ?? 0) * 1.15;
  // an axis of no width would draw nothing
  const edge = [shared, own, 1].find(Boolean) as number;
  const at = (v: number) => `${((v + edge) / (2 * edge)) * 100}%`;
  const summary = rows
    .map((r) => {
      const range = r.low !== null && r.high !== null ? `, from ${signed(r.low)} to ${signed(r.high)}` : "";
      return `${r.label}: ${signed(r.estimate)}${range}`;
    })
    .join(". ");

  // new results are drawn from the zero line outwards; the others are simply there
  const wait = useDrawing();
  const drawn = (row: number, values: Record<string, string>, from: Record<string, string>) => ({
    initial: wait === null ? (false as const) : from,
    animate: values,
    transition: { duration: 0.7, delay: (wait ?? 0) + row * 0.15, ease: [0.2, 0.8, 0.2, 1] as const },
  });
  const zero = at(0);

  const axisEdge = Number(edge.toFixed(edge < 1 ? 2 : 1));

  return (
    <figure className="flex min-w-0 flex-col gap-2.5 rounded-xl border border-border/75 bg-muted/20 p-3.5">
      <div className="flex flex-col gap-3.5" role="img" aria-label={summary}>
        {rows.map((r, i) => {
          const colors = barColors(r);
          return (
            <div key={`${r.label}|${r.estimate}`} className="flex min-w-0 flex-col gap-1.5">
              <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 text-xs">
                <span className={cn("min-w-0 font-medium", r.faint ? "text-muted-foreground" : "text-foreground")}>
                  {r.label}
                </span>
                <span className="shrink-0 font-mono font-semibold text-foreground tabular-nums">
                  {signed(r.estimate)}
                  {r.low !== null && r.high !== null && (
                    <span className="ml-1.5 font-normal text-muted-foreground">
                      [{signed(r.low)}, {signed(r.high)}]
                    </span>
                  )}
                </span>
              </div>

              <div className="relative h-6 overflow-hidden rounded-lg border border-border/60 bg-background/70">
                {margin ? (
                  <span
                    className="absolute inset-y-0 border-amber-500/80 border-x border-dashed bg-amber-500/12"
                    style={{ left: at(-margin), width: `${(margin / edge) * 100}%` }}
                  />
                ) : null}
                <span className="absolute inset-y-0 w-px bg-foreground/45" style={{ left: at(0) }} />
                {r.low !== null && r.high !== null && (
                  <>
                    <motion.span
                      className={cn("absolute top-1/2 h-[3px] -translate-y-1/2 rounded-full", colors.bar)}
                      {...drawn(
                        i,
                        { left: at(r.low), width: `${((r.high - r.low) / (2 * edge)) * 100}%` },
                        { left: zero, width: "0%" },
                      )}
                    />
                    <motion.span
                      className={cn("absolute top-1/2 h-2.5 w-[1.5px] -translate-y-1/2 rounded-full", colors.bar)}
                      {...drawn(i, { left: at(r.low) }, { left: zero })}
                    />
                    <motion.span
                      className={cn("absolute top-1/2 h-2.5 w-[1.5px] -translate-y-1/2 rounded-full", colors.bar)}
                      {...drawn(i, { left: at(r.high) }, { left: zero })}
                    />
                  </>
                )}
                <motion.span
                  className={cn("absolute top-1/2 -mt-1.5 -ml-1.5 size-3 rounded-full shadow-2xs", colors.dot)}
                  {...drawn(i, { left: at(r.estimate) }, { left: zero })}
                />
              </div>
            </div>
          );
        })}
      </div>

      <div className="grid grid-cols-[1fr_auto_1fr] items-center border-border/60 border-t pt-2 font-mono text-[10.5px] text-muted-foreground tabular-nums">
        <span>
          −{axisEdge}
          {higherIsBetter === false && (
            <span className="ml-1.5 font-sans text-teal-700 dark:text-teal-300">Lower (better)</span>
          )}
          {higherIsBetter === true && <span className="ml-1.5 font-sans text-rose-700 dark:text-rose-300">Lower</span>}
        </span>
        <span className="font-semibold text-foreground/75">0</span>
        <span className="text-right">
          {higherIsBetter === true && (
            <span className="mr-1.5 font-sans text-teal-700 dark:text-teal-300">Higher (better)</span>
          )}
          {higherIsBetter === false && (
            <span className="mr-1.5 font-sans text-rose-700 dark:text-rose-300">Higher</span>
          )}
          +{axisEdge}
        </span>
      </div>

      <figcaption className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-muted-foreground">
        <span>
          {/difference|change/i.test(unit) ? unit : `Difference in ${unit}`}. The center line marks zero difference.
        </span>
        {margin ? (
          <span className="inline-flex items-center gap-1.5">
            <span
              className="size-2.5 rounded-[2px] border border-amber-500 border-dashed bg-amber-500/15"
              aria-hidden
            />
            Shaded zone (±{margin}) is too small to matter.
          </span>
        ) : null}
      </figcaption>
    </figure>
  );
}
