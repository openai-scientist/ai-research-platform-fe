"use client";

import Link from "next/link";

import { Bot, Coins, FolderKanban, type LucideIcon, Users } from "lucide-react";

import { Skeleton } from "@/components/ui/skeleton";
import { useUsersQuery } from "@/hooks/use-admin-query";
import { useApiQuery } from "@/hooks/use-api";
import { adminKeys } from "@/lib/api/query-keys";
import type { AdminOverviewData } from "@/lib/api/services/admin-monitoring-types";
import { fetchAdmin, UserStatus } from "@/lib/api/services/fetch-admin";

import { changeText } from "./overview-model";

const compact = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 });
const count = new Intl.NumberFormat("en-US");

function Kpi({
  label,
  value,
  detail,
  href,
  icon: Icon,
  loading,
}: {
  readonly label: string;
  readonly value: string;
  readonly detail: string;
  readonly href: string;
  readonly icon: LucideIcon;
  readonly loading: boolean;
}) {
  return (
    <Link
      href={href}
      className="flex min-w-0 flex-col gap-1 bg-card p-4 outline-none transition-colors hover:bg-muted/50 focus-visible:bg-muted/50"
    >
      <span className="flex items-center gap-1.5 text-muted-foreground text-xs">
        <Icon className="size-3.5 shrink-0" aria-hidden="true" />
        {label}
      </span>
      {loading ? (
        <>
          <Skeleton className="my-1 h-7 w-20" />
          <Skeleton className="h-3.5 w-28" />
        </>
      ) : (
        <>
          <span className="font-heading font-semibold text-2xl tabular-nums leading-tight">{value}</span>
          <span className="text-muted-foreground text-xs leading-snug">{detail}</span>
        </>
      )}
    </Link>
  );
}

function metricValue(data: AdminOverviewData | undefined, key: string) {
  const metric = data?.metrics[key];
  return metric?.available && metric.value !== null ? metric.value : null;
}

function requestsDetail(failure: number | null | undefined, latency: number | null | undefined) {
  if (failure === null || failure === undefined) return "None yet today (UTC)";
  const answered = `${Math.round((1 - failure) * 100)}% answered`;
  return latency ? `${answered} · ${(latency / 1000).toFixed(1)} s on average` : answered;
}

/** The four figures of the platform; each opens the screen that explains it. */
export function OverviewKpis({
  data,
  loading,
  enabled,
  period,
}: {
  readonly data?: AdminOverviewData;
  readonly loading: boolean;
  readonly enabled: boolean;
  /** The chosen range as a noun: "4 weeks". */
  readonly period: string;
}) {
  const users = useUsersQuery({ limit: 1, offset: 0 }, { enabled });
  const suspended = useUsersQuery({ limit: 1, offset: 0, status: UserStatus.Suspended }, { enabled });
  const metrics = useApiQuery(adminKeys.providerMetrics(), fetchAdmin.getProviderMetrics, { enabled, staleTime: 0 });

  const tokens = metricValue(data, "token_usage");
  const projects = metricValue(data, "total_projects");
  const archived = metricValue(data, "archived_projects") ?? 0;
  const statuses = (data?.breakdowns.find((item) => item.key === "projects_by_status")?.items ?? [])
    .filter((item) => item.value > 0)
    .toSorted((a, b) => b.value - a.value)
    .map((item) => `${count.format(item.value)} ${item.label.toLowerCase()}`);
  const userTotal = users.data?.meta.pagination?.total ?? null;
  const suspendedTotal = suspended.data?.meta.pagination?.total ?? 0;
  // The backend answers null on a day without a request.
  const requests = metrics.data ? (metrics.data.requests_today ?? 0) : null;

  return (
    <div className="grid grid-cols-2 gap-px overflow-hidden rounded-xl bg-border ring-1 ring-foreground/10 xl:grid-cols-4">
      <Kpi
        label="Tokens used"
        value={tokens === null ? "—" : compact.format(tokens)}
        detail={changeText(tokens, data?.metrics.token_usage?.previous_value, period) ?? "In this range"}
        href="/admin/usage"
        icon={Coins}
        loading={loading}
      />
      <Kpi
        label="AI requests today"
        value={requests === null ? "—" : count.format(requests)}
        detail={requestsDetail(metrics.data?.failure_rate, metrics.data?.average_latency_ms)}
        href="/admin/providers"
        icon={Bot}
        loading={!enabled || metrics.isPending}
      />
      <Kpi
        label="Projects"
        value={projects === null ? "—" : count.format(projects)}
        detail={statuses.join(" · ") || (archived > 0 ? "All archived" : "None yet")}
        href="/admin/projects"
        icon={FolderKanban}
        loading={loading}
      />
      <Kpi
        label="Users"
        value={userTotal === null ? "—" : count.format(userTotal)}
        detail={suspendedTotal > 0 ? `${count.format(suspendedTotal)} suspended` : "None suspended"}
        href="/admin/users"
        icon={Users}
        loading={!enabled || users.isPending}
      />
    </div>
  );
}
