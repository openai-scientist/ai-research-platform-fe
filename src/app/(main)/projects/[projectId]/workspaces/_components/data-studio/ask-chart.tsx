"use client";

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

import type { ChartPlan } from "./ask-chart-spec";

/** A single series takes the primary color; several take the theme's chart colors in turn. */
const SERIES_COLORS = [
  "var(--primary)",
  "var(--chart-2)",
  "var(--chart-3)",
  "var(--chart-4)",
  "var(--chart-5)",
  "var(--chart-1)",
];

const seriesColor = (index: number) => SERIES_COLORS[index % SERIES_COLORS.length];

export function AskChart({ plan }: { plan: ChartPlan }) {
  const config: ChartConfig = Object.fromEntries(
    plan.series.map((series, index) => [series.key, { label: series.label, color: seriesColor(index) }]),
  );
  const many = plan.series.length > 1;
  const axes = (
    <>
      <CartesianGrid vertical={false} />
      <XAxis
        dataKey={plan.xKey}
        type={plan.kind === "scatter" ? "number" : "category"}
        name={plan.xKey}
        tickLine={false}
        axisLine={false}
        tickMargin={8}
        minTickGap={16}
      />
      <YAxis
        dataKey={plan.kind === "scatter" ? plan.yKey : undefined}
        name={plan.yKey}
        tickLine={false}
        axisLine={false}
        width={48}
      />
      <ChartTooltip content={<ChartTooltipContent />} />
      {many && <Legend />}
    </>
  );
  const stackId = plan.stacked ? "stack" : undefined;
  const label = `${plan.yKey} by ${plan.xKey}`;

  const drawn = () => {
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
              radius={plan.stacked ? 0 : 4}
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
            />
          ))}
        </ScatterChart>
      );
    return null;
  };

  return (
    <ChartContainer config={config} className="aspect-auto h-64 w-full" role="img" aria-label={label}>
      {drawn()}
    </ChartContainer>
  );
}
