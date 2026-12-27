"use client";

import { useCallback, useEffect, useMemo, useState } from "react";

import { cn } from "cn";
import {
  Activity,
  Bot,
  CircleAlert,
  CircleCheck,
  CircleHelp,
  Clock3,
  Gauge,
  type LucideIcon,
  RefreshCw,
  Server,
  TriangleAlert,
  Zap,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { useAdminOverviewQuery, useMonitoringMetrics, useMonitoringServices } from "@/hooks/use-admin-monitoring-query";
import { useApiQuery } from "@/hooks/use-api";
import { adminKeys } from "@/lib/api/query-keys";
import type {
  MonitoringMetricsPoint,
  MonitoringService,
  OverviewMetric,
} from "@/lib/api/services/admin-monitoring-types";
import { fetchAdmin } from "@/lib/api/services/fetch-admin";

import { AdminPageHeader } from "../../_components/admin-primitives";
import { ScreenErrors } from "./screen-errors";
import { SystemHealthChart } from "./system-health-chart";

const REFRESH_MS = 30_000;
const dateTimeFormatter = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
});
const countFormatter = new Intl.NumberFormat("en-US");

/** "active" is work in progress: blue, and no better or worse than healthy. */
type Level = "healthy" | "active" | "warning" | "critical" | "unknown";

const LEVEL: Record<
  Level,
  { label: string; icon: LucideIcon; banner: string; text: string; dot: string; chip: string }
> = {
  healthy: {
    label: "Operational",
    icon: CircleCheck,
    banner: "border-emerald-500/30 bg-emerald-500/10",
    text: "text-emerald-700 dark:text-emerald-300",
    dot: "bg-emerald-500",
    chip: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
  },
  warning: {
    label: "Degraded",
    icon: TriangleAlert,
    banner: "border-amber-500/30 bg-amber-500/10",
    text: "text-amber-700 dark:text-amber-300",
    dot: "bg-amber-500",
    chip: "bg-amber-500/10 text-amber-800 dark:text-amber-300",
  },
  critical: {
    label: "Down",
    icon: CircleAlert,
    banner: "border-rose-500/30 bg-rose-500/10",
    text: "text-rose-700 dark:text-rose-300",
    dot: "bg-rose-500",
    chip: "bg-rose-500/10 text-rose-700 dark:text-rose-300",
  },
  active: {
    label: "Running",
    icon: CircleCheck,
    banner: "border-sky-500/30 bg-sky-500/10",
    text: "text-sky-700 dark:text-sky-300",
    dot: "bg-sky-500",
    chip: "bg-sky-500/10 text-sky-700 dark:text-sky-300",
  },
  unknown: {
    label: "Unknown",
    icon: CircleHelp,
    banner: "border-border bg-muted/40",
    text: "text-muted-foreground",
    dot: "bg-muted-foreground/60",
    chip: "bg-muted text-muted-foreground",
  },
};

const RANK: Record<Level, number> = { unknown: 0, healthy: 1, active: 1, warning: 2, critical: 3 };
const worst = (levels: Level[]) =>
  levels.reduce<Level>((current, level) => (RANK[level] > RANK[current] ? level : current), "unknown");

/** Components the platform has but does not report on yet. */
const NOT_MONITORED = ["Database", "Storage", "Secure sandbox", "Worker queue"];

function measured(metric: OverviewMetric | undefined): number | null {
  return metric?.available && metric.value !== null ? metric.value : null;
}

function elapsed(from: number, now: number) {
  const seconds = Math.max(0, Math.round((now - from) / 1000));
  if (seconds < 60) return `${seconds}s ago`;
  return `${Math.floor(seconds / 60)}m ago`;
}

/** Milliseconds under a second, seconds above: 640 ms, 25.1 s. */
function formatLatency(ms: number) {
  if (ms < 1000) return `${Math.round(ms)} ms`;
  return `${(ms / 1000).toFixed(ms < 10_000 ? 2 : 1)} s`;
}

function latestValue(points: readonly MonitoringMetricsPoint[], key: "cpu_percent" | "memory_percent" | "latency_ms") {
  for (let index = points.length - 1; index >= 0; index -= 1) {
    const value = points[index][key];
    if (value !== null) return value;
  }
  return null;
}

function runsLabel(active: number | null) {
  if (active === null) return undefined;
  return active > 0 ? "Running" : "Idle";
}

function average(values: (number | null)[]) {
  const known = values.filter((value): value is number => value !== null);
  return known.length ? known.reduce((sum, value) => sum + value, 0) / known.length : null;
}

/** Error share to a level: under 1% fine, under 5% degraded, more is an outage. */
function errorLevel(percent: number | null): Level {
  if (percent === null) return "unknown";
  if (percent >= 5) return "critical";
  if (percent >= 1) return "warning";
  return "healthy";
}

/** Colour means something: green fine, amber needs a look, red failing, blue in progress, grey a plain figure. */
const TILE_TONE = {
  muted: "bg-muted text-muted-foreground",
  sky: "bg-sky-500/10 text-sky-600 dark:text-sky-400",
  rose: "bg-rose-500/10 text-rose-600 dark:text-rose-400",
  emerald: "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400",
  amber: "bg-amber-500/10 text-amber-600 dark:text-amber-400",
};

const LEVEL_TONE: Record<Level, keyof typeof TILE_TONE> = {
  healthy: "emerald",
  active: "sky",
  warning: "amber",
  critical: "rose",
  unknown: "muted",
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
  readonly tone: keyof typeof TILE_TONE;
  readonly valueClassName?: string;
  readonly loading: boolean;
}) {
  return (
    <Card size="sm">
      <CardContent className="flex items-start gap-3">
        <span className={cn("flex size-9 shrink-0 items-center justify-center rounded-lg", TILE_TONE[tone])}>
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

function LevelChip({ level, label }: { readonly level: Level; readonly label?: string }) {
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-2 py-0.5 font-medium text-xs",
        LEVEL[level].chip,
      )}
    >
      <span className={cn("size-1.5 rounded-full", LEVEL[level].dot)} aria-hidden="true" />
      {label ?? LEVEL[level].label}
    </span>
  );
}

type ComponentRow = {
  name: string;
  icon: LucideIcon;
  level: Level;
  levelLabel?: string;
  value: string | null;
  detail: string;
  meter?: number | null;
};

export function SystemHealth() {
  const runs = useAdminOverviewQuery({ section: "overview" }, true);
  const services = useMonitoringServices({}, true);
  const platformApi: MonitoringService | undefined =
    services.data?.data.find((service) => service.code === "platform-api") ?? services.data?.data[0];
  const metrics = useMonitoringMetrics(platformApi?.id ?? "", { interval_seconds: 60 }, Boolean(platformApi), 3600);
  const providers = useApiQuery(adminKeys.providerMetrics(), fetchAdmin.getProviderMetrics, { staleTime: 0 });

  const [now, setNow] = useState(() => Date.now());
  const [refreshing, setRefreshing] = useState(false);
  const refetchAll = useCallback(async () => {
    setRefreshing(true);
    await Promise.allSettled([runs.refetch(), services.refetch(), metrics.refetch(), providers.refetch()]);
    setNow(Date.now());
    setRefreshing(false);
  }, [runs, services, metrics, providers]);

  // Refresh the figures while the tab is visible; the elapsed label keeps counting.
  useEffect(() => {
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") void refetchAll();
      else setNow(Date.now());
    }, REFRESH_MS);
    return () => window.clearInterval(timer);
  }, [refetchAll]);

  const updatedAt = Math.max(runs.dataUpdatedAt, services.dataUpdatedAt, metrics.dataUpdatedAt);
  const loading = metrics.isPending;
  const runMetrics = runs.data?.data.metrics;
  const activeRuns = measured(runMetrics?.active_runs);
  const waitingRuns = measured(runMetrics?.waiting_runs);

  const metricsData = metrics.data?.data;
  const points = useMemo(() => metricsData?.points ?? [], [metricsData]);
  const receiving = metricsData?.available === true && points.some((point) => point.request_rate_per_second !== null);
  const recentPoints = points.slice(-15);
  const requestRate = average(recentPoints.map((point) => point.request_rate_per_second));
  const errorRate = average(recentPoints.map((point) => point.error_rate_percent));
  const p95 = latestValue(points, "latency_ms");
  const cpu = latestValue(points, "cpu_percent");
  const memory = latestValue(points, "memory_percent");
  let chartNote = "No requests were observed in this window.";
  if (metrics.isPending) chartNote = "Loading request telemetry…";
  else if (metricsData?.available === false) chartNote = "Request telemetry is incomplete for this window.";

  const providerFailure = providers.data?.failure_rate ?? null;
  let providerLevel: Level = "unknown";
  if (providerFailure !== null) providerLevel = errorLevel(providerFailure * 100);

  // The monitor marks the API unknown until it reports a status; traffic coming in still says it answers.
  let apiLevel: Level = platformApi?.status ?? "unknown";
  if (apiLevel === "unknown" && receiving) apiLevel = worst(["healthy", errorLevel(errorRate)]);

  const alerts = (services.data?.data ?? [])
    .flatMap((service) => service.alerts)
    .sort((a, b) => Date.parse(b.started_at) - Date.parse(a.started_at))
    .slice(0, 5);
  const openAlerts = alerts.filter((alert) => !alert.resolved_at);
  const alertLevel = worst(openAlerts.map((alert) => (alert.severity === "critical" ? "critical" : "warning")));

  const overall = worst([apiLevel, providerLevel, alertLevel]);
  const issues = [
    apiLevel === "warning" || apiLevel === "critical"
      ? `Platform API errors at ${errorRate?.toFixed(2) ?? "—"}%`
      : null,
    providerLevel === "warning" || providerLevel === "critical"
      ? `LLM provider calls failing at ${((providerFailure ?? 0) * 100).toFixed(1)}% today`
      : null,
    openAlerts.length ? `${openAlerts.length} open ${openAlerts.length === 1 ? "alert" : "alerts"}` : null,
  ].filter((issue): issue is string => issue !== null);
  const headline = {
    healthy: "All monitored systems are operational",
    active: "All monitored systems are operational",
    warning: "Some systems are degraded",
    critical: "A system is down",
    unknown: "Status is not reported yet",
  }[overall];
  const BannerIcon = LEVEL[overall].icon;

  const components: ComponentRow[] = [
    {
      name: "Platform API",
      icon: Server,
      level: apiLevel,
      levelLabel: platformApi?.status === "unknown" && receiving ? "Receiving traffic" : undefined,
      value: p95 === null ? null : formatLatency(p95),
      detail: p95 === null ? "Latency not reported" : "p95 latency, latest minute",
    },
    {
      name: "LLM providers",
      icon: Bot,
      level: providerLevel,
      value: providerFailure === null ? null : `${(providerFailure * 100).toFixed(1)}%`,
      detail: providerFailure === null ? "No AI requests today" : "of AI requests failing today",
    },
    {
      name: "Research runs",
      icon: Zap,
      // Running is work in progress (blue); idle is neither good nor bad (grey).
      level: activeRuns ? "active" : "unknown",
      levelLabel: runsLabel(activeRuns),
      value: activeRuns === null ? null : `${countFormatter.format(activeRuns)} active`,
      detail: waitingRuns === null ? "Not reported" : `${countFormatter.format(waitingRuns)} waiting for a person`,
    },
    ...(cpu === null
      ? []
      : [
          {
            name: "CPU",
            icon: Gauge,
            level: "healthy" as Level,
            value: `${Math.round(cpu)}%`,
            detail: "API process",
            meter: cpu,
          },
        ]),
    ...(memory === null
      ? []
      : [
          {
            name: "Memory",
            icon: Gauge,
            level: "healthy" as Level,
            value: `${Math.round(memory)}%`,
            detail: "API process",
            meter: memory,
          },
        ]),
  ];
  const notMonitored = [...NOT_MONITORED, ...(cpu === null ? ["CPU"] : []), ...(memory === null ? ["Memory"] : [])];

  return (
    <div className="flex flex-col gap-6">
      <AdminPageHeader
        eyebrow="Operations"
        title="System Health"
        description="Monitor the platform API, model providers and research runs."
        actions={
          <div className="flex items-center gap-3">
            <span className="text-muted-foreground text-xs">
              {updatedAt ? `Updated ${elapsed(updatedAt, now)}` : "Not updated yet"}
            </span>
            <Button size="sm" variant="outline" disabled={refreshing} onClick={() => void refetchAll()}>
              {refreshing ? <Spinner data-icon="inline-start" /> : <RefreshCw data-icon="inline-start" />}
              Refresh status
            </Button>
          </div>
        }
      />

      {/* The one line to read first: the worst state across what is monitored, and why. */}
      <div
        className={cn("flex flex-wrap items-center gap-3 rounded-xl border px-4 py-3", LEVEL[overall].banner)}
        role="status"
      >
        <span className="relative flex size-2.5 shrink-0" aria-hidden="true">
          {overall !== "unknown" && (
            <span
              className={cn(
                "absolute inline-flex size-full animate-ping rounded-full opacity-60 motion-reduce:hidden",
                LEVEL[overall].dot,
              )}
            />
          )}
          <span className={cn("relative inline-flex size-2.5 rounded-full", LEVEL[overall].dot)} />
        </span>
        <BannerIcon className={cn("size-4 shrink-0", LEVEL[overall].text)} aria-hidden="true" />
        <span className={cn("font-medium text-sm", LEVEL[overall].text)}>{headline}</span>
        {issues.length > 0 && <span className="text-muted-foreground text-sm">· {issues.join(" · ")}</span>}
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-5">
        <Tile
          label="API latency"
          value={p95 === null ? "—" : formatLatency(p95)}
          detail="p95 · latest minute"
          icon={Gauge}
          tone="muted"
          loading={loading}
        />
        <Tile
          label="Error rate"
          value={errorRate === null ? "—" : `${errorRate.toFixed(2)}%`}
          detail="failed requests · last 15 min"
          icon={CircleAlert}
          tone={LEVEL_TONE[errorLevel(errorRate)]}
          valueClassName={errorRate === null ? undefined : LEVEL[errorLevel(errorRate)].text}
          loading={loading}
        />
        <Tile
          label="Request rate"
          value={requestRate === null ? "—" : `${requestRate.toFixed(1)} req/s`}
          detail="average · last 15 min"
          icon={Activity}
          tone="muted"
          loading={loading}
        />
        <Tile
          label="Active runs"
          value={activeRuns === null ? "—" : countFormatter.format(activeRuns)}
          detail="an agent is working now"
          icon={Zap}
          tone={activeRuns ? "sky" : "muted"}
          loading={runs.isPending}
        />
        <Tile
          label="Waiting runs"
          value={waitingRuns === null ? "—" : countFormatter.format(waitingRuns)}
          detail="need a person's decision"
          icon={Clock3}
          tone="muted"
          loading={runs.isPending}
        />
      </div>

      <div className="grid grid-cols-1 items-stretch gap-4 xl:grid-cols-12">
        <div className="min-w-0 xl:col-span-8">
          <SystemHealthChart points={points} loading={loading} emptyText={chartNote} />
        </div>
        <div className="min-w-0 xl:col-span-4">
          <Card className="h-full">
            <CardHeader className="border-b">
              <CardTitle>Components</CardTitle>
              <CardDescription>What the platform reports on now.</CardDescription>
            </CardHeader>
            <CardContent className="flex flex-1 flex-col pt-0">
              <ul className="divide-y">
                {components.map((row) => (
                  <li key={row.name} className="flex flex-col gap-2 py-3">
                    <div className="flex items-center gap-3">
                      <span
                        className={cn(
                          "flex size-8 shrink-0 items-center justify-center rounded-lg",
                          LEVEL[row.level].chip,
                        )}
                      >
                        <row.icon className="size-4" aria-hidden="true" />
                      </span>
                      <div className="flex min-w-0 flex-1 flex-col">
                        <span className="font-medium text-sm">{row.name}</span>
                        <span className="truncate text-muted-foreground text-xs">
                          {row.value && <span className="font-medium text-foreground tabular-nums">{row.value} </span>}
                          {row.detail}
                        </span>
                      </div>
                      <LevelChip level={row.level} label={row.levelLabel} />
                    </div>
                    {row.meter != null && (
                      <div className="h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden="true">
                        <div
                          className={cn("h-full rounded-full", row.meter >= 85 ? "bg-rose-500" : "bg-primary")}
                          style={{ width: `${Math.min(100, row.meter)}%` }}
                        />
                      </div>
                    )}
                  </li>
                ))}
              </ul>
              <div className="mt-auto border-t pt-3">
                <p className="mb-2 text-muted-foreground text-xs">Not monitored yet</p>
                <div className="flex flex-wrap gap-1.5">
                  {notMonitored.map((name) => (
                    <span
                      key={name}
                      className="rounded-md border border-dashed px-2 py-0.5 text-muted-foreground text-xs"
                    >
                      {name}
                    </span>
                  ))}
                </div>
              </div>
            </CardContent>
          </Card>
        </div>
      </div>

      <ScreenErrors />

      <Card>
        <CardHeader className="border-b">
          <CardTitle>Recent incidents</CardTitle>
          <CardDescription>Alerts raised by the platform monitor, newest first.</CardDescription>
        </CardHeader>
        <CardContent className="pt-4">
          {alerts.length === 0 ? (
            <div className="flex items-center gap-3 text-sm">
              <span className="flex size-8 items-center justify-center rounded-lg bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
                <CircleCheck className="size-4" aria-hidden="true" />
              </span>
              <span className="text-muted-foreground">
                {services.isPending ? "Loading alerts…" : "No alerts have been raised."}
              </span>
            </div>
          ) : (
            <ul className="flex flex-col gap-2">
              {alerts.map((alert) => {
                const level: Level = alert.severity === "critical" ? "critical" : "warning";
                return (
                  <li
                    key={alert.id}
                    className={cn(
                      "flex items-start gap-3 rounded-lg border-l-4 bg-muted/30 p-3",
                      level === "critical" ? "border-l-rose-500" : "border-l-amber-500",
                    )}
                  >
                    <div className="min-w-0 flex-1">
                      <p className="font-medium text-sm">{alert.message}</p>
                      <p className="mt-1 text-muted-foreground text-xs">
                        {dateTimeFormatter.format(Date.parse(alert.started_at))}
                      </p>
                    </div>
                    {alert.resolved_at ? (
                      <LevelChip level="healthy" label="Resolved" />
                    ) : (
                      <LevelChip level={level} label={level === "critical" ? "Critical · open" : "Warning · open"} />
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
