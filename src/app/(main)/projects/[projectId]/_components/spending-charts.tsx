"use client";

import { cn } from "cn";

import { getAvatarTone } from "@/app/(main)/dashboard/users/_components/users-columns";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type { MemberUsage, SpendingUsage } from "@/lib/api/services/fetch-workspace-settings";
import { resolveAvatarUrl } from "@/lib/auth/avatar";
import { getInitials } from "@/lib/utils";

import { usageBarClass } from "./usage-tone";

const full = new Intl.NumberFormat("en-US");
const compact = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 });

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
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        {budget && percent !== null ? (
          <>
            <p className="text-3xl tabular-nums tracking-tight">
              {partial && <span className="text-base text-muted-foreground">at least </span>}
              {percent >= 1000 ? "Over 1,000%" : `${percent.toFixed(1)}%`}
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

const shareOf = (part: number, whole: number) => {
  const percent = whole > 0 ? (part / whole) * 100 : 0;
  return percent > 0 && percent < 1 ? "<1%" : `${Math.round(percent)}%`;
};

/** Who used the month's tokens, the most first: a bar and the numbers of each member. */
export function UsageByMember({ members }: { members: readonly MemberUsage[] }) {
  const total = members.reduce((sum, member) => sum + member.tokens, 0);
  const most = Math.max(1, ...members.map((member) => member.tokens));
  return (
    <Card>
      <CardHeader>
        <CardTitle>Usage by member</CardTitle>
        <CardDescription>Whose work used the tokens in this month.</CardDescription>
      </CardHeader>
      <CardContent>
        {members.length === 0 ? (
          <p className="py-6 text-center text-muted-foreground text-sm">Nobody has used tokens in this month.</p>
        ) : (
          <ul className="flex flex-col gap-4">
            {members.map((member) => (
              <li
                key={member.user_id ?? "unknown"}
                className="flex min-w-0 items-center gap-3"
                title={`${full.format(member.input_tokens)} input · ${full.format(member.output_tokens)} output`}
              >
                <Avatar className={member.user_id ? getAvatarTone(member.display_name) : undefined}>
                  <AvatarImage src={resolveAvatarUrl(member.avatar_url)} alt="" crossOrigin="use-credentials" />
                  <AvatarFallback>{member.user_id ? getInitials(member.display_name) : "?"}</AvatarFallback>
                </Avatar>
                <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                  <div className="flex items-baseline justify-between gap-3 text-sm">
                    <span className="min-w-0 truncate font-medium">{member.display_name}</span>
                    <span className="shrink-0 tabular-nums">
                      {compact.format(member.tokens)}
                      <span className="ml-2 inline-block w-9 text-right text-muted-foreground text-xs">
                        {shareOf(member.tokens, total)}
                      </span>
                    </span>
                  </div>
                  <div className="h-2 overflow-hidden rounded-full bg-muted" aria-hidden="true">
                    <div
                      className={cn("h-full rounded-full", member.user_id ? "bg-sky-500" : "bg-muted-foreground/40")}
                      style={{ width: `${(member.tokens / most) * 100}%` }}
                    />
                  </div>
                  {!member.user_id && (
                    <p className="text-muted-foreground text-xs">Used before the app kept who used the tokens.</p>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
