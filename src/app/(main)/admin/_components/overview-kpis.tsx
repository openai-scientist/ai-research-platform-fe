"use client";

import Link from "next/link";

import { Activity, Coins, FolderKanban, type LucideIcon, Users } from "lucide-react";

import { Skeleton } from "@/components/ui/skeleton";
import { useUsersQuery } from "@/hooks/use-admin-query";
import type { AdminOverviewData } from "@/lib/api/services/admin-monitoring-types";
import { UserStatus } from "@/lib/api/services/fetch-admin";

import { changeText, stageCounts } from "./overview-model";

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

function openDetail(working: number, waiting: number) {
  if (working + waiting === 0) return "Nothing is open";
  if (working === 0) return "All wait for a person";
  return waiting === 0 ? "All are working" : `${count.format(working)} working · ${count.format(waiting)} waiting`;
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

  const tokens = metricValue(data, "token_usage");
  const projects = metricValue(data, "total_projects");
  const archived = metricValue(data, "archived_projects") ?? 0;
  const userTotal = users.data?.meta.pagination?.total ?? null;
  const suspendedTotal = suspended.data?.meta.pagination?.total ?? 0;
  const stages = stageCounts(data);
  const working = stages?.reduce((sum, stage) => sum + stage.working, 0) ?? 0;
  const waiting = stages?.reduce((sum, stage) => sum + stage.waiting, 0) ?? 0;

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
        label="Open runs"
        value={stages ? count.format(working + waiting) : "—"}
        detail={stages ? openDetail(working, waiting) : "Not available"}
        href="/admin/projects"
        icon={Activity}
        loading={loading}
      />
      <Kpi
        label="Projects"
        value={projects === null ? "—" : count.format(projects)}
        detail={archived > 0 ? `${count.format(archived)} archived` : "None archived"}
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
