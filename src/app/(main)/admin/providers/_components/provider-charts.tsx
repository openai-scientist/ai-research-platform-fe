"use client";

import { useState } from "react";

import { Area, AreaChart, Bar, BarChart, CartesianGrid, XAxis, YAxis } from "recharts";

import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { type ChartConfig, ChartContainer, ChartTooltip, ChartTooltipContent } from "@/components/ui/chart";
import { Empty, EmptyDescription, EmptyHeader } from "@/components/ui/empty";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import type { ProviderMetrics } from "@/lib/api/services/fetch-admin";

import {
  compactFormatter,
  countFormatter,
  dayFormatter,
  MINUTE_MS,
  minuteFormatter,
  recentSeries,
  reliabilitySeries,
} from "./provider-data";

const trafficConfig = {
  requests: { label: "Requests", color: "var(--color-sky-500)" },
  successRate: { label: "Success rate", color: "var(--color-emerald-500)" },
} satisfies ChartConfig;

const VIEWS = {
  daily: { label: "14 days", description: "AI requests per day over the last 14 days (UTC)." },
  minutes: { label: "30 min", description: "AI requests per minute over the last 30 completed minutes (UTC)." },
  reliability: {
    label: "Success rate",
    description: "Share of AI requests that were answered, per day over the last 14 days (UTC).",
  },
} as const;

type TrafficView = keyof typeof VIEWS;

function ChartEmpty({ text }: { readonly text: string }) {
  return (
    <Empty className="h-64 border border-dashed">
      <EmptyHeader>
        <EmptyDescription>{text}</EmptyDescription>
      </EmptyHeader>
    </Empty>
  );
}

function DailyRequests({ data }: { readonly data: ReturnType<typeof reliabilitySeries> }) {
  return (
    <ChartContainer config={trafficConfig} className="aspect-auto h-64 w-full">
      <BarChart data={data} margin={{ left: 0, right: 8, top: 8 }}>
        <CartesianGrid vertical={false} strokeDasharray="3 3" />
        <XAxis
          dataKey="day"
          tickLine={false}
          axisLine={false}
          tickMargin={8}
          minTickGap={24}
          tickFormatter={(day: number) => dayFormatter.format(day)}
        />
        <YAxis
          width={40}
          allowDecimals={false}
          tickLine={false}
          axisLine={false}
          tickFormatter={(value: number) => compactFormatter.format(value)}
        />
        <ChartTooltip
          cursor={false}
          content={
            <ChartTooltipContent
              hideIndicator
              labelFormatter={(_, payload) => {
                const day = payload?.[0]?.payload?.day;
                return typeof day === "number" ? dayFormatter.format(day) : "";
              }}
            />
          }
        />
        <Bar dataKey="requests" fill="var(--color-requests)" radius={[4, 4, 0, 0]} maxBarSize={40} />
      </BarChart>
    </ChartContainer>
  );
}

function MinuteRequests({ data }: { readonly data: ReturnType<typeof recentSeries> }) {
  return (
    <ChartContainer config={trafficConfig} className="aspect-auto h-64 w-full">
      <AreaChart data={data} margin={{ left: 0, right: 8, top: 8 }}>
        <defs>
          <linearGradient id="provider-requests-fill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="5%" stopColor="var(--color-requests)" stopOpacity={0.35} />
            <stop offset="95%" stopColor="var(--color-requests)" stopOpacity={0.02} />
          </linearGradient>
        </defs>
        <CartesianGrid vertical={false} strokeDasharray="3 3" />
        <XAxis
          dataKey="minute"
          type="number"
          scale="time"
          domain={["dataMin", "dataMax"]}
          tickLine={false}
          axisLine={false}
          tickMargin={8}
          minTickGap={32}
          tickFormatter={(minute: number) => minuteFormatter.format(minute)}
        />
        <YAxis
          width={40}
          tickLine={false}
          axisLine={false}
          allowDecimals={false}
          tickFormatter={(value: number) => compactFormatter.format(value)}
        />
        <ChartTooltip
          cursor={false}
          content={
            <ChartTooltipContent
              indicator="line"
              labelFormatter={(_, payload) => {
                const minute = payload?.[0]?.payload?.minute;
                return typeof minute === "number"
                  ? `${minuteFormatter.format(minute)}–${minuteFormatter.format(minute + MINUTE_MS)} UTC`
                  : "";
              }}
            />
          }
        />
        <Area
          dataKey="requests"
          type="monotone"
          stroke="var(--color-requests)"
          strokeWidth={2}
          fill="url(#provider-requests-fill)"
          dot={{ r: 2, fill: "var(--color-requests)" }}
          activeDot={{ r: 4 }}
        />
      </AreaChart>
    </ChartContainer>
  );
}

function SuccessRate({ data }: { readonly data: ReturnType<typeof reliabilitySeries> }) {
  return (
    <ChartContainer config={trafficConfig} className="aspect-auto h-64 w-full">
      <AreaChart data={data} margin={{ left: 0, right: 8, top: 8 }}>
        <defs>
          <linearGradient id="provider-success-fill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="5%" stopColor="var(--color-successRate)" stopOpacity={0.3} />
            <stop offset="95%" stopColor="var(--color-successRate)" stopOpacity={0.02} />
          </linearGradient>
        </defs>
        <CartesianGrid vertical={false} strokeDasharray="3 3" />
        <XAxis
          dataKey="day"
          tickLine={false}
          axisLine={false}
          tickMargin={8}
          minTickGap={24}
          tickFormatter={(day: number) => dayFormatter.format(day)}
        />
        <YAxis
          width={40}
          domain={[0, 100]}
          ticks={[0, 25, 50, 75, 100]}
          tickLine={false}
          axisLine={false}
          tickFormatter={(value: number) => `${value}%`}
        />
        <ChartTooltip
          cursor={false}
          content={
            <ChartTooltipContent
              indicator="line"
              labelFormatter={(_, payload) => {
                const point = payload?.[0]?.payload as { day?: number; requests?: number | null } | undefined;
                if (typeof point?.day !== "number") return "";
                const requests = point.requests ? ` · ${countFormatter.format(point.requests)} requests` : "";
                return `${dayFormatter.format(point.day)}${requests}`;
              }}
              formatter={(value) => (
                <span className="flex w-full justify-between gap-4">
                  <span className="text-muted-foreground">Success rate</span>
                  <span className="font-medium font-mono tabular-nums">{value}%</span>
                </span>
              )}
            />
          }
        />
        <Area
          dataKey="successRate"
          type="monotone"
          stroke="var(--color-successRate)"
          strokeWidth={2}
          fill="url(#provider-success-fill)"
          dot={{ r: 2.5, fill: "var(--color-successRate)" }}
          activeDot={{ r: 4 }}
        />
      </AreaChart>
    </ChartContainer>
  );
}

/** AI requests per day or per minute, or the daily success rate. */
export function TrafficChart({
  metrics,
  loading,
  emptyText,
}: {
  readonly metrics: ProviderMetrics | null | undefined;
  readonly loading: boolean;
  readonly emptyText: string;
}) {
  const [view, setView] = useState<TrafficView>("daily");
  const recent = recentSeries(metrics);
  const daily = reliabilitySeries(metrics);
  const hasData =
    view === "minutes"
      ? recent.some((point) => point.requests !== null)
      : daily.some((point) => point.requests !== null);

  let chart: React.ReactNode = <ChartEmpty text={emptyText} />;
  if (loading) chart = <Skeleton role="status" aria-label="Loading traffic" className="h-64 w-full" />;
  else if (hasData && view === "daily") chart = <DailyRequests data={daily} />;
  else if (hasData && view === "minutes") chart = <MinuteRequests data={recent} />;
  else if (hasData) chart = <SuccessRate data={daily} />;

  return (
    <Card>
      <CardHeader className="max-sm:has-data-[slot=card-action]:grid-cols-1">
        <CardTitle>AI requests</CardTitle>
        <CardDescription>{VIEWS[view].description}</CardDescription>
        <CardAction className="max-sm:col-start-1 max-sm:row-span-1 max-sm:row-start-3 max-sm:mt-2 max-sm:justify-self-start">
          <Tabs value={view} onValueChange={(value) => setView(value as TrafficView)}>
            <TabsList aria-label="Traffic view">
              {(Object.keys(VIEWS) as TrafficView[]).map((key) => (
                <TabsTrigger key={key} value={key} className="px-2.5">
                  {VIEWS[key].label}
                </TabsTrigger>
              ))}
            </TabsList>
          </Tabs>
        </CardAction>
      </CardHeader>
      <CardContent>{chart}</CardContent>
    </Card>
  );
}
