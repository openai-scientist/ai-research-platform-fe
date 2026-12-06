"use client";

import { useEffect, useState } from "react";

import { cn } from "cn";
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
import { Progress } from "@/components/ui/progress";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { useProjectUsageQuery } from "@/hooks/use-admin-query";

import { fieldId, type NumberKey, numberSpec } from "../../_components/platform-settings/platform-settings-model";
import { usePlatformSettings } from "../../_components/platform-settings/use-platform-settings";
import { useAdminAccess } from "../../_components/use-admin-access";
import { DAY_MS } from "./provider-data";

const compact = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 });
const monthFormatter = new Intl.DateTimeFormat("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });

type Settings = ReturnType<typeof usePlatformSettings>;

function amount(value: string | undefined) {
  if (!value || !/^\d+$/.test(value)) return null;
  return Number(value);
}

/** The current calendar month in UTC: its first instant, the next month's, and the days left. */
function currentMonth() {
  const now = new Date();
  const start = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1);
  const next = Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1);
  return { start, next, daysLeft: Math.max(1, Math.ceil((next - now.getTime()) / DAY_MS)) };
}

function meterTone(share: number) {
  if (share >= 0.9) return { indicator: "*:data-[slot=progress-indicator]:bg-destructive", text: "text-destructive" };
  if (share >= 0.7) {
    return { indicator: "*:data-[slot=progress-indicator]:bg-amber-500", text: "text-amber-700 dark:text-amber-400" };
  }
  return { indicator: "", text: "text-foreground" };
}

/** Saves the draft and reports when it is done: true when it went through, false when it failed. */
function useSaveLimit(settings: Settings, onSaved: () => void) {
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    if (saving && !settings.pending) {
      setSaving(false);
      if (!settings.dirty) onSaved();
    }
  }, [saving, settings.pending, settings.dirty, onSaved]);

  return () => {
    if (!settings.dirty) {
      onSaved();
      return;
    }
    const [first] = Object.keys(settings.problems);
    if (first) {
      settings.report(first);
      document.getElementById(fieldId(first))?.focus();
      return;
    }
    setSaving(true);
    settings.save();
  };
}

const grouped = (digits: string) => digits.replace(/\B(?=(\d{3})+(?!\d))/g, ",");

/** Round to two significant figures, so a quick pick reads as 500M rather than 499,999,872. */
function roundNice(value: number) {
  if (value <= 0) return 0;
  const magnitude = 10 ** Math.max(0, Math.floor(Math.log10(value)) - 1);
  return Math.round(value / magnitude) * magnitude;
}

/**
 * A limit's editor in a popover from its pencil, so the value and the meter stay in view. The field groups
 * digits as they are typed; quick picks scale the saved value; Save writes the settings at once.
 */
function LimitPopover({
  field,
  title,
  settings,
  open,
  disabled,
  onOpenChange,
}: {
  readonly field: NumberKey;
  readonly title: string;
  readonly settings: Settings;
  readonly open: boolean;
  readonly disabled?: boolean;
  readonly onOpenChange: (open: boolean) => void;
}) {
  const id = fieldId(field);
  const spec = numberSpec(field);
  const saved = amount(settings.saved?.numbers[field]);
  const draft = settings.form?.numbers[field] ?? "";
  const next = amount(draft);
  const close = () => {
    settings.discard();
    onOpenChange(false);
  };
  const save = useSaveLimit(settings, () => onOpenChange(false));
  const picks = saved ? [0.5, 2, 5].map((factor) => roundNice(saved * factor)) : [];
  const change = next !== null && saved !== null && next !== saved ? (next - saved) / saved : null;

  return (
    <Popover open={open} onOpenChange={(value) => (value ? onOpenChange(true) : close())}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          aria-label={`Edit ${title.toLowerCase()}`}
          disabled={disabled}
        >
          <Pencil />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-80">
        <form
          noValidate
          className="flex flex-col gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            save();
          }}
        >
          <PopoverHeader>
            <PopoverTitle>{title}</PopoverTitle>
            <PopoverDescription>{spec.hint}</PopoverDescription>
          </PopoverHeader>
          <InputGroup>
            <InputGroupInput
              id={id}
              inputMode="numeric"
              autoComplete="off"
              className="min-w-0 font-medium tabular-nums"
              aria-label={spec.label}
              aria-invalid={field in settings.problems}
              value={/^\d+$/.test(draft) ? grouped(draft) : draft}
              onChange={(event) => settings.setNumber(field, event.target.value.replace(/[^\d]/g, ""))}
            />
            <InputGroupAddon align="inline-end">
              <InputGroupText>{spec.unit}</InputGroupText>
            </InputGroupAddon>
          </InputGroup>
          {picks.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-muted-foreground text-xs">Quick pick</span>
              {picks.map((value) => (
                <Button
                  key={value}
                  type="button"
                  variant={next === value ? "default" : "outline"}
                  size="xs"
                  className="tabular-nums"
                  onClick={() => settings.setNumber(field, String(value))}
                >
                  {compact.format(value)}
                </Button>
              ))}
            </div>
          )}
          <p className="text-muted-foreground text-xs tabular-nums">
            {saved === null ? "Not set" : `Now ${compact.format(saved)}`}
            {next !== null && next !== saved && (
              <>
                {" → "}
                <span className="font-medium text-foreground">{compact.format(next)}</span>
                {change !== null && ` (${change > 0 ? "+" : ""}${Math.round(change * 100)}%)`}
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
  );
}

/** This month's platform usage against the platform's monthly limit. */
function PlatformMeter({
  settings,
  used,
  runs,
  loading,
  editing,
  locked,
  onOpenChange,
}: {
  readonly settings: Settings;
  readonly used: number | null;
  readonly runs: number | null;
  readonly loading: boolean;
  readonly editing: boolean;
  /** Another limit is being edited. */
  readonly locked: boolean;
  readonly onOpenChange: (open: boolean) => void;
}) {
  const month = currentMonth();
  const limit = amount(settings.saved?.numbers.platform_monthly_token_limit);
  const share = used !== null && limit ? used / limit : 0;
  const tone = meterTone(share);
  const perRun = used !== null && runs ? used / runs : null;

  return (
    <Card>
      <CardHeader>
        <CardTitle>Platform this month</CardTitle>
        <CardDescription>
          {monthFormatter.format(month.start)} (UTC) · tokens used by runs started this month
        </CardDescription>
        <CardAction>
          <span className="flex items-center gap-1.5 whitespace-nowrap rounded-full bg-muted px-2.5 py-1 text-muted-foreground text-xs">
            <CalendarClock className="size-3.5" aria-hidden="true" />
            Resets in {month.daysLeft} {month.daysLeft === 1 ? "day" : "days"}
          </span>
        </CardAction>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        {loading ? (
          <Skeleton role="status" aria-label="Loading this month's usage" className="h-20 w-full" />
        ) : (
          <>
            <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-2">
              <div className="flex items-baseline gap-2">
                <span className={cn("font-heading font-semibold text-4xl tabular-nums leading-none", tone.text)}>
                  {used === null ? "—" : compact.format(used)}
                </span>
                <span className="text-lg text-muted-foreground tabular-nums">
                  / {limit === null ? "—" : compact.format(limit)} tokens
                </span>
                <LimitPopover
                  field="platform_monthly_token_limit"
                  title="Platform monthly limit"
                  settings={settings}
                  open={editing}
                  disabled={locked}
                  onOpenChange={onOpenChange}
                />
              </div>
              {limit !== null && used !== null && (
                <span className={cn("font-medium text-sm tabular-nums", tone.text)}>
                  {Math.round(share * 100)}% used · {compact.format(Math.max(limit - used, 0))} left
                </span>
              )}
            </div>
            <Progress
              value={Math.min(share, 1) * 100}
              aria-label="Platform tokens used this month"
              className={cn("h-3", tone.indicator)}
            />
            <dl className="grid grid-cols-2 gap-3 pt-1 sm:grid-cols-3">
              <div className="flex flex-col">
                <dt className="text-muted-foreground text-xs">Runs started</dt>
                <dd className="font-medium tabular-nums">{runs === null ? "—" : runs.toLocaleString("en-US")}</dd>
              </div>
              <div className="flex flex-col">
                <dt className="text-muted-foreground text-xs">Average per run</dt>
                <dd className="font-medium tabular-nums">{perRun === null ? "—" : compact.format(perRun)}</dd>
              </div>
              <div className="flex flex-col">
                <dt className="text-muted-foreground text-xs">Daily pace to stay under</dt>
                <dd className="font-medium tabular-nums">
                  {limit === null || used === null
                    ? "—"
                    : `${compact.format(Math.max(limit - used, 0) / month.daysLeft)} / day`}
                </dd>
              </div>
            </dl>
          </>
        )}
      </CardContent>
    </Card>
  );
}

type ProjectRow = { id: string; name: string; manager: string | null; tokens: number; runs: number };

function TopProjects({
  rows,
  loading,
  failed,
  perUserLimit,
}: {
  readonly rows: ProjectRow[];
  readonly loading: boolean;
  readonly failed: boolean;
  readonly perUserLimit: number | null;
}) {
  const peak = Math.max(1, perUserLimit !== null ? perUserLimit * 1.05 : 0, ...rows.map((row) => row.tokens));
  return (
    <Card className="h-full">
      <CardHeader className="border-b">
        <CardTitle>Top projects this month</CardTitle>
        <CardDescription>
          Tokens used by runs started this month.
          {perUserLimit !== null &&
            ` The dashed line marks the ${compact.format(perUserLimit)} per-user monthly limit.`}
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-1 flex-col pt-4">
        {loading && (
          <div className="flex flex-col gap-3" role="status" aria-label="Loading top projects">
            {["a", "b", "c", "d"].map((key) => (
              <Skeleton key={key} className="h-9 w-full" />
            ))}
          </div>
        )}
        {!loading && rows.length === 0 && (
          <Empty className="flex-1 border border-dashed">
            <EmptyHeader>
              <EmptyDescription>
                {failed ? "Usage is unavailable right now." : "No runs have started this month."}
              </EmptyDescription>
            </EmptyHeader>
          </Empty>
        )}
        {!loading && rows.length > 0 && (
          <ul className="flex flex-col gap-3.5">
            {rows.map((row) => {
              const over = perUserLimit !== null && row.tokens > perUserLimit;
              return (
                <li key={row.id} className="flex flex-col gap-1.5">
                  <div className="flex min-w-0 flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
                    <span className="min-w-0 wrap-break-word font-medium text-sm leading-snug">{row.name}</span>
                    <span className="text-muted-foreground text-xs">
                      {row.manager && <>{row.manager} · </>}
                      <span className="whitespace-nowrap tabular-nums">
                        {row.runs} {row.runs === 1 ? "run" : "runs"}
                      </span>
                    </span>
                  </div>
                  <div className="flex items-center gap-2.5">
                    <div className="relative h-2 flex-1 rounded-full bg-muted" aria-hidden="true">
                      <div
                        className={cn("h-full rounded-full", over ? "bg-amber-500" : "bg-sky-500")}
                        style={{ width: `${(row.tokens / peak) * 100}%` }}
                      />
                      {perUserLimit !== null && (
                        <div
                          className="pointer-events-none absolute -top-1.5 -bottom-1.5 border-foreground/50 border-l border-dashed"
                          style={{ left: `${(perUserLimit / peak) * 100}%` }}
                        />
                      )}
                    </div>
                    <span
                      className={cn(
                        "w-12 shrink-0 text-right font-medium text-xs tabular-nums",
                        over ? "text-amber-700 dark:text-amber-400" : "text-foreground",
                      )}
                    >
                      {compact.format(row.tokens)}
                    </span>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}

const LIMIT_ROWS: { key: NumberKey; title: string; note: string }[] = [
  { key: "user_monthly_token_limit", title: "Per user / month", note: "Each user's runs, per calendar month" },
  { key: "run_default_token_budget", title: "Default run budget", note: "What a new run starts with" },
  { key: "run_max_token_budget", title: "Maximum run budget", note: "The most a single run may have" },
  { key: "credits_per_million_tokens", title: "Credit rate", note: "Credits per million tokens" },
];

function LimitsList({
  settings,
  editing,
  onEditingChange,
}: {
  readonly settings: Settings;
  readonly editing: NumberKey | null;
  readonly onEditingChange: (key: NumberKey | null) => void;
}) {
  return (
    <Card className="h-full">
      <CardHeader className="border-b">
        <CardTitle>Limits</CardTitle>
        <CardDescription>Input and output tokens count together.</CardDescription>
      </CardHeader>
      <CardContent className="pt-0">
        <ul className="divide-y">
          {LIMIT_ROWS.map((row) => {
            const value = amount(settings.saved?.numbers[row.key]);
            const unavailable = row.key === "credits_per_million_tokens" && !settings.supportsCreditRate;
            return (
              <li key={row.key} className="py-3">
                <div className="flex items-center gap-3">
                  <div className="flex min-w-0 flex-1 flex-col">
                    <span className="font-medium text-sm">{row.title}</span>
                    <span className="truncate text-muted-foreground text-xs" title={numberSpec(row.key).hint}>
                      {unavailable ? "Update the backend to edit the credit rate." : row.note}
                    </span>
                  </div>
                  <span className="shrink-0 font-heading font-semibold tabular-nums">
                    {value === null ? "—" : compact.format(value)}
                    <span className="ml-1 font-normal font-sans text-muted-foreground text-xs">
                      {numberSpec(row.key).unit}
                    </span>
                  </span>
                  <LimitPopover
                    field={row.key}
                    title={row.title}
                    settings={settings}
                    open={editing === row.key}
                    disabled={unavailable || (editing !== null && editing !== row.key)}
                    onOpenChange={(open) => onEditingChange(open ? row.key : null)}
                  />
                </div>
              </li>
            );
          })}
        </ul>
      </CardContent>
    </Card>
  );
}

/** Token limits as a quota tracker: this month's usage against the limits, which are edited in place. */
export function TokenLimitsSettings() {
  const settings = usePlatformSettings("tokens");
  const { enabled } = useAdminAccess();
  const [editing, setEditing] = useState<NumberKey | null>(null);
  const [month] = useState(currentMonth);
  const usage = useProjectUsageQuery(
    { from: new Date(month.start).toISOString(), to: new Date(month.next - 1).toISOString(), limit: 100, offset: 0 },
    { enabled },
  );
  const items = usage.data?.data ?? [];
  const used = usage.data ? items.reduce((sum, item) => sum + item.tokens_used, 0) : null;
  const runs = usage.data ? items.reduce((sum, item) => sum + item.run_count, 0) : null;
  const rows: ProjectRow[] = items
    .filter((item) => item.tokens_used > 0)
    .slice(0, 6)
    .map((item) => ({
      id: item.project_id,
      name: item.project_name,
      manager: item.managers?.[0]?.display_name ?? null,
      tokens: item.tokens_used,
      runs: item.run_count,
    }));

  if (!settings.saved && settings.query.isError) {
    return (
      <div>
        <Button
          variant="outline"
          size="sm"
          disabled={settings.query.isFetching}
          onClick={() => void settings.query.refetch()}
        >
          Retry loading token limits
        </Button>
      </div>
    );
  }

  return (
    <div className="flex min-w-0 flex-col gap-4">
      <PlatformMeter
        settings={settings}
        used={used}
        runs={runs}
        loading={!settings.saved || usage.isPending}
        editing={editing === "platform_monthly_token_limit"}
        locked={editing !== null && editing !== "platform_monthly_token_limit"}
        onOpenChange={(open) => setEditing(open ? "platform_monthly_token_limit" : null)}
      />
      <div className="grid grid-cols-1 items-stretch gap-4 lg:grid-cols-12">
        <div className="min-w-0 lg:col-span-7">
          <TopProjects
            rows={rows}
            loading={usage.isPending}
            failed={usage.isError}
            perUserLimit={amount(settings.saved?.numbers.user_monthly_token_limit)}
          />
        </div>
        <div className="min-w-0 lg:col-span-5">
          {settings.saved ? (
            <LimitsList settings={settings} editing={editing} onEditingChange={setEditing} />
          ) : (
            <Skeleton role="status" aria-label="Loading limits" className="h-72 w-full rounded-xl" />
          )}
        </div>
      </div>
    </div>
  );
}
