"use client";

import { useState } from "react";

import { CalendarClock, Pencil } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Empty, EmptyDescription, EmptyHeader } from "@/components/ui/empty";
import { InputGroup, InputGroupAddon, InputGroupInput, InputGroupText } from "@/components/ui/input-group";
import {
  Popover,
  PopoverContent,
  PopoverDescription,
  PopoverHeader,
  PopoverTitle,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { useProjectUsageQuery } from "@/hooks/use-admin-query";
import type { ProjectUsageItem } from "@/lib/api/services/fetch-admin";

import { CREDIT_RATE_ID, parseWholeNumber } from "../../_components/platform-settings/platform-settings-model";
import { usePlatformSettings } from "../../_components/platform-settings/use-platform-settings";
import { useAdminAccess } from "../../_components/use-admin-access";
import { DAY_MS } from "./provider-data";

const compact = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 });
const monthFormatter = new Intl.DateTimeFormat("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });

/** The current calendar month in UTC: its first instant, the next month's, and the days gone and left. */
function currentMonth() {
  const now = new Date();
  const start = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1);
  const next = Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1);
  return {
    start,
    next,
    daysGone: Math.max(1, Math.ceil((now.getTime() - start) / DAY_MS)),
    daysLeft: Math.max(1, Math.ceil((next - now.getTime()) / DAY_MS)),
  };
}

const grouped = (digits: string) => digits.replace(/\B(?=(\d{3})+(?!\d))/g, ",");

/** The credit rate with its editor in a popover, so the month's usage stays in view. Save writes it at once. */
function CreditRateCard({ settings }: { readonly settings: ReturnType<typeof usePlatformSettings> }) {
  const [open, setOpen] = useState(false);
  const saved = parseWholeNumber(settings.saved?.creditRate ?? "");
  const draft = settings.form?.creditRate ?? "";
  const next = parseWholeNumber(draft);
  const close = () => {
    settings.discard();
    setOpen(false);
  };

  return (
    <Card className="h-full">
      <CardHeader>
        <CardTitle>Credit rate</CardTitle>
        <CardDescription>What a million tokens (input and output) cost.</CardDescription>
        <CardAction>
          <Popover open={open} onOpenChange={(value) => (value ? setOpen(true) : close())}>
            <PopoverTrigger asChild>
              <Button type="button" variant="ghost" size="icon-sm" aria-label="Edit credit rate">
                <Pencil />
              </Button>
            </PopoverTrigger>
            <PopoverContent align="end" className="w-80 max-w-[calc(100vw-2rem)]">
              <form
                noValidate
                className="flex flex-col gap-3"
                onSubmit={(event) => {
                  event.preventDefault();
                  if (!settings.save(() => setOpen(false))) document.getElementById(CREDIT_RATE_ID)?.focus();
                }}
              >
                <PopoverHeader>
                  <PopoverTitle>Credit rate</PopoverTitle>
                  <PopoverDescription>A change applies to usage recorded from now on.</PopoverDescription>
                </PopoverHeader>
                <InputGroup>
                  <InputGroupInput
                    id={CREDIT_RATE_ID}
                    inputMode="numeric"
                    autoComplete="off"
                    className="min-w-0 font-medium tabular-nums"
                    aria-label="Credits per million tokens"
                    aria-invalid={settings.problem !== null}
                    value={/^\d+$/.test(draft) ? grouped(draft) : draft}
                    onChange={(event) => settings.edit({ creditRate: event.target.value.replace(/[^\d]/g, "") })}
                  />
                  <InputGroupAddon align="inline-end">
                    <InputGroupText>credits</InputGroupText>
                  </InputGroupAddon>
                </InputGroup>
                <p className="text-muted-foreground text-xs tabular-nums">
                  {saved === null ? "Not set" : `Now ${compact.format(saved)}`}
                  {next !== null && next !== saved && (
                    <>
                      {" → "}
                      <span className="font-medium text-foreground">{compact.format(next)}</span>
                    </>
                  )}
                </p>
                <div className="flex justify-end gap-2">
                  <Button type="button" variant="ghost" size="sm" disabled={settings.pending} onClick={close}>
                    Cancel
                  </Button>
                  <Button type="submit" size="sm" disabled={!settings.dirty || settings.pending}>
                    {settings.pending && <Spinner />}
                    Save
                  </Button>
                </div>
              </form>
            </PopoverContent>
          </Popover>
        </CardAction>
      </CardHeader>
      <CardContent className="flex flex-1 flex-col justify-center gap-1">
        <span className="font-heading font-semibold text-4xl tabular-nums leading-none">
          {saved === null ? "—" : compact.format(saved)}
        </span>
        <span className="text-muted-foreground text-sm">credits per 1M tokens</span>
      </CardContent>
    </Card>
  );
}

/** What the platform used this month. */
function MonthCard({ used, rate, loading }: { used: number | null; rate: number | null; loading: boolean }) {
  const month = currentMonth();
  const facts = [
    { label: "Credits", value: used === null || rate === null ? null : (used / 1_000_000) * rate },
    { label: "Average per day", value: used === null ? null : used / month.daysGone },
  ];
  return (
    <Card className="h-full">
      <CardHeader>
        <CardTitle>Platform this month</CardTitle>
        <CardDescription>{monthFormatter.format(month.start)} (UTC), all projects</CardDescription>
        <CardAction>
          <span className="flex items-center gap-1.5 whitespace-nowrap rounded-full bg-muted px-2.5 py-1 text-muted-foreground text-xs">
            <CalendarClock className="size-3.5" aria-hidden="true" />
            {month.daysLeft} {month.daysLeft === 1 ? "day" : "days"} left
          </span>
        </CardAction>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {loading ? (
          <Skeleton role="status" aria-label="Loading this month's usage" className="h-20 w-full" />
        ) : (
          <>
            <div className="flex items-baseline gap-2">
              <span className="font-heading font-semibold text-4xl tabular-nums leading-none">
                {used === null ? "—" : compact.format(used)}
              </span>
              <span className="text-muted-foreground">tokens</span>
            </div>
            <dl className="grid grid-cols-2 gap-3">
              {facts.map((fact) => (
                <div key={fact.label} className="flex flex-col">
                  <dt className="text-muted-foreground text-xs">{fact.label}</dt>
                  <dd className="font-medium tabular-nums">{fact.value === null ? "—" : compact.format(fact.value)}</dd>
                </div>
              ))}
            </dl>
          </>
        )}
      </CardContent>
    </Card>
  );
}

function TopProjects({
  items,
  loading,
  failed,
}: {
  readonly items: readonly ProjectUsageItem[];
  readonly loading: boolean;
  readonly failed: boolean;
}) {
  const peak = Math.max(1, ...items.map((item) => item.tokens_used));
  return (
    <Card>
      <CardHeader className="border-b">
        <CardTitle>Top projects this month</CardTitle>
        <CardDescription>Model tokens, input and output together.</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col pt-4">
        {loading && (
          <div className="flex flex-col gap-3" role="status" aria-label="Loading top projects">
            {["a", "b", "c", "d"].map((key) => (
              <Skeleton key={key} className="h-9 w-full" />
            ))}
          </div>
        )}
        {!loading && items.length === 0 && (
          <Empty className="border border-dashed">
            <EmptyHeader>
              <EmptyDescription>
                {failed ? "Usage is unavailable right now." : "No project has used tokens this month."}
              </EmptyDescription>
            </EmptyHeader>
          </Empty>
        )}
        {!loading && items.length > 0 && (
          <ul className="flex flex-col gap-3.5">
            {items.map((item) => (
              <li key={item.project_id} className="flex flex-col gap-1.5">
                <div className="flex min-w-0 flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
                  <span className="min-w-0 wrap-break-word font-medium text-sm leading-snug">{item.project_name}</span>
                  <span className="text-muted-foreground text-xs">{item.managers?.[0]?.display_name}</span>
                </div>
                <div className="flex items-center gap-2.5">
                  <div className="h-2 flex-1 rounded-full bg-muted" aria-hidden="true">
                    <div
                      className="h-full rounded-full bg-sky-500"
                      style={{ width: `${(item.tokens_used / peak) * 100}%` }}
                    />
                  </div>
                  <span className="w-12 shrink-0 text-right font-medium text-xs tabular-nums">
                    {compact.format(item.tokens_used)}
                  </span>
                </div>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}

/** This month's tokens, who used them, and the rate that turns them into credits. */
export function TokenUsageSettings() {
  const settings = usePlatformSettings("credit-rate");
  const { enabled } = useAdminAccess();
  const [month] = useState(currentMonth);
  const usage = useProjectUsageQuery(
    { from: new Date(month.start).toISOString(), to: new Date(month.next - 1).toISOString(), limit: 100, offset: 0 },
    { enabled },
  );
  const items = usage.data?.data ?? [];
  const used = usage.data ? items.reduce((sum, item) => sum + item.tokens_used, 0) : null;

  if (!settings.saved && settings.query.isError) {
    return (
      <div>
        <Button
          variant="outline"
          size="sm"
          disabled={settings.query.isFetching}
          onClick={() => void settings.query.refetch()}
        >
          Retry loading token usage
        </Button>
      </div>
    );
  }

  return (
    <div className="flex min-w-0 flex-col gap-4">
      <div className="grid grid-cols-1 items-stretch gap-4 lg:grid-cols-12">
        <div className="min-w-0 lg:col-span-8">
          <MonthCard
            used={used}
            rate={parseWholeNumber(settings.saved?.creditRate ?? "")}
            loading={!settings.saved || usage.isPending}
          />
        </div>
        <div className="min-w-0 lg:col-span-4">
          {settings.saved ? (
            <CreditRateCard settings={settings} />
          ) : (
            <Skeleton role="status" aria-label="Loading credit rate" className="h-44 w-full rounded-xl" />
          )}
        </div>
      </div>
      <TopProjects
        items={items.filter((item) => item.tokens_used > 0).slice(0, 6)}
        loading={usage.isPending}
        failed={usage.isError}
      />
    </div>
  );
}
