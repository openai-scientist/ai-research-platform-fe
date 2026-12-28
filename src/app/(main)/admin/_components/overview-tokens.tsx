"use client";

import { Bar, BarChart, CartesianGrid, XAxis, YAxis } from "recharts";

import { ShareDonut } from "@/components/share-donut";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { type ChartConfig, ChartContainer, ChartTooltip, ChartTooltipContent } from "@/components/ui/chart";
import { Skeleton } from "@/components/ui/skeleton";
import type { AdminOverviewData } from "@/lib/api/services/admin-monitoring-types";

import { PURPOSES, tokenBars, tokenPurposes } from "./overview-model";

const compact = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 });
// Told apart by people who see fewer colours too; none of them means good or bad here.
const chartConfig = {
  assistant: { label: "Assistant", color: "var(--color-sky-500)" },
  stage: { label: "Stage work", color: "var(--color-violet-600)" },
  review: { label: "Review", color: "var(--color-orange-400)" },
  other: { label: "Other", color: "var(--color-slate-500)" },
} satisfies ChartConfig;

/** When tokens were spent and on what: one bar a day, or a week once the range is long. */
export function TokensOverTime({ data, loading }: { readonly data?: AdminOverviewData; readonly loading: boolean }) {
  const found = tokenBars(data);
  const timeZone = data?.window.timezone;
  const dayLabel = new Intl.DateTimeFormat("en-US", { timeZone, month: "short", day: "numeric" });
  const tipLabel = new Intl.DateTimeFormat("en-US", { timeZone, weekday: "short", month: "short", day: "numeric" });
  const week = found?.unit === "week";
  const used = found?.bars.some((bar) => PURPOSES.some(({ key }) => bar[key] > 0));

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
          <ChartContainer config={chartConfig} className="aspect-auto h-72 w-full">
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
              {PURPOSES.map(({ key }) => (
                <Bar
                  key={key}
                  dataKey={key}
                  stackId="tokens"
                  fill={`var(--color-${key})`}
                  stroke="var(--card)"
                  strokeWidth={1}
                  maxBarSize={36}
                />
              ))}
            </BarChart>
          </ChartContainer>
        )}
      </CardContent>
    </Card>
  );
}

/** What the tokens were spent on, with the models that did it. It names the colours of the chart beside it. */
export function TokensByPurpose({ data, loading }: { readonly data?: AdminOverviewData; readonly loading: boolean }) {
  const rows = tokenPurposes(data);
  const total = rows.reduce((sum, row) => sum + row.tokens, 0);

  return (
    <Card className="h-full min-w-0">
      <CardHeader>
        <CardTitle>What tokens are spent on</CardTitle>
        <CardDescription>By the work the models did.</CardDescription>
      </CardHeader>
      <CardContent className="flex-1">
        {loading && <Skeleton className="mx-auto size-44 rounded-full" />}
        {!loading && (
          <ShareDonut
            center={compact.format(total)}
            caption="tokens"
            format={(value) => compact.format(value)}
            shares={rows.map((row) => ({
              key: row.key,
              label: row.label,
              note: row.models.join(", "),
              value: row.tokens,
              color: chartConfig[row.key].color,
            }))}
          />
        )}
      </CardContent>
    </Card>
  );
}
