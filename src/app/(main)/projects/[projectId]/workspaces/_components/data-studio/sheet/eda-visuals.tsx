"use client";

import { useMemo, useState } from "react";

import { cn } from "cn";
import { Check, ChevronDown, Lock, Maximize2, Plus, RotateCcw, SlidersHorizontal, X } from "lucide-react";
import { motion } from "motion/react";

import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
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

export interface DateStats {
  count: number;
  missing: number;
  unique: number;
  minLabel: string;
  maxLabel: string;
  samples: string[];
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

export type InferredColumnKind = "numeric" | "boolean" | "date" | "categorical" | "id";

export function isNumericType(type: string | null | undefined): boolean {
  if (!type) return false;
  return /int|float|double|num|dec|real|number/i.test(type);
}

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}(?::\d{2})?(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})?)?$/;
const SLASH_DATE_RE = /^\d{1,2}\/\d{1,2}\/\d{2,4}$/;

function isDateString(value: string): boolean {
  if (ISO_DATE_RE.test(value) || SLASH_DATE_RE.test(value)) {
    return Number.isFinite(Date.parse(value));
  }
  return false;
}

/**
 * Infers a column's true analytical type from schema type first, falling back to real preview values
 * so datasets whose schema hasn't resolved or reports generic text still get accurate Numeric/Boolean/Date charts.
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
  if (/date|time|timestamp/.test(t)) return "date";
  if (isNumericType(t)) return "numeric";

  if (colIndex < 0 || rows.length === 0) {
    return /(^date$|_date$|_at$|timestamp)/i.test(name) ? "date" : "categorical";
  }
  let nonEmpty = 0;
  let numHits = 0;
  let boolHits = 0;
  let dateHits = 0;
  for (const row of rows) {
    const raw = row[colIndex];
    if (isEmptyCell(raw)) continue;
    nonEmpty += 1;
    const rawTrimmed = String(raw).trim();
    const s = rawTrimmed.toLowerCase();
    if (s === "true" || s === "false" || s === "yes" || s === "no") {
      boolHits += 1;
    } else if (isDateString(rawTrimmed)) {
      dateHits += 1;
    } else if (Number.isFinite(Number(s))) {
      numHits += 1;
    }
  }
  if (nonEmpty === 0) return /(^date$|_date$|_at$|timestamp)/i.test(name) ? "date" : "categorical";
  if (boolHits / nonEmpty >= 0.9) return "boolean";
  if (dateHits / nonEmpty >= 0.85) return "date";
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

export function computeDateStats(rows: readonly (readonly unknown[])[], colIndex: number): DateStats | null {
  if (colIndex < 0 || rows.length === 0) return null;
  let count = 0;
  let missing = 0;
  const uniqueLabels = new Set<string>();
  const parsed: { ts: number; label: string }[] = [];
  for (const row of rows) {
    const raw = row[colIndex];
    if (isEmptyCell(raw)) {
      missing += 1;
      continue;
    }
    const label = String(raw).trim();
    count += 1;
    uniqueLabels.add(label);
    const ts = Date.parse(label);
    if (Number.isFinite(ts)) parsed.push({ ts, label });
  }
  if (count === 0) return null;
  parsed.sort((a, b) => a.ts - b.ts);
  const minLabel = parsed[0]?.label ?? Array.from(uniqueLabels)[0] ?? "—";
  const maxLabel = parsed.at(-1)?.label ?? Array.from(uniqueLabels).at(-1) ?? "—";
  return {
    count,
    missing,
    unique: uniqueLabels.size,
    minLabel,
    maxLabel,
    samples: Array.from(uniqueLabels).slice(0, 3),
  };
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
    let date = 0;
    let id = 0;
    columns.forEach((c, idx) => {
      const kind = inferColumnKind(c.name, c.type, rows, idx);
      if (kind === "numeric") numeric += 1;
      else if (kind === "boolean") boolean += 1;
      else if (kind === "date") date += 1;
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
        bar: "bg-slate-700/85 dark:bg-slate-300/85",
      },
      {
        key: "categorical",
        label: "Categorical",
        count: categorical,
        pct: (categorical / total) * 100,
        bar: "bg-indigo-700/65 dark:bg-indigo-300/65",
      },
      {
        key: "date",
        label: "Date / Time",
        count: date,
        pct: (date / total) * 100,
        bar: "bg-teal-700/65 dark:bg-teal-300/65",
      },
      {
        key: "boolean",
        label: "Boolean",
        count: boolean,
        pct: (boolean / total) * 100,
        bar: "bg-emerald-700/60 dark:bg-emerald-300/60",
      },
      {
        key: "id",
        label: "Identifier",
        count: id,
        pct: (id / total) * 100,
        bar: "bg-stone-400 dark:bg-stone-500",
      },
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
                "flex-1 origin-bottom rounded-t-[2px]",
                flagged ? "bg-amber-600/75 dark:bg-amber-400/75" : "bg-slate-600/80 dark:bg-slate-300/80",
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
          className={cn(
            "absolute top-0.5 bottom-0.5 origin-left rounded-[2px] border",
            flagged
              ? "border-amber-700/55 bg-amber-600/12 dark:border-amber-400/55"
              : "border-slate-500/55 bg-slate-500/12 dark:border-slate-400/55",
          )}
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
export function CategoricalCountChart({
  stats,
  flagged = false,
  tone = "categorical",
  maxItems = 6,
}: {
  stats: CategoricalStats;
  flagged?: boolean;
  tone?: "categorical" | "boolean" | "id";
  maxItems?: number;
}) {
  const highCardinality = stats.count >= 5 && stats.unique >= Math.ceil(stats.count * 0.9);
  if (highCardinality) {
    const pct = Math.round((stats.unique / stats.count) * 100);
    return (
      <div className="flex flex-col gap-2 py-1">
        <div className="flex items-center justify-between gap-2 text-[11px]">
          <span className="font-medium text-foreground">{pct}% unique in sample</span>
          <span className="font-mono text-[10.5px] text-muted-foreground tabular-nums">{stats.unique} distinct</span>
        </div>
        <div className="flex flex-wrap gap-1">
          {stats.top.slice(0, 3).map((item) => (
            <span
              key={item.label}
              title={item.label}
              className="max-w-36 truncate rounded-md border border-border/80 bg-secondary/75 px-1.5 py-0.5 font-mono text-[10.5px] text-foreground"
            >
              {item.label}
            </span>
          ))}
        </div>
      </div>
    );
  }

  const visible = stats.top.slice(0, maxItems);
  const maxShare = Math.max(0.01, ...visible.map((t) => t.share));
  const barTone = flagged
    ? "bg-amber-600/75 dark:bg-amber-400/75"
    : tone === "boolean"
      ? "bg-emerald-700/60 dark:bg-emerald-300/60"
      : "bg-indigo-700/60 dark:bg-indigo-300/65";

  return (
    <div className="flex flex-col gap-1.5">
      {visible.map((item, idx) => (
        <div key={item.label} className="flex flex-col gap-0.5">
          <div className="flex items-center justify-between gap-2 text-[11px]">
            <span className="truncate text-foreground/90" title={item.label}>
              {item.label}
            </span>
            <span className="shrink-0 font-mono text-[10px] text-muted-foreground tabular-nums">
              {Math.round(item.share * 100)}%
            </span>
          </div>
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted/70" aria-hidden>
            <motion.div
              initial={{ width: "0%" }}
              animate={{ width: `${Math.max(4, Math.round((item.share / maxShare) * 100))}%` }}
              transition={{ duration: 0.36, delay: idx * 0.04, ease: [0.16, 1, 0.3, 1] }}
              className={cn("h-full rounded-full", barTone)}
            />
          </div>
        </div>
      ))}
      <div className="pt-0.5 font-mono text-[10px] text-muted-foreground tabular-nums">
        {stats.unique} unique {stats.unique === 1 ? "category" : "categories"}
        {stats.missing > 0 ? ` · ${stats.missing} missing in sample` : ""}
      </div>
    </div>
  );
}

export function DateRangeChart({ stats, flagged = false }: { stats: DateStats; flagged?: boolean }) {
  return (
    <div className="flex flex-col gap-2 py-1">
      <div className="flex items-center justify-between gap-2 font-mono text-[11px] text-foreground tabular-nums">
        <span className="truncate" title={stats.minLabel}>
          {stats.minLabel}
        </span>
        <span className="text-muted-foreground">→</span>
        <span className="truncate text-right" title={stats.maxLabel}>
          {stats.maxLabel}
        </span>
      </div>
      <div className="relative flex h-2 w-full items-center" aria-hidden="true">
        <span
          className={cn(
            "h-1.5 w-full rounded-full",
            flagged ? "bg-amber-600/25 dark:bg-amber-400/25" : "bg-teal-700/20 dark:bg-teal-300/20",
          )}
        />
        <span
          className={cn(
            "absolute left-0 size-2 rounded-full",
            flagged ? "bg-amber-600/80 dark:bg-amber-400/80" : "bg-teal-700/75 dark:bg-teal-300/75",
          )}
        />
        <span
          className={cn(
            "absolute right-0 size-2 rounded-full",
            flagged ? "bg-amber-600/80 dark:bg-amber-400/80" : "bg-teal-700/75 dark:bg-teal-300/75",
          )}
        />
      </div>
      <div className="font-mono text-[10px] text-muted-foreground tabular-nums">
        {stats.unique} distinct {stats.unique === 1 ? "date" : "dates"} in sample
        {stats.missing > 0 ? ` · ${stats.missing} missing` : ""}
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

function formatPearsonR(r: number): string {
  return Math.abs(r) < 0.005 ? "0.00" : r.toFixed(2);
}

function correlationCellClass(r: number): string {
  const abs = Math.abs(r);
  if (abs < 0.15) {
    return "bg-secondary/40 text-muted-foreground/80 hover:bg-secondary/70";
  }
  if (abs < 0.35) {
    return r > 0
      ? "bg-sky-500/14 text-sky-900 hover:bg-sky-500/22 dark:bg-sky-400/15 dark:text-sky-200"
      : "bg-rose-500/14 text-rose-900 hover:bg-rose-500/22 dark:bg-rose-400/15 dark:text-rose-200";
  }
  if (abs < 0.6) {
    return r > 0
      ? "bg-sky-600/32 font-medium text-sky-950 hover:bg-sky-600/42 dark:bg-sky-400/30 dark:text-sky-100"
      : "bg-rose-600/32 font-medium text-rose-950 hover:bg-rose-600/42 dark:bg-rose-400/30 dark:text-rose-100";
  }
  return r > 0
    ? "bg-sky-700/85 font-semibold text-white hover:bg-sky-700 dark:bg-sky-400/80 dark:text-sky-950"
    : "bg-rose-700/85 font-semibold text-white hover:bg-rose-700 dark:bg-rose-400/80 dark:text-rose-950";
}

function PairPlot({
  xs,
  ys,
  r,
  xName,
  yName,
  onClose,
}: {
  xs: number[];
  ys: number[];
  r: number;
  xName: string;
  yName: string;
  onClose: () => void;
}) {
  const xmin = Math.min(...xs);
  const xmax = Math.max(...xs);
  const ymin = Math.min(...ys);
  const ymax = Math.max(...ys);
  const xSpan = xmax - xmin || 1;
  const ySpan = ymax - ymin || 1;

  // Compute OLS trend line y = intercept + slope * x
  const n = xs.length;
  const meanX = xs.reduce((s, v) => s + v, 0) / Math.max(1, n);
  const meanY = ys.reduce((s, v) => s + v, 0) / Math.max(1, n);
  let num = 0;
  let den = 0;
  for (let i = 0; i < n; i++) {
    const dx = xs[i] - meanX;
    num += dx * (ys[i] - meanY);
    den += dx * dx;
  }
  const slope = den > 0 ? num / den : 0;
  const intercept = meanY - slope * meanX;

  const toSvgX = (x: number) => 64 + (356 * (x - xmin)) / xSpan;
  const toSvgY = (y: number) => 176 - (158 * (y - ymin)) / ySpan;

  const yAtMin = Math.min(ymax, Math.max(ymin, intercept + slope * xmin));
  const yAtMax = Math.min(ymax, Math.max(ymin, intercept + slope * xmax));

  const toneClass =
    Math.abs(r) < 0.15
      ? "text-slate-600 dark:text-slate-400"
      : r > 0
        ? "text-sky-700 dark:text-sky-400"
        : "text-rose-700 dark:text-rose-400";

  return (
    <figure className="rounded-xl border border-border/80 bg-secondary/20 p-3.5">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-mono font-medium text-foreground">
            {xName} × {yName}
          </span>
          <span
            className={cn(
              "inline-flex items-center rounded-md border border-border bg-card px-1.5 py-0.5 font-mono text-[11px] font-semibold tabular-nums",
              toneClass,
            )}
          >
            r = {r >= 0.005 ? "+" : ""}
            {formatPearsonR(r)}
          </span>
          <span className="font-mono text-[11px] text-muted-foreground tabular-nums">n = {xs.length} pairs</span>
        </div>
        <Button type="button" size="xs" variant="ghost" onClick={onClose} className="h-6 px-1.5 text-muted-foreground">
          <X className="size-3" />
          Close
        </Button>
      </div>

      <svg
        className="mx-auto w-full max-w-xl"
        viewBox="0 0 440 206"
        role="img"
        aria-label={`${xName} versus ${yName} scatter plot (r = ${formatPearsonR(r)})`}
      >
        {/* Subtle horizontal reference gridlines */}
        {[18, 70, 123, 176].map((yPos) => (
          <line
            key={yPos}
            x1="64"
            y1={yPos}
            x2="420"
            y2={yPos}
            stroke="currentColor"
            className="text-border"
            strokeOpacity={yPos === 176 ? 0.85 : 0.45}
            strokeDasharray={yPos === 176 ? undefined : "2 3"}
          />
        ))}
        <line x1="64" y1="18" x2="64" y2="176" stroke="currentColor" className="text-border" strokeOpacity="0.85" />

        {/* Axis tick labels */}
        <g className="fill-muted-foreground font-mono text-[10px]">
          <text x="58" y="21" textAnchor="end">
            {ymax.toPrecision(4)}
          </text>
          <text x="58" y="179" textAnchor="end">
            {ymin.toPrecision(4)}
          </text>
          <text x="64" y="194">
            {xmin.toPrecision(4)}
          </text>
          <text x="420" y="194" textAnchor="end">
            {xmax.toPrecision(4)}
          </text>
          <text x="242" y="196" textAnchor="middle" className="fill-foreground/75 text-[10.5px]">
            {xName}
          </text>
        </g>

        {/* OLS linear trend line */}
        {den > 0 && (
          <line
            x1={toSvgX(xmin)}
            y1={toSvgY(yAtMin)}
            x2={toSvgX(xmax)}
            y2={toSvgY(yAtMax)}
            stroke="currentColor"
            strokeWidth="1.75"
            strokeDasharray="5 4"
            strokeOpacity="0.75"
            className={toneClass}
          />
        )}

        {/* Observation points */}
        {xs.map((x, i) => (
          <circle
            key={`${i}-${x}-${ys[i]}`}
            cx={toSvgX(x)}
            cy={toSvgY(ys[i])}
            r={3.5}
            fill="currentColor"
            className={toneClass}
            fillOpacity="0.65"
            stroke="var(--background)"
            strokeWidth="0.75"
          >
            <title>
              {xName} = {x}, {yName} = {ys[i]}
            </title>
          </circle>
        ))}
      </svg>
    </figure>
  );
}

const CORR_THRESHOLDS = [
  { value: 0, label: "All" },
  { value: 0.2, label: "|r| ≥ 0.2" },
  { value: 0.4, label: "|r| ≥ 0.4" },
  { value: 0.6, label: "|r| ≥ 0.6" },
] as const;

export function CorrelationHeatmap({
  columns,
  rows,
  forbiddenColumns,
  maxCols = 8,
}: {
  columns: readonly { name: string; type?: string | null }[];
  rows: PreviewRows;
  forbiddenColumns?: ReadonlySet<string> | readonly string[];
  maxCols?: number;
}) {
  const [includeForbidden, setIncludeForbidden] = useState(false);
  const [lowerOnly, setLowerOnly] = useState(false);
  const [columnsOpen, setColumnsOpen] = useState(false);
  const [selection, setSelection] = useState<string[] | null>(null);
  const [pair, setPair] = useState<[string, string] | null>(null);
  const [threshold, setThreshold] = useState(0);
  const [hovered, setHovered] = useState<[number, number] | null>(null);

  const forbiddenSet = useMemo<ReadonlySet<string>>(() => {
    if (!forbiddenColumns) return new Set<string>();
    return forbiddenColumns instanceof Set ? forbiddenColumns : new Set(forbiddenColumns);
  }, [forbiddenColumns]);

  const allNumeric = useMemo(
    () =>
      columns.flatMap((column, index) =>
        inferColumnKind(column.name, column.type, rows, index) === "numeric"
          ? [{ name: column.name, index, forbidden: forbiddenSet.has(column.name) }]
          : [],
      ),
    [columns, rows, forbiddenSet],
  );

  const forbiddenNumericCount = useMemo(() => allNumeric.filter((c) => c.forbidden).length, [allNumeric]);

  const numeric = useMemo(
    () => (includeForbidden ? allNumeric : allNumeric.filter((c) => !c.forbidden)),
    [allNumeric, includeForbidden],
  );

  const picked = useMemo(
    () =>
      selection === null ? numeric.slice(0, maxCols) : numeric.filter((column) => selection.includes(column.name)),
    [numeric, maxCols, selection],
  );
  const matrix = useMemo(
    () => picked.map((x) => picked.map((y) => pairedValues(rows, x.index, y.index))),
    [picked, rows],
  );

  const topPairs = useMemo(() => {
    const pairs: { x: string; y: string; r: number; n: number }[] = [];
    for (let i = 1; i < picked.length; i++) {
      for (let j = 0; j < i; j++) {
        const cell = matrix[i]?.[j];
        if (cell && cell.r !== null && Math.abs(cell.r) >= 0.15) {
          pairs.push({ x: picked[i].name, y: picked[j].name, r: cell.r, n: cell.xs.length });
        }
      }
    }
    return pairs.sort((a, b) => Math.abs(b.r) - Math.abs(a.r)).slice(0, 3);
  }, [picked, matrix]);

  if (allNumeric.length < 2 || rows.length < 3) {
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
    <div className="flex min-w-0 flex-col gap-3 text-xs">
      {/* Compact scientific controls bar */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          {CORR_THRESHOLDS.map((opt) => {
            const active = threshold === opt.value;
            return (
              <button
                key={opt.value}
                type="button"
                aria-pressed={active}
                onClick={() => {
                  setThreshold(opt.value);
                  setPair(null);
                }}
                className={cn(
                  "cursor-pointer rounded-full border px-2.5 py-0.5 font-mono text-[11px] transition-colors",
                  active
                    ? "border-foreground/35 bg-secondary font-medium text-foreground"
                    : "border-border/80 bg-background text-muted-foreground hover:border-foreground/25 hover:text-foreground",
                )}
              >
                {opt.label}
              </button>
            );
          })}

          <fieldset
            aria-label="Matrix layout"
            className="ml-1 inline-flex rounded-full border border-border/80 bg-secondary/40 p-0.5"
          >
            {(
              [
                { key: true, label: "Lower" },
                { key: false, label: "Full" },
              ] as const
            ).map((opt) => (
              <button
                key={opt.label}
                type="button"
                aria-pressed={lowerOnly === opt.key}
                onClick={() => setLowerOnly(opt.key)}
                className={cn(
                  "cursor-pointer rounded-full px-2 py-0.5 text-[11px] transition-colors",
                  lowerOnly === opt.key
                    ? "bg-card font-medium text-foreground shadow-2xs"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                {opt.label}
              </button>
            ))}
          </fieldset>

          {forbiddenNumericCount > 0 && (
            <button
              type="button"
              aria-pressed={includeForbidden}
              onClick={() => {
                setIncludeForbidden((v) => !v);
                setSelection(null);
                setPair(null);
              }}
              className={cn(
                "inline-flex cursor-pointer items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] transition-colors",
                includeForbidden
                  ? "border-amber-600/35 bg-amber-500/10 text-amber-800 dark:border-amber-400/35 dark:text-amber-300"
                  : "border-border/80 bg-background text-muted-foreground hover:border-foreground/25 hover:text-foreground",
              )}
            >
              <Lock className="size-2.5 shrink-0" aria-hidden />
              {includeForbidden
                ? `Showing ${forbiddenNumericCount} post-outcome`
                : `${forbiddenNumericCount} post-outcome hidden`}
            </button>
          )}
        </div>

        {/* Diverging color scale legend */}
        <div className="flex items-center gap-1.5 font-mono text-[10px] text-muted-foreground">
          <span>-1</span>
          <span className="flex h-2 w-24 overflow-hidden rounded-full border border-border/60" aria-hidden>
            <span className="w-1/5 bg-rose-700/80" />
            <span className="w-1/5 bg-rose-600/32" />
            <span className="w-1/5 bg-secondary/60" />
            <span className="w-1/5 bg-sky-600/32" />
            <span className="w-1/5 bg-sky-700/80" />
          </span>
          <span>+1</span>
        </div>
      </div>

      {/* Strongest pairs quick-inspect chips */}
      {topPairs.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] text-muted-foreground">Strongest pairs:</span>
          {topPairs.map((tp) => {
            const isSelected = (pair?.[0] === tp.x && pair?.[1] === tp.y) || (pair?.[0] === tp.y && pair?.[1] === tp.x);
            return (
              <button
                key={`${tp.x}:${tp.y}`}
                type="button"
                aria-pressed={isSelected}
                onClick={() => setPair(isSelected ? null : [tp.x, tp.y])}
                className={cn(
                  "inline-flex cursor-pointer items-center gap-1.5 rounded-md border px-2 py-0.5 font-mono text-[11px] transition-colors",
                  isSelected
                    ? "border-foreground/45 bg-secondary text-foreground shadow-2xs"
                    : "border-border/80 bg-card text-foreground/85 hover:border-foreground/30 hover:bg-secondary/50",
                )}
              >
                <span>
                  {tp.x} × {tp.y}
                </span>
                <span
                  className={cn(
                    "font-semibold tabular-nums",
                    tp.r > 0 ? "text-sky-700 dark:text-sky-400" : "text-rose-700 dark:text-rose-400",
                  )}
                >
                  {tp.r > 0 ? "+" : ""}
                  {formatPearsonR(tp.r)}
                </span>
              </button>
            );
          })}
        </div>
      )}

      {numeric.length > maxCols && (
        <Collapsible
          open={columnsOpen}
          onOpenChange={setColumnsOpen}
          className="overflow-hidden rounded-xl border border-border/75 bg-muted/20 text-xs"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
            <CollapsibleTrigger asChild>
              <button
                type="button"
                className="inline-flex cursor-pointer items-center gap-2 text-left text-muted-foreground transition-colors hover:text-foreground"
              >
                <SlidersHorizontal className="size-3.5 shrink-0" aria-hidden />
                <span className="font-medium text-foreground">Matrix columns</span>
                <span className="rounded-full border border-border/80 bg-background px-2 py-px font-mono text-[10.5px] text-foreground/85 tabular-nums">
                  {picked.length}/{numeric.length}
                </span>
                <span className="text-[11px] text-muted-foreground">max {maxCols}</span>
                <ChevronDown className={cn("size-3.5 transition-transform", columnsOpen && "rotate-180")} aria-hidden />
              </button>
            </CollapsibleTrigger>

            {(columnsOpen || selection !== null) && (
              <Button
                type="button"
                size="xs"
                variant="ghost"
                disabled={selection === null}
                onClick={() => {
                  setSelection(null);
                  setPair(null);
                }}
                className="h-6 gap-1 px-2 text-muted-foreground text-xs hover:text-foreground"
              >
                <RotateCcw className="size-3" aria-hidden />
                Reset
              </Button>
            )}
          </div>

          <CollapsibleContent>
            <div className="flex flex-col gap-2 border-t border-border/60 bg-background/70 px-3 py-2.5">
              <div className="flex max-h-40 flex-wrap gap-1.5 overflow-y-auto">
                {numeric.map(({ name }) => {
                  const checked = picked.some((column) => column.name === name);
                  const atLimit = !checked && picked.length >= maxCols;
                  return (
                    <button
                      key={name}
                      type="button"
                      aria-pressed={checked}
                      disabled={atLimit}
                      title={
                        atLimit
                          ? `Limit reached (${maxCols} columns) — deselect one to add ${name}`
                          : checked
                            ? `Remove ${name} from matrix`
                            : `Add ${name} to matrix`
                      }
                      onClick={() => {
                        const names = picked.map((column) => column.name);
                        setSelection(checked ? names.filter((n) => n !== name) : [...names, name]);
                        setPair(null);
                      }}
                      className={cn(
                        "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 font-mono text-[11px] transition-colors",
                        checked
                          ? "cursor-pointer border-sky-500/35 bg-sky-500/10 text-sky-900 hover:bg-sky-500/15 dark:text-sky-200"
                          : atLimit
                            ? "cursor-not-allowed border-dashed border-border/75 bg-muted/35 text-muted-foreground/75"
                            : "cursor-pointer border-border/80 bg-background text-muted-foreground hover:border-foreground/30 hover:text-foreground",
                      )}
                    >
                      {checked ? (
                        <Check className="size-3 shrink-0 text-sky-600 dark:text-sky-400" aria-hidden />
                      ) : (
                        <Plus className="size-3 shrink-0 opacity-60" aria-hidden />
                      )}
                      <span>{name}</span>
                    </button>
                  );
                })}
              </div>
              {picked.length >= maxCols && (
                <p className="text-[11px] text-muted-foreground">
                  Showing maximum {maxCols} columns — click any selected column to swap in another.
                </p>
              )}
            </div>
          </CollapsibleContent>
        </Collapsible>
      )}

      {picked.length < 2 ? (
        <p className="text-muted-foreground">Select at least two numeric columns.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full border-separate border-spacing-1 text-center font-mono text-[11px]">
            <thead>
              <tr>
                <th
                  scope="col"
                  className="sticky left-0 z-10 w-36 bg-card pr-2 pb-1 text-left font-normal text-muted-foreground"
                >
                  Pearson r
                </th>
                {picked.map((col, j) => {
                  const isColHover = hovered?.[1] === j || yIndex === j;
                  return (
                    <th
                      key={col.name}
                      scope="col"
                      className={cn(
                        "min-w-20 max-w-32 px-1 pb-1 font-medium transition-colors [overflow-wrap:anywhere]",
                        isColHover ? "text-foreground" : "text-muted-foreground",
                      )}
                    >
                      <span className="inline-flex items-center justify-center gap-1">
                        {col.forbidden && (
                          <Lock className="size-2.5 shrink-0 text-amber-600 dark:text-amber-400" aria-hidden />
                        )}
                        <span>{col.name}</span>
                      </span>
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody>
              {picked.map((x, i) => {
                const isRowHover = hovered?.[0] === i || xIndex === i;
                return (
                  <tr key={x.name}>
                    <th
                      scope="row"
                      className={cn(
                        "sticky left-0 z-10 max-w-36 bg-card pr-2 text-left font-medium transition-colors [overflow-wrap:anywhere]",
                        isRowHover ? "text-foreground" : "text-foreground/80",
                      )}
                    >
                      <span className="inline-flex items-center gap-1">
                        {x.forbidden && (
                          <Lock className="size-2.5 shrink-0 text-amber-600 dark:text-amber-400" aria-hidden />
                        )}
                        <span>{x.name}</span>
                      </span>
                    </th>
                    {matrix[i].map(({ r, xs }, j) => {
                      const y = picked[j];
                      if (lowerOnly && j > i) {
                        return <td key={y.name} aria-hidden="true" />;
                      }
                      const isDiag = i === j;
                      const visible = !isDiag && r !== null && Math.abs(r) >= threshold;
                      const isSelected = (xIndex === i && yIndex === j) || (xIndex === j && yIndex === i);
                      const formatted = r !== null ? formatPearsonR(r) : "—";
                      const title = `${x.name} × ${y.name} · r = ${r?.toFixed(3) ?? "undefined"} · n = ${xs.length}`;

                      if (isDiag) {
                        return (
                          <td key={y.name}>
                            <div className="flex h-8 w-full items-center justify-center rounded-[5px] bg-secondary/45 text-[10.5px] text-muted-foreground/50">
                              1.00
                            </div>
                          </td>
                        );
                      }

                      return (
                        <td key={y.name} title={title}>
                          <button
                            type="button"
                            aria-label={title}
                            aria-pressed={isSelected}
                            disabled={!visible}
                            onMouseEnter={() => setHovered([i, j])}
                            onMouseLeave={() => setHovered(null)}
                            onClick={() => setPair(isSelected ? null : [x.name, y.name])}
                            className={cn(
                              "h-8 w-full rounded-[5px] tabular-nums transition-all focus-visible:ring-2 focus-visible:ring-ring",
                              visible
                                ? cn("cursor-pointer", correlationCellClass(r))
                                : "cursor-default bg-secondary/25 text-muted-foreground/40",
                              isSelected && "ring-2 ring-foreground ring-offset-1 ring-offset-card",
                            )}
                          >
                            {visible ? formatted : "·"}
                          </button>
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {pair && selected && selected.r !== null && (
        <PairPlot
          xs={selected.xs}
          ys={selected.ys}
          r={selected.r}
          xName={pair[0]}
          yName={pair[1]}
          onClose={() => setPair(null)}
        />
      )}
    </div>
  );

  const description = `${rows.length} masked preview rows · missing pairs excluded · click any cell to inspect scatter & trend`;

  return (
    <section className="flex min-w-0 flex-col gap-3 rounded-xl border border-border/80 bg-card p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="font-medium text-sm text-foreground">Pairwise Pearson correlation</h3>
          <p className="mt-0.5 text-[11.5px] text-muted-foreground">{description}</p>
        </div>
        <Dialog>
          <DialogTrigger asChild>
            <Button variant="outline" size="xs">
              <Maximize2 className="size-3" data-icon="inline-start" />
              Expand
            </Button>
          </DialogTrigger>
          <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-[92vw]">
            <DialogTitle>Pairwise Pearson correlation</DialogTitle>
            <DialogDescription>{description}</DialogDescription>
            {content}
          </DialogContent>
        </Dialog>
      </div>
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
