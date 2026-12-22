"use client";

import { Bar, BarChart, CartesianGrid, XAxis, YAxis } from "recharts";

import {
  type ChartConfig,
  ChartContainer,
  ChartLegend,
  ChartLegendContent,
  ChartTooltip,
  ChartTooltipContent,
} from "@/components/ui/chart";

import { SectionCard } from "../../../admin/_components/admin-primitives";
import type { ProjectDashboard } from "./project-dashboard-data";

const chartConfig = {
  // Same colours as the experiments meter in the KPI strip and Research flow charts.
  completed: { color: "var(--color-emerald-500)", label: "Completed" },
  running: { color: "var(--color-sky-500)", label: "Running" },
  needsReview: { color: "var(--color-amber-500)", label: "Needs review" },
  paused: { color: "var(--color-amber-300)", label: "Paused" },
  stopped: { color: "var(--color-slate-400)", label: "Stopped" },
  failed: { color: "var(--color-red-500)", label: "Failed or over budget" },
} satisfies ChartConfig;

/** `2026-11-23` (the Monday that opens the week) → "Nov 23". */
function weekLabel(week: string) {
  return new Date(`${week}T00:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
}

export function ExperimentActivityCard({ activity }: { readonly activity: ProjectDashboard["experimentActivity"] }) {
  return (
    <SectionCard
      title="Research runs per week"
      description="Weeks start on Monday (UTC)."
      className="h-full"
      contentClassName="flex flex-1 flex-col"
    >
      {activity.length === 0 ? (
        <p className="m-auto text-muted-foreground text-sm">No runs yet.</p>
      ) : (
        <>
          {/* Grows with the neighbouring budget card; aspect-auto drops the container's default aspect-video. */}
          <ChartContainer config={chartConfig} className="aspect-auto min-h-64 w-full flex-1">
            <BarChart accessibilityLayer data={activity} margin={{ left: -20, right: 0, top: 0, bottom: 0 }}>
              <CartesianGrid vertical={false} />
              <XAxis
                dataKey="week"
                axisLine={false}
                tickLine={false}
                tickMargin={10}
                tick={{ fontSize: 12 }}
                tickFormatter={weekLabel}
              />
              <YAxis allowDecimals={false} axisLine={false} tickLine={false} tickMargin={8} tick={{ fontSize: 12 }} />
              <ChartTooltip
                cursor={false}
                content={<ChartTooltipContent labelFormatter={(value) => `Week of ${weekLabel(String(value))}`} />}
              />
              <ChartLegend
                content={<ChartLegendContent className="flex-wrap gap-x-4 gap-y-1 [&>div]:whitespace-nowrap" />}
              />
              <Bar dataKey="completed" stackId="runs" fill="var(--color-completed)" maxBarSize={72} />
              <Bar dataKey="running" stackId="runs" fill="var(--color-running)" maxBarSize={72} />
              <Bar dataKey="needsReview" stackId="runs" fill="var(--color-needsReview)" maxBarSize={72} />
              <Bar dataKey="paused" stackId="runs" fill="var(--color-paused)" maxBarSize={72} />
              <Bar dataKey="stopped" stackId="runs" fill="var(--color-stopped)" maxBarSize={72} />
              <Bar dataKey="failed" stackId="runs" fill="var(--color-failed)" radius={[4, 4, 0, 0]} maxBarSize={72} />
            </BarChart>
          </ChartContainer>
        </>
      )}
    </SectionCard>
  );
}
