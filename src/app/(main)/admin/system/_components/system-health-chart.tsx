"use client";

import { useState } from "react";

import { Area, AreaChart, CartesianGrid, XAxis, YAxis } from "recharts";

import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { type ChartConfig, ChartContainer, ChartTooltip, ChartTooltipContent } from "@/components/ui/chart";
import { Empty, EmptyDescription, EmptyHeader } from "@/components/ui/empty";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import type { MonitoringMetricsPoint } from "@/lib/api/services/admin-monitoring-types";

const timeFormatter = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit" });

const VIEWS = {
  throughput: {
    label: "Throughput",
    description: "Requests per second handled by the platform API, per minute over the last hour.",
    key: "request_rate_per_second",
    color: "var(--color-sky-500)",
    unit: (value: number) => `${value.toFixed(2)} req/s`,
    tick: (value: number) => (value < 1 ? value.toFixed(2) : value.toFixed(1)),
  },
  latency: {
    label: "Latency",
    description: "p95 response time of the platform API, per minute over the last hour.",
    key: "latency_ms",
    color: "var(--color-slate-500)",
    unit: (value: number) => (value < 1000 ? `${Math.round(value)} ms` : `${(value / 1000).toFixed(1)} s`),
    tick: (value: number) => (value < 1000 ? `${Math.round(value)}ms` : `${Math.round(value / 1000)}s`),
  },
  errors: {
    label: "Errors",
    description: "Share of platform API requests that failed, per minute over the last hour.",
    key: "error_rate_percent",
    color: "var(--color-rose-500)",
    unit: (value: number) => `${value.toFixed(2)}%`,
    tick: (value: number) => `${value}%`,
  },
} as const;

type View = keyof typeof VIEWS;

/** The platform API's last hour: throughput, latency or errors, each in its own colour. */
export function SystemHealthChart({
  points,
  loading,
  emptyText,
}: {
  readonly points: readonly MonitoringMetricsPoint[];
  readonly loading: boolean;
  readonly emptyText: string;
}) {
  const [view, setView] = useState<View>("throughput");
  const spec = VIEWS[view];
  const data = points.map((point) => ({ time: Date.parse(point.timestamp), value: point[spec.key] }));
  const hasData = data.some((point) => point.value !== null);
  const config = { value: { label: spec.label, color: spec.color } } satisfies ChartConfig;
  const fillId = `system-health-${view}`;

  let chart: React.ReactNode = (
    <Empty className="h-64 border border-dashed">
      <EmptyHeader>
        <EmptyDescription>{emptyText}</EmptyDescription>
      </EmptyHeader>
    </Empty>
  );
  if (loading) chart = <Skeleton role="status" aria-label="Loading request telemetry" className="h-64 w-full" />;
  else if (hasData) {
    chart = (
      <ChartContainer config={config} className="aspect-auto h-full min-h-64 w-full flex-1">
        <AreaChart data={data} margin={{ left: 0, right: 8, top: 8 }}>
          <defs>
            <linearGradient id={fillId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="5%" stopColor="var(--color-value)" stopOpacity={0.35} />
              <stop offset="95%" stopColor="var(--color-value)" stopOpacity={0.02} />
            </linearGradient>
          </defs>
          <CartesianGrid vertical={false} strokeDasharray="3 3" />
          <XAxis
            dataKey="time"
            type="number"
            scale="time"
            domain={["dataMin", "dataMax"]}
            tickLine={false}
            axisLine={false}
            tickMargin={8}
            minTickGap={40}
            tickFormatter={(time: number) => timeFormatter.format(time)}
          />
          <YAxis width={44} tickLine={false} axisLine={false} tickFormatter={(value: number) => spec.tick(value)} />
          <ChartTooltip
            cursor={false}
            content={
              <ChartTooltipContent
                indicator="line"
                labelFormatter={(_, payload) => {
                  const time = payload?.[0]?.payload?.time;
                  return typeof time === "number" ? timeFormatter.format(time) : "";
                }}
                formatter={(value) => (
                  <span className="flex w-full justify-between gap-4">
                    <span className="text-muted-foreground">{spec.label}</span>
                    <span className="font-medium font-mono tabular-nums">{spec.unit(Number(value))}</span>
                  </span>
                )}
              />
            }
          />
          <Area
            dataKey="value"
            type="monotone"
            stroke="var(--color-value)"
            strokeWidth={2}
            fill={`url(#${fillId})`}
            connectNulls
            dot={false}
            activeDot={{ r: 4 }}
          />
        </AreaChart>
      </ChartContainer>
    );
  }

  return (
    <Card className="h-full">
      <CardHeader className="max-sm:has-data-[slot=card-action]:grid-cols-1">
        <CardTitle>Platform API</CardTitle>
        <CardDescription>{spec.description}</CardDescription>
        <CardAction className="max-sm:col-start-1 max-sm:row-span-1 max-sm:row-start-3 max-sm:mt-2 max-sm:justify-self-start">
          <Tabs value={view} onValueChange={(value) => setView(value as View)}>
            <TabsList aria-label="Chart">
              {(Object.keys(VIEWS) as View[]).map((key) => (
                <TabsTrigger key={key} value={key} className="gap-1.5 px-2.5">
                  <span className="size-2 rounded-full" style={{ background: VIEWS[key].color }} aria-hidden="true" />
                  {VIEWS[key].label}
                </TabsTrigger>
              ))}
            </TabsList>
          </Tabs>
        </CardAction>
      </CardHeader>
      <CardContent className="flex flex-1 flex-col">{chart}</CardContent>
    </Card>
  );
}
