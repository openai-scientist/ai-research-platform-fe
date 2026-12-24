"use client";

import { cn } from "cn";

import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type { SpendingUsage } from "@/lib/api/services/fetch-workspace-settings";

import { usageBarClass } from "./usage-tone";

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
        {!budget?.capped && <CardDescription>This project has no monthly spending limit.</CardDescription>}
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
