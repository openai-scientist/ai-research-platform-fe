"use client";

import { cn } from "cn";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  Scatter,
  ScatterChart,
  XAxis,
  YAxis,
} from "recharts";

import { type ChartConfig, ChartContainer, ChartTooltip, ChartTooltipContent } from "@/components/ui/chart";
import type { AskRow } from "@/lib/api/services/fetch-data-ask";

import { axesInWords, type ChartPlan } from "./ask-chart-spec";
import { trendWords } from "./chart-trend";

/**
 * Groups are told apart by color, and the default theme's chart colors are all grays: these are named hues instead,
 * ordered so that neighbours also differ in lightness.
 */
const SERIES_COLORS = [
  "var(--color-sky-500)",
  "var(--color-amber-500)",
  "var(--color-violet-500)",
  "var(--color-emerald-500)",
  "var(--color-fuchsia-500)",
  "var(--color-indigo-500)",
  "var(--color-rose-500)",
  "var(--color-teal-600)",
];

const seriesColor = (index: number) => SERIES_COLORS[index % SERIES_COLORS.length];

/** Past this many points the dots go see-through, so the crowded places show darker. */
const CROWDED = 80;

const numberText = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 });

interface BoxRow {
  low: number;
  q1: number;
  middle: number;
  q3: number;
  high: number;
  rows: number;
  /** Values far outside the box, counted when the server summed the answer up. */
  unusual?: number;
}

/** One box with its whiskers, drawn inside the bar recharts lays out from the lowest to the highest value. */
function BoxShape(props: { x?: number; y?: number; width?: number; height?: number; payload?: BoxRow }) {
  const { x = 0, y = 0, width = 0, height = 0, payload } = props;
  if (!payload) return null;
  const span = payload.high - payload.low;
  const at = (value: number) => (span > 0 ? y + ((payload.high - value) / span) * height : y);
  const centre = x + width / 2;
  const cap = width / 4;
  return (
    <g stroke={SERIES_COLORS[0]} strokeWidth={1.5}>
      <path
        d={`M${centre} ${at(payload.high)}V${at(payload.q3)}M${centre} ${at(payload.q1)}V${at(payload.low)}M${centre - cap} ${at(payload.high)}h${cap * 2}M${centre - cap} ${at(payload.low)}h${cap * 2}`}
        fill="none"
      />
      <rect
        x={x}
        y={at(payload.q3)}
        width={width}
        height={Math.max(1, at(payload.q1) - at(payload.q3))}
        rx={3}
        fill={SERIES_COLORS[0]}
        fillOpacity={0.22}
      />
      <path d={`M${x} ${at(payload.middle)}h${width}`} strokeWidth={2.5} fill="none" />
    </g>
  );
}

function BoxTooltip({
  active,
  label,
  payload,
}: {
  active?: boolean;
  label?: string | number;
  payload?: readonly { payload?: BoxRow }[];
}) {
  const row = payload?.[0]?.payload;
  if (!active || !row) return null;
  const lines: [string, number][] = [
    ["Highest", row.high],
    ["Three quarters below", row.q3],
    ["Middle value", row.middle],
    ["One quarter below", row.q1],
    ["Lowest", row.low],
    ["Rows", row.rows],
  ];
  if (row.unusual !== undefined) lines.push(["Unusual values", row.unusual]);
  return (
    <div className="grid min-w-40 gap-1 rounded-lg border border-border/50 bg-background px-2.5 py-1.5 text-xs shadow-xl">
      <b className="font-medium">{label}</b>
      {lines.map(([name, value]) => (
        <span key={name} className="flex justify-between gap-4 text-muted-foreground">
          {name}
          <span className="font-mono text-foreground tabular-nums">{numberText.format(value)}</span>
        </span>
      ))}
    </div>
  );
}

const unusualWords = (count: number) => {
  if (count === 0) return "No value lies unusually far from its box (more than 1.5 box heights).";
  return `${numberText.format(count)} ${count === 1 ? "value lies" : "values lie"} unusually far from ${count === 1 ? "its" : "their"} box (more than 1.5 box heights).`;
};

/** A column as a sentence names it: "study hours", not "study_hours". */
export function columnWords(column: string, names?: Record<string, string>): string {
  const said = names?.[column]?.trim() || column.replaceAll("_", " ");
  return /^[A-Z][a-z]/.test(said) ? said.charAt(0).toLowerCase() + said.slice(1) : said;
}

/** How to read the drawing, or what its trend line says, in one sentence. */
function chartNote(plan: ChartPlan, rowsBehind?: number, names?: Record<string, string>): string | null {
  if (plan.kind === "box") {
    const counted = plan.data.filter((row) => typeof row.unusual === "number");
    const unusual = counted.reduce((sum, row) => sum + Number(row.unusual), 0);
    const far = counted.length > 0 ? ` ${unusualWords(unusual)}` : "";
    return `Each box holds the middle half of the values, the thick line is the middle value, and the thin lines reach the lowest and the highest.${far}`;
  }
  if (plan.kind === "hist") return "Each bar counts the rows whose value falls in that range.";
  if (plan.kind !== "scatter") return null;
  const trend = trendWords(columnWords(plan.xKey, names), columnWords(plan.yKey, names), plan.trends ?? []);
  const drawn = plan.data.length;
  const lineRows = plan.trends?.reduce((sum, { fit }) => sum + fit.count, 0) ?? 0;
  let points: string | null = null;
  if (plan.averaged) {
    points = `Each point is the average of neighbouring rows${lineRows > 0 ? "; the line uses every row" : ""}.`;
  } else if (rowsBehind && rowsBehind > drawn) {
    points = `${numberText.format(drawn)} of ${numberText.format(rowsBehind)} points are drawn${lineRows > drawn ? "; the line uses all of them" : ""}.`;
  }
  return [trend, points].filter(Boolean).join(" ") || null;
}

export function AskChart({
  plan,
  rowsBehind,
  names,
  className,
}: {
  plan: ChartPlan;
  /** Readable names for the columns, such as "Mean reaction time (ms)", where the answer gives them. */
  names?: Record<string, string>;
  /** Rows the answer has in all, when more than the ones drawn. */
  rowsBehind?: number;
  className?: string;
}) {
  const config: ChartConfig = Object.fromEntries(
    plan.series.map((series, index) => [series.key, { label: series.label, color: seriesColor(index) }]),
  );
  const many = plan.series.length > 1;
  const xAxisTitle = names?.[plan.xKey] ?? plan.xKey;
  const yAxisTitle = names?.[plan.yKey] ?? plan.yLabel ?? plan.yKey;
  const note = chartNote(plan, rowsBehind, names);
  // Points and boxes say where values lie, so their axes fit the values; bars grow from zero.
  const fitted = plan.kind === "scatter" || plan.kind === "box";
  const axes = (
    <>
      <CartesianGrid vertical={false} strokeDasharray="3 3" strokeOpacity={0.6} />
      <XAxis
        dataKey={plan.xKey}
        height={44}
        label={{ value: xAxisTitle, position: "insideBottom", offset: 0, className: "fill-muted-foreground text-xs" }}
        type={plan.kind === "scatter" ? "number" : "category"}
        domain={plan.kind === "scatter" ? ["auto", "auto"] : undefined}
        name={plan.xKey}
        tickLine={false}
        axisLine={false}
        tickMargin={8}
        minTickGap={16}
      />
      <YAxis
        dataKey={plan.kind === "scatter" ? plan.yKey : undefined}
        name={yAxisTitle}
        domain={fitted ? ["auto", "auto"] : undefined}
        tickLine={false}
        axisLine={false}
        width={56}
        label={{
          value: yAxisTitle,
          angle: -90,
          position: "insideLeft",
          offset: 4,
          style: { textAnchor: "middle" },
          className: "fill-muted-foreground text-xs",
        }}
      />
      <ChartTooltip content={plan.kind === "box" ? <BoxTooltip /> : <ChartTooltipContent />} />
      {many && (
        <Legend
          verticalAlign="top"
          align="left"
          iconType="circle"
          iconSize={8}
          wrapperStyle={{ paddingBottom: 8 }}
          formatter={(name) => <span className="text-foreground text-xs">{name}</span>}
        />
      )}
    </>
  );
  const stackId = plan.stacked ? "stack" : undefined;
  const label =
    plan.kind === "hist"
      ? `How ${xAxisTitle} is spread`
      : axesInWords(plan.xKey, plan.yKey, plan.kind === "box" ? [] : (plan.data as AskRow[]), {
          x: xAxisTitle,
          y: yAxisTitle,
        });

  const drawn = () => {
    if (plan.kind === "box")
      return (
        <BarChart data={plan.data} accessibilityLayer>
          {axes}
          <Bar
            dataKey={(row: BoxRow) => [row.low, row.high]}
            name={yAxisTitle}
            maxBarSize={56}
            shape={<BoxShape />}
            isAnimationActive={false}
          />
        </BarChart>
      );
    if (plan.kind === "hist")
      return (
        <BarChart data={plan.data} accessibilityLayer barCategoryGap={1}>
          {axes}
          <Bar dataKey={plan.yKey} name={yAxisTitle} fill={SERIES_COLORS[0]} radius={[3, 3, 0, 0]} />
        </BarChart>
      );
    if (plan.kind === "bar")
      return (
        <BarChart data={plan.data} accessibilityLayer>
          {axes}
          {plan.series.map((series, index) => (
            <Bar
              key={series.key}
              dataKey={series.key}
              name={series.label}
              fill={seriesColor(index)}
              stackId={stackId}
              maxBarSize={48}
              radius={plan.stacked ? 0 : [4, 4, 0, 0]}
            />
          ))}
        </BarChart>
      );
    if (plan.kind === "dot")
      return (
        <LineChart data={plan.data} accessibilityLayer>
          {axes}
          {plan.series.map((series, index) => (
            <Line
              key={series.key}
              dataKey={series.key}
              name={series.label}
              stroke="transparent"
              strokeWidth={0}
              dot={{ r: 5, fill: seriesColor(index), strokeWidth: 0 }}
              activeDot={{ r: 6, fill: seriesColor(index) }}
              isAnimationActive={false}
            />
          ))}
        </LineChart>
      );
    if (plan.kind === "line")
      return (
        <LineChart data={plan.data} accessibilityLayer>
          {axes}
          {plan.series.map((series, index) => (
            <Line
              key={series.key}
              dataKey={series.key}
              name={series.label}
              stroke={seriesColor(index)}
              strokeWidth={2}
              dot={plan.data.length < 40}
              type="monotone"
              connectNulls
            />
          ))}
        </LineChart>
      );
    if (plan.kind === "area")
      return (
        <AreaChart data={plan.data} accessibilityLayer>
          {axes}
          {plan.series.map((series, index) => (
            <Area
              key={series.key}
              dataKey={series.key}
              name={series.label}
              stroke={seriesColor(index)}
              fill={seriesColor(index)}
              fillOpacity={0.25}
              stackId={stackId}
              type="monotone"
              connectNulls
            />
          ))}
        </AreaChart>
      );
    if (plan.kind === "scatter")
      return (
        <ScatterChart accessibilityLayer>
          {axes}
          {plan.series.map((series, index) => (
            <Scatter
              key={series.key}
              name={series.label}
              data={plan.data.filter((point) => point.group === series.key)}
              fill={seriesColor(index)}
              fillOpacity={plan.data.length > CROWDED ? 0.45 : 0.9}
              isAnimationActive={false}
            />
          ))}
          {plan.trends?.map(({ key, label: name, fit }) => {
            const index = plan.series.findIndex((series) => series.key === key);
            return (
              <Scatter
                key={`trend-${key}`}
                name={`${name} trend`}
                data={fit.line.map((point) => ({ [plan.xKey]: point.x, [plan.yKey]: point.y }))}
                line={{ stroke: many ? seriesColor(index) : "var(--foreground)", strokeWidth: 2 }}
                shape={() => <g />}
                legendType="none"
                tooltipType="none"
                isAnimationActive={false}
              />
            );
          })}
        </ScatterChart>
      );
    return null;
  };

  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <ChartContainer
        config={config}
        className={cn("aspect-auto h-[300px] w-full", className)}
        role="img"
        aria-label={label}
      >
        {drawn()}
      </ChartContainer>
      {note && <p className="px-1.5 pb-1 text-muted-foreground text-xs leading-relaxed">{note}</p>}
    </div>
  );
}
