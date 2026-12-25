"use client";

import type { ReactNode } from "react";

import { cn } from "cn";
import { CartesianGrid, Line, LineChart, ReferenceLine, XAxis, YAxis } from "recharts";

import { type ChartConfig, ChartContainer, ChartTooltip, ChartTooltipContent } from "@/components/ui/chart";
import type { ExecutionDesign, ExecutionFigure, Part } from "@/lib/api/services/fetch-execution";

import {
  balanceRows,
  clusterSizes,
  curves,
  type GroupSpread,
  groupSpreads,
  isCurve,
  partsOf,
  REFERENCE,
  readPart,
} from "./curves-model";
import {
  ConfigsFigure,
  FigurePanel,
  type FigureProps,
  FitFigure,
  FlowFigure,
  FoldsFigure,
  NumbersFigure,
  OtherAnalysesFigure,
} from "./figures";
import { configScores, fitPanels, flowSteps, foldRows, otherAnalyses } from "./figures-model";

/** In fixed order, checked for colour-blind readers on both surfaces; the baseline takes the text colour. */
const LINES = [
  { light: "var(--color-teal-600)", dark: "var(--color-teal-600)" },
  { light: "var(--color-amber-600)", dark: "var(--color-amber-600)" },
  { light: "var(--color-violet-600)", dark: "var(--color-violet-500)" },
  { light: "var(--color-sky-600)", dark: "var(--color-sky-500)" },
];
const INK = { light: "var(--foreground)", dark: "var(--foreground)" };

const whereRead = (part: Part) => (part === "sealed" ? "On the rows kept aside." : "On the development rows.");

interface PartProps extends FigureProps {
  part: Part;
}

/** One line per configuration: a precision, ROC or decision curve, or a forecast by period. */
function CurvesFigure({ figure, design, part }: PartProps) {
  const found = curves(figure, design, part);
  if (!found) return null;
  const { kind, points, x, y, chance } = found;
  const compared = found.series.filter((s) => !s.baseline);
  const series = [...found.series.filter((s) => s.baseline), ...compared.slice(0, LINES.length)];
  const missing = found.series.length - series.length;
  const forecast = figure.key === "forecast";
  const besideName = { forecast: "Observed", decision_curve: "Act on everyone" }[figure.key as string];
  const config: ChartConfig = Object.fromEntries(
    series.map((s) => [s.id, { label: s.name, theme: s.baseline ? INK : LINES[compared.indexOf(s)] }]),
  );
  if (besideName) config[REFERENCE] = { label: besideName, theme: INK };
  const label = (value: string) => ({ value, className: "fill-muted-foreground text-[11px]" });
  return (
    <FigurePanel
      figure={figure}
      design={design}
      title={figure.title}
      reading={whereRead(part)}
      how={`${kind.how}${missing > 0 ? ` ${missing} more configurations are in the numbers.` : ""}`}
    >
      <ul className="flex flex-wrap gap-x-4 gap-y-1.5 text-xs">
        {[...series.map((s) => s.id), ...(besideName ? [REFERENCE] : [])].map((id) => (
          <li key={id} className="flex items-center gap-1.5">
            <span
              className={cn(
                "w-4 border-t-2",
                id === REFERENCE && "border-dashed",
                (id === REFERENCE || series.find((s) => s.id === id)?.baseline) && "border-foreground/70",
                compared[0]?.id === id && "border-teal-600",
                compared[1]?.id === id && "border-amber-600",
                compared[2]?.id === id && "border-violet-600 dark:border-violet-500",
                compared[3]?.id === id && "border-sky-600 dark:border-sky-500",
              )}
              aria-hidden
            />
            {config[id].label}
          </li>
        ))}
      </ul>
      <ChartContainer config={config} className="@lg:aspect-video aspect-[4/3] max-h-96 w-full">
        <LineChart data={points} margin={{ top: 8, right: 12, bottom: 4, left: 4 }} accessibilityLayer>
          <CartesianGrid strokeOpacity={0.5} />
          <XAxis
            dataKey="x"
            type="number"
            domain={x ? [x.from, x.to] : ["dataMin", "dataMax"]}
            ticks={x?.ticks ?? points.map((p) => p.x)}
            tickLine={false}
            axisLine={false}
            height={38}
            label={{ ...label(kind.xLabel), position: "insideBottom", offset: 0 }}
          />
          <YAxis
            type="number"
            domain={[y.from, y.to]}
            ticks={y.ticks}
            allowDataOverflow
            tickLine={false}
            axisLine={false}
            width={56}
            label={{
              ...label(kind.yLabel),
              angle: -90,
              position: "insideLeft",
              offset: 6,
              style: { textAnchor: "middle" },
            }}
          />
          {figure.key === "roc_curve" && (
            <ReferenceLine
              segment={[
                { x: 0, y: 0 },
                { x: 1, y: 1 },
              ]}
              stroke="var(--muted-foreground)"
              strokeDasharray="4 4"
            />
          )}
          {chance !== null && <ReferenceLine y={chance} stroke="var(--muted-foreground)" strokeDasharray="4 4" />}
          {figure.key === "decision_curve" && <ReferenceLine y={0} stroke="var(--muted-foreground)" />}
          <ChartTooltip
            content={
              <ChartTooltipContent
                labelFormatter={(_, items) =>
                  `${kind.xLabel}: ${Number((items[0]?.payload as { x?: number } | undefined)?.x ?? 0)}`
                }
              />
            }
          />
          {besideName && (
            <Line
              dataKey={REFERENCE}
              type="linear"
              stroke={`var(--color-${REFERENCE})`}
              strokeOpacity={0.7}
              strokeWidth={2}
              strokeDasharray="5 4"
              dot={false}
              isAnimationActive={false}
            />
          )}
          {series.map((s) => (
            <Line
              key={s.id}
              dataKey={s.id}
              type="linear"
              stroke={`var(--color-${s.id})`}
              strokeWidth={2}
              dot={forecast ? { r: 3 } : false}
              isAnimationActive={false}
            />
          ))}
        </LineChart>
      </ChartContainer>
    </FigurePanel>
  );
}

function Bar({ label, value, share }: { label: ReactNode; value: string; share: number }) {
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 text-xs">
        <span className="min-w-0 break-words font-medium text-foreground">{label}</span>
        <span className="font-mono text-muted-foreground tabular-nums">{value}</span>
      </div>
      <div className="h-3 overflow-hidden rounded-sm bg-muted" aria-hidden>
        <div className="h-full rounded-r-[4px] bg-teal-600" style={{ width: `${Math.min(1, share) * 100}%` }} />
      </div>
    </div>
  );
}

const rowsOf = (n: number | null) => (n === null ? "a few rows" : `${n.toLocaleString("en-US")} rows`);
const short = (value: number) => String(Number(value.toPrecision(3)));

function Histogram({ group, top }: { group: GroupSpread; top: number }) {
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <p className="flex flex-wrap justify-between gap-x-3 text-xs">
        <span className="font-medium text-foreground">{group.name}</span>
        <span className="font-mono text-muted-foreground tabular-nums">{rowsOf(group.n)}</span>
      </p>
      <div className="flex h-24 items-end gap-0.5 border-border border-b" aria-hidden>
        {group.bins.map((b) => (
          <div
            key={b.from}
            title={`${short(b.from)} to ${short(b.to)}: ${b.share === null ? "a few rows" : `${Math.round(b.share * 100)}%`}`}
            className="min-w-0 flex-1 rounded-t-[4px] bg-teal-600"
            style={{ height: `${((b.share ?? 0) / top) * 100}%` }}
          />
        ))}
      </div>
      <div className="flex justify-between font-mono text-[10.5px] text-muted-foreground tabular-nums" aria-hidden>
        <span>{short(group.bins[0].from)}</span>
        <span>{short(group.bins[group.bins.length - 1].to)}</span>
      </div>
    </div>
  );
}

/** How the outcome is spread in each group. */
function GroupsFigure({ figure, design, part }: PartProps) {
  const groups = groupSpreads(figure, part);
  if (!groups.length) return null;
  const outcome = design?.estimand.outcome ?? "the outcome";
  const binned = groups.filter((g) => g.bins.length);
  const top = Math.max(...binned.flatMap((g) => g.bins.map((b) => b.share ?? 0)), 0.01);
  return (
    <FigurePanel
      figure={figure}
      design={design}
      title={figure.title}
      reading={whereRead(part)}
      how={
        binned.length
          ? `Each bar is the share of a group's rows with ${outcome} in that range. The groups share one scale.`
          : `Each bar is the share of a group's rows with ${outcome}.`
      }
    >
      <div className="flex flex-col gap-4">
        {groups.map((g) =>
          g.bins.length ? (
            <Histogram key={g.name} group={g} top={top} />
          ) : (
            <Bar
              key={g.name}
              label={g.name}
              value={`${((g.share ?? 0) * 100).toFixed(1)}% of ${rowsOf(g.n)}`}
              share={g.share ?? 0}
            />
          ),
        )}
      </div>
    </FigurePanel>
  );
}

/** How far apart the groups are on each column the comparison adjusts for. */
function BalanceFigure({ figure, design, part }: PartProps) {
  const { line, rows, edge } = balanceRows(figure, part);
  if (!rows.length) return null;
  const at = (v: number) => `${((v + edge) / (2 * edge)) * 100}%`;
  return (
    <FigurePanel
      figure={figure}
      design={design}
      title={figure.title}
      reading={whereRead(part)}
      how={`Each dot is how far apart the two groups are on one column, in standard deviations. Inside the band (±${line}) they are alike.`}
    >
      <ul className="flex flex-col gap-3">
        {rows.map((r) => (
          <li key={r.column} className="flex flex-col gap-1.5 text-xs">
            <span className="flex flex-wrap justify-between gap-x-3">
              <span className="min-w-0 break-words font-medium text-foreground">{r.column}</span>
              <span className="font-mono text-muted-foreground tabular-nums">{r.apart.toFixed(2)}</span>
            </span>
            <span className="relative h-5 overflow-hidden rounded-md bg-muted/50" aria-hidden>
              <span
                className="absolute inset-y-0 bg-teal-500/15"
                style={{ left: at(-line), width: `${(line / edge) * 100}%` }}
              />
              <span className="absolute inset-y-0 w-px bg-foreground/45" style={{ left: at(0) }} />
              <span
                className={cn(
                  "absolute top-1/2 size-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full ring-2 ring-background",
                  Math.abs(r.apart) <= line ? "bg-teal-600" : "bg-amber-600",
                )}
                style={{ left: at(r.apart) }}
              />
            </span>
          </li>
        ))}
      </ul>
    </FigurePanel>
  );
}

/** How many rows each cluster holds. */
function ClustersFigure({ figure, design, part }: PartProps) {
  const models = clusterSizes(figure, design, part);
  if (!models.length) return null;
  const most = Math.max(...models.flatMap((m) => m.sizes.map((s) => s.n ?? 0)), 1);
  return (
    <FigurePanel
      figure={figure}
      design={design}
      title={figure.title}
      reading={whereRead(part)}
      how="Each bar is the number of rows in one cluster. How steady the clusters are is in the numbers."
    >
      <div className="grid @lg:grid-cols-2 grid-cols-1 gap-5">
        {models.map((m) => (
          <div key={m.id} className="flex min-w-0 flex-col gap-3">
            <p className="font-medium text-foreground text-xs">{m.name}</p>
            {m.sizes.map((s) => (
              <Bar key={s.cluster} label={`Cluster ${s.cluster}`} value={rowsOf(s.n)} share={(s.n ?? 0) / most} />
            ))}
          </div>
        ))}
      </div>
    </FigurePanel>
  );
}

const EACH = {
  flow: FlowFigure,
  configs: ConfigsFigure,
  residuals: FitFigure,
  calibration: FitFigure,
  groups: GroupsFigure,
  describe: GroupsFigure,
  balance: BalanceFigure,
  clusters: ClustersFigure,
} as const;

function partFigure(key: string | null | undefined) {
  if (isCurve(key)) return CurvesFigure;
  return key && key in EACH ? EACH[key as keyof typeof EACH] : null;
}

function hasDrawing(figure: ExecutionFigure, design: ExecutionDesign | undefined, part: Part): boolean {
  switch (figure.key) {
    case "flow":
      return flowSteps(figure, part).length > 1;
    case "configs":
      return design !== undefined && configScores(figure, design, part).length > 0;
    case "residuals":
    case "calibration":
      return fitPanels(figure, design, part).panels.length > 0;
    case "groups":
    case "describe":
      return groupSpreads(figure, part).length > 0;
    case "balance":
      return balanceRows(figure, part).rows.length > 0;
    case "clusters":
      return clusterSizes(figure, design, part).length > 0;
    default:
      return curves(figure, design, part) !== null;
  }
}

/** A figure in full, on every part of the data it was made for; null when its kind has no drawing. */
export function wholeFigure(figure: ExecutionFigure, design: ExecutionDesign | undefined): ReactNode {
  if (figure.key === "folds")
    return design && foldRows(figure, design).length ? <FoldsFigure figure={figure} design={design} /> : null;
  if (figure.key === "robustness")
    return design && otherAnalyses(figure, design).length ? (
      <OtherAnalysesFigure figure={figure} design={design} />
    ) : null;
  const Figure = partFigure(figure.key);
  const parts = partsOf(figure).filter((part) => hasDrawing(figure, design, part));
  if (!Figure || !parts.length) return null;
  return parts.map((part) => (
    <section key={part} className="flex min-w-0 flex-col gap-3">
      {parts.length > 1 && (figure.key === "flow" || figure.key === "configs") && (
        <h4 className="font-semibold text-sm">{part === "sealed" ? "Rows kept aside" : "Development rows"}</h4>
      )}
      <Figure figure={figure} design={design} part={part} />
    </section>
  ));
}

/** A figure beside a result: on the part the result is read on, or its numbers when it has no drawing. */
export function ResultFigure({ figure, design }: FigureProps) {
  const Figure = partFigure(figure.key);
  const part = readPart(figure);
  return Figure && hasDrawing(figure, design, part) ? (
    <Figure figure={figure} design={design} part={part} />
  ) : (
    <NumbersFigure figure={figure} design={design} />
  );
}
