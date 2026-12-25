"use client";

import { Bar, BarChart, CartesianGrid, XAxis, YAxis } from "recharts";

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { type ChartConfig, ChartContainer, ChartTooltip, ChartTooltipContent } from "@/components/ui/chart";
import { Skeleton } from "@/components/ui/skeleton";
import type { AdminOverviewData } from "@/lib/api/services/admin-monitoring-types";

import { modelLabel, tokenBars } from "./overview-model";

const compact = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 });
const chartConfig = { tokens: { label: "Tokens", color: "var(--color-sky-500)" } } satisfies ChartConfig;

/** When tokens were spent: one bar a day, or a week once the range is long. */
export function TokensOverTime({ data, loading }: { readonly data?: AdminOverviewData; readonly loading: boolean }) {
  const found = tokenBars(data);
  const timeZone = data?.window.timezone;
  const dayLabel = new Intl.DateTimeFormat("en-US", { timeZone, month: "short", day: "numeric" });
  const tipLabel = new Intl.DateTimeFormat("en-US", { timeZone, weekday: "short", month: "short", day: "numeric" });
  const week = found?.unit === "week";
  const used = found?.bars.some((bar) => bar.tokens > 0);

  return (
    <Card className="h-full min-w-0">
      <CardHeader>
        <CardTitle>{week ? "Tokens per week" : "Tokens per day"}</CardTitle>
        <CardDescription>Input and output, across every project.</CardDescription>
      </CardHeader>
      <CardContent className="flex-1">
        {loading && <Skeleton className="h-64 w-full" />}
        {!loading && !used && (
          <p className="flex h-64 items-center justify-center text-muted-foreground text-sm">
            {found ? "No tokens used in this range." : "Daily usage is not available."}
          </p>
        )}
        {!loading && found && used && (
          <ChartContainer config={chartConfig} className="aspect-auto h-64 w-full">
            <BarChart accessibilityLayer data={found.bars} margin={{ left: 0, right: 0, top: 4, bottom: 0 }}>
              <CartesianGrid vertical={false} />
              <XAxis
                dataKey="start"
                axisLine={false}
                tickLine={false}
                tickMargin={10}
                minTickGap={28}
                tickFormatter={(value) => dayLabel.format(new Date(value))}
              />
              <YAxis
                width={50}
                axisLine={false}
                tickLine={false}
                tickMargin={6}
                tickFormatter={(value) => compact.format(value)}
              />
              <ChartTooltip
                cursor={{ fill: "var(--color-muted)" }}
                content={
                  <ChartTooltipContent
                    labelFormatter={(_label, payload) => {
                      const start = payload?.[0]?.payload?.start;
                      if (!start) return "";
                      return `${week ? "Week from " : ""}${tipLabel.format(new Date(start))}`;
                    }}
                  />
                }
              />
              <Bar dataKey="tokens" fill="var(--color-tokens)" radius={[3, 3, 0, 0]} maxBarSize={36} />
            </BarChart>
          </ChartContainer>
        )}
      </CardContent>
    </Card>
  );
}

const SHOWN = 5;

/** Which model the tokens went to, largest first; the smallest share one row. */
export function TokensByModel({ data, loading }: { readonly data?: AdminOverviewData; readonly loading: boolean }) {
  const found = data?.breakdowns.find((item) => item.key === "token_usage_by_model" && item.available);
  const items = (found?.items ?? []).filter((item) => item.value > 0).toSorted((a, b) => b.value - a.value);
  const total = items.reduce((sum, item) => sum + item.value, 0);
  // One row of leftovers would only hide a name.
  const head = items.length > SHOWN ? items.slice(0, SHOWN - 1) : items;
  const rest = items.slice(head.length);
  const rows = [
    ...head.map((item) => ({ id: item.id, value: item.value, ...modelLabel(item.label) })),
    ...(rest.length > 0
      ? [
          {
            id: "other",
            value: rest.reduce((sum, item) => sum + item.value, 0),
            model: `${rest.length} others`,
            role: null,
          },
        ]
      : []),
  ];

  return (
    <Card className="h-full min-w-0">
      <CardHeader>
        <CardTitle>Tokens by model</CardTitle>
        <CardDescription>What each model is used for, and its share.</CardDescription>
      </CardHeader>
      <CardContent className="flex-1">
        {loading && <Skeleton className="h-64 w-full" />}
        {!loading && rows.length === 0 && (
          <p className="flex h-full items-center justify-center py-8 text-muted-foreground text-sm">
            No tokens used in this range.
          </p>
        )}
        {!loading && (
          <ul className="flex flex-col gap-4">
            {rows.map((row) => (
              <li key={row.id} className="flex flex-col gap-1.5">
                <span className="flex min-w-0 items-baseline gap-2 text-sm">
                  <span className="min-w-0 truncate font-medium" title={row.model}>
                    {row.model}
                  </span>
                  {row.role && <span className="shrink-0 text-muted-foreground text-xs">{row.role}</span>}
                  <span className="ml-auto shrink-0 tabular-nums">{compact.format(row.value)}</span>
                  <span className="w-8 shrink-0 text-right text-muted-foreground text-xs tabular-nums">
                    {Math.round((row.value / total) * 100)}%
                  </span>
                </span>
                <span className="h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden="true">
                  <span
                    className="block h-full rounded-full bg-sky-500"
                    style={{ width: `${Math.max(1, (row.value / total) * 100)}%` }}
                  />
                </span>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
