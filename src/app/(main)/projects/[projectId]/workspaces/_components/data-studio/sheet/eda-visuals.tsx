"use client";

import { useId, useMemo, useState } from "react";

import { cn } from "cn";
import { motion } from "motion/react";

import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from "@/components/ui/dialog";

/* ============================================================================
 * Pure statistical helpers on real dataset rows (zero mock data)
 * ========================================================================== */

export interface NumericStats {
  count: number;
  missing: number;
  min: number;
  q1: number;
  median: number;
  q3: number;
  max: number;
  mean: number;
  bins: number[];
  outliers: number[];
}

export interface CategoricalStats {
  count: number;
  missing: number;
  unique: number;
  top: { label: string; count: number; share: number }[];
}

const numFmt = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 });

function quantile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = (sorted.length - 1) * p;
  const lo = Math.floor(idx);
  const hi = Math.ceil(idx);
  if (lo === hi) return sorted[lo];
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (idx - lo);
}

export function isEmptyCell(val: unknown): boolean {
  if (val === null || val === undefined) return true;
  const s = String(val).trim();
  return s === "" || s === "—" || s === "null" || s === "NaN" || s === "…" || s === "[REDACTED]";
}

export type InferredColumnKind = "numeric" | "boolean" | "categorical" | "id";

export function isNumericType(type: string | null | undefined): boolean {
  if (!type) return false;
  return /int|float|double|num|dec|real|number/i.test(type);
}

/**
 * Infers a column's true analytical type from schema type first, falling back to real preview values
 * so datasets whose schema hasn't resolved or reports generic text still get accurate Numeric/Boolean charts.
 */
export function inferColumnKind(
  name: string,
  schemaType: string | null | undefined,
  rows: readonly (readonly unknown[])[],
  colIndex: number,
): InferredColumnKind {
  if (/(^id$|_id$|^uuid$|_uuid$)/i.test(name)) return "id";
  const t = (schemaType ?? "").toLowerCase();
  if (/bool/.test(t)) return "boolean";
  if (isNumericType(t)) return "numeric";

  if (colIndex < 0 || rows.length === 0) return "categorical";
  let nonEmpty = 0;
  let numHits = 0;
  let boolHits = 0;
  for (const row of rows) {
    const raw = row[colIndex];
    if (isEmptyCell(raw)) continue;
    nonEmpty += 1;
    const s = String(raw).trim().toLowerCase();
    if (s === "true" || s === "false" || s === "yes" || s === "no") {
      boolHits += 1;
    } else if (Number.isFinite(Number(s))) {
      numHits += 1;
    }
  }
  if (nonEmpty === 0) return "categorical";
  if (boolHits / nonEmpty >= 0.9) return "boolean";
  if (numHits / nonEmpty >= 0.85) return "numeric";
  return "categorical";
}

export function computeNumericStats(
  rows: readonly (readonly unknown[])[],
  colIndex: number,
  binCount = 10,
): NumericStats | null {
  if (colIndex < 0 || rows.length === 0) return null;
  const vals: number[] = [];
  let missing = 0;
  for (const row of rows) {
    const raw = row[colIndex];
    if (isEmptyCell(raw)) {
      missing += 1;
      continue;
    }
    const n = Number(raw);
    if (Number.isFinite(n)) vals.push(n);
    else missing += 1;
  }
  if (vals.length === 0) return null;

  vals.sort((a, b) => a - b);
  const min = vals[0];
  const max = vals[vals.length - 1];
  const q1 = quantile(vals, 0.25);
  const median = quantile(vals, 0.5);
  const q3 = quantile(vals, 0.75);
  const mean = vals.reduce((acc, v) => acc + v, 0) / vals.length;

  const bins = Array.from({ length: binCount }, () => 0);
  if (max === min) {
    bins[Math.floor(binCount / 2)] = vals.length;
  } else {
    const span = max - min;
    for (const v of vals) {
      const idx = Math.min(binCount - 1, Math.floor(((v - min) / span) * binCount));
      bins[idx] += 1;
    }
  }

  const iqr = q3 - q1;
  const loFence = q1 - 1.5 * iqr;
  const hiFence = q3 + 1.5 * iqr;
  const outliers = iqr > 0 ? vals.filter((v) => v < loFence || v > hiFence) : [];

  return { count: vals.length, missing, min, q1, median, q3, max, mean, bins, outliers };
}

export function computeCategoricalStats(
  rows: readonly (readonly unknown[])[],
  colIndex: number,
  topN = 4,
): CategoricalStats | null {
  if (colIndex < 0 || rows.length === 0) return null;
  const counts = new Map<string, number>();
  let count = 0;
  let missing = 0;
  for (const row of rows) {
    const raw = row[colIndex];
    if (isEmptyCell(raw)) {
      missing += 1;
      continue;
    }
    const label = String(raw).trim();
    counts.set(label, (counts.get(label) ?? 0) + 1);
    count += 1;
  }
  if (count === 0) return null;

  const sorted = Array.from(counts.entries()).sort((a, b) => b[1] - a[1]);
  const top = sorted.slice(0, topN).map(([label, c]) => ({
    label,
    count: c,
    share: c / count,
  }));
  return { count, missing, unique: counts.size, top };
}

function pearson(xs: number[], ys: number[]): number | null {
  const n = xs.length;
  if (n < 3) return null;
  let sx = 0;
  let sy = 0;
  for (let i = 0; i < n; i += 1) {
    sx += xs[i];
    sy += ys[i];
  }
  const mx = sx / n;
  const my = sy / n;
  let num = 0;
  let dx = 0;
  let dy = 0;
  for (let i = 0; i < n; i += 1) {
    const vx = xs[i] - mx;
    const vy = ys[i] - my;
    num += vx * vy;
    dx += vx * vx;
    dy += vy * vy;
  }
  const denom = Math.sqrt(dx * dy);
  if (denom === 0 || !Number.isFinite(denom)) return null;
  return num / denom;
}

/* ============================================================================
 * 1. Column Type Composition Bar (Numeric / Categorical / Boolean / Date)
 * ========================================================================== */
export function TypeCompositionBar({
  columns,
  rows = [],
}: {
  columns: readonly { name: string; type?: string | null }[];
  rows?: readonly (readonly unknown[])[];
}) {
  const groups = useMemo(() => {
    let numeric = 0;
    let categorical = 0;
    let boolean = 0;
    let id = 0;
    columns.forEach((c, idx) => {
      const kind = inferColumnKind(c.name, c.type, rows, idx);
      if (kind === "numeric") numeric += 1;
      else if (kind === "boolean") boolean += 1;
      else if (kind === "id") id += 1;
      else categorical += 1;
    });
    const total = Math.max(1, columns.length);
    return [
      {
        key: "numeric",
        label: "Numeric",
        count: numeric,
        pct: (numeric / total) * 100,
        bar: "bg-slate-800 dark:bg-slate-200",
      },
      {
        key: "categorical",
        label: "Categorical",
        count: categorical,
        pct: (categorical / total) * 100,
        bar: "bg-slate-500 dark:bg-slate-400",
      },
      {
        key: "boolean",
        label: "Boolean",
        count: boolean,
        pct: (boolean / total) * 100,
        bar: "bg-slate-400 dark:bg-slate-500",
      },
      { key: "id", label: "Identifier", count: id, pct: (id / total) * 100, bar: "bg-slate-300 dark:bg-slate-600" },
    ].filter((g) => g.count > 0);
  }, [columns, rows]);

  if (columns.length === 0) return null;

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-2 text-xs">
        <span className="font-medium text-foreground">Data type mix</span>
        <span className="font-mono text-[11px] text-muted-foreground tabular-nums">{columns.length} columns</span>
      </div>
      <div className="flex h-2.5 w-full overflow-hidden rounded-full bg-muted" aria-hidden>
        {groups.map((g) => (
          <div key={g.key} className={cn("h-full transition-[width]", g.bar)} style={{ width: `${g.pct}%` }} />
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-muted-foreground">
        {groups.map((g) => (
          <span key={g.key} className="inline-flex items-center gap-1.5">
            <span className={cn("size-2 rounded-full", g.bar)} aria-hidden />
            <span>{g.label}</span>
            <strong className="font-mono font-medium text-foreground tabular-nums">{g.count}</strong>
          </span>
        ))}
      </div>
    </div>
  );
}

/* ============================================================================
 * 2. Numeric Distribution: Histogram + Boxplot + Descriptive Stats
 * ========================================================================== */
export function NumericDistributionChart({ stats, flagged = false }: { stats: NumericStats; flagged?: boolean }) {
  const maxBin = Math.max(1, ...stats.bins);
  const span = stats.max - stats.min || 1;
  const pos = (v: number) => Math.min(100, Math.max(0, ((v - stats.min) / span) * 100));

  const q1Pct = pos(stats.q1);
  const medPct = pos(stats.median);
  const q3Pct = pos(stats.q3);

  return (
    <div className="flex flex-col gap-2">
      {/* Histogram (Tufte minimal ink style) */}
      <div className="flex h-16 items-end gap-0.5 border-b border-foreground/20 px-1 pt-2 pb-px" aria-hidden="true">
        {stats.bins.map((b, i) => {
          const targetHeight = b > 0 ? `${Math.max(10, Math.round((b / maxBin) * 100))}%` : "2px";
          return (
            <motion.span
              // biome-ignore lint/suspicious/noArrayIndexKey: fixed histogram bins
              key={i}
              initial={{ scaleY: 0, opacity: 0.25 }}
              animate={{ scaleY: 1, opacity: b > 0 ? 1 : 0.18 }}
              transition={{ duration: 0.32, delay: i * 0.022, ease: [0.16, 1, 0.3, 1] }}
              className={cn(
                "flex-1 origin-bottom rounded-t-[1px]",
                flagged ? "bg-slate-800 dark:bg-slate-200" : "bg-slate-600 dark:bg-slate-400",
              )}
              style={{ height: targetHeight }}
            />
          );
        })}
      </div>

      {/* Mini Boxplot (min — [Q1 | median | Q3] — max + outlier dots) */}
      <div className="relative h-4 w-full" aria-hidden="true">
        <div className="absolute top-1/2 right-1 left-1 h-px -translate-y-1/2 bg-foreground/25" />
        <motion.div
          initial={{ scaleX: 0, opacity: 0 }}
          animate={{ scaleX: 1, opacity: 1 }}
          transition={{ duration: 0.35, delay: 0.12, ease: [0.16, 1, 0.3, 1] }}
          className="absolute top-0.5 bottom-0.5 origin-left rounded-[1px] border border-foreground/50 bg-foreground/10"
          style={{
            left: `${q1Pct}%`,
            width: `${Math.max(2, q3Pct - q1Pct)}%`,
          }}
        />
        <motion.div
          initial={{ scaleY: 0 }}
          animate={{ scaleY: 1 }}
          transition={{ duration: 0.25, delay: 0.2, ease: [0.16, 1, 0.3, 1] }}
          className="absolute top-0 bottom-0 w-0.5 bg-foreground"
          style={{ left: `${medPct}%` }}
        />
        {stats.outliers.slice(0, 8).map((ov, i) => (
          <motion.span
            // biome-ignore lint/suspicious/noArrayIndexKey: outlier sample dots
            key={i}
            initial={{ scale: 0 }}
            animate={{ scale: 1 }}
            transition={{ type: "spring", stiffness: 420, damping: 20, delay: 0.22 + i * 0.03 }}
            className="absolute top-1/2 size-1.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-rose-700 dark:bg-rose-400"
            style={{ left: `${pos(ov)}%` }}
          />
        ))}
      </div>

      {/* Descriptive stats row */}
      <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 font-mono text-[10.5px] text-muted-foreground tabular-nums">
        <span>min {numFmt.format(stats.min)}</span>
        <span className="font-medium text-foreground">med {numFmt.format(stats.median)}</span>
        <span>max {numFmt.format(stats.max)}</span>
      </div>
    </div>
  );
}

/* ============================================================================
 * 3. Categorical Count Plot (Horizontal Bars)
 * ========================================================================== */
export function CategoricalCountChart({ stats, flagged = false }: { stats: CategoricalStats; flagged?: boolean }) {
  const maxShare = Math.max(0.01, ...stats.top.map((t) => t.share));
  return (
    <div className="flex flex-col gap-1.5">
      {stats.top.map((item, idx) => (
        <div key={item.label} className="flex flex-col gap-0.5">
          <div className="flex items-center justify-between gap-2 text-[11px]">
            <span className="truncate text-foreground/90" title={item.label}>
              {item.label}
            </span>
            <span className="shrink-0 font-mono text-[10px] text-muted-foreground tabular-nums">
              {Math.round(item.share * 100)}%
            </span>
          </div>
          <div className="h-1.5 w-full overflow-hidden rounded-[1px] bg-muted/70" aria-hidden>
            <motion.div
              initial={{ width: "0%" }}
              animate={{ width: `${Math.max(4, Math.round((item.share / maxShare) * 100))}%` }}
              transition={{ duration: 0.36, delay: idx * 0.04, ease: [0.16, 1, 0.3, 1] }}
              className={cn(
                "h-full rounded-[1px]",
                flagged ? "bg-slate-800 dark:bg-slate-200" : "bg-slate-600/85 dark:bg-slate-400/85",
              )}
            />
          </div>
        </div>
      ))}
      <div className="pt-0.5 font-mono text-[10px] text-muted-foreground tabular-nums">
        {stats.unique} unique {stats.unique === 1 ? "category" : "categories"}
        {stats.missing > 0 ? ` · ${stats.missing} missing in preview` : ""}
      </div>
    </div>
  );
}

/* ============================================================================
 * 4. Correlation Heatmap (Real Pearson r on numeric columns)
 * ========================================================================== */
type PreviewRows = readonly (readonly unknown[])[];

export function pairedValues(rows: PreviewRows, x: number, y: number) {
  const xs: number[] = [];
  const ys: number[] = [];
  for (const row of rows) {
    if (isEmptyCell(row[x]) || isEmptyCell(row[y])) continue;
    const a = Number(row[x]);
    const b = Number(row[y]);
    if (!Number.isFinite(a) || !Number.isFinite(b)) continue;
    xs.push(a);
    ys.push(b);
  }
  return { xs, ys, r: pearson(xs, ys) };
}

function PairPlot({ xs, ys, xName, yName }: { xs: number[]; ys: number[]; xName: string; yName: string }) {
  const xmin = Math.min(...xs);
  const xmax = Math.max(...xs);
  const ymin = Math.min(...ys);
  const ymax = Math.max(...ys);
  return (
    <figure className="mx-auto w-full max-w-lg">
      <svg className="w-full text-primary" viewBox="0 0 440 220" role="img" aria-label={xName + " versus " + yName}>
        <path d="M70 10V190H426" stroke="currentColor" opacity=".45" fill="none" />
        <g className="fill-muted-foreground text-xs">
          <text x="64" y="18" textAnchor="end">
            {ymax.toPrecision(4)}
          </text>
          <text x="64" y="190" textAnchor="end">
            {ymin.toPrecision(4)}
          </text>
          <text x="70" y="210">
            {xmin.toPrecision(4)}
          </text>
          <text x="426" y="210" textAnchor="end">
            {xmax.toPrecision(4)}
          </text>
        </g>
        {xs.map((x, i) => (
          <circle
            key={i}
            cx={70 + (356 * (x - xmin)) / (xmax - xmin)}
            cy={190 - (180 * (ys[i] - ymin)) / (ymax - ymin)}
            r={3.5}
            fill="currentColor"
            opacity=".65"
          >
            <title>{xName + " = " + x + ", " + yName + " = " + ys[i]}</title>
          </circle>
        ))}
      </svg>
      <figcaption className="text-center text-xs">
        X · {xName} / Y · {yName} · {xs.length} complete pairs
      </figcaption>
    </figure>
  );
}

export function CorrelationHeatmap({
  columns,
  rows,
  maxCols = 8,
}: {
  columns: readonly { name: string; type?: string | null }[];
  rows: PreviewRows;
  maxCols?: number;
}) {
  const id = useId();
  const numeric = useMemo(
    () =>
      columns.flatMap((column, index) =>
        inferColumnKind(column.name, column.type, rows, index) === "numeric" ? [{ name: column.name, index }] : [],
      ),
    [columns, rows],
  );
  const [selection, setSelection] = useState<string[] | null>(null);
  const [pair, setPair] = useState<[string, string] | null>(null);
  const [threshold, setThreshold] = useState(0);
  const picked = useMemo(
    () =>
      selection === null ? numeric.slice(0, maxCols) : numeric.filter((column) => selection.includes(column.name)),
    [numeric, maxCols, selection],
  );
  const matrix = useMemo(
    () => picked.map((x) => picked.map((y) => pairedValues(rows, x.index, y.index))),
    [picked, rows],
  );
  if (numeric.length < 2 || rows.length < 3) {
    return (
      <p className="text-sm text-muted-foreground">
        Correlation requires two numeric columns and three complete pairs.
      </p>
    );
  }
  const xIndex = picked.findIndex((column) => column.name === pair?.[0]);
  const yIndex = picked.findIndex((column) => column.name === pair?.[1]);
  const selected = matrix[xIndex]?.[yIndex];
  const content = (
    <div className="flex min-w-0 flex-col gap-4 text-xs">
      <details>
        <summary className="cursor-pointer font-medium">
          Columns · {picked.length} selected (up to {maxCols})
        </summary>
        <div className="mt-3 flex max-h-48 flex-wrap gap-3 overflow-y-auto p-1">
          {numeric.map(({ name }) => {
            const checked = picked.some((column) => column.name === name);
            return (
              <label key={name} htmlFor={id + name} className="flex items-center gap-2 [overflow-wrap:anywhere]">
                <Checkbox
                  id={id + name}
                  checked={checked}
                  disabled={!checked && picked.length >= maxCols}
                  onCheckedChange={(value) => {
                    const names = picked.map((column) => column.name);
                    setSelection(value ? [...names, name] : names.filter((n) => n !== name));
                    setPair(null);
                  }}
                />
                {name}
              </label>
            );
          })}
          <Button
            size="xs"
            variant="outline"
            onClick={() => {
              setSelection(null);
              setPair(null);
            }}
          >
            Reset
          </Button>
        </div>
      </details>
      <label className="flex flex-wrap items-center gap-3">
        Minimum |r| · {threshold.toFixed(2)}
        <input
          type="range"
          min="0"
          max="1"
          step="0.05"
          value={threshold}
          onChange={(event) => {
            setThreshold(Number(event.target.value));
            setPair(null);
          }}
        />
      </label>
      {picked.length < 2 ? (
        <p>Select at least two columns.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full border-separate border-spacing-0.5 text-center font-mono text-[11px]">
            <thead>
              <tr>
                <th scope="col">Pearson r</th>
                {picked.map(({ name }) => (
                  <th key={name} scope="col" className="min-w-20 max-w-36 [overflow-wrap:anywhere]">
                    {name}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {picked.map((x, i) => (
                <tr key={x.name}>
                  <th scope="row" className="sticky left-0 max-w-36 bg-background text-left [overflow-wrap:anywhere]">
                    {x.name}
                  </th>
                  {matrix[i].map(({ r, xs }, j) => {
                    const y = picked[j];
                    const visible = r !== null && Math.abs(r) >= threshold;
                    const title =
                      x.name + " × " + y.name + " · r = " + (r?.toFixed(3) ?? "undefined") + " · n = " + xs.length;
                    return (
                      <td key={y.name} title={title}>
                        <button
                          type="button"
                          aria-label={title}
                          aria-pressed={xIndex === i && yIndex === j}
                          disabled={!visible || i === j}
                          onClick={() => setPair([x.name, y.name])}
                          className={cn(
                            "h-9 w-full rounded-sm focus-visible:ring-2 focus-visible:ring-ring aria-pressed:ring-2 aria-pressed:ring-ring",
                            visible
                              ? r > 0
                                ? "bg-blue-500/25"
                                : r < 0
                                  ? "bg-rose-500/25"
                                  : "bg-muted"
                              : "bg-muted/40",
                            visible &&
                              Math.abs(r) >= 0.7 &&
                              (r > 0 ? "bg-blue-800 text-white" : "bg-rose-800 text-white"),
                          )}
                        >
                          {visible ? r.toFixed(2) : "—"}
                        </button>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {pair && selected && selected.r !== null && (
        <PairPlot xs={selected.xs} ys={selected.ys} xName={pair[0]} yName={pair[1]} />
      )}
    </div>
  );
  const description =
    rows.length + " masked preview rows. Missing pairs are excluded. Select a correlation to see its observations.";
  return (
    <section className="flex min-w-0 flex-col gap-3 border-y py-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-serif text-base font-medium">Pairwise Pearson correlation</h3>
        <Dialog>
          <DialogTrigger asChild>
            <Button variant="outline" size="sm">
              Expand chart
            </Button>
          </DialogTrigger>
          <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-[92vw]">
            <DialogTitle>Pairwise Pearson correlation</DialogTitle>
            <DialogDescription>{description}</DialogDescription>
            {content}
          </DialogContent>
        </Dialog>
      </div>
      <p className="text-xs text-muted-foreground">{description}</p>
      {content}
    </section>
  );
}

/* ============================================================================
 * 5. Diagnosis Summary: Interactive Donut + Stacked Horizontal Bar Chart
 * ========================================================================== */
export type DiagnosisVerdictKey = "remaining" | "error" | "signal" | "limitation";

export interface DiagnosisFlowItem {
  issue: string;
  verdict: DiagnosisVerdictKey;
  count: number;
}

const VERDICT_META: Record<
  DiagnosisVerdictKey,
  { label: string; sub: string; bar: string; stroke: string; text: string }
> = {
  error: {
    label: "Error",
    sub: "Fix in Treat",
    bar: "bg-rose-500/85",
    stroke: "stroke-rose-500",
    text: "text-rose-700 dark:text-rose-400",
  },
  remaining: {
    label: "Needs decision",
    sub: "Waiting in agent",
    bar: "bg-amber-500/85",
    stroke: "stroke-amber-500",
    text: "text-amber-700 dark:text-amber-400",
  },
  signal: {
    label: "Signal",
    sub: "Keep as real",
    bar: "bg-emerald-500/75",
    stroke: "stroke-emerald-500",
    text: "text-emerald-700 dark:text-emerald-400",
  },
  limitation: {
    label: "Limitation",
    sub: "Note in report",
    bar: "bg-slate-400/75",
    stroke: "stroke-slate-400",
    text: "text-muted-foreground",
  },
};

export function DiagnosisBreakdownChart({
  flows,
  selectedIssue,
  selectedVerdict,
  onSelectIssue,
  onSelectVerdict,
}: {
  flows: DiagnosisFlowItem[];
  selectedIssue: string | null;
  selectedVerdict: DiagnosisVerdictKey | null;
  onSelectIssue: (issue: string | null) => void;
  onSelectVerdict: (verdict: DiagnosisVerdictKey | null) => void;
}) {
  const data = useMemo(() => {
    if (flows.length === 0) return null;

    const totals: Record<DiagnosisVerdictKey, number> = {
      error: 0,
      remaining: 0,
      signal: 0,
      limitation: 0,
    };
    const byIssue = new Map<string, { issue: string; total: number; counts: Record<DiagnosisVerdictKey, number> }>();

    for (const f of flows) {
      totals[f.verdict] += f.count;
      const row = byIssue.get(f.issue) ?? {
        issue: f.issue,
        total: 0,
        counts: { error: 0, remaining: 0, signal: 0, limitation: 0 },
      };
      row.counts[f.verdict] += f.count;
      row.total += f.count;
      byIssue.set(f.issue, row);
    }

    const grandTotal = Math.max(1, totals.error + totals.remaining + totals.signal + totals.limitation);

    // Prioritize issue types that have Errors or Pending decisions at the top, then by total count
    const rows = Array.from(byIssue.values())
      .sort((a, b) => b.counts.remaining - a.counts.remaining || b.counts.error - a.counts.error || b.total - a.total)
      .slice(0, 8);
    const maxRowTotal = Math.max(1, ...rows.map((r) => r.total));

    const order: DiagnosisVerdictKey[] = ["error", "remaining", "signal", "limitation"];
    const segments = order
      .map((key) => ({
        key,
        count: totals[key],
        pct: Math.round((totals[key] / grandTotal) * 100),
      }))
      .filter((s) => s.count > 0);

    return { grandTotal, totals, rows, maxRowTotal, segments };
  }, [flows]);

  if (!data) return null;

  const radius = 42;
  const circumference = 2 * Math.PI * radius;
  let offsetAcc = 0;

  const centerMetric =
    data.totals.remaining > 0
      ? { value: `${data.totals.remaining}`, label: "pending" }
      : data.totals.error > 0
        ? { value: `${Math.round((data.totals.error / data.grandTotal) * 100)}%`, label: "errors" }
        : { value: "100%", label: "signal" };

  return (
    <div className="grid grid-cols-1 items-center gap-8 md:grid-cols-[17.5rem_minmax(0,1fr)]">
      {/* Left: Donut overview + clickable verdict breakdown */}
      <div className="flex flex-col items-center gap-4 md:items-start">
        <div className="flex items-center gap-4">
          <div className="relative size-26 shrink-0">
            <svg viewBox="0 0 100 100" className="-rotate-90 size-full" role="img" aria-label="Diagnosis breakdown">
              <circle cx="50" cy="50" r={radius} fill="none" strokeWidth="10" className="stroke-muted/70" />
              {data.segments.map((seg, i) => {
                const segLen = (seg.count / data.grandTotal) * circumference;
                const dashOffset = -offsetAcc;
                offsetAcc += segLen;
                const active = !selectedVerdict || selectedVerdict === seg.key;
                return (
                  <motion.circle
                    key={seg.key}
                    cx="50"
                    cy="50"
                    r={radius}
                    fill="none"
                    strokeWidth="10"
                    strokeLinecap="butt"
                    strokeDasharray={`${Math.max(0, segLen - 1.5)} ${circumference}`}
                    initial={{ strokeDashoffset: dashOffset + segLen, opacity: 0 }}
                    animate={{ strokeDashoffset: dashOffset, opacity: active ? 1 : 0.2 }}
                    transition={{ duration: 0.45, delay: i * 0.06, ease: [0.16, 1, 0.3, 1] }}
                    onClick={() => onSelectVerdict(selectedVerdict === seg.key ? null : seg.key)}
                    className={cn("cursor-pointer", VERDICT_META[seg.key].stroke)}
                  />
                );
              })}
            </svg>
            <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
              <span className="font-mono font-semibold text-base text-foreground tabular-nums leading-none">
                {centerMetric.value}
              </span>
              <span className="mt-0.5 text-[10px] text-muted-foreground">{centerMetric.label}</span>
            </div>
          </div>

          <div className="flex flex-col gap-1.5 text-xs">
            {data.segments.map((seg) => {
              const meta = VERDICT_META[seg.key];
              const isSelected = selectedVerdict === seg.key;
              return (
                <button
                  key={seg.key}
                  type="button"
                  onClick={() => onSelectVerdict(isSelected ? null : seg.key)}
                  className={cn(
                    "flex cursor-pointer items-center gap-2 whitespace-nowrap rounded-md px-1.5 py-0.5 text-left transition-colors hover:bg-muted/50",
                    isSelected && "bg-muted font-semibold",
                  )}
                >
                  <span className={cn("size-2 shrink-0 rounded-full", meta.bar)} aria-hidden />
                  <span className="text-foreground">{meta.label}</span>
                  <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                    {seg.count} ({seg.pct}%)
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Right: Stacked Horizontal Bar Chart by Issue Type */}
      <div className="flex min-w-0 flex-col gap-2">
        <div className="flex items-center justify-between gap-2 text-xs">
          <span className="font-medium text-foreground">Breakdown by issue type</span>
          <span className="text-[11px] text-muted-foreground">Click any bar to filter</span>
        </div>
        <div className="flex flex-col gap-2">
          {data.rows.map((row, rowIdx) => {
            const isSelected = selectedIssue === row.issue;
            const totalPct = Math.max(8, Math.round((row.total / data.maxRowTotal) * 100));
            const parts: DiagnosisVerdictKey[] = ["error", "remaining", "signal", "limitation"];
            return (
              <button
                key={row.issue}
                type="button"
                onClick={() => onSelectIssue(isSelected ? null : row.issue)}
                className={cn(
                  "grid cursor-pointer grid-cols-[minmax(0,10.5rem)_minmax(0,1fr)_auto] items-center gap-3 rounded-md px-2 py-1 text-left text-xs transition-colors hover:bg-muted/45",
                  isSelected && "bg-muted/70",
                )}
              >
                <span
                  className={cn("truncate", isSelected ? "font-semibold text-foreground" : "text-foreground/90")}
                  title={row.issue}
                >
                  {row.issue}
                </span>

                <span className="flex h-3 w-full items-center rounded-full bg-muted/55 p-0.5" aria-hidden>
                  <motion.span
                    initial={{ width: "0%" }}
                    animate={{ width: `${totalPct}%` }}
                    transition={{ duration: 0.36, delay: rowIdx * 0.035, ease: [0.16, 1, 0.3, 1] }}
                    className="flex h-full overflow-hidden rounded-full"
                  >
                    {parts.map((key) => {
                      const c = row.counts[key];
                      if (c === 0) return null;
                      const dimmed = selectedVerdict && selectedVerdict !== key;
                      return (
                        <span
                          key={key}
                          className={cn("h-full transition-opacity", VERDICT_META[key].bar, dimmed && "opacity-20")}
                          style={{ width: `${(c / row.total) * 100}%` }}
                        />
                      );
                    })}
                  </motion.span>
                </span>

                <span className="flex shrink-0 items-center justify-end gap-1.5 font-mono text-[10.5px] tabular-nums">
                  {row.counts.error > 0 && (
                    <span className="text-rose-700 dark:text-rose-400">{row.counts.error} err</span>
                  )}
                  {row.counts.remaining > 0 && (
                    <span className="text-amber-700 dark:text-amber-400">{row.counts.remaining} open</span>
                  )}
                  <span className="text-muted-foreground">{row.total}</span>
                </span>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
