"use client";

import { cn } from "cn";
import { Bar, BarChart, CartesianGrid, Cell, XAxis, YAxis } from "recharts";

import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { type ChartConfig, ChartContainer, ChartTooltip, ChartTooltipContent } from "@/components/ui/chart";
import { useManagerResearchQuery } from "@/hooks/use-manager-query";
import { runTitle } from "@/lib/api/services/fetch-runs";
import type { SpendingUsage } from "@/lib/api/services/fetch-workspace-settings";
import { RunStatus } from "@/types/enums";

import { usageBarClass } from "./usage-tone";

const compact = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 });
const full = new Intl.NumberFormat("en-US");

/** How much of the monthly limit is used, with a notch where the warning starts. */
export function BudgetMeter({
  usage,
  statusLabel,
}: {
  usage: SpendingUsage;
  /** The budget's state in words, for the badge; none while it cannot be told. */
  statusLabel: string | null;
}) {
  const budget = usage.budget;
  const recorded = usage.totals.tokens;
  const limit = budget?.token_limit ?? null;
  const percent = budget?.used_percent ?? (limit && recorded !== null ? Math.min(100, (recorded / limit) * 100) : null);
  const partial = usage.coverage.status !== "complete";

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <CardTitle>Monthly budget</CardTitle>
          {statusLabel && (
            <Badge variant={budget?.status === "exceeded" ? "destructive" : "secondary"}>{statusLabel}</Badge>
          )}
        </div>
        {!budget?.capped && <CardDescription>Research runs have no project monthly spending limit.</CardDescription>}
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        {budget?.capped && percent !== null ? (
          <>
            <p className="text-3xl tabular-nums tracking-tight">
              {partial && <span className="text-base text-muted-foreground">at least </span>}
              {percent.toFixed(1)}%
            </p>
            <div
              className="relative h-3 overflow-hidden rounded-full bg-muted"
              role="img"
              aria-label="Monthly limit used"
            >
              <div
                className={cn("h-full rounded-full transition-[width]", usageBarClass(percent))}
                style={{ width: `${Math.min(100, Math.max(percent > 0 ? 1.5 : 0, percent))}%` }}
              />
              <span
                aria-hidden="true"
                title={`Warning at ${budget.warning_percent}%`}
                className="absolute inset-y-0 w-0.5 bg-foreground/50"
                style={{ left: `${budget.warning_percent}%` }}
              />
            </div>
            <div className="flex justify-between text-muted-foreground text-xs tabular-nums">
              <span>
                {recorded !== null
                  ? `${full.format(recorded)} of ${full.format(limit ?? 0)} tokens`
                  : "Usage unavailable"}
              </span>
              <span>Warning at {budget.warning_percent}%</span>
            </div>
          </>
        ) : null}
      </CardContent>
    </Card>
  );
}

const STATUS_FILL: Partial<Record<RunStatus, string>> = {
  [RunStatus.Completed]: "var(--color-emerald-500)",
  [RunStatus.Running]: "var(--color-sky-500)",
  [RunStatus.Queued]: "var(--color-sky-500)",
  [RunStatus.Failed]: "var(--color-red-500)",
  [RunStatus.BudgetExceeded]: "var(--color-red-500)",
  [RunStatus.AwaitingReview]: "var(--color-amber-500)",
  [RunStatus.Paused]: "var(--color-violet-500)",
};

function monthOf(timestamp: string, timeZone: string) {
  return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit" }).format(new Date(timestamp));
}

/** Legend entries as [label, swatch class, the chart fill they stand for]. */
const LEGEND = [
  ["Completed", "bg-emerald-500", "var(--color-emerald-500)"],
  ["Running", "bg-sky-500", "var(--color-sky-500)"],
  ["Needs review", "bg-amber-500", "var(--color-amber-500)"],
  ["Paused", "bg-violet-500", "var(--color-violet-500)"],
  ["Failed", "bg-red-500", "var(--color-red-500)"],
  ["Other", "bg-slate-400", "var(--color-slate-400)"],
] as const;

const runConfig = { tokens: { color: "var(--color-emerald-500)", label: "Tokens" } } satisfies ChartConfig;

/** Tokens of each run started in the month, so the costly runs stand out. */
export function RunTokens({ projectId, usage }: { projectId: string; usage: SpendingUsage }) {
  const research = useManagerResearchQuery(projectId);
  const rows = (research.data?.runs ?? [])
    .filter((run) => (run.tokens_used ?? 0) > 0 && monthOf(run.created_at, usage.timezone) === usage.month)
    .sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at))
    .slice(-20)
    .map((run, index) => ({
      key: `${index + 1}`,
      day: new Intl.DateTimeFormat("en-US", { timeZone: usage.timezone, month: "short", day: "numeric" }).format(
        new Date(run.created_at),
      ),
      title: runTitle(run) ?? run.label ?? `Run #${index + 1}`,
      status: run.status.replaceAll("_", " "),
      tokens: run.tokens_used ?? 0,
      fill: STATUS_FILL[run.status] ?? "var(--color-slate-400)",
    }));

  return (
    <Card>
      <CardHeader>
        <CardTitle>Tokens per run</CardTitle>
      </CardHeader>
      <CardContent>
        {research.isPending ? (
          <p className="text-muted-foreground text-sm">Loading runs…</p>
        ) : rows.length === 0 ? (
          <p className="text-muted-foreground text-sm">No run with recorded tokens started in this month.</p>
        ) : (
          <ChartContainer config={runConfig} className="aspect-auto h-56 w-full">
            <BarChart accessibilityLayer data={rows} margin={{ left: -8, right: 0, top: 4, bottom: 0 }}>
              <CartesianGrid vertical={false} />
              <XAxis
                dataKey="day"
                axisLine={false}
                tickLine={false}
                tickMargin={8}
                tick={{ fontSize: 11 }}
                interval="preserveStartEnd"
              />
              <YAxis
                axisLine={false}
                tickLine={false}
                tickMargin={6}
                tick={{ fontSize: 11 }}
                tickFormatter={(value: number) => compact.format(value)}
              />
              <ChartTooltip
                cursor={false}
                content={
                  <ChartTooltipContent
                    labelFormatter={(_, payload) => {
                      const row = payload[0]?.payload as (typeof rows)[number] | undefined;
                      return row ? `${row.title} · ${row.status}` : "";
                    }}
                  />
                }
              />
              <Bar dataKey="tokens" radius={[4, 4, 0, 0]} maxBarSize={36}>
                {rows.map((row) => (
                  <Cell key={row.key} fill={row.fill} />
                ))}
              </Bar>
            </BarChart>
          </ChartContainer>
        )}
        <ul className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-muted-foreground text-xs">
          {LEGEND.filter(([, , fill]) => rows.some((row) => row.fill === fill)).map(([label, swatch]) => (
            <li key={label} className="flex items-center gap-1.5">
              <span aria-hidden="true" className={cn("size-2 rounded-sm", swatch)} />
              {label}
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}
