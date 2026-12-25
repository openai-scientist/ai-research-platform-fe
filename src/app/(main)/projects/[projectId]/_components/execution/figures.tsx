"use client";

import { createContext, type ReactNode, useContext, useState } from "react";

import { cn } from "cn";
import { ChevronDown } from "lucide-react";
import { CartesianGrid, ErrorBar, ReferenceLine, Scatter, ScatterChart, XAxis, YAxis } from "recharts";

import { ChartContainer, ChartTooltip } from "@/components/ui/chart";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import type { ExecutionDesign, ExecutionFigure, Part } from "@/lib/api/services/fetch-execution";

import { metricOf, signed } from "./execution-model";
import {
  axisDomain,
  configScores,
  configsReading,
  type FitPoint,
  fitPanels,
  flowSteps,
  foldRows,
  marginOf,
  numbersTable,
  otherAnalyses,
} from "./figures-model";
import { IntervalPlot } from "./interval-plot";
import { Panel } from "./step-parts";

/** Inside a page that already gives the title and the numbers, a figure is only its drawing. */
const Bare = createContext(false);
export const BareFigures = ({ children }: { children: ReactNode }) => <Bare value>{children}</Bare>;

export interface FigureProps {
  figure: ExecutionFigure;
  design: ExecutionDesign | undefined;
}

function Numbers({ figure, design, open: initial = false }: FigureProps & { open?: boolean }) {
  const [open, setOpen] = useState(initial);
  const table = numbersTable(figure, design);
  return (
    <Collapsible open={open} onOpenChange={setOpen}>
      <CollapsibleTrigger asChild>
        <button
          type="button"
          className="inline-flex cursor-pointer items-center gap-1.5 rounded-sm text-muted-foreground text-xs outline-none transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
        >
          {open ? "Hide the numbers" : "Show the numbers"}
          <ChevronDown className={cn("size-3.5 transition-transform", open && "rotate-180")} aria-hidden />
        </button>
      </CollapsibleTrigger>
      <CollapsibleContent className="mt-2.5 max-h-72 overflow-auto rounded-lg border border-border/70">
        <Table className="text-xs">
          <TableHeader>
            <TableRow>
              {table.columns.map((c, i) => (
                <TableHead key={c} className={cn("h-8 whitespace-nowrap", table.numeric[i] && "text-right")}>
                  {c}
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {table.rows.map((row, i) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: rows of a frozen result, never reordered
              <TableRow key={i}>
                {row.map((cell, j) => (
                  <TableCell
                    key={table.columns[j]}
                    className={cn("whitespace-nowrap py-1.5", table.numeric[j] && "text-right tabular-nums")}
                  >
                    {cell}
                  </TableCell>
                ))}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </CollapsibleContent>
    </Collapsible>
  );
}

/** A figure with what it shows above it, how to read it under it, and its numbers on demand. */
export function FigurePanel({
  title,
  reading,
  how,
  children,
  ...props
}: FigureProps & { title: string; reading?: string; how: ReactNode; children: ReactNode }) {
  if (useContext(Bare))
    return (
      <div className="@container flex min-w-0 flex-col gap-3.5">
        {reading && <p className="text-foreground text-sm leading-relaxed">{reading}</p>}
        {children}
        <p className="text-muted-foreground text-xs leading-relaxed">{how}</p>
      </div>
    );
  return (
    <Panel title={title} note={reading}>
      {children}
      <p className="text-muted-foreground text-xs leading-relaxed">{how}</p>
      <Numbers {...props} />
    </Panel>
  );
}

/** How many rows each step leaves for the analysis. */
export function FlowFigure({ figure, design, part }: FigureProps & { part: Part }) {
  const steps = flowSteps(figure, part);
  if (steps.length < 2) return null;
  const all = Math.max(...steps.map((s) => s.rows), 1);
  const last = steps[steps.length - 1];
  return (
    <FigurePanel
      figure={figure}
      design={design}
      title="From the data to the analysis"
      reading={`${last.rows.toLocaleString("en-US")} of ${steps[0].rows.toLocaleString("en-US")} rows were analysed here.`}
      how="Each bar is the number of rows still in use after that step."
    >
      <ol className="flex flex-col gap-3">
        {steps.map((s) => (
          <li key={s.key} className="flex flex-col gap-1.5">
            <div className="flex flex-wrap items-baseline justify-between gap-x-3 text-xs">
              <span className="font-medium text-foreground">{s.label}</span>
              <span className="text-muted-foreground tabular-nums">
                {s.left && <span className="mr-2">− {s.left}</span>}
                <span className="font-mono font-semibold text-foreground">{s.rows.toLocaleString("en-US")}</span>
              </span>
            </div>
            <div className="h-3 overflow-hidden rounded-sm bg-muted" aria-hidden>
              <div
                className="h-full rounded-r-[4px] bg-teal-600 dark:bg-teal-500"
                style={{ width: `${(s.rows / all) * 100}%` }}
              />
            </div>
          </li>
        ))}
      </ol>
    </FigurePanel>
  );
}

/** The measure of every configuration side by side, with its spread over the test splits. */
export function ConfigsFigure({ figure, design, part }: FigureProps & { part: Part }) {
  const scores = configScores(figure, design, part);
  if (!scores.length || !design) return null;
  const metric = metricOf(design.metric);
  const ends = scores.flatMap((s) => [s.mean, s.low ?? s.mean, s.high ?? s.mean]);
  const { from, to, ticks } = axisDomain(Math.min(...ends), Math.max(...ends));
  const at = (v: number) => `${((v - from) / (to - from)) * 100}%`;
  const folds = scores[0].folds ?? 1;
  return (
    <FigurePanel
      figure={figure}
      design={design}
      title="Each configuration"
      reading={configsReading(scores, design)}
      how={
        <>
          {folds > 1 && `Dot: the average over ${folds} test splits. Line: from the lowest split to the highest. `}
          <strong className="font-medium text-foreground">{metric.short}</strong> is {metric.meaning}.
        </>
      }
    >
      <div className="flex flex-col gap-3">
        {scores.map((s) => (
          <div key={s.id} className="flex min-w-0 flex-col gap-1.5">
            <div className="flex flex-wrap items-baseline justify-between gap-x-3 text-xs">
              <span className="min-w-0 font-medium text-foreground">
                {s.name}
                {s.baseline && <span className="ml-1.5 font-normal text-muted-foreground">compared against</span>}
              </span>
              <span className="font-mono text-muted-foreground tabular-nums">
                <span className="font-semibold text-foreground">{s.mean.toFixed(2)}</span>
                {s.low !== null && s.high !== null && ` (${s.low.toFixed(2)} to ${s.high.toFixed(2)})`}
              </span>
            </div>
            <div className="relative h-5 rounded-md bg-muted/50 px-1.5" aria-hidden>
              <div className="relative h-full">
                {s.low !== null && s.high !== null && (
                  <span
                    className={cn(
                      "absolute top-1/2 h-0.5 -translate-y-1/2 rounded-full",
                      s.baseline ? "bg-foreground/50" : "bg-teal-600/70 dark:bg-teal-400/70",
                    )}
                    style={{ left: at(s.low), width: `${((s.high - s.low) / (to - from)) * 100}%` }}
                  />
                )}
                <span
                  className={cn(
                    "absolute top-1/2 size-3 -translate-x-1/2 -translate-y-1/2 rounded-full ring-2 ring-background",
                    s.baseline ? "bg-foreground" : "bg-teal-600 dark:bg-teal-400",
                  )}
                  style={{ left: at(s.mean) }}
                />
              </div>
            </div>
          </div>
        ))}
        <div className="relative mx-1.5 h-4 font-mono text-[10.5px] text-muted-foreground tabular-nums" aria-hidden>
          {ticks.map((t, i) => (
            <span
              key={t}
              className={cn(
                "absolute whitespace-nowrap",
                i > 0 && (i === ticks.length - 1 ? "-translate-x-full" : "-translate-x-1/2"),
              )}
              style={{ left: at(t) }}
            >
              {t}
            </span>
          ))}
        </div>
      </div>
    </FigurePanel>
  );
}

/** The difference on every test split: whether the result is steady or carried by a few. */
export function FoldsFigure({ figure, design }: FigureProps) {
  const rows = foldRows(figure, design);
  if (!rows.length || !design) return null;
  const margin = marginOf(figure);
  const widest = Math.max(margin ?? 0, ...rows.flatMap((r) => r.points.map((p) => Math.abs(p.difference))));
  const edge = widest * 1.1 || 1;
  const at = (v: number) => `${((v + edge) / (2 * edge)) * 100}%`;
  const unit = metricOf(design.metric).short;
  const lower = !design.rule.higher_is_better;
  const end = edge.toFixed(edge < 1 ? 2 : 1);
  return (
    <FigurePanel
      figure={figure}
      design={design}
      title="Is the result steady?"
      reading={rows.length === 1 ? rows[0].reading : undefined}
      how={`Each dot is the difference in ${unit} on one test split of the development rows; the short line is their average. Dots on both sides of zero mean the result depends on which rows are tested.`}
    >
      <div className="flex flex-col gap-4">
        {rows.map((r) => (
          <div key={r.key} className="flex min-w-0 flex-col gap-1.5">
            <div className="text-xs">
              <p className="font-medium text-foreground">{r.label}</p>
              {rows.length > 1 && <p className="text-muted-foreground">{r.reading}</p>}
            </div>
            <div className="relative h-11 overflow-hidden rounded-lg border border-border/60 bg-muted/20">
              {margin !== null && (
                <span
                  className="absolute inset-y-0 border-amber-500/60 border-x border-dashed bg-amber-500/10"
                  style={{ left: at(-margin), width: `${(margin / edge) * 100}%` }}
                />
              )}
              <span className="absolute inset-y-0 w-px bg-foreground/45" style={{ left: at(0) }} />
              <span
                className="absolute inset-y-1 w-0.5 -translate-x-1/2 rounded-full bg-foreground"
                style={{ left: at(r.mean) }}
              />
              {r.points.map((p, i) => (
                <Tooltip key={p.fold}>
                  <TooltipTrigger asChild>
                    <span
                      className="absolute grid size-4 -translate-x-1/2 -translate-y-1/2 place-items-center"
                      // three lanes, so that close splits stay apart; the height says nothing
                      style={{ left: at(p.difference), top: `${[50, 25, 75][i % 3]}%` }}
                    >
                      <span
                        className={cn(
                          "size-2 rounded-full ring-1 ring-background",
                          p.better ? "bg-teal-600 dark:bg-teal-400" : "bg-rose-600 dark:bg-rose-400",
                        )}
                      />
                    </span>
                  </TooltipTrigger>
                  <TooltipContent>
                    Split {p.fold}: {signed(p.difference)}
                  </TooltipContent>
                </Tooltip>
              ))}
            </div>
          </div>
        ))}
        <div className="flex items-center justify-between text-[11px] text-muted-foreground">
          <span>
            <span className="font-mono tabular-nums">−{end}</span> {lower ? "better" : "worse"}
          </span>
          <span className="font-mono">0</span>
          <span>
            {lower ? "worse" : "better"} <span className="font-mono tabular-nums">+{end}</span>
          </span>
        </div>
        {margin !== null && (
          <p className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
            <span
              className="size-2.5 rounded-[2px] border border-amber-500 border-dashed bg-amber-500/15"
              aria-hidden
            />
            Inside ±{margin}: too small to matter.
          </p>
        )}
      </div>
    </FigurePanel>
  );
}

function FitTooltip({ active, payload }: { active?: boolean; payload?: { payload?: FitPoint }[] }) {
  const p = payload?.[0]?.payload;
  if (!active || !p) return null;
  return (
    <div className="grid gap-1 rounded-lg border border-border/50 bg-background px-2.5 py-1.5 text-xs shadow-xl">
      <span>
        Predicted <b className="font-mono tabular-nums">{p.predicted.toFixed(2)}</b>
      </span>
      <span>
        Observed <b className="font-mono tabular-nums">{p.observed.toFixed(2)}</b>
      </span>
      {p.n !== null && <span className="text-muted-foreground">{p.n} rows</span>}
    </div>
  );
}

/** Where each model misses: its predictions against what was observed, with the line of perfect prediction. */
export function FitFigure({ figure, design, part: only }: FigureProps & { part?: Part }) {
  const { part, panels, domain } = fitPanels(figure, design, only);
  if (!panels.length) return null;
  const { from, to, ticks } = domain;
  const spread = panels.some((p) => p.points.some((x) => x.low !== null));
  const axis = { type: "number", domain: [from, to], ticks, tickLine: false, axisLine: false } as const;
  const title = (value: string) => ({ value, className: "fill-muted-foreground text-[11px]" });
  return (
    <FigurePanel
      figure={figure}
      design={design}
      title="Predicted against observed"
      reading={`On the ${part === "sealed" ? "rows kept aside" : "development rows"}, for ${design?.estimand.outcome ?? "the outcome"}.`}
      how={`Each dot groups rows with similar predictions. On the dashed line the model is right on average; above it, it predicts too low; below it, too high.${spread ? " The thin line holds the middle 80% of the rows." : ""}`}
    >
      <div className="grid @2xl:grid-cols-3 @lg:grid-cols-2 grid-cols-1 gap-4">
        {panels.map((panel) => (
          <div key={panel.id} className="flex min-w-0 flex-col gap-1">
            <p className="font-medium text-foreground text-xs">{panel.name}</p>
            <ChartContainer
              config={{ observed: { label: "Observed" } }}
              className="aspect-square max-h-72 w-full text-teal-600 dark:text-teal-400"
            >
              <ScatterChart margin={{ top: 8, right: 8, bottom: 4, left: 0 }} accessibilityLayer>
                <CartesianGrid strokeOpacity={0.5} />
                <XAxis
                  {...axis}
                  dataKey="predicted"
                  height={38}
                  label={{ ...title("Predicted"), position: "insideBottom", offset: 0 }}
                />
                <YAxis
                  {...axis}
                  dataKey="observed"
                  width={48}
                  label={{
                    ...title("Observed"),
                    angle: -90,
                    position: "insideLeft",
                    offset: 6,
                    style: { textAnchor: "middle" },
                  }}
                />
                <ReferenceLine
                  segment={[
                    { x: from, y: from },
                    { x: to, y: to },
                  ]}
                  stroke="var(--muted-foreground)"
                  strokeDasharray="4 4"
                />
                <ChartTooltip cursor={false} content={<FitTooltip />} />
                <Scatter
                  data={panel.points.map((p) => ({
                    ...p,
                    spread: p.low === null || p.high === null ? undefined : [p.observed - p.low, p.high - p.observed],
                  }))}
                  fill="currentColor"
                  isAnimationActive={false}
                >
                  <ErrorBar
                    dataKey="spread"
                    direction="y"
                    width={0}
                    strokeWidth={1.5}
                    stroke="currentColor"
                    opacity={0.4}
                  />
                </Scatter>
              </ScatterChart>
            </ChartContainer>
          </div>
        ))}
      </div>
    </FigurePanel>
  );
}

/** The main result beside the same comparison under every other choice the plan named. */
export function OtherAnalysesFigure({ figure, design }: FigureProps) {
  const groups = otherAnalyses(figure, design);
  const bare = useContext(Bare);
  if (!groups.length || !design) return null;
  const margin = marginOf(figure);
  const all = groups.flatMap((g) => g.rows.flatMap((r) => [r.estimate, r.low ?? 0, r.high ?? 0]));
  const edge = Math.max(margin ?? 0, ...all.map(Math.abs)) * 1.15;
  return (
    <div className="flex min-w-0 flex-col gap-4">
      {groups.map((g) => (
        <div key={g.key} className="flex min-w-0 flex-col gap-2">
          <p className="font-medium text-foreground text-xs">{g.label}</p>
          <IntervalPlot
            rows={g.rows.map((r) => ({ ...r, faint: !r.main }))}
            margin={margin}
            edge={edge}
            unit={metricOf(design.metric).short}
            higherIsBetter={design.rule.higher_is_better}
          />
        </div>
      ))}
      {!bare && <Numbers figure={figure} design={design} />}
    </div>
  );
}

/** A figure of a kind that is not drawn yet: what it shows, with its numbers. */
export function NumbersFigure({ figure, design }: FigureProps) {
  return (
    <Panel title={figure.title} note={figure.shows}>
      <Numbers figure={figure} design={design} open />
    </Panel>
  );
}
