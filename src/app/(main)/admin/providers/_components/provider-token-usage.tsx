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

import { estimatedCost, formatPrice } from "../../_components/admin-api-utils";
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

/** The two numbers an administrator sets here, each in its own card. */
const NUMBERS = {
  price: {
    title: "Token price",
    what: "An average over the models, to estimate the cost.",
    hint: "In US dollars per million tokens. Only for the estimated cost: it never stops any work.",
    label: "US dollars per million tokens",
    unit: "per 1M tokens",
    shown: (value: string) => (Number(value) > 0 ? formatPrice(Number(value)) : "Not set"),
    typed: (text: string) => text.replace(/[^\d.]/g, ""),
    written: (value: string) => value,
  },
  ceiling: {
    title: "Token ceiling",
    what: "The most a project may use in a month.",
    hint: "Project Managers set their limit under it. A project with its own ceiling keeps that one.",
    label: "Tokens a project may use in a month",
    unit: "tokens a month",
    shown: (value: string) => compact.format(Number(value)),
    typed: (text: string) => text.replace(/\D/g, "").slice(0, 10),
    written: grouped,
  },
} as const;

/** One number with its editor in a popover, so the month's usage stays in view. Save writes it at once. */
function NumberCard({ scope }: { readonly scope: keyof typeof NUMBERS }) {
  const settings = usePlatformSettings(scope);
  const [open, setOpen] = useState(false);
  const words = NUMBERS[scope];
  const id = `platform-${scope}`;
  const close = () => {
    settings.discard();
    setOpen(false);
  };
  if (!settings.saved)
    return (
      <Skeleton
        role="status"
        aria-label={`Loading the ${words.title.toLowerCase()}`}
        className="h-44 w-full rounded-xl"
      />
    );

  return (
    <Card className="h-full">
      <CardHeader>
        <CardTitle>{words.title}</CardTitle>
        <CardDescription>{words.what}</CardDescription>
        <CardAction>
          <Popover open={open} onOpenChange={(value) => (value ? setOpen(true) : close())}>
            <PopoverTrigger asChild>
              <Button type="button" variant="ghost" size="icon-sm" aria-label={`Edit the ${words.title.toLowerCase()}`}>
                <Pencil />
              </Button>
            </PopoverTrigger>
            <PopoverContent align="end" className="w-80 max-w-[calc(100vw-2rem)]">
              <form
                noValidate
                className="flex flex-col gap-3"
                onSubmit={(event) => {
                  event.preventDefault();
                  if (!settings.save(() => setOpen(false))) document.getElementById(id)?.focus();
                }}
              >
                <PopoverHeader>
                  <PopoverTitle>{words.title}</PopoverTitle>
                  <PopoverDescription>{words.hint}</PopoverDescription>
                </PopoverHeader>
                <InputGroup>
                  {scope === "price" && (
                    <InputGroupAddon>
                      <InputGroupText>$</InputGroupText>
                    </InputGroupAddon>
                  )}
                  <InputGroupInput
                    id={id}
                    inputMode={scope === "price" ? "decimal" : "numeric"}
                    autoComplete="off"
                    className="min-w-0 font-medium tabular-nums"
                    aria-label={words.label}
                    aria-invalid={settings.problem !== null}
                    value={words.written(settings.form?.[scope] ?? "")}
                    onChange={(event) => settings.edit({ [scope]: words.typed(event.target.value) })}
                  />
                  <InputGroupAddon align="inline-end">
                    <InputGroupText>{words.unit}</InputGroupText>
                  </InputGroupAddon>
                </InputGroup>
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
        <span className="font-heading font-semibold text-3xl tabular-nums leading-none">
          {words.shown(settings.saved[scope])}
        </span>
        <span className="text-muted-foreground text-sm">
          {Number(settings.saved[scope]) > 0 ? words.unit : "Enter a price to see the cost"}
        </span>
      </CardContent>
    </Card>
  );
}

/** What the platform used this month. */
function MonthCard({ used, price, loading }: { used: number | null; price: number | undefined; loading: boolean }) {
  const month = currentMonth();
  const facts = [
    { label: "Estimated cost", value: estimatedCost(used, price) },
    { label: "Average per day", value: used === null ? "—" : compact.format(used / month.daysGone) },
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
                  <dd className="font-medium tabular-nums">{fact.value}</dd>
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

/** This month's tokens, who used them, with the price that estimates their cost and the ceiling of a project. */
export function TokenUsageSettings() {
  const settings = usePlatformSettings("price");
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
        <div className="min-w-0 lg:col-span-6">
          <MonthCard
            used={used}
            price={settings.query.data?.data.usd_per_million_tokens}
            loading={!settings.saved || usage.isPending}
          />
        </div>
        <div className="grid min-w-0 gap-4 sm:grid-cols-2 lg:col-span-6">
          <NumberCard scope="price" />
          <NumberCard scope="ceiling" />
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
