"use client";

import { cn } from "cn";
import { Bar, BarChart, CartesianGrid, LabelList, XAxis, YAxis } from "recharts";

import { type ChartConfig, ChartContainer, ChartTooltip, ChartTooltipContent } from "@/components/ui/chart";
import type { WorkspaceKind } from "@/lib/api/services/fetch-workspaces";

const STATES = [
  { key: "completed", label: "Finished", color: "var(--color-emerald-500)" },
  { key: "working", label: "Running now", color: "var(--color-sky-500)" },
  { key: "waiting", label: "Waiting", color: "var(--color-amber-400)" },
  { key: "failed", label: "Failed", color: "var(--color-rose-500)" },
  { key: "ended", label: "Ended early", color: "var(--color-slate-400)" },
] as const;

export type StageRunCounts = { kind: WorkspaceKind } & Record<(typeof STATES)[number]["key"], number>;

const NAME: Record<WorkspaceKind, string> = {
  data: "Data",
  question: "Hypothesis",
  design: "Design",
  execution: "Execution",
};

const chartConfig = Object.fromEntries(
  STATES.map(({ key, label, color }) => [key, { label, color }]),
) satisfies ChartConfig;

/** The runs of the four stages as columns, in the order work goes through them, by how they stand. */
export function RunsByStageChart({
  stages,
  className,
}: {
  readonly stages: readonly StageRunCounts[];
  readonly className?: string;
}) {
  const shown = STATES.filter(({ key }) => stages.some((stage) => stage[key] > 0));
  const totals = stages.map((stage) => STATES.reduce((sum, { key }) => sum + stage[key], 0));
  const most = Math.max(...totals, 4);
  const rows = stages.map((stage, i) => ({ ...stage, name: NAME[stage.kind], total: totals[i] }));
  // a number in a part too thin for it would lie over its neighbours
  const inside = (value: unknown) => (Number(value) / most >= 0.12 ? String(value) : "");

  return (
    <div className="flex min-w-0 flex-col gap-3">
      <ChartContainer config={chartConfig} className={cn("aspect-auto h-52 w-full", className)}>
        <BarChart accessibilityLayer data={rows} margin={{ left: 0, right: 0, top: 4, bottom: 0 }}>
          <CartesianGrid vertical={false} />
          <XAxis dataKey="name" axisLine={false} tickLine={false} tickMargin={8} interval={0} />
          <YAxis
            width={26}
            // a single run is a small column, not one that fills the chart
            domain={[0, most <= 4 ? 4 : "auto"]}
            allowDecimals={false}
            axisLine={false}
            tickLine={false}
            tickMargin={4}
          />
          <ChartTooltip cursor={{ fill: "var(--color-muted)", opacity: 0.5 }} content={<ChartTooltipContent />} />
          {shown.map(({ key }) => (
            <Bar
              key={key}
              dataKey={key}
              stackId="runs"
              fill={`var(--color-${key})`}
              stroke="var(--card)"
              strokeWidth={2}
              radius={5}
              maxBarSize={56}
            >
              <LabelList dataKey={key} position="center" formatter={inside} className="fill-black/75 font-medium" />
            </Bar>
          ))}
        </BarChart>
      </ChartContainer>
      <ul className="flex flex-wrap gap-x-4 gap-y-1 text-muted-foreground text-xs">
        {shown.map(({ key, label, color }) => (
          <li key={key} className="flex items-center gap-1.5">
            <span className="size-2 rounded-[3px]" style={{ backgroundColor: color }} aria-hidden="true" />
            {label}
            <span className="text-foreground tabular-nums">{stages.reduce((sum, stage) => sum + stage[key], 0)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
