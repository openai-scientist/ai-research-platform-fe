"use client";

import { useState } from "react";

import { RefreshCw } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useAdminOverviewQuery } from "@/hooks/use-admin-monitoring-query";

import { AdminPageHeader } from "./admin-primitives";
import { OverviewContent } from "./overview-content";
import { useAdminAccess } from "./use-admin-access";

const DAY_MS = 24 * 60 * 60 * 1000;

const RANGES = {
  "7d": "7 days",
  "28d": "4 weeks",
  "90d": "3 months",
  ytd: "Year to date",
} as const;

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
 * The admin's first screen: what needs attention, the platform's research activity, and where tokens go.
 * Request telemetry lives on System Health; this page reads the projects section, which holds the run and
 * project figures.
 */
export function AdminOverview() {
  const { enabled } = useAdminAccess();
  const [range, setRange] = useState<Range>("28d");
  const [dates, setDates] = useState(() => rangeDates("28d"));
  const timezone = enabled ? Intl.DateTimeFormat().resolvedOptions().timeZone : "UTC";
  const query = useAdminOverviewQuery({ section: "projects", ...dates, timezone }, enabled);
  const data = enabled && !query.isError ? query.data?.data : undefined;

  return (
    <div className="flex min-w-0 flex-col gap-6">
      <AdminPageHeader
        title="Overview"
        description="What needs attention, how research is going, and where tokens are spent."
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
              disabled={!enabled || query.isFetching}
              onClick={() => (range === "28d" ? void query.refetch() : setDates(rangeDates(range)))}
            >
              {query.isFetching ? <Spinner data-icon="inline-start" /> : <RefreshCw data-icon="inline-start" />}
              Refresh
            </Button>
          </>
        }
      />
      <OverviewContent data={data} loading={!enabled || query.isPending} rangeLabel={RANGES[range]} />
    </div>
  );
}
