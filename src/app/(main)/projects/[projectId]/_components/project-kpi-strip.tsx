import type { ReactNode } from "react";

import Link from "next/link";

import { cn } from "cn";
import { Database, FlaskConical, type LucideIcon, TriangleAlert, Zap } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Card, CardAction, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import type { SpendingUsage } from "@/lib/api/services/fetch-workspace-settings";

import type { ProjectDashboard } from "./project-dashboard-data";
import { usageBarClass } from "./usage-tone";

type Segment = { label: string; value: number; className: string; emphasize?: boolean };

const compact = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 });

function SegmentBar({ segments }: { readonly segments: readonly Segment[] }) {
  const total = segments.reduce((sum, segment) => sum + segment.value, 0);

  return (
    <div className="flex flex-col gap-2">
      <div className="flex h-1.5 gap-0.5 overflow-hidden rounded-full bg-muted" aria-hidden="true">
        {total > 0 &&
          segments
            .filter((segment) => segment.value > 0)
            .map((segment) => (
              <div
                key={segment.label}
                className={cn("h-full", segment.className)}
                style={{ width: `${(segment.value / total) * 100}%` }}
              />
            ))}
      </div>
      <ul className="flex flex-wrap gap-x-3 gap-y-1 text-muted-foreground text-xs">
        {segments.map((segment) => (
          <li key={segment.label} className="flex items-center gap-1.5">
            <span aria-hidden="true" className={cn("size-1.5 shrink-0 rounded-full", segment.className)} />
            <span
              className={cn(
                "font-medium text-foreground tabular-nums",
                segment.emphasize && segment.value > 0 && "text-destructive",
              )}
            >
              {segment.value}
            </span>
            {segment.label}
          </li>
        ))}
      </ul>
    </div>
  );
}

function KpiCell({
  badge,
  children,
  href,
  icon: Icon,
  label,
  tone,
  unit,
  value,
  valueClassName,
}: {
  readonly badge?: ReactNode;
  readonly children: ReactNode;
  /** The page the cell summarises; the whole cell opens it. */
  readonly href?: string;
  readonly icon: LucideIcon;
  readonly label: string;
  /** Colour classes of the icon tile. */
  readonly tone: string;
  readonly unit?: string;
  readonly value: string;
  readonly valueClassName?: string;
}) {
  return (
    <Card className={cn("relative", href && "transition-colors hover:bg-muted/40")}>
      {href && (
        <Link
          prefetch={false}
          href={href}
          aria-label={`Open ${label}`}
          className="absolute inset-0 z-10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
        />
      )}
      <CardHeader className="min-h-7 items-center rounded-none">
        <CardTitle className="flex items-center gap-2 font-normal text-muted-foreground text-sm">
          <span className={cn("flex size-6 shrink-0 items-center justify-center rounded-md", tone)}>
            <Icon className="size-3.5" aria-hidden="true" />
          </span>
          {label}
        </CardTitle>
        {badge && <CardAction>{badge}</CardAction>}
      </CardHeader>
      <CardContent className="flex flex-1 flex-col justify-between gap-4">
        <p className={cn("text-3xl tabular-nums leading-none tracking-tight", valueClassName)}>
          {value}
          {unit && <span className="ml-1 text-base text-muted-foreground">{unit}</span>}
        </p>
        {children}
      </CardContent>
    </Card>
  );
}

/** Green from 70 %, amber from 30 %, red below: a rate of 0 must not look like good news. */
function successClassName(rate: number) {
  if (rate >= 70) return "bg-emerald-500/12 text-emerald-700 dark:text-emerald-300";
  if (rate >= 30) return "bg-amber-500/15 text-amber-800 dark:text-amber-300";
  return "bg-destructive/10 text-destructive";
}

/** Red when the latest run failed, amber while something waits on someone, grey when nothing does. */
function attentionTone(total: number, blocking: number) {
  if (blocking > 0) return "bg-destructive/10 text-destructive";
  if (total > 0) return "bg-amber-500/15 text-amber-800 dark:text-amber-300";
  return "bg-muted text-muted-foreground";
}

function spendingBadge(spending: SpendingUsage | null | undefined) {
  const status = spending?.budget?.status;
  if (status === "exceeded") return <Badge className="bg-destructive/10 text-destructive">Over limit</Badge>;
  if (status === "warning") {
    return <Badge className="bg-amber-500/15 text-amber-800 dark:text-amber-300">Near limit</Badge>;
  }
  return undefined;
}

export function ProjectKpiStrip({
  baseUrl,
  canOpenSettings,
  dashboard,
  datasets,
  spending,
}: {
  readonly baseUrl: string;
  /** Only a project manager reaches the settings, so only they get the link to Spending. */
  readonly canOpenSettings: boolean;
  readonly dashboard: ProjectDashboard;
  /** Null while the datasets are not known. */
  readonly datasets: { total: number; ready: number } | null;
  /** Undefined while loading, null when the Platform cannot say. */
  readonly spending: SpendingUsage | null | undefined;
}) {
  const { experimentStats: stats, warnings } = dashboard;
  // Of every run that has ended, however it ended: a stopped run did not complete either.
  const finishedRuns = stats.completed + stats.failed + (stats.stopped ?? 0);
  const completedRate = finishedRuns === 0 ? 0 : Math.round((stats.completed / finishedRuns) * 100);
  const warningCount = (severity: ProjectDashboard["warnings"][number]["severity"]) =>
    warnings.filter((warning) => warning.severity === severity).length;
  const tokens = spending?.totals.tokens ?? null;
  const budget = spending?.budget ?? null;
  const usedPercent =
    budget?.capped && budget.used_percent !== null ? Math.min(100, Math.round(budget.used_percent)) : null;

  return (
    <div className="overflow-hidden rounded-xl bg-card shadow-xs ring-1 ring-foreground/10">
      <div
        className={cn(
          "grid divide-y *:data-[slot=card]:rounded-none *:data-[slot=card]:ring-0 md:divide-x md:divide-y-0",
          canOpenSettings ? "md:grid-cols-2 xl:grid-cols-4" : "md:grid-cols-3",
        )}
      >
        <KpiCell
          href={dashboard.runsHref}
          icon={FlaskConical}
          label="Research runs"
          tone="bg-muted text-muted-foreground"
          value={String(stats.total)}
          badge={
            finishedRuns > 0 ? (
              <Badge
                className={successClassName(completedRate)}
                title="Completed runs out of all runs, including those still open."
              >
                {stats.completed} of {stats.total} completed
              </Badge>
            ) : undefined
          }
        >
          <SegmentBar
            segments={[
              { label: "done", value: stats.completed, className: "bg-emerald-500" },
              { label: "running", value: stats.running, className: "bg-sky-500" },
              { label: "waiting", value: stats.needsReview, className: "bg-amber-500" },
              { label: "failed", value: stats.failed, className: "bg-red-500" },
              { label: "stopped", value: stats.stopped ?? 0, className: "bg-slate-400" },
            ].filter((segment) => segment.value > 0 || ["done", "running", "failed"].includes(segment.label))}
          />
        </KpiCell>

        <KpiCell
          href={`${baseUrl}/datasets`}
          icon={Database}
          label="Datasets"
          tone="bg-muted text-muted-foreground"
          value={datasets ? String(datasets.total) : "—"}
        >
          {datasets ? (
            <SegmentBar
              segments={[
                { label: "ready", value: datasets.ready, className: "bg-emerald-500" },
                { label: "no version yet", value: datasets.total - datasets.ready, className: "bg-amber-500" },
              ]}
            />
          ) : (
            <p className="text-muted-foreground text-xs">Dataset details are not available yet.</p>
          )}
        </KpiCell>

        <KpiCell
          href={warnings[0]?.href ?? `${baseUrl}/needs-you`}
          icon={TriangleAlert}
          label="Needs attention"
          tone={attentionTone(warnings.length, warningCount("Blocking"))}
          value={String(warnings.length)}
          valueClassName={
            warningCount("Blocking") > 0
              ? "text-destructive"
              : warnings.length > 0
                ? "text-amber-700 dark:text-amber-300"
                : undefined
          }
        >
          <SegmentBar
            segments={[
              { label: "failed", value: warningCount("Blocking"), className: "bg-red-500", emphasize: true },
              { label: "for you", value: warningCount("Warning"), className: "bg-amber-500" },
              { label: "for others", value: warningCount("Info"), className: "bg-amber-300" },
            ]}
          />
        </KpiCell>

        {canOpenSettings && (
          <KpiCell
            href={`${baseUrl}/settings?tab=spending`}
            icon={Zap}
            label="Tokens this month"
            tone="bg-muted text-muted-foreground"
            value={tokens === null ? "—" : compact.format(tokens)}
            badge={spendingBadge(spending)}
          >
            {usedPercent !== null ? (
              <div className="flex flex-col gap-2">
                <div className="h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden="true">
                  <div
                    className={cn("h-full rounded-full", usageBarClass(usedPercent))}
                    style={{ width: `${usedPercent}%` }}
                  />
                </div>
                <p className="truncate text-muted-foreground text-xs">
                  <span className="font-medium text-foreground tabular-nums">{usedPercent}%</span> of the monthly limit
                </p>
              </div>
            ) : (
              <p className="text-muted-foreground text-xs">
                {spending === undefined
                  ? "Loading…"
                  : tokens === null
                    ? "Usage is not available yet."
                    : budget?.token_limit
                      ? "This month is only partly counted."
                      : "No monthly limit is set."}
              </p>
            )}
          </KpiCell>
        )}
      </div>
    </div>
  );
}
