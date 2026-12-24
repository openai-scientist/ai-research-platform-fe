"use client";

import { useId } from "react";

import { Archive, Coins, FolderKanban, type LucideIcon } from "lucide-react";
import { Pie, PieChart } from "recharts";

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { type ChartConfig, ChartContainer, ChartTooltip, ChartTooltipContent } from "@/components/ui/chart";
import { Skeleton } from "@/components/ui/skeleton";
import type { AdminOverviewData, OverviewBreakdown } from "@/lib/api/services/admin-monitoring-types";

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

function Tile({
  label,
  value,
  detail,
  icon: Icon,
  loading,
}: {
  readonly label: string;
  readonly value: string;
  readonly detail: string;
  readonly icon: LucideIcon;
  readonly loading: boolean;
}) {
  return (
    <Card size="sm">
      <CardContent className="flex items-start gap-3">
        <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground">
          <Icon className="size-4" aria-hidden="true" />
        </span>
        <div className="flex min-w-0 flex-col gap-0.5">
          <span className="text-muted-foreground text-xs">{label}</span>
          {loading ? (
            <Skeleton className="my-1 h-6 w-16" />
          ) : (
            <span className="font-heading font-semibold text-xl tabular-nums leading-tight">{value}</span>
          )}
          <span className="truncate text-muted-foreground text-xs">{detail}</span>
        </div>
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

/** One breakdown as a ring with its total in the middle, then the parts. */
function ShareCard({
  title,
  description,
  unit,
  found,
  loading,
}: {
  readonly title: string;
  readonly description: string;
  readonly unit: "tokens" | "projects";
  readonly found: OverviewBreakdown | undefined;
  readonly loading: boolean;
}) {
  const chartId = useId().replaceAll(":", "");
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
        <CardTitle>{title}</CardTitle>
        <CardDescription>{description}</CardDescription>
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
                                {compact.format(Number(value))}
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
                <span className="mt-1 text-muted-foreground text-xs">{total === 1 ? unit.slice(0, -1) : unit}</span>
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
                  <span className="shrink-0 font-medium tabular-nums">{compact.format(item.value)}</span>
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
  const archivedProjects = metricValue(data, "archived_projects");
  const tokens = metricValue(data, "token_usage");
  const previousTokens = data?.metrics.token_usage?.previous_value ?? null;

  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Tile
          label="Active projects"
          value={activeProjects === null ? "—" : count.format(activeProjects)}
          detail={totalProjects === null ? "Active now" : `Of ${count.format(totalProjects)} projects`}
          icon={FolderKanban}
          loading={loading}
        />
        <Tile
          label="Archived projects"
          value={archivedProjects === null ? "—" : count.format(archivedProjects)}
          detail="Read only"
          icon={Archive}
          loading={loading}
        />
        <Tile
          label="Tokens used"
          value={tokens === null ? "—" : compact.format(tokens)}
          detail={previousTokens ? `${rangeLabel} · ${compact.format(previousTokens)} before` : rangeLabel}
          icon={Coins}
          loading={loading}
        />
      </div>
      <div className="grid grid-cols-1 items-stretch gap-4 lg:grid-cols-2">
        <ShareCard
          title="Tokens by model"
          description="Tokens used by model and role."
          unit="tokens"
          found={breakdown(data, "token_usage_by_model")}
          loading={loading}
        />
        <ShareCard
          title="Projects by status"
          description="Projects that are not archived."
          unit="projects"
          found={breakdown(data, "projects_by_status")}
          loading={loading}
        />
      </div>
    </div>
  );
}
