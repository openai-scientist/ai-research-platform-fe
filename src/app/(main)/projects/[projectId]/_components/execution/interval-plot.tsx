import { cn } from "cn";

import { signed } from "./execution-model";

export interface IntervalRow {
  label: string;
  estimate: number;
  low: number | null;
  high: number | null;
  /** Quieter: a lead or an exploration, not the confirmed finding. */
  faint?: boolean;
}

/** Differences with their intervals on one axis, with the zero line and the margin that matters. */
export function IntervalPlot({
  rows,
  margin,
  unit,
  edge: shared,
}: {
  rows: IntervalRow[];
  margin?: number | null;
  /** What the difference is measured in, for the axis caption. */
  unit: string;
  /** Half the axis, when several plots are read side by side. */
  edge?: number;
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
  return (
    <figure className="flex min-w-0 flex-col gap-2">
      <div className="flex flex-col gap-3" role="img" aria-label={summary}>
        {rows.map((r) => (
          <div key={r.label} className="flex min-w-0 flex-col gap-1">
            <div className="flex flex-wrap justify-between gap-x-3 text-xs">
              <span className={cn("min-w-0", r.faint && "text-muted-foreground")}>{r.label}</span>
              <span className="shrink-0 font-medium tabular-nums">
                {signed(r.estimate)}
                {r.low !== null && r.high !== null && (
                  <span className="ml-1 font-normal text-muted-foreground">
                    ({signed(r.low)} to {signed(r.high)})
                  </span>
                )}
              </span>
            </div>
            <div className="relative h-5 overflow-hidden rounded-md bg-muted/50">
              {margin ? (
                <span
                  className="absolute inset-y-0 border-amber-500 border-x border-dashed bg-amber-500/10"
                  style={{ left: at(-margin), width: `${(margin / edge) * 100}%` }}
                />
              ) : null}
              <span className="absolute inset-y-0 w-px bg-foreground/50" style={{ left: at(0) }} />
              {r.low !== null && r.high !== null && (
                <span
                  className={cn(
                    "absolute top-1/2 h-0.5 -translate-y-1/2 rounded-full",
                    r.faint ? "bg-foreground/35" : "bg-foreground",
                  )}
                  style={{ left: at(r.low), width: `${((r.high - r.low) / (2 * edge)) * 100}%` }}
                />
              )}
              <span
                className={cn(
                  "absolute top-1/2 size-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full",
                  r.faint ? "bg-foreground/45" : "bg-foreground",
                )}
                style={{ left: at(r.estimate) }}
              />
            </div>
          </div>
        ))}
      </div>
      <figcaption className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-muted-foreground">
        <span>Difference in {unit}. The solid line is no difference.</span>
        {margin ? (
          <span className="inline-flex items-center gap-1.5">
            <span className="size-2.5 border border-amber-500 border-dashed bg-amber-500/10" aria-hidden />
            Within {margin} of it is too small to matter.
          </span>
        ) : null}
      </figcaption>
    </figure>
  );
}
