"use client";

import type { ReactNode } from "react";

import { cn } from "cn";
import { ArrowRight } from "lucide-react";

import type { ExecutionModel } from "./execution-model";
import { type AnalysisVariant, analysisVariants, formatNumber, HypothesisTag, variantOf } from "./execution-visuals";

/* The figures of the Results report. The Experiment Design stage named each figure before any result
 * existed (the plan's figure slots: the question it answers and the standard it is drawn to), and
 * Execution computed the data of each slot from the run (the bundle's tables and figures). Nothing
 * here computes a result: it only places those numbers on a page. */

type Row = Record<string, unknown>;

function objectOf(value: unknown): Row | null {
  return value !== null && typeof value === "object" && !Array.isArray(value) ? (value as Row) : null;
}

function rowsOf(value: unknown): Row[] {
  return Array.isArray(value)
    ? value.flatMap((item) => {
        const row = objectOf(item);
        return row ? [row] : [];
      })
    : [];
}

function textOf(value: unknown) {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function numberOf(value: unknown) {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function count(value: number) {
  return new Intl.NumberFormat("en-US").format(value);
}

export type FigureSlot = {
  id: string;
  number: number;
  chartKey: string;
  question: string;
  standard: string | null;
  hypothesisId: string | null;
  supplement: boolean;
};

export type ReportFigureSet = {
  slots: FigureSlot[];
  data: Map<string, Row>;
  missing: Map<string, string>;
  specifications: Row | null;
  variants: Map<string, AnalysisVariant>;
};

/** The plan's figure slots joined with the data Execution computed for each. */
export function reportFigures(model: ExecutionModel): ReportFigureSet {
  const slots = rowsOf(model.plan?.figure_slots).flatMap((slot, index) => {
    const id = textOf(slot.id);
    const chartKey = textOf(slot.chart_key);
    if (!id || !chartKey) return [];
    return [
      {
        id,
        number: index + 1,
        chartKey,
        question: textOf(slot.question) ?? id,
        standard: textOf(slot.standard),
        hypothesisId: textOf(slot.hypothesis_id),
        supplement: slot.placement === "supplement",
      },
    ];
  });
  const data = new Map<string, Row>();
  const missing = new Map<string, string>();
  let specifications: Row | null = null;
  for (const entry of rowsOf(model.bundle?.tables_and_figures)) {
    const id = textOf(entry.slot_id);
    if (!id) continue;
    const found = objectOf(entry.data);
    if (id === "specifications") specifications = objectOf(found?.hypotheses);
    if (found) data.set(id, found);
    else missing.set(id, textOf(entry.missing) ?? "its data is not in the run");
  }
  return { slots, data, missing, specifications, variants: analysisVariants(model.plan) };
}

/* ---------- frame ---------- */

function FigureFrame({ slot, read, children }: { slot: FigureSlot; read: string; children: ReactNode }) {
  return (
    <figure className="my-6 min-w-0 rounded-xl border border-border bg-card p-4 font-sans text-card-foreground shadow-xs sm:p-5">
      <figcaption className="mb-4 min-w-0">
        <p className="font-semibold text-foreground/65 text-xs uppercase tracking-wider">
          Figure {slot.number}
          {slot.supplement ? " · supplement" : ""}
        </p>
        <p className="mt-1 text-pretty font-semibold text-[15px] text-foreground leading-snug">{slot.question}</p>
        <p className="mt-1 max-w-[80ch] text-foreground/75 text-sm leading-relaxed">{read}</p>
      </figcaption>
      {children}
      {slot.standard && (
        <p className="mt-4 border-border border-t pt-2.5 text-foreground/65 text-xs">
          Chosen in the plan before any result · drawn to {slot.standard}
        </p>
      )}
    </figure>
  );
}

/* ---------- interval chart ---------- */

type IntervalRow = {
  key: string;
  label: string;
  estimate: number | null;
  low: number | null;
  high: number | null;
  low90?: number | null;
  high90?: number | null;
  main?: boolean;
  note?: string;
};

function niceStep(span: number) {
  const raw = span / 4;
  const power = 10 ** Math.floor(Math.log10(raw));
  const unit = raw / power;
  return (unit >= 5 ? 10 : unit >= 2 ? 5 : unit >= 1 ? 2 : 1) * power;
}

function IntervalChart({
  rows,
  margin,
  axisLabel,
}: {
  rows: readonly IntervalRow[];
  margin: { lower: number; upper: number } | null;
  axisLabel: string;
}) {
  const values = rows.flatMap((row) => [row.low, row.high, row.estimate].filter((v): v is number => v !== null));
  if (!values.length) return null;
  const lo0 = Math.min(0, ...values, margin?.lower ?? 0);
  const hi0 = Math.max(0, ...values, margin?.upper ?? 0);
  const pad = (hi0 - lo0 || 1) * 0.06;
  const lo = lo0 - pad;
  const hi = hi0 + pad;
  const x = (value: number) => ((value - lo) / (hi - lo)) * 100;
  const step = niceStep(hi - lo);
  const ticks: number[] = [];
  for (let tick = Math.ceil(lo / step) * step; tick <= hi + 1e-12; tick += step) ticks.push(Number(tick.toFixed(10)));
  const grid =
    "grid min-w-0 grid-cols-[minmax(0,8rem)_minmax(0,1fr)] gap-x-3 sm:grid-cols-[minmax(0,13rem)_minmax(0,1fr)_minmax(0,9.5rem)]";

  return (
    <div className="min-w-0">
      {rows.map((row) => (
        <div key={row.key} className={cn(grid, "items-stretch", row.main && "rounded-md bg-muted/70")}>
          <div className="min-w-0 self-center py-2 pl-2">
            <p
              className={cn("text-sm leading-snug", row.main ? "font-semibold text-foreground" : "text-foreground/85")}
            >
              {row.label}
            </p>
            {row.estimate !== null && row.low !== null && row.high !== null && (
              <p className="font-mono text-foreground/70 text-xs tabular-nums sm:hidden">
                {formatNumber(row.estimate)} [{formatNumber(row.low)}, {formatNumber(row.high)}]
              </p>
            )}
          </div>
          <div className="relative min-h-10 min-w-0">
            {margin && (
              <span
                aria-hidden
                className="absolute inset-y-0 bg-sky-600/10 dark:bg-sky-400/15"
                style={{ left: `${x(margin.lower)}%`, width: `${x(margin.upper) - x(margin.lower)}%` }}
              />
            )}
            <span
              aria-hidden
              className="absolute inset-y-0 border-foreground/50 border-l border-dashed"
              style={{ left: `${x(0)}%` }}
            />
            {row.estimate !== null && row.low !== null && row.high !== null ? (
              <>
                <span
                  aria-hidden
                  className={cn(
                    "absolute top-1/2 h-0.5 -translate-y-1/2 rounded-full",
                    row.main ? "bg-foreground" : "bg-foreground/55",
                  )}
                  style={{ left: `${x(row.low)}%`, width: `${Math.max(0.6, x(row.high) - x(row.low))}%` }}
                />
                {row.low90 != null && row.high90 != null && (
                  <span
                    aria-hidden
                    className="absolute top-1/2 h-2 -translate-y-1/2 rounded-full bg-foreground"
                    style={{ left: `${x(row.low90)}%`, width: `${Math.max(0.6, x(row.high90) - x(row.low90))}%` }}
                  />
                )}
                <span
                  aria-hidden
                  className={cn(
                    "absolute top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full ring-2 ring-card",
                    row.main ? "size-3.5 bg-sky-600 dark:bg-sky-400" : "size-2.5 bg-foreground/80",
                  )}
                  style={{ left: `${x(row.estimate)}%` }}
                />
                <span className="sr-only">
                  {row.label}: {formatNumber(row.estimate)}, 95% interval {formatNumber(row.low)} to{" "}
                  {formatNumber(row.high)}
                </span>
              </>
            ) : (
              <span className="absolute inset-y-0 left-2 flex items-center text-foreground/70 text-xs italic">
                {row.note ?? "Not computed"}
              </span>
            )}
          </div>
          <p className="hidden self-center pr-2 text-right font-mono text-foreground/80 text-xs tabular-nums sm:block">
            {row.estimate !== null && row.low !== null && row.high !== null
              ? `${formatNumber(row.estimate)} [${formatNumber(row.low)}, ${formatNumber(row.high)}]`
              : ""}
          </p>
        </div>
      ))}
      <div className={grid}>
        <span />
        <div className="relative mt-1 h-5 border-foreground/30 border-t">
          {ticks
            .filter((tick) => x(tick) > 4 && x(tick) < 96)
            .map((tick) => (
              <span
                key={tick}
                className="absolute top-1 -translate-x-1/2 font-mono text-[11px] text-foreground/70 tabular-nums"
                style={{ left: `${x(tick)}%` }}
              >
                {formatNumber(tick, 2)}
              </span>
            ))}
        </div>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-foreground/75 text-xs">
        <span>{axisLabel}</span>
        <span className="inline-flex items-center gap-1.5">
          <span aria-hidden className="h-2 w-4 rounded-full bg-foreground" />
          90% interval
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span aria-hidden className="h-0.5 w-4 rounded-full bg-foreground/60" />
          95% interval
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span aria-hidden className="h-3 border-foreground/50 border-l border-dashed" />
          No association
        </span>
        {margin && (
          <span className="inline-flex items-center gap-1.5">
            <span aria-hidden className="h-3 w-4 rounded-sm bg-sky-600/15 dark:bg-sky-400/20" />
            Too small to matter (±{formatNumber(margin.upper, 3)})
          </span>
        )}
      </div>
    </div>
  );
}

const SPEC_ROLE_WORDS: Record<string, string> = {
  plan: "Main test",
  second_computation: "Main test, computed again by another path",
};

function specificationLabel(spec: Row, hypothesisId: string, variants: ReadonlyMap<string, AnalysisVariant>) {
  const role = textOf(spec.role) ?? "";
  if (SPEC_ROLE_WORDS[role]) return SPEC_ROLE_WORDS[role];
  const id = textOf(spec.id) ?? "";
  if (variants.has(id)) return variantOf(variants, id, hypothesisId).label;
  const label = textOf(spec.label) ?? id;
  return label.replace(/^the plan without /, "Main test without ").replace(/_/g, " ");
}

function EstimateFigure({ slot, set }: { slot: FigureSlot; set: ReportFigureSet }) {
  const data = set.data.get(slot.id);
  const hid = slot.hypothesisId ?? "";
  const specs = objectOf(set.specifications?.[hid]);
  const marginRow = objectOf(specs?.margin);
  const lower = numberOf(marginRow?.lower);
  const upper = numberOf(marginRow?.upper);
  const margin = lower !== null && upper !== null ? { lower, upper } : null;
  const metric = textOf(data?.metric) ?? textOf(specs?.metric) ?? "estimate";
  const main: IntervalRow = {
    key: "main",
    label: "Main test",
    estimate: numberOf(data?.value),
    low: numberOf(data?.ci_low),
    high: numberOf(data?.ci_high),
    low90: numberOf(data?.ci90_low),
    high90: numberOf(data?.ci90_high),
    main: true,
  };
  const others: IntervalRow[] = rowsOf(specs?.specifications)
    .filter((spec) => spec.role !== "plan")
    .map((spec, index) => {
      const interval = objectOf(spec.interval);
      return {
        key: `${textOf(spec.id) ?? "spec"}-${index}`,
        label: specificationLabel(spec, hid, set.variants),
        estimate: numberOf(spec.estimate),
        low: numberOf(interval?.low),
        high: numberOf(interval?.high),
      };
    });
  const rows = numberOf(data?.n_used);
  return (
    <FigureFrame
      slot={slot}
      read={`The blue dot is the main estimate (${metric.replaceAll("_", " ")}${rows !== null ? `, ${count(rows)} rows` : ""}): the thick bar is its 90% interval and the thin bar its 95% interval. The rows below run the same test with one choice changed.`}
    >
      <div className="mb-3 flex items-center gap-2">
        <HypothesisTag id={hid} />
      </div>
      <IntervalChart rows={[main, ...others]} margin={margin} axisLabel={metric.replaceAll("_", " ")} />
    </FigureFrame>
  );
}

/* ---------- row flow ---------- */

const PART_STYLE: Record<string, string> = {
  exploration: "bg-foreground/25",
  confirmation: "bg-sky-600 text-white dark:bg-sky-500 dark:text-sky-950",
  reserve: "bg-foreground/10",
};

function FlowFigure({ slot, set }: { slot: FigureSlot; set: ReportFigureSet }) {
  const data = set.data.get(slot.id);
  const parts = Object.entries(objectOf(data?.rows_by_part) ?? {}).flatMap(([name, value]) => {
    const rows = numberOf(value);
    return rows !== null ? [{ name, rows }] : [];
  });
  const total = parts.reduce((sum, part) => sum + part.rows, 0);
  const programs = Object.entries(objectOf(data?.programs) ?? {});
  return (
    <FigureFrame
      slot={slot}
      read="The bar splits every row of the table into its three parts; only the confirmation part answers the hypotheses. Below, the rows each main test kept after each filter."
    >
      {total > 0 && (
        <div className="min-w-0">
          <div className="flex h-9 min-w-0 overflow-hidden rounded-lg">
            {parts.map((part) => (
              <div
                key={part.name}
                className={cn(
                  "flex min-w-0 items-center justify-center px-1 font-semibold text-xs",
                  PART_STYLE[part.name] ?? "bg-muted",
                )}
                style={{ width: `${(part.rows / total) * 100}%` }}
                title={`${part.name}: ${count(part.rows)} rows`}
              >
                <span className="truncate tabular-nums">{count(part.rows)}</span>
              </div>
            ))}
          </div>
          <div className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-foreground/80 text-xs">
            {parts.map((part) => (
              <span key={part.name} className="inline-flex items-center gap-1.5">
                <span aria-hidden className={cn("size-2.5 rounded-sm", PART_STYLE[part.name] ?? "bg-muted")} />
                <span className="capitalize">{part.name}</span>
                <span className="font-mono tabular-nums">
                  {count(part.rows)} ({Math.round((part.rows / total) * 100)}%)
                </span>
              </span>
            ))}
          </div>
        </div>
      )}
      {programs.length > 0 && (
        <ul className="mt-5 flex min-w-0 flex-col gap-2.5">
          {programs.map(([programId, steps]) => (
            <li key={programId} className="flex min-w-0 flex-wrap items-center gap-2 text-sm">
              <HypothesisTag id={programId.replace(/-main$/, "")} />
              {rowsOf(steps).map((step, index) => {
                const rows = numberOf(step.rows);
                const missing = Object.keys(objectOf(step.missing) ?? {});
                return (
                  <span key={`${programId}-${index}`} className="inline-flex min-w-0 items-center gap-2">
                    {index > 0 && <ArrowRight aria-hidden className="size-3.5 shrink-0 text-foreground/60" />}
                    <span
                      className="rounded-md bg-muted px-2 py-1 ring-1 ring-border ring-inset"
                      title={missing.length ? `Missing cells were counted in: ${missing.join(", ")}` : undefined}
                    >
                      <span className="text-foreground/75">{stepWords(textOf(step.step))}</span>{" "}
                      <span className="font-mono font-semibold text-foreground tabular-nums">
                        {rows !== null ? count(rows) : "—"}
                      </span>
                    </span>
                  </span>
                );
              })}
            </li>
          ))}
        </ul>
      )}
    </FigureFrame>
  );
}

function stepWords(step: string | null) {
  if (!step) return "Step";
  if (step === "part") return "Confirmation rows";
  return step[0].toUpperCase() + step.slice(1);
}

/* ---------- design diagnosis ---------- */

function PowerFigure({ slot, set }: { slot: FigureSlot; set: ReportFigureSet }) {
  const data = set.data.get(slot.id) ?? {};
  const rows = Object.entries(data).flatMap(([hid, value]) => {
    const row = objectOf(value);
    const power = numberOf(row?.power);
    return power !== null ? [{ hid, power, n: numberOf(row?.n) }] : [];
  });
  // a hypothesis whose power was never measured says so, instead of leaving an empty figure
  const unmeasured = Object.keys(data).filter((hid) => !rows.some((row) => row.hid === hid));
  return (
    <FigureFrame
      slot={slot}
      read="Before the lock, each test was run many times on simulated twin data with an effect of the planned size planted in it. The bar is the share of those runs in which the test found it."
    >
      <ul className="flex flex-col gap-3">
        {rows.map((row) => (
          <li key={row.hid} className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3">
            <HypothesisTag id={row.hid} />
            <div className="relative h-3 min-w-0 overflow-hidden rounded-full bg-muted">
              <span
                aria-hidden
                className="absolute inset-y-0 left-0 rounded-full bg-emerald-600 dark:bg-emerald-500"
                style={{ width: `${Math.min(100, row.power * 100)}%` }}
              />
            </div>
            <span className="font-mono text-foreground text-sm tabular-nums">
              {(row.power * 100).toFixed(1)}%
              {row.n !== null && <span className="text-foreground/65 text-xs"> · {count(row.n)} rows</span>}
            </span>
          </li>
        ))}
        {unmeasured.map((hid) => (
          <li key={hid} className="flex items-center gap-3">
            <HypothesisTag id={hid} />
            <span className="text-foreground/75 text-sm">Not measured: the twin runs gave no power for this test.</span>
          </li>
        ))}
      </ul>
    </FigureFrame>
  );
}

/* ---------- one figure ---------- */

export function ReportFigure({ slot, set }: { slot: FigureSlot; set: ReportFigureSet }) {
  const reason = set.missing.get(slot.id) ?? (set.data.has(slot.id) ? null : "its data is not in the run");
  if (reason)
    return (
      <p className="my-4 rounded-lg border border-border border-dashed px-4 py-3 font-sans text-foreground/75 text-sm">
        Figure {slot.number} ({slot.question}) could not be drawn: {reason}.
      </p>
    );
  if (slot.chartKey === "estimate_interval") return <EstimateFigure slot={slot} set={set} />;
  if (slot.chartKey === "flow_diagram") return <FlowFigure slot={slot} set={set} />;
  if (slot.chartKey === "design_diagnosis") return <PowerFigure slot={slot} set={set} />;
  return null;
}

/** Where each figure goes in the Results report: a hypothesis's figure under its own section, the row flow
 * under the section on how the study was done; everything else after the last section. */
export function figureSection(slot: FigureSlot) {
  if (slot.hypothesisId) return slot.hypothesisId;
  if (slot.chartKey === "flow_diagram") return "How this study was done";
  return null;
}
