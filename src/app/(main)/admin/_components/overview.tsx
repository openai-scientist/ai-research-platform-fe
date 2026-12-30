"use client";

import { useState } from "react";

import { useIsFetching, useQueryClient } from "@tanstack/react-query";
import { RefreshCw } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useAdminOverviewQuery } from "@/hooks/use-admin-monitoring-query";
import { adminKeys } from "@/lib/api/query-keys";

import { AdminPageHeader } from "./admin-primitives";
import { OverviewAttention } from "./overview-attention";
import { OverviewKpis } from "./overview-kpis";
import { RecentActivity, TopProjects } from "./overview-lists";
import { ProjectsByStatus, ResearchStages } from "./overview-stages";
import { TokensByPurpose, TokensOverTime } from "./overview-tokens";
import { useAdminAccess } from "./use-admin-access";

const DAY_MS = 24 * 60 * 60 * 1000;

const RANGES = {
  "7d": "7 days",
  "28d": "4 weeks",
  "90d": "3 months",
  ytd: "Year to date",
} as const;

/** The range as the period it is compared with. */
const PERIOD: Record<keyof typeof RANGES, string> = {
  "7d": "7 days",
  "28d": "4 weeks",
  "90d": "3 months",
  ytd: "period",
};

type Range = keyof typeof RANGES;

/** The window of a range. Four weeks is the backend's own default, so it sends no dates. */
function rangeDates(range: Range): { from?: string; to?: string } {
  if (range === "28d") return {};
  const to = new Date();
  const from =
    range === "ytd" ? new Date(to.getFullYear(), 0, 1) : new Date(to.getTime() - (range === "7d" ? 7 : 90) * DAY_MS);
  return { from: from.toISOString(), to: to.toISOString() };
}

/**
 * The admin's first screen: what needs them, the platform's figures, how far research is, where tokens
 * go and what happened last. Each part
 * leads to the screen that holds the detail.
 */
export function AdminOverview() {
  const { enabled } = useAdminAccess();
  const [range, setRange] = useState<Range>("28d");
  const [dates, setDates] = useState(() => rangeDates("28d"));
  const timezone = enabled ? Intl.DateTimeFormat().resolvedOptions().timeZone : "UTC";
  const query = useAdminOverviewQuery({ section: "projects", ...dates, timezone }, enabled);
  const data = enabled && !query.isError ? query.data?.data : undefined;
  const loading = !enabled || query.isPending;
  const queryClient = useQueryClient();
  const fetching = useIsFetching({ queryKey: adminKeys.all }) > 0;

  return (
    <div className="flex min-w-0 flex-col gap-6">
      <AdminPageHeader
        title="Overview"
        description="What needs you, and how the platform is used."
        actions={
          <>
            <Tabs
              value={range}
              onValueChange={(value) => {
                const next = value as Range;
                setRange(next);
                setDates(rangeDates(next));
              }}
            >
              <TabsList aria-label="Time range">
                {(Object.keys(RANGES) as Range[]).map((key) => (
                  <TabsTrigger key={key} value={key} className="px-2.5">
                    {RANGES[key]}
                  </TabsTrigger>
                ))}
              </TabsList>
            </Tabs>
            <Button
              size="sm"
              variant="outline"
              disabled={!enabled || fetching}
              onClick={() => {
                setDates(rangeDates(range));
                void queryClient.invalidateQueries({ queryKey: adminKeys.all });
              }}
            >
              {fetching ? <Spinner data-icon="inline-start" /> : <RefreshCw data-icon="inline-start" />}
              Refresh
            </Button>
          </>
        }
      />
      <div className="flex min-w-0 flex-col gap-4">
        <OverviewAttention enabled={enabled} />
        <OverviewKpis data={data} loading={loading} enabled={enabled} period={PERIOD[range]} />
        <div className="grid min-w-0 grid-cols-1 gap-4 xl:grid-cols-3">
          <div className="min-w-0 xl:col-span-2">
            <TokensOverTime data={data} loading={loading} />
          </div>
          <TokensByPurpose data={data} loading={loading} />
        </div>
        <div className="grid min-w-0 grid-cols-1 gap-4 xl:grid-cols-3">
          <div className="min-w-0 xl:col-span-2">
            <ResearchStages data={data} loading={loading} />
          </div>
          <ProjectsByStatus data={data} loading={loading} />
        </div>
        <div className="grid min-w-0 grid-cols-1 gap-4 lg:grid-cols-2">
          <TopProjects enabled={enabled && Boolean(data)} from={data?.window.from} to={data?.window.to} />
          <RecentActivity enabled={enabled} />
        </div>
      </div>
    </div>
  );
}
