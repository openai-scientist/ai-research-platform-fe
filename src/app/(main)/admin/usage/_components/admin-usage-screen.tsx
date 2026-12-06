"use client";

import { useEffect, useId, useState } from "react";

import { cn } from "cn";
import { endOfDay, format, startOfDay } from "date-fns";
import { Search } from "lucide-react";
import type { DateRange } from "react-day-picker";
import { Pie, PieChart } from "recharts";

import { DataTableFooter } from "@/components/data-table";
import { DateRangePicker } from "@/components/date-range-picker";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { type ChartConfig, ChartContainer, ChartTooltip, ChartTooltipContent } from "@/components/ui/chart";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useProjectUsageQuery } from "@/hooks/use-admin-query";
import { useApiQuery } from "@/hooks/use-api";
import { adminKeys } from "@/lib/api/query-keys";
import { fetchAdmin, type ProjectUsageItem } from "@/lib/api/services/fetch-admin";

import { timeAgo } from "../../../projects/[projectId]/_components/dataset-format";
import { AdminRefresh } from "../../_components/admin-api-table";
import { ADMIN_PAGE_SIZE, formatTimestamp } from "../../_components/admin-api-utils";
import { AdminPageHeader } from "../../_components/admin-primitives";
import { useAdminAccess } from "../../_components/use-admin-access";

const compact = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 });
const count = new Intl.NumberFormat("en-US");
const DAY_MS = 24 * 60 * 60 * 1000;

const RANGES = {
  month: "This month",
  "30d": "30 days",
  "90d": "90 days",
  all: "All time",
} as const;

type Range = keyof typeof RANGES | "custom";

/** The time window of a range, by when the runs were created (UTC). */
function rangeParams(range: Exclude<Range, "custom">): { from?: string; to?: string } {
  const now = new Date();
  if (range === "all") return {};
  if (range === "month") {
    return { from: new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString() };
  }
  const days = range === "30d" ? 30 : 90;
  return { from: new Date(now.getTime() - days * DAY_MS).toISOString() };
}

const STATUS_DOT: Record<string, string> = {
  completed: "bg-emerald-500",
  running: "bg-sky-500",
  researching: "bg-sky-500",
  data_ready: "bg-sky-500",
  queued: "bg-amber-500",
  pending: "bg-amber-500",
  paused: "bg-amber-500",
  awaiting_review: "bg-amber-500",
  budget_exceeded: "bg-amber-500",
  failed: "bg-destructive",
  stopped: "bg-muted-foreground/60",
  cancelled: "bg-muted-foreground/60",
};

const statusLabel = (status: string) => status.replaceAll("_", " ");

function RunStatuses({ statuses }: { readonly statuses: ProjectUsageItem["runs_by_status"] }) {
  const entries = Object.entries(statuses).filter(([, value]) => value);
  if (entries.length === 0) return <span className="text-muted-foreground">—</span>;
  return (
    <span className="flex flex-wrap gap-x-3 gap-y-1 text-xs">
      {entries.map(([status, value]) => (
        <span key={status} className="inline-flex items-center gap-1.5 whitespace-nowrap">
          <span
            className={cn("size-1.5 rounded-full", STATUS_DOT[status] ?? "bg-muted-foreground")}
            aria-hidden="true"
          />
          <span className="tabular-nums">{value}</span>
          <span className="text-muted-foreground">{statusLabel(status)}</span>
        </span>
      ))}
    </span>
  );
}

function UsageBar({ used, budget }: { readonly used: number; readonly budget: number }) {
  const share = budget ? used / budget : 0;
  return (
    <div className="flex min-w-40 flex-col gap-1.5">
      <div className="flex items-baseline justify-between gap-2 text-sm tabular-nums">
        <span className="font-medium">{compact.format(used)}</span>
        <span className="text-muted-foreground text-xs">
          of {compact.format(budget)} · {Math.round(share * 100)}%
        </span>
      </div>
      <div className="h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden="true">
        <div
          className={cn("h-full rounded-full", share >= 0.9 ? "bg-amber-500" : "bg-primary")}
          style={{ width: `${Math.min(share, 1) * 100}%` }}
        />
      </div>
    </div>
  );
}

function Tile({ label, value, caption, loading }: { label: string; value: string; caption: string; loading: boolean }) {
  return (
    <Card size="sm" className="h-full justify-center">
      <CardContent className="flex flex-col gap-1">
        <span className="font-medium text-muted-foreground text-xs uppercase tracking-wide">{label}</span>
        {loading ? (
          <Skeleton className="my-1 h-7 w-20" />
        ) : (
          <span className="font-heading font-semibold text-2xl tabular-nums leading-tight">{value}</span>
        )}
        <span className="truncate text-muted-foreground text-xs">{caption}</span>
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

function TokensByProject({
  items,
  total,
  rate,
  partial,
  rangeLabel,
  loading,
  failed,
}: {
  readonly items: readonly ProjectUsageItem[];
  readonly total: number;
  readonly rate: number | undefined;
  readonly partial: boolean;
  readonly rangeLabel: string;
  readonly loading: boolean;
  readonly failed: boolean;
}) {
  const chartId = useId().replaceAll(":", "");
  const active = items
    .filter((item) => item.tokens_used > 0)
    .slice()
    .sort((a, b) => b.tokens_used - a.tokens_used);
  const needsOther = active.length > 5;
  const head = needsOther ? active.slice(0, 4) : active;
  const otherValue = needsOther ? active.slice(4).reduce((sum, item) => sum + item.tokens_used, 0) : 0;
  const slices = [
    ...head.map((item, index) => ({
      sliceKey: `slice-${index}`,
      label: item.project_name,
      value: item.tokens_used,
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
        <CardTitle>Tokens by project</CardTitle>
        <CardDescription>
          Share of tokens used · {rangeLabel}
          {partial ? " · top 100 projects" : ""}
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-1 flex-col">
        {loading && (
          <div className="flex flex-1 flex-col items-center gap-5 sm:flex-row">
            <Skeleton className="size-40 shrink-0 rounded-full" />
            <div className="flex w-full flex-1 flex-col gap-2.5">
              {["a", "b", "c", "d"].map((key) => (
                <Skeleton key={key} className="h-5 w-full" />
              ))}
            </div>
          </div>
        )}
        {!loading && total === 0 && (
          <Empty className="flex-1 border border-dashed">
            <EmptyHeader>
              <EmptyDescription>
                {failed ? "Usage is unavailable right now." : "No tokens used in this window."}
              </EmptyDescription>
            </EmptyHeader>
          </Empty>
        )}
        {!loading && total > 0 && (
          <div className="flex flex-1 flex-col items-center gap-6 sm:flex-row" data-chart={`chart-${chartId}`}>
            <div className="relative aspect-square w-full max-w-40 shrink-0">
              <ChartContainer id={chartId} config={config} className="aspect-square size-full">
                <PieChart>
                  <ChartTooltip
                    cursor={false}
                    content={
                      <ChartTooltipContent
                        nameKey="sliceKey"
                        hideLabel
                        formatter={(value, _name, item) => {
                          const tokensValue = Number(value);
                          const creditsValue = typeof rate === "number" ? (tokensValue / 1_000_000) * rate : null;
                          return (
                            <>
                              <span
                                className="size-2.5 shrink-0 rounded-[2px]"
                                style={{ background: String(item.payload?.fill ?? "") }}
                                aria-hidden="true"
                              />
                              <span className="flex flex-1 items-center justify-between gap-4 leading-none">
                                <span className="text-muted-foreground">{String(item.payload?.label ?? "")}</span>
                                <span className="font-medium font-mono text-foreground tabular-nums">
                                  {compact.format(tokensValue)}
                                  {creditsValue !== null && ` · ${compact.format(creditsValue)} cr`}
                                </span>
                              </span>
                            </>
                          );
                        }}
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
                  {compact.format(total)}
                </span>
                <span className="mt-1 text-muted-foreground text-xs">{total === 1 ? "token" : "tokens"}</span>
              </div>
            </div>
            <ul className="flex w-full min-w-0 flex-1 flex-col gap-2.5">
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
                  <span className="shrink-0 font-medium tabular-nums">{compact.format(item.value)}</span>
                  <span className="w-10 shrink-0 text-right text-muted-foreground text-xs tabular-nums">
                    {Math.round((item.value / total) * 100)}%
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

export function AdminUsageScreen() {
  const { enabled } = useAdminAccess();
  const [range, setRange] = useState<Range>("month");
  const [search, setSearch] = useState("");
  const [q, setQ] = useState("");
  const [offset, setOffset] = useState(0);
  const [limit, setLimit] = useState(ADMIN_PAGE_SIZE);
  // The window is fixed when the range is picked, so the queries keep one key.
  const [timeWindow, setTimeWindow] = useState(() => rangeParams("month"));
  const [custom, setCustom] = useState<DateRange | undefined>();
  const rangeLabel =
    range === "custom" && custom?.from && custom.to
      ? `${format(custom.from, "d MMM")} – ${format(custom.to, "d MMM yyyy")}`
      : RANGES[range as Exclude<Range, "custom">];

  useEffect(() => {
    const timer = setTimeout(() => {
      setQ(search.trim());
      setOffset(0);
    }, 300);
    return () => clearTimeout(timer);
  }, [search]);

  const usage = useProjectUsageQuery({ ...timeWindow, ...(q ? { q } : {}), limit, offset }, { enabled });
  // Totals come from the first hundred projects by tokens, which holds the whole platform in practice.
  const totals = useProjectUsageQuery({ ...timeWindow, limit: 100, offset: 0 }, { enabled });
  const settings = useApiQuery(adminKeys.settings(), (signal) => fetchAdmin.getSettings(signal), { enabled });
  const rate = settings.data?.data.credits_per_million_tokens;

  const all = totals.data?.data ?? [];
  const tokens = all.reduce((sum, item) => sum + item.tokens_used, 0);
  const runs = all.reduce((sum, item) => sum + item.run_count, 0);
  const active = all.filter((item) => item.run_count > 0).length;
  const credits = typeof rate === "number" ? (tokens / 1_000_000) * rate : null;
  const partial = (totals.data?.meta.pagination?.total ?? 0) > all.length;
  const rows = usage.data?.data ?? [];
  const loadingTotals = !enabled || totals.isPending;
  let emptyText = "Projects appear here once they exist.";
  if (usage.isError) emptyText = "Refresh to try again.";
  else if (q) emptyText = `No project matches "${q}".`;

  const tiles = [
    {
      label: "Tokens used",
      value: compact.format(tokens),
      caption: `${rangeLabel}${partial ? " · top 100 projects" : ""}`,
    },
    {
      label: "Credits",
      value: credits === null ? "—" : compact.format(credits),
      caption: typeof rate === "number" ? `At ${compact.format(rate)} per 1M tokens` : "Credit rate not set",
    },
    { label: "Runs", value: count.format(runs), caption: `In ${active} ${active === 1 ? "project" : "projects"}` },
    {
      label: "Average per run",
      value: runs ? compact.format(tokens / runs) : "—",
      caption: "Tokens, input and output",
    },
  ];

  return (
    <div className="flex min-w-0 flex-col gap-4">
      <AdminPageHeader
        title="Usage & Cost"
        description="Tokens and credits by project, counted by when each run started."
        actions={
          <AdminRefresh
            busy={!enabled || usage.isFetching}
            onRefresh={() => {
              void usage.refetch();
              void totals.refetch();
            }}
          />
        }
      />

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-2">
          <Tabs
            value={range}
            onValueChange={(value) => {
              const next = value as Exclude<Range, "custom">;
              setRange(next);
              setCustom(undefined);
              setTimeWindow(rangeParams(next));
              setOffset(0);
            }}
          >
            <TabsList aria-label="Time range">
              {(Object.keys(RANGES) as Exclude<Range, "custom">[]).map((key) => (
                <TabsTrigger key={key} value={key} className="px-3">
                  {RANGES[key]}
                </TabsTrigger>
              ))}
            </TabsList>
          </Tabs>
          <DateRangePicker
            value={custom}
            placeholder="Start date – end date"
            className={cn("h-8", range === "custom" && "border-primary")}
            onChange={(next) => {
              setCustom(next);
              // A range applies once both ends are picked: from the start of the first day to the end of the last.
              if (next?.from && next.to) {
                setRange("custom");
                setTimeWindow({ from: startOfDay(next.from).toISOString(), to: endOfDay(next.to).toISOString() });
                setOffset(0);
              }
            }}
          />
        </div>
        <InputGroup className="sm:w-72">
          <InputGroupAddon>
            <Search />
          </InputGroupAddon>
          <InputGroupInput
            type="search"
            aria-label="Search projects"
            placeholder="Search projects"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
        </InputGroup>
      </div>

      <div className="grid grid-cols-1 items-stretch gap-4 xl:grid-cols-12">
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4 xl:col-span-5 xl:grid-cols-2">
          {tiles.map((tile) => (
            <Tile
              key={tile.label}
              {...tile}
              loading={loadingTotals || (tile.label === "Credits" && settings.isPending)}
            />
          ))}
        </div>
        <div className="min-w-0 xl:col-span-7">
          <TokensByProject
            items={all}
            total={tokens}
            rate={rate}
            partial={partial}
            rangeLabel={rangeLabel}
            loading={loadingTotals}
            failed={totals.isError}
          />
        </div>
      </div>

      <Card className="py-0">
        <CardContent className="px-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="pl-4">Project</TableHead>
                <TableHead className="text-right">Runs</TableHead>
                <TableHead>Tokens used of budget</TableHead>
                <TableHead className="text-right">Credits</TableHead>
                <TableHead>Runs by status</TableHead>
                <TableHead className="pr-4 text-right">Last run</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {(!enabled || usage.isPending) &&
                ["a", "b", "c", "d", "e"].map((key) => (
                  <TableRow key={key}>
                    <TableCell colSpan={6} className="px-4">
                      <Skeleton className="h-8 w-full" />
                    </TableCell>
                  </TableRow>
                ))}
              {enabled && !usage.isPending && rows.length === 0 && (
                <TableRow>
                  <TableCell colSpan={6}>
                    <Empty>
                      <EmptyHeader>
                        <EmptyTitle>{usage.isError ? "Usage is unavailable" : "No projects"}</EmptyTitle>
                        <EmptyDescription>{emptyText}</EmptyDescription>
                      </EmptyHeader>
                    </Empty>
                  </TableCell>
                </TableRow>
              )}
              {rows.map((item) => {
                const manager = item.managers?.[0]?.display_name;
                return (
                  <TableRow key={item.project_id} className={cn(item.run_count === 0 && "text-muted-foreground")}>
                    <TableCell className="max-w-72 pl-4">
                      <div className="flex min-w-0 flex-col">
                        <span className="flex min-w-0 items-center gap-2">
                          <span className="truncate font-medium text-foreground" title={item.project_name}>
                            {item.project_name}
                          </span>
                          {item.archived && (
                            <Badge variant="outline" className="shrink-0">
                              Archived
                            </Badge>
                          )}
                        </span>
                        {manager && <span className="truncate text-muted-foreground text-xs">{manager}</span>}
                      </div>
                    </TableCell>
                    <TableCell className="text-right tabular-nums">{item.run_count}</TableCell>
                    <TableCell>
                      {item.run_count === 0 ? (
                        <span className="text-muted-foreground">No runs</span>
                      ) : (
                        <UsageBar used={item.tokens_used} budget={item.token_budget} />
                      )}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      {typeof rate === "number" && item.tokens_used
                        ? compact.format((item.tokens_used / 1_000_000) * rate)
                        : "—"}
                    </TableCell>
                    <TableCell>
                      <RunStatuses statuses={item.runs_by_status} />
                    </TableCell>
                    <TableCell className="pr-4 text-right text-muted-foreground text-sm">
                      {item.last_run_at ? (
                        <span title={formatTimestamp(item.last_run_at)}>{timeAgo(item.last_run_at)}</span>
                      ) : (
                        "—"
                      )}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      <DataTableFooter
        pagination={{
          total: usage.data?.meta.pagination?.total,
          offset,
          limit,
          busy: !enabled || usage.isFetching || usage.isError,
          onPage: setOffset,
          onLimit: (value) => {
            setLimit(value);
            setOffset(0);
          },
        }}
      />
    </div>
  );
}
