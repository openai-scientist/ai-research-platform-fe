"use client";

import { useId, useState } from "react";

import Link from "next/link";

import { cn } from "cn";
import {
  CircleCheck,
  Coins,
  FlaskConical,
  FolderKanban,
  type LucideIcon,
  MessageSquareMore,
  PauseCircle,
  Target,
  XCircle,
} from "lucide-react";
import { Bar, BarChart, CartesianGrid, Pie, PieChart, XAxis, YAxis } from "recharts";

import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { type ChartConfig, ChartContainer, ChartTooltip, ChartTooltipContent } from "@/components/ui/chart";
import { Empty, EmptyDescription, EmptyHeader } from "@/components/ui/empty";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import type { AdminOverviewData, OverviewBreakdown } from "@/lib/api/services/admin-monitoring-types";
import { projectRefOf } from "@/lib/projects/project-ref";
import { researchRunUrl } from "@/lib/projects/project-url";

import { timeAgo } from "../../projects/[projectId]/_components/dataset-format";

const compact = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 });
const count = new Intl.NumberFormat("en-US");

type Props = { data?: AdminOverviewData; loading: boolean; rangeLabel: string };

function metricValue(data: AdminOverviewData | undefined, key: string) {
  const metric = data?.metrics[key];
  return metric?.available && metric.value !== null ? metric.value : null;
}

function breakdown(data: AdminOverviewData | undefined, key: string): OverviewBreakdown | undefined {
  const found = data?.breakdowns.find((item) => item.key === key);
  return found?.available ? found : undefined;
}

/** "Awaiting Review" or "awaiting_review" to one key. */
const statusKey = (label: string) => label.trim().toLowerCase().replaceAll(" ", "_");

const STATUS_COLOR: Record<string, { dot: string; bar: string; text: string }> = {
  completed: { dot: "bg-emerald-500", bar: "bg-emerald-500", text: "text-emerald-700 dark:text-emerald-300" },
  running: { dot: "bg-sky-500", bar: "bg-sky-500", text: "text-sky-700 dark:text-sky-300" },
  researching: { dot: "bg-sky-500", bar: "bg-sky-500", text: "text-sky-700 dark:text-sky-300" },
  queued: { dot: "bg-slate-400", bar: "bg-slate-400", text: "text-muted-foreground" },
  awaiting_review: { dot: "bg-amber-500", bar: "bg-amber-500", text: "text-amber-700 dark:text-amber-300" },
  paused: { dot: "bg-amber-500", bar: "bg-amber-500", text: "text-amber-700 dark:text-amber-300" },
  budget_exceeded: { dot: "bg-amber-600", bar: "bg-amber-600", text: "text-amber-700 dark:text-amber-300" },
  failed: { dot: "bg-rose-500", bar: "bg-rose-500", text: "text-rose-700 dark:text-rose-300" },
  stopped: { dot: "bg-muted-foreground/50", bar: "bg-muted-foreground/40", text: "text-muted-foreground" },
};
const statusColor = (status: string) => STATUS_COLOR[statusKey(status)] ?? STATUS_COLOR.stopped;

function formatDuration(ms: number) {
  const minutes = Math.round(ms / 60_000);
  if (minutes < 1) return "<1m";
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ${minutes % 60}m`;
  return `${Math.floor(hours / 24)}d ${hours % 24}h`;
}

const TONE = {
  muted: "bg-muted text-muted-foreground",
  emerald: "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400",
  amber: "bg-amber-500/10 text-amber-600 dark:text-amber-400",
  rose: "bg-rose-500/10 text-rose-600 dark:text-rose-400",
};

function Tile({
  label,
  value,
  detail,
  icon: Icon,
  tone,
  valueClassName,
  loading,
}: {
  readonly label: string;
  readonly value: string;
  readonly detail: string;
  readonly icon: LucideIcon;
  readonly tone: keyof typeof TONE;
  readonly valueClassName?: string;
  readonly loading: boolean;
}) {
  return (
    <Card size="sm">
      <CardContent className="flex items-start gap-3">
        <span className={cn("flex size-9 shrink-0 items-center justify-center rounded-lg", TONE[tone])}>
          <Icon className="size-4" aria-hidden="true" />
        </span>
        <div className="flex min-w-0 flex-col gap-0.5">
          <span className="text-muted-foreground text-xs">{label}</span>
          {loading ? (
            <Skeleton className="my-1 h-6 w-16" />
          ) : (
            <span className={cn("font-heading font-semibold text-xl tabular-nums leading-tight", valueClassName)}>
              {value}
            </span>
          )}
          <span className="truncate text-muted-foreground text-xs">{detail}</span>
        </div>
      </CardContent>
    </Card>
  );
}

/** The runs that wait on someone, coloured by how urgent they are. */
function NeedsAttention({
  data,
  loading,
  rangeLabel,
}: {
  data?: AdminOverviewData;
  loading: boolean;
  rangeLabel: string;
}) {
  const statuses = new Map(
    (breakdown(data, "runs_by_status")?.items ?? []).map((item) => [statusKey(item.label), item.value]),
  );
  type Item = { label: string; value: number; icon: LucideIcon; tone: keyof typeof TONE };
  const all: Item[] = [
    { label: "awaiting review", value: statuses.get("awaiting_review") ?? 0, icon: MessageSquareMore, tone: "amber" },
    { label: "paused", value: statuses.get("paused") ?? 0, icon: PauseCircle, tone: "amber" },
    { label: "over budget", value: statuses.get("budget_exceeded") ?? 0, icon: Coins, tone: "amber" },
    { label: "failed", value: statuses.get("failed") ?? 0, icon: XCircle, tone: "rose" },
  ];
  const items = all.filter((item) => item.value > 0);

  if (loading) return <Skeleton className="h-12 w-full rounded-xl" />;
  if (items.length === 0) {
    return (
      <div className="flex items-center gap-3 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-sm">
        <CircleCheck className="size-4 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
        <span className="font-medium text-emerald-700 dark:text-emerald-300">Nothing needs attention</span>
        <span className="text-muted-foreground">No run is waiting on a review, paused, over budget or failed.</span>
      </div>
    );
  }
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-xl border bg-card px-4 py-3">
      <span className="mr-1 font-medium text-sm">Needs attention</span>
      {items.map((item) => (
        <span
          key={item.label}
          className={cn(
            "inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 font-medium text-xs",
            TONE[item.tone],
          )}
        >
          <item.icon className="size-3.5" aria-hidden="true" />
          <span className="tabular-nums">{item.value}</span> {item.value === 1 ? "run" : "runs"} {item.label}
        </span>
      ))}
      <span className="ml-auto text-muted-foreground text-xs">Runs started · {rangeLabel}</span>
    </div>
  );
}

const ACTIVITY_VIEWS = {
  active: { label: "Runs in progress", series: ["active_runs"], color: "var(--color-sky-500)", percent: false },
  success: {
    label: "Success rate",
    series: ["project_execution_health", "execution_reliability"],
    color: "var(--color-emerald-500)",
    percent: true,
  },
} as const;

type ActivityView = keyof typeof ACTIVITY_VIEWS;

/** Runs in progress over the window, or the share of finished runs that succeeded. */
function RunActivity({ data, loading }: { data?: AdminOverviewData; loading: boolean }) {
  const [view, setView] = useState<ActivityView>("active");
  const spec = ACTIVITY_VIEWS[view];
  const series = data?.series.find((item) => (spec.series as readonly string[]).includes(item.key));
  const timezone = data?.window.timezone;
  const dayFormatter = new Intl.DateTimeFormat("en-US", { timeZone: timezone, month: "short", day: "numeric" });
  const tipFormatter = new Intl.DateTimeFormat("en-US", {
    timeZone: timezone,
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
  const points = series?.available
    ? series.points.map((point) => ({ time: Date.parse(point.timestamp), value: point.value }))
    : [];
  const hasData = points.some((point) => point.value);
  const config = { value: { label: spec.label, color: spec.color } } satisfies ChartConfig;

  let chart: React.ReactNode = (
    <Empty className="h-64 border border-dashed">
      <EmptyHeader>
        <EmptyDescription>
          {view === "active" ? "No runs were in progress in this window." : "No run finished in this window."}
        </EmptyDescription>
      </EmptyHeader>
    </Empty>
  );
  if (loading) chart = <Skeleton className="h-64 w-full" />;
  else if (hasData) {
    chart = (
      <ChartContainer config={config} className="aspect-auto h-full min-h-64 w-full flex-1">
        <BarChart data={points} margin={{ left: 0, right: 8, top: 8 }} barCategoryGap={1}>
          <CartesianGrid vertical={false} strokeDasharray="3 3" />
          <XAxis
            dataKey="time"
            tickLine={false}
            axisLine={false}
            tickMargin={8}
            minTickGap={40}
            tickFormatter={(time: number) => dayFormatter.format(time)}
          />
          <YAxis
            width={36}
            tickLine={false}
            axisLine={false}
            allowDecimals={false}
            domain={spec.percent ? [0, 100] : [0, "auto"]}
            tickFormatter={(value: number) => (spec.percent ? `${value}%` : String(value))}
          />
          <ChartTooltip
            cursor={false}
            content={
              <ChartTooltipContent
                hideIndicator
                labelFormatter={(_, payload) => {
                  const time = payload?.[0]?.payload?.time;
                  return typeof time === "number" ? tipFormatter.format(time) : "";
                }}
                formatter={(value) => (
                  <span className="flex w-full justify-between gap-4">
                    <span className="text-muted-foreground">{spec.label}</span>
                    <span className="font-medium font-mono tabular-nums">
                      {spec.percent ? `${Number(value).toFixed(1)}%` : value}
                    </span>
                  </span>
                )}
              />
            }
          />
          <Bar dataKey="value" fill="var(--color-value)" radius={[3, 3, 0, 0]} />
        </BarChart>
      </ChartContainer>
    );
  }

  return (
    <Card className="h-full">
      <CardHeader>
        <CardTitle>Research activity</CardTitle>
        <CardDescription>
          {view === "active"
            ? "Experiment runs in progress over the window."
            : "Share of finished experiment runs that completed."}
        </CardDescription>
        <CardAction>
          <Tabs value={view} onValueChange={(value) => setView(value as ActivityView)}>
            <TabsList aria-label="Chart">
              {(Object.keys(ACTIVITY_VIEWS) as ActivityView[]).map((key) => (
                <TabsTrigger key={key} value={key} className="gap-1.5 px-2.5">
                  <span
                    className="size-2 rounded-full"
                    style={{ background: ACTIVITY_VIEWS[key].color }}
                    aria-hidden="true"
                  />
                  {ACTIVITY_VIEWS[key].label}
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

/** The chart colour of a status, matching the dots of the legend. */
const STATUS_FILL: Record<string, string> = {
  completed: "var(--color-emerald-500)",
  running: "var(--color-sky-500)",
  researching: "var(--color-sky-500)",
  queued: "var(--color-slate-400)",
  awaiting_review: "var(--color-amber-500)",
  paused: "var(--color-amber-300)",
  budget_exceeded: "var(--color-amber-700)",
  failed: "var(--color-rose-500)",
  stopped: "var(--color-zinc-400)",
};
const statusFill = (status: string) => STATUS_FILL[statusKey(status)] ?? STATUS_FILL.stopped;

/** Every run of the window by status: a donut with the total in its middle, then the counts. */
function RunsByStatus({ data, loading }: { data?: AdminOverviewData; loading: boolean }) {
  const found = breakdown(data, "runs_by_status");
  const listed = (found?.items ?? []).filter((item) => item.value > 0);
  const listedTotal = listed.reduce((sum, item) => sum + item.value, 0);
  // The breakdown names the statuses that need a look; stopped runs only reach its total.
  const rest = Math.max(0, (found?.total ?? listedTotal) - listedTotal);
  const items = (rest ? [...listed, { id: "stopped", label: "Stopped & other", value: rest }] : listed)
    .slice()
    .sort((a, b) => b.value - a.value);
  const total = listedTotal + rest;
  const config = Object.fromEntries(
    items.map((item) => [item.id, { label: item.label, color: statusFill(item.id) }]),
  ) satisfies ChartConfig;

  return (
    <Card className="h-full">
      <CardHeader>
        <CardTitle>Runs by status</CardTitle>
        <CardDescription>Runs started in the window.</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-1 flex-col gap-4">
        {loading && <Skeleton className="mx-auto size-44 rounded-full" />}
        {!loading && total === 0 && <p className="text-muted-foreground text-sm">No runs in this window.</p>}
        {!loading && total > 0 && (
          <>
            <div className="relative mx-auto aspect-square w-full max-w-48">
              <ChartContainer config={config} className="aspect-square size-full">
                <PieChart>
                  <ChartTooltip
                    cursor={false}
                    content={<ChartTooltipContent nameKey="id" hideLabel indicator="dot" />}
                  />
                  <Pie
                    data={items.map((item) => ({ ...item, fill: statusFill(item.id) }))}
                    dataKey="value"
                    nameKey="id"
                    innerRadius="62%"
                    outerRadius="100%"
                    paddingAngle={items.length > 1 ? 2 : 0}
                    cornerRadius={3}
                    strokeWidth={0}
                  />
                </PieChart>
              </ChartContainer>
              {/* The total sits in the hole; the chart's own label would not follow the theme's font. */}
              <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
                <span className="font-heading font-semibold text-3xl tabular-nums leading-none">
                  {count.format(total)}
                </span>
                <span className="mt-1 text-muted-foreground text-xs">runs</span>
              </div>
            </div>
            <ul className="flex flex-col gap-2.5">
              {items.map((item) => (
                <li key={item.id} className="flex items-center gap-2.5 text-sm">
                  <span
                    className="size-2.5 rounded-full"
                    style={{ background: statusFill(item.id) }}
                    aria-hidden="true"
                  />
                  <span className="flex-1">{item.label}</span>
                  <span className="font-medium tabular-nums">{count.format(item.value)}</span>
                  <span className="w-10 text-right text-muted-foreground text-xs tabular-nums">
                    {Math.round((item.value / total) * 100)}%
                  </span>
                </li>
              ))}
            </ul>
          </>
        )}
      </CardContent>
    </Card>
  );
}

function RecentRuns({ data, loading }: { data?: AdminOverviewData; loading: boolean }) {
  const runs = data?.recent_runs ?? [];
  return (
    <Card className="h-full">
      <CardHeader className="border-b">
        <CardTitle>Recent experiment runs</CardTitle>
        <CardDescription>The latest runs across all projects.</CardDescription>
      </CardHeader>
      <CardContent className="px-0">
        {loading && (
          <div className="flex flex-col gap-3 px-4 pt-4">
            {["a", "b", "c", "d"].map((key) => (
              <Skeleton key={key} className="h-10 w-full" />
            ))}
          </div>
        )}
        {!loading && runs.length === 0 && (
          <p className="px-4 pt-4 text-muted-foreground text-sm">No research runs in this window.</p>
        )}
        <ul className="divide-y">
          {runs.map((run) => {
            const color = statusColor(run.status);
            return (
              <li key={run.id}>
                <Link
                  href={researchRunUrl(projectRefOf(run.project_id), run.id)}
                  className="flex items-start gap-3 px-4 py-3 outline-none transition-colors hover:bg-muted/40 focus-visible:bg-muted/40"
                >
                  <span className={cn("mt-1.5 size-2 shrink-0 rounded-full", color.dot)} aria-hidden="true" />
                  <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <span className="truncate text-sm" title={run.topic ?? undefined}>
                      {run.topic ?? `Run ${run.id.slice(0, 8)}`}
                    </span>
                    <span className="truncate text-muted-foreground text-xs">
                      {run.project_name}
                      {run.duration_ms !== null && ` · ran ${formatDuration(run.duration_ms)}`}
                    </span>
                  </span>
                  <span className="flex shrink-0 flex-col items-end gap-0.5">
                    <span className={cn("font-medium text-xs capitalize", color.text)}>
                      {run.status.replaceAll("_", " ")}
                    </span>
                    <span className="text-muted-foreground text-xs">{timeAgo(run.created_at)}</span>
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      </CardContent>
    </Card>
  );
}

const USAGE_VIEWS = {
  models: { label: "Tokens by model", key: "token_usage_by_model", unit: "tokens", singular: "token" },
  projects: { label: "Runs by project", key: "runs_by_project", unit: "runs", singular: "run" },
} as const;

type UsageView = keyof typeof USAGE_VIEWS;

const SHARE_RAMP: { light: string; dark: string }[] = [
  { light: "var(--color-sky-600)", dark: "var(--color-sky-600)" },
  { light: "var(--color-sky-500)", dark: "var(--color-sky-500)" },
  { light: "var(--color-sky-400)", dark: "var(--color-sky-400)" },
  { light: "var(--color-sky-300)", dark: "var(--color-sky-300)" },
  { light: "var(--color-sky-200)", dark: "var(--color-sky-200)" },
];
const OTHER_SHADE = { light: "var(--color-zinc-300)", dark: "var(--color-zinc-300)" };

function TopUsage({ data, loading }: { data?: AdminOverviewData; loading: boolean }) {
  const [view, setView] = useState<UsageView>("models");
  const chartId = useId().replaceAll(":", "");
  const spec = USAGE_VIEWS[view];
  const found = breakdown(data, spec.key);
  const listed = (found?.items ?? [])
    .filter((item) => item.value > 0)
    .slice()
    .sort((a, b) => b.value - a.value);
  const listedTotal = listed.reduce((sum, item) => sum + item.value, 0);
  const unlisted = listed.length > 0 ? Math.max(0, (found?.total ?? listedTotal) - listedTotal) : 0;
  const total = listedTotal + unlisted;

  const needsOther = listed.length > 5 || unlisted > 0;
  const head = needsOther ? listed.slice(0, 4) : listed;
  const otherValue = needsOther ? listed.slice(4).reduce((sum, item) => sum + item.value, 0) + unlisted : 0;
  const slices = [
    ...head.map((item, index) => ({
      sliceKey: `slice-${index}`,
      label: item.label,
      value: item.value,
      theme: SHARE_RAMP[index] ?? OTHER_SHADE,
    })),
    ...(otherValue > 0 ? [{ sliceKey: "other", label: "Other", value: otherValue, theme: OTHER_SHADE }] : []),
  ];
  const config = Object.fromEntries(
    slices.map((slice) => [slice.sliceKey, { label: slice.label, theme: slice.theme }]),
  ) satisfies ChartConfig;

  return (
    <Card className="h-full">
      <CardHeader>
        <CardTitle>Where it goes</CardTitle>
        <CardDescription>
          {view === "models" ? "Tokens used by model and role." : "Runs started per project."}
        </CardDescription>
        <CardAction>
          <Tabs value={view} onValueChange={(value) => setView(value as UsageView)}>
            <TabsList aria-label="Breakdown">
              <TabsTrigger value="models" className="px-2.5">
                Models
              </TabsTrigger>
              <TabsTrigger value="projects" className="px-2.5">
                Projects
              </TabsTrigger>
            </TabsList>
          </Tabs>
        </CardAction>
      </CardHeader>
      <CardContent className="flex flex-1 flex-col gap-4" data-chart={`chart-${chartId}`}>
        {loading && <Skeleton className="mx-auto size-44 rounded-full" />}
        {!loading && total === 0 && <p className="text-muted-foreground text-sm">Nothing recorded in this window.</p>}
        {!loading && total > 0 && (
          <>
            <div className="relative mx-auto aspect-square w-full max-w-48">
              <ChartContainer id={chartId} config={config} className="aspect-square size-full">
                <PieChart>
                  <ChartTooltip
                    cursor={false}
                    content={
                      <ChartTooltipContent
                        nameKey="sliceKey"
                        hideLabel
                        formatter={(value, _name, item) => (
                          <>
                            <span
                              className="size-2.5 shrink-0 rounded-[2px]"
                              style={{ background: String(item.payload?.fill ?? "") }}
                              aria-hidden="true"
                            />
                            <span className="flex flex-1 items-center justify-between gap-4 leading-none">
                              <span className="text-muted-foreground">{String(item.payload?.label ?? "")}</span>
                              <span className="font-medium font-mono text-foreground tabular-nums">
                                {view === "models" ? compact.format(Number(value)) : count.format(Number(value))}
                              </span>
                            </span>
                          </>
                        )}
                      />
                    }
                  />
                  <Pie
                    data={slices.map((slice) => ({ ...slice, fill: `var(--color-${slice.sliceKey})` }))}
                    dataKey="value"
                    nameKey="sliceKey"
                    innerRadius="62%"
                    outerRadius="100%"
                    paddingAngle={slices.length > 1 ? 2 : 0}
                    cornerRadius={3}
                    strokeWidth={0}
                  />
                </PieChart>
              </ChartContainer>
              <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
                <span className="font-heading font-semibold text-2xl tabular-nums leading-none">
                  {compact.format(total)}
                </span>
                <span className="mt-1 text-muted-foreground text-xs">{total === 1 ? spec.singular : spec.unit}</span>
              </div>
            </div>
            <ul className="flex flex-col gap-2.5">
              {slices.map((item) => (
                <li key={item.sliceKey} className="flex min-w-0 items-center gap-2.5 text-sm">
                  <span
                    className="size-2.5 shrink-0 rounded-full"
                    style={{ background: `var(--color-${item.sliceKey})` }}
                    aria-hidden="true"
                  />
                  <span className="min-w-0 flex-1 truncate" title={item.label}>
                    {item.label}
                  </span>
                  <span className="shrink-0 font-medium tabular-nums">
                    {view === "models" ? compact.format(item.value) : count.format(item.value)}
                  </span>
                  <span className="w-10 shrink-0 text-right text-muted-foreground text-xs tabular-nums">
                    {Math.round((item.value / total) * 100)}%
                  </span>
                </li>
              ))}
            </ul>
          </>
        )}
      </CardContent>
    </Card>
  );
}

export function OverviewContent({ data, loading, rangeLabel }: Props) {
  const activeProjects = metricValue(data, "active_projects");
  const totalProjects = metricValue(data, "total_projects");
  const runs = metricValue(data, "experiment_runs");
  const previousRuns = data?.metrics.experiment_runs?.previous_value ?? null;
  const success = metricValue(data, "successful_runs_rate");
  const tokens = metricValue(data, "token_usage");
  const reviewQueue = metricValue(data, "review_queue");
  const projectStatuses = (breakdown(data, "projects_by_status")?.items ?? [])
    .filter((item) => item.value > 0)
    .map((item) => `${item.value} ${item.label.toLowerCase()}`)
    .join(" · ");

  // Success reads green when most runs complete, amber when many do not, red when most fail.
  let successTone = "";
  let successIcon: keyof typeof TONE = "muted";
  if (success !== null) {
    successIcon = "emerald";
    if (success < 80) successIcon = "amber";
    if (success < 50) successIcon = "rose";
    successTone = {
      emerald: "text-emerald-600 dark:text-emerald-400",
      amber: "text-amber-600 dark:text-amber-400",
      rose: "text-rose-600 dark:text-rose-400",
      muted: "",
    }[successIcon];
  }

  return (
    <div className="flex flex-col gap-4">
      <NeedsAttention data={data} loading={loading} rangeLabel={rangeLabel} />

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-5">
        <Tile
          label="Projects"
          value={activeProjects === null ? "—" : count.format(activeProjects)}
          detail={
            projectStatuses || (totalProjects === null ? "active now" : `active of ${count.format(totalProjects)}`)
          }
          icon={FolderKanban}
          tone="muted"
          loading={loading}
        />
        <Tile
          label="Experiment runs"
          value={runs === null ? "—" : count.format(runs)}
          detail={previousRuns ? `${rangeLabel} · ${count.format(previousRuns)} before` : rangeLabel}
          icon={FlaskConical}
          tone="muted"
          loading={loading}
        />
        <Tile
          label="Success rate"
          value={success === null ? "—" : `${success.toFixed(1)}%`}
          detail="of finished runs"
          icon={Target}
          tone={successIcon}
          valueClassName={successTone}
          loading={loading}
        />
        <Tile
          label="Tokens used"
          value={tokens === null ? "—" : compact.format(tokens)}
          detail={rangeLabel}
          icon={Coins}
          tone="muted"
          loading={loading}
        />
        <Tile
          label="Review queue"
          value={reviewQueue === null ? "—" : count.format(reviewQueue)}
          detail="waiting for a reviewer"
          icon={MessageSquareMore}
          tone={reviewQueue ? "amber" : "muted"}
          valueClassName={reviewQueue ? "text-amber-600 dark:text-amber-400" : undefined}
          loading={loading}
        />
      </div>

      <div className="grid grid-cols-1 items-stretch gap-4 xl:grid-cols-12">
        <div className="min-w-0 xl:col-span-8">
          <RunActivity data={data} loading={loading} />
        </div>
        <div className="min-w-0 xl:col-span-4">
          <RunsByStatus data={data} loading={loading} />
        </div>
      </div>

      <div className="grid grid-cols-1 items-stretch gap-4 xl:grid-cols-12">
        <div className="min-w-0 xl:col-span-7">
          <RecentRuns data={data} loading={loading} />
        </div>
        <div className="min-w-0 xl:col-span-5">
          <TopUsage data={data} loading={loading} />
        </div>
      </div>
    </div>
  );
}
