"use client";

import { CircleCheck } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { useScreenErrors } from "@/hooks/use-admin-monitoring-query";

import { groupScreenErrors } from "./screen-error-groups";

const dateTimeFormatter = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
});

/** Errors people met on their screens in the last day, the same ones together. */
export function ScreenErrors() {
  const errors = useScreenErrors();
  const groups = groupScreenErrors(errors.data?.data ?? []);
  return (
    <Card>
      <CardHeader className="border-b">
        <CardTitle>Screen errors</CardTitle>
        <CardDescription>Pages that broke for someone in the last 24 hours, newest first.</CardDescription>
      </CardHeader>
      <CardContent className="pt-4">
        {errors.isError && !errors.data && (
          <Button variant="outline" size="sm" disabled={errors.isFetching} onClick={() => void errors.refetch()}>
            Load again
          </Button>
        )}
        {errors.isPending && <p className="text-muted-foreground text-sm">Loading errors…</p>}
        {errors.data && groups.length === 0 && (
          <div className="flex items-center gap-3 text-sm">
            <span className="flex size-8 items-center justify-center rounded-lg bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
              <CircleCheck className="size-4" aria-hidden="true" />
            </span>
            <span className="text-muted-foreground">No page has broken.</span>
          </div>
        )}
        {groups.length > 0 && (
          <ul className="divide-y">
            {groups.map((group) => (
              <li key={group.key} className="flex items-start justify-between gap-4 py-3 first:pt-0 last:pb-0">
                <div className="min-w-0">
                  <p className="font-medium text-sm [overflow-wrap:anywhere]">
                    {group.error} on {group.page}
                  </p>
                  <p className="text-muted-foreground text-xs [overflow-wrap:anywhere]">
                    {[group.frame, group.version && `version ${group.version}`].filter(Boolean).join(" · ")}
                  </p>
                </div>
                <div className="shrink-0 text-right text-muted-foreground text-xs">
                  <p className="font-medium text-foreground tabular-nums">
                    {group.count === 1 ? "Once" : `${group.count} times`}
                  </p>
                  <time dateTime={group.last}>{dateTimeFormatter.format(new Date(group.last))}</time>
                </div>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
