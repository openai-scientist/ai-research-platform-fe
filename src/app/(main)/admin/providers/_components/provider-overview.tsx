"use client";

import { useId } from "react";

import { cn } from "cn";
import { Pie, PieChart } from "recharts";

import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { type ChartConfig, ChartContainer, ChartTooltip, ChartTooltipContent } from "@/components/ui/chart";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { Skeleton } from "@/components/ui/skeleton";
import type { ModelProfiles, ProviderMetrics } from "@/lib/api/services/fetch-admin";

import { RUN_MODEL_DETAILS, RUN_MODEL_ROLES, useRunModelProfiles } from "../../_components/run-models";
import { TrafficChart } from "./provider-charts";
import {
  compactFormatter,
  countFormatter,
  DAY_MS,
  dayFormatter,
  formatLatency,
  reliabilitySeries,
  telemetryNote,
  useProviderMetrics,
} from "./provider-data";

/** Colour means something: green fine, amber needs a look, red failing; a plain figure stays default. */
type Tone = "default" | "emerald" | "amber" | "rose";

const toneClass: Record<Tone, string> = {
  default: "text-foreground",
  emerald: "text-emerald-600 dark:text-emerald-400",
  amber: "text-amber-600 dark:text-amber-400",
  rose: "text-rose-600 dark:text-rose-400",
};

type Kpi = { label: string; value: string; caption: string; tone: Tone };

function KpiTile({ label, value, caption, tone, loading }: Kpi & { readonly loading: boolean }) {
  return (
    <Card size="sm" className="items-center text-center">
      <CardContent className="flex flex-col items-center gap-1">
        <span className="font-medium text-muted-foreground text-xs uppercase tracking-wide">{label}</span>
        {loading ? (
          <Skeleton className="my-1 h-7 w-16" />
        ) : (
          <span className={cn("font-heading font-semibold text-2xl tabular-nums leading-tight", toneClass[tone])}>
            {value}
          </span>
        )}
        <span className="text-muted-foreground text-xs">{caption}</span>
      </CardContent>
    </Card>
  );
}

function successTone(rate: number): Tone {
  if (rate >= 0.98) return "emerald";
  if (rate >= 0.9) return "amber";
  return "rose";
}

function DailyLog({
  metrics,
  loading,
  emptyText,
}: {
  readonly metrics: ProviderMetrics | null | undefined;
  readonly loading: boolean;
  readonly emptyText: string;
}) {
  const rows = reliabilitySeries(metrics)
    .filter((point): point is typeof point & { requests: number } => point.requests !== null)
    .reverse();
  const peak = Math.max(1, ...rows.map((row) => row.requests));
  const today = metrics ? Math.floor(Date.parse(metrics.through) / DAY_MS) * DAY_MS : 0;

  return (
    <Card className="h-full">
      <CardHeader className="border-b">
        <CardTitle>Daily log</CardTitle>
        <CardDescription>AI requests and success rate per day (UTC), newest first.</CardDescription>
      </CardHeader>
      <CardContent className="flex min-h-0 flex-1 flex-col pt-0">
        {loading && (
          <div className="flex flex-col gap-2 pt-4" role="status" aria-label="Loading daily log">
            {["a", "b", "c", "d"].map((key) => (
              <Skeleton key={key} className="h-7 w-full" />
            ))}
          </div>
        )}
        {!loading && rows.length === 0 && (
          <Empty className="mt-4 flex-1 border border-dashed">
            <EmptyHeader>
              <EmptyDescription>{emptyText}</EmptyDescription>
            </EmptyHeader>
          </Empty>
        )}
        {!loading && rows.length > 0 && (
          <div className="-mx-4 flex min-h-0 flex-1 flex-col">
            <div className="grid grid-cols-[4.5rem_minmax(0,1fr)_4rem_4rem] gap-3 border-b bg-muted/40 px-4 py-1.5 font-medium text-muted-foreground text-xs">
              <span>Day</span>
              <span>
                <span className="sr-only">Share of the busiest day</span>
              </span>
              <span className="text-right">Requests</span>
              <span className="text-right">Success</span>
            </div>
            <ul className="max-h-72 overflow-y-auto">
              {rows.map((row) => (
                <li
                  key={row.day}
                  className="grid grid-cols-[4.5rem_minmax(0,1fr)_4rem_4rem] items-center gap-3 border-b px-4 py-2 text-sm last:border-b-0"
                >
                  <span className="text-xs">{row.day === today ? "Today" : dayFormatter.format(row.day)}</span>
                  <span className="h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden="true">
                    <span
                      className="block h-full rounded-full bg-sky-500"
                      style={{ width: `${(row.requests / peak) * 100}%` }}
                    />
                  </span>
                  <span className="text-right font-medium tabular-nums">{countFormatter.format(row.requests)}</span>
                  <span
                    className={cn(
                      "text-right text-xs tabular-nums",
                      row.successRate === null
                        ? "text-muted-foreground"
                        : toneClass[successTone(row.successRate / 100)],
                    )}
                  >
                    {row.successRate === null ? "—" : `${row.successRate}%`}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

const SHARE_RAMP: { light: string; dark: string }[] = [
  { light: "var(--color-sky-600)", dark: "var(--color-sky-600)" },
  { light: "var(--color-sky-500)", dark: "var(--color-sky-500)" },
  { light: "var(--color-sky-400)", dark: "var(--color-sky-400)" },
  { light: "var(--color-sky-300)", dark: "var(--color-sky-300)" },
  { light: "var(--color-sky-200)", dark: "var(--color-sky-200)" },
];
const OTHER_SHADE = { light: "var(--color-zinc-300)", dark: "var(--color-zinc-300)" };

function ProviderCard({
  profiles,
  metrics,
  loading,
}: {
  readonly profiles: ModelProfiles | undefined;
  readonly metrics: ProviderMetrics | null | undefined;
  readonly loading: boolean;
}) {
  const chartId = useId().replaceAll(":", "");
  const urls = [
    ...new Set(RUN_MODEL_ROLES.map((role) => profiles?.[role]?.base_url).filter((url): url is string => Boolean(url))),
  ];
  const serving = (metrics?.requests_today ?? 0) > 0;
  // Two weeks, so a day without a request yet still shows which models do the work.
  const calls = new Map(
    (metrics?.window?.by_model ?? metrics?.by_model ?? []).map((item) => [item.label, item.requests]),
  );
  const total = [...calls.values()].reduce((sum, value) => sum + value, 0);

  // Roles that share a model share its row: the requests are counted by model, not by role.
  const roleRows: {
    key: string;
    label: string;
    model: string | null;
    missingKey: boolean;
    requests: number;
    folded: boolean;
  }[] = [];
  for (const role of RUN_MODEL_ROLES) {
    const profile = profiles?.[role];
    const model = profile?.model ?? null;
    const label = RUN_MODEL_DETAILS[role].title.replace(" model", "");
    const missingKey = Boolean(profile) && !profile?.has_api_key;
    const shared = model === null ? undefined : roleRows.find((row) => row.model === model);
    if (shared) {
      shared.label = `${shared.label}, ${label}`;
      shared.missingKey ||= missingKey;
    } else {
      roleRows.push({
        key: role,
        label,
        model,
        missingKey,
        requests: model ? (calls.get(model) ?? 0) : 0,
        folded: false,
      });
    }
  }
  const countedModels = new Set(roleRows.map((row) => row.model));
  const extraModels = [...calls.entries()]
    .filter(([model, requests]) => !countedModels.has(model) && requests > 0)
    .sort((a, b) => b[1] - a[1]);

  // At most 5 slices across the 2 roles and any other models called.
  const foldExtras = extraModels.length > 3;
  const headExtras = foldExtras ? extraModels.slice(0, 2) : extraModels;
  const foldedExtras = foldExtras ? extraModels.slice(2) : [];
  const foldedRequests = foldedExtras.reduce((sum, [, requests]) => sum + requests, 0);

  const baseRows = [
    ...roleRows,
    ...headExtras.map(([model, requests]) => ({
      key: `model-${model}`,
      label: "Other",
      model,
      missingKey: false,
      requests,
      folded: false,
    })),
    ...(foldedRequests > 0
      ? [
          {
            key: "other",
            label: "Other",
            model: `${foldedExtras.length} models`,
            missingKey: false,
            requests: foldedRequests,
            folded: true,
          },
        ]
      : []),
  ];

  // Assign the blue ramp in descending request order so the busiest model gets the primary shade.
  const rankedActive = baseRows
    .filter((row) => row.requests > 0)
    .slice()
    .sort((a, b) => {
      if (a.folded !== b.folded) return a.folded ? 1 : -1;
      return b.requests - a.requests;
    });
  const sliceByRowKey = new Map(
    rankedActive.map((row, index) => [
      row.key,
      {
        sliceKey: row.folded ? "other" : `slice-${index}`,
        label: row.folded ? "Other" : (row.model ?? row.label),
        value: row.requests,
        theme: row.folded ? OTHER_SHADE : (SHARE_RAMP[index] ?? OTHER_SHADE),
      },
    ]),
  );
  const slices = [...sliceByRowKey.values()];
  const config = Object.fromEntries(
    slices.map((slice) => [slice.sliceKey, { label: slice.label, theme: slice.theme }]),
  ) satisfies ChartConfig;

  return (
    <Card className="h-full">
      <CardHeader>
        <CardTitle>Provider</CardTitle>
        {!loading && urls.length > 0 && (
          <CardDescription className="truncate font-mono text-xs" title={urls.join(", ")}>
            {urls.join(" · ")}
          </CardDescription>
        )}
        {!loading && urls.length > 0 && (
          <CardAction>
            <span
              className={cn(
                "flex items-center gap-1.5 rounded-full px-2 py-0.5 font-medium text-xs",
                serving ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300" : "bg-muted text-muted-foreground",
              )}
            >
              <span
                className={cn("size-1.5 rounded-full", serving ? "bg-emerald-500" : "bg-muted-foreground")}
                aria-hidden="true"
              />
              {serving ? "Serving" : "Idle today"}
            </span>
          </CardAction>
        )}
      </CardHeader>
      <CardContent className="flex flex-1 flex-col">
        {loading && <Skeleton role="status" aria-label="Loading provider" className="h-24 w-full" />}
        {!loading && urls.length === 0 && (
          <Empty className="flex-1 border border-dashed">
            <EmptyHeader>
              <EmptyTitle>No provider yet</EmptyTitle>
              <EmptyDescription>Configure the Stage and Review models under Connections.</EmptyDescription>
            </EmptyHeader>
          </Empty>
        )}
        {!loading && urls.length > 0 && total === 0 && (
          <div className="-mx-4">
            <div className="flex items-center gap-3 border-y bg-muted/40 px-4 py-1.5 font-medium text-muted-foreground text-xs">
              <span className="w-24 shrink-0">Role</span>
              <span className="flex-1">Model</span>
              <span>Requests</span>
            </div>
            <ul>
              {baseRows.map((row) => (
                <li key={row.key} className="flex items-center gap-3 border-b px-4 py-2.5 text-sm last:border-b-0">
                  <span className="w-24 shrink-0 text-muted-foreground text-xs">{row.label}</span>
                  <span className="min-w-0 flex-1 truncate font-mono" title={row.model ?? undefined}>
                    {row.model ?? (
                      <span className="font-sans text-muted-foreground">
                        {row.key === "explore" ? "Uses Stage model" : "Not configured"}
                      </span>
                    )}
                  </span>
                  {row.missingKey && (
                    <span className="shrink-0 text-amber-700 text-xs dark:text-amber-400">No key</span>
                  )}
                  <span className="shrink-0 text-right tabular-nums">{countFormatter.format(row.requests)}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
        {!loading && urls.length > 0 && total > 0 && (
          <div className="flex flex-1 flex-col items-center gap-5 sm:flex-row" data-chart={`chart-${chartId}`}>
            <div className="relative aspect-square w-full max-w-40 shrink-0">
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
                                {countFormatter.format(Number(value))}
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
                <span className="font-heading font-semibold text-xl tabular-nums leading-none">
                  {compactFormatter.format(total)}
                </span>
                <span className="mt-1 text-muted-foreground text-xs">{total === 1 ? "request" : "requests"}</span>
              </div>
            </div>
            <ul className="w-full min-w-0 flex-1 divide-y">
              {baseRows.map((row) => {
                const slice = sliceByRowKey.get(row.key);
                return (
                  <li key={row.key} className="flex items-center gap-2.5 py-2.5 text-sm first:pt-0 last:pb-0">
                    <span
                      className={cn("size-2.5 shrink-0 rounded-full", !slice && "bg-muted-foreground/30")}
                      style={slice ? { background: `var(--color-${slice.sliceKey})` } : undefined}
                      aria-hidden="true"
                    />
                    <span className="flex min-w-0 flex-1 flex-col">
                      <span
                        className={cn("truncate", row.folded || !row.model ? "font-sans" : "font-mono")}
                        title={row.model ?? undefined}
                      >
                        {row.folded
                          ? "Other"
                          : (row.model ?? (
                              <span className="text-muted-foreground">
                                {row.key === "explore" ? "Uses Stage model" : "Not configured"}
                              </span>
                            ))}
                      </span>
                      <span className="flex items-center gap-1.5 text-muted-foreground text-xs">
                        <span>{row.folded ? row.model : row.label}</span>
                        {row.missingKey && <span className="text-amber-700 dark:text-amber-400">· No key</span>}
                      </span>
                    </span>
                    <span className="shrink-0 text-right tabular-nums">
                      <span className="font-medium">{countFormatter.format(row.requests)}</span>
                      <span className="ml-1.5 inline-block w-9 text-right text-muted-foreground text-xs">
                        {Math.round((row.requests / total) * 100)}%
                      </span>
                    </span>
                  </li>
                );
              })}
            </ul>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

export function ProviderOverview() {
  const models = useRunModelProfiles();
  const metricsQuery = useProviderMetrics();
  const metrics = metricsQuery.data;
  const note = telemetryNote(metricsQuery);
  const metricsLoading = metricsQuery.isPending;
  const profiles = Object.values(models.data ?? {}).filter((profile) => profile !== null);
  const ready = profiles.filter((profile) => profile.has_api_key).length;
  const requiredReady = Boolean(models.data?.stage?.has_api_key && models.data?.review?.has_api_key);
  const total = metrics?.window;
  const failureRate = total?.requests ? total.failed / total.requests : null;
  // The backend answers null on a day without a request; only a missing answer leaves the figure open.
  const requestsToday = metrics ? (metrics.requests_today ?? 0) : null;

  const kpis: (Kpi & { loading: boolean })[] = [
    {
      label: "Requests",
      value: total ? countFormatter.format(total.requests) : "—",
      caption: `Last 14 days · ${countFormatter.format(requestsToday ?? 0)} today`,
      tone: "default",
      loading: metricsLoading,
    },
    {
      label: "Success rate",
      value: failureRate == null ? "—" : `${((1 - failureRate) * 100).toFixed(1)}%`,
      caption: failureRate == null ? "No requests yet" : "Last 14 days",
      tone: failureRate == null ? "default" : successTone(1 - failureRate),
      loading: metricsLoading,
    },
    {
      label: "Failed",
      value: total ? countFormatter.format(total.failed) : "—",
      caption: "Provider did not answer",
      tone: failureRate ? "rose" : "default",
      loading: metricsLoading,
    },
    {
      label: "Avg latency",
      value: total?.average_latency_ms == null ? "—" : formatLatency(total.average_latency_ms),
      caption: total?.average_latency_ms == null ? "No requests yet" : "Per request, last 14 days",
      tone: "default",
      loading: metricsLoading,
    },
    {
      label: "Model roles ready",
      value: `${ready} / ${RUN_MODEL_ROLES.length}`,
      caption: "Saved with a key",
      tone: requiredReady ? "emerald" : "amber",
      loading: models.isPending,
    },
  ];

  return (
    <div className="flex min-w-0 flex-col gap-4">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5 [&>*:last-child]:col-span-2 sm:[&>*:last-child]:col-span-1">
        {kpis.map((kpi) => (
          <KpiTile key={kpi.label} {...kpi} />
        ))}
      </div>
      <div className="grid grid-cols-1 items-stretch gap-4 lg:grid-cols-12">
        <div className="min-w-0 lg:col-span-7">
          <ProviderCard profiles={models.data} metrics={metrics} loading={models.isPending} />
        </div>
        <div className="min-w-0 lg:col-span-5">
          <DailyLog metrics={metrics} loading={metricsLoading} emptyText={note} />
        </div>
      </div>
      <TrafficChart metrics={metrics} loading={metricsLoading} emptyText={note} />
    </div>
  );
}
