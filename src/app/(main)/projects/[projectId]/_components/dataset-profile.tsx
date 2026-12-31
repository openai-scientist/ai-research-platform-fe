"use client";

import { memo, type ReactNode, useEffect, useMemo, useRef, useState } from "react";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { cn } from "cn";
import {
  Calendar,
  ChevronRight,
  CircleAlert,
  Hash,
  KeyRound,
  Lock,
  RotateCcw,
  Search,
  ShieldAlert,
  Type,
} from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import {
  type DatasetProfile as DatasetProfileData,
  fetchDatasets,
  type ProfileColumn,
  type ProfileFinding,
  type ProfileTable,
} from "@/lib/api/services/fetch-datasets";

const profileKey = (projectId: string, datasetId: string, versionId: string) =>
  ["projects", "detail", projectId, "datasets", datasetId, "versions", versionId, "profile"] as const;

const CHECK_LABELS: Record<string, string> = {
  column_stats: "Column statistics",
  privacy: "Personal data scan",
  suite: "Data checks",
};

const number = new Intl.NumberFormat("en-US");
const compact = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 });

function share(part: number, whole: number) {
  if (!whole) return "0%";
  const value = (part / whole) * 100;
  return value > 0 && value < 1 ? "<1%" : `${Math.round(value)}%`;
}

function formatValue(value: number | string | undefined) {
  if (value === undefined || value === null) return "–";
  if (typeof value === "number") return Number.isInteger(value) ? number.format(value) : value.toFixed(2);
  return value;
}

/** The upload profile of a dataset version, looked at again while its checks still run. */
export function useDatasetProfile(projectId: string, datasetId: string, versionId: string, enabled = true) {
  return useQuery({
    queryKey: profileKey(projectId, datasetId, versionId),
    queryFn: async ({ signal }) => (await fetchDatasets.profile(projectId, datasetId, versionId, signal)).data,
    enabled,
    // checks run in the background after upload: look again until every table has an answer
    refetchInterval: (q) => {
      const data = q.state.data as DatasetProfileData | undefined;
      return data && (data.status === "profiling" || data.tables.some((t) => t.status === "queued")) ? 4000 : false;
    },
  });
}

/** The profile's state, beside the tabs: profiled, still running, or failed with a retry. */
export function ProfileBadge({
  projectId,
  datasetId,
  versionId,
  table,
}: {
  projectId: string;
  datasetId: string;
  versionId: string;
  table: ProfileTable | undefined;
}) {
  const queryClient = useQueryClient();
  const [retrying, setRetrying] = useState(false);
  if (!table) return null;
  const retry = async () => {
    setRetrying(true);
    try {
      const result = await fetchDatasets.retryProfile(projectId, datasetId, versionId);
      toast.success(`${result.data.queued} profile ${result.data.queued === 1 ? "check" : "checks"} queued again.`);
      await queryClient.invalidateQueries({ queryKey: profileKey(projectId, datasetId, versionId) });
    } catch (error) {
      toast.error(error instanceof Error && error.message ? error.message : "Could not retry the profile checks.");
    } finally {
      setRetrying(false);
    }
  };
  return (
    <div className="flex items-center gap-1 text-muted-foreground text-xs">
      <ProfileStatus table={table} />
      {table.progress.failed > 0 && (
        <Button size="sm" variant="ghost" className="h-7" disabled={retrying} onClick={() => void retry()}>
          <RotateCcw data-icon="inline-start" />
          Retry
        </Button>
      )}
    </div>
  );
}

function ProfileStatus({ table }: { table: ProfileTable }) {
  const failed = table.checks.filter((c) => c.status === "failed");
  if (table.status === "ready") {
    return (
      <span className="inline-flex items-center gap-1.5">
        <span className="size-1.5 rounded-full bg-emerald-500" aria-hidden />
        Profiled
      </span>
    );
  }
  if (table.status === "partial") {
    return (
      <span
        className="inline-flex items-center gap-1.5"
        title={failed.map((c) => `${CHECK_LABELS[c.check] ?? c.check}: ${failureText(c.error_kind)}`).join("\n")}
      >
        <span className="size-1.5 rounded-full bg-rose-500" aria-hidden />
        {failed.length === table.progress.total
          ? `Profile unavailable: ${failureText(failed[0]?.error_kind ?? null)}`
          : `${failed.length} of ${table.progress.total} profile checks failed`}
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5" role="status">
      <span className="size-1.5 animate-pulse rounded-full bg-amber-500 motion-reduce:animate-none" aria-hidden />
      Profiling {table.progress.done} of {table.progress.total}
    </span>
  );
}

function failureText(kind: string | null) {
  if (kind === "table_too_large") return "the table is too large to check here";
  if (kind === "intake_unreadable") return "the uploaded file could not be read again";
  return "the check failed";
}

/** A column's kind as an icon, for headers: a key, a number, a date or text. */
export function ColumnTypeIcon({ column }: { column: ProfileColumn | undefined }) {
  if (!column) return null;
  return <TypeIcon column={column} />;
}

/**
 * A column's summary in one fixed-height cell, as a data explorer shows it under the header:
 * a distribution for numbers and dates, the common values with their share for categories, the
 * count for identifiers, the value for a constant, and nothing but a lock for hidden data.
 */
export function ColumnSummary({ column, revealed = false }: { column: ProfileColumn; revealed?: boolean }) {
  const total = column.valid + column.missing + column.mismatched + column.coded;
  let body: ReactNode;
  if (column.masked) {
    body = (
      <div className="flex h-full flex-col items-center justify-center gap-1 text-muted-foreground">
        <Lock className="size-4" aria-hidden />
        <span className="text-[11px]">{revealed ? "Personal data, no chart" : "Values hidden"}</span>
      </div>
    );
  } else if (column.valid > 0 && column.unique === 1) {
    body = (
      <div className="flex h-full flex-col justify-center gap-0.5">
        <span className="text-[11px] text-muted-foreground">Constant</span>
        <span className="truncate font-medium text-sm" title={column.top?.[0]?.value}>
          {column.top?.[0]?.value ?? "–"}
        </span>
        {column.missing > 0 && (
          <span className="text-[11px] text-rose-700 dark:text-rose-300">{share(column.missing, total)} empty</span>
        )}
      </div>
    );
  } else if (column.unique > 20 && column.unique === column.valid) {
    body = (
      <div className="flex h-full flex-col items-center justify-center">
        <span className="font-heading font-semibold text-xl tabular-nums">{number.format(column.unique)}</span>
        <span className="text-[11px] text-muted-foreground">unique values</span>
      </div>
    );
  } else if (column.histogram && column.histogram.length > 1 && column.unique > 2) {
    const max = Math.max(...column.histogram.map((b) => b.count), 1);
    const first = column.histogram[0];
    const last = column.histogram[column.histogram.length - 1];
    body = (
      <div className="flex h-full flex-col justify-end gap-1">
        <div className="flex h-14 items-end gap-[2px]" role="img" aria-label={`Distribution of ${column.name}`}>
          {column.histogram.map((bin, index) => (
            <span
              // biome-ignore lint/suspicious/noArrayIndexKey: bins are ordered and fixed.
              key={index}
              className="min-w-px flex-1 bg-sky-500/85 dark:bg-sky-400/80"
              style={{ height: `${Math.max((bin.count / max) * 100, bin.count ? 4 : 0)}%` }}
              title={`${formatValue(bin.from)}${bin.to !== bin.from ? ` – ${formatValue(bin.to)}` : ""}: ${number.format(bin.count)}`}
            />
          ))}
        </div>
        <div className="flex justify-between gap-2 text-[11px] text-muted-foreground tabular-nums">
          <span className="truncate">{formatValue(first.from)}</span>
          <span className="truncate">{formatValue(last.to)}</span>
        </div>
      </div>
    );
  } else {
    const items: { label: string; count: number; tone?: "empty" | "other" }[] = [];
    if (column.missing > 0) items.push({ label: "[empty]", count: column.missing, tone: "empty" });
    // three lines fit: every answer when there are that few, else two and what is left
    const lines = items.length + column.unique <= 3 ? 3 : 2;
    for (const item of column.top ?? []) {
      if (items.length >= lines) break;
      items.push({ label: item.value, count: item.count });
    }
    const shown = items.reduce((sum, item) => sum + item.count, 0);
    const rest = total - shown;
    const restValues = Math.max(column.unique - items.filter((i) => !i.tone).length, 0);
    if (rest > 0) items.push({ label: `Other (${number.format(restValues)})`, count: rest, tone: "other" });
    body = (
      <ul className="flex h-full flex-col justify-center gap-1">
        {items.slice(0, 3).map((item) => (
          <li
            key={item.label}
            className="relative flex items-center justify-between gap-2 overflow-hidden px-1.5 py-0.5"
          >
            <span
              aria-hidden
              className={cn(
                "absolute inset-y-0 left-0 rounded-sm",
                item.tone === "empty" ? "bg-rose-500/12" : "bg-sky-500/15 dark:bg-sky-400/15",
              )}
              style={{ width: `${(item.count / Math.max(total, 1)) * 100}%` }}
            />
            <span
              className={cn(
                "relative truncate text-xs",
                item.tone === "empty" && "text-rose-700 dark:text-rose-300",
                item.tone === "other" && "text-muted-foreground",
              )}
              title={item.label}
            >
              {item.label}
            </span>
            <span className="relative shrink-0 text-[11px] text-muted-foreground tabular-nums">
              {share(item.count, total)}
            </span>
          </li>
        ))}
      </ul>
    );
  }
  return <div className="h-[88px] min-w-0">{body}</div>;
}

function TypeIcon({ column }: { column: ProfileColumn }) {
  const className = "size-3.5 shrink-0 text-muted-foreground";
  if (column.type === "integer" || column.type === "float") return <Hash className={className} aria-hidden />;
  if (column.type === "datetime") return <Calendar className={className} aria-hidden />;
  if (column.unique > 0 && column.unique === column.valid) return <KeyRound className={className} aria-hidden />;
  return <Type className={className} aria-hidden />;
}

/**
 * Each column's full profile, one row per column. ``focus`` (a column name, with a counter so the
 * same column can be asked for twice) scrolls that row into view and marks it for a moment.
 */
export const ColumnList = memo(function ColumnList({
  table,
  focus,
}: {
  table: ProfileTable;
  focus?: { name: string; at: number } | null;
}) {
  const [filter, setFilter] = useState("");
  const [marked, setMarked] = useState<string | null>(null);
  const listRef = useRef<HTMLOListElement>(null);
  const columns = useMemo(() => {
    const all = table.stats?.columns ?? [];
    const needle = filter.trim().toLowerCase();
    return needle ? all.filter((c) => c.name.toLowerCase().includes(needle)) : all;
  }, [filter, table.stats]);

  useEffect(() => {
    if (!focus) return;
    setFilter("");
    setMarked(focus.name);
    // after the tab has rendered its rows
    const frame = requestAnimationFrame(() => {
      const row = Array.from(listRef.current?.querySelectorAll<HTMLElement>("[data-profile-column]") ?? []).find(
        (el) => el.dataset.profileColumn === focus.name,
      );
      row?.scrollIntoView({ behavior: "smooth", block: "center" });
    });
    const clear = window.setTimeout(() => setMarked(null), 2400);
    return () => {
      cancelAnimationFrame(frame);
      window.clearTimeout(clear);
    };
  }, [focus]);

  if (!table.stats) {
    return (
      <div className="flex flex-col gap-2">
        <Skeleton className="h-24 w-full rounded-xl" />
        <Skeleton className="h-24 w-full rounded-xl" />
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-3">
      {table.stats.columns.length > 8 && (
        <div className="relative max-w-xs">
          <Search className="absolute top-2.5 left-2.5 size-4 text-muted-foreground" aria-hidden />
          <Input
            id="profile-column-filter"
            aria-label="Filter columns"
            placeholder="Filter columns"
            className="pl-8"
            value={filter}
            onChange={(event) => setFilter(event.target.value)}
          />
        </div>
      )}
      <ol ref={listRef} className="flex flex-col divide-y overflow-hidden rounded-xl border">
        {columns.map((column) => (
          <ColumnRow
            key={column.name}
            column={column}
            rows={table.stats?.rows ?? table.rows}
            marked={marked === column.name}
          />
        ))}
      </ol>
      {columns.length === 0 && <p className="text-muted-foreground text-sm">No column matches this filter.</p>}
    </div>
  );
});

function ColumnRow({ column, rows, marked }: { column: ProfileColumn; rows: number; marked: boolean }) {
  const notes = columnNotes(column, rows);
  return (
    <li
      data-profile-column={column.name}
      className={cn(
        "grid min-w-0 scroll-mt-24 gap-4 px-4 py-4 transition-colors duration-700 md:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]",
        marked && "bg-sky-500/10",
      )}
    >
      <div className="flex min-w-0 flex-col gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <TypeIcon column={column} />
          <span className="truncate font-medium font-mono text-sm" title={column.name}>
            {column.name}
          </span>
          <span className="shrink-0 text-muted-foreground text-xs">{TYPE_WORDS[column.type] ?? column.type}</span>
        </div>
        <ColumnShape column={column} />
      </div>
      <div className="flex min-w-0 flex-col gap-2">
        <QualityBar column={column} rows={rows} />
        <dl className="grid grid-cols-[1fr_auto_auto] gap-x-3 gap-y-0.5 text-xs tabular-nums">
          <Stat label="Valid" value={column.valid} rows={rows} />
          <Stat label="Mismatched" value={column.mismatched} rows={rows} />
          <Stat label="Missing" value={column.missing} rows={rows} />
          {column.coded > 0 && <Stat label="Suspected missing code" value={column.coded} rows={rows} />}
          <dt className="text-muted-foreground">Unique</dt>
          <dd className="text-right">{compact.format(column.unique)}</dd>
          <dd />
          {column.numeric && (
            <>
              <dt className="text-muted-foreground">Mean · Std. deviation</dt>
              <dd className="text-right">{formatValue(column.numeric.mean)}</dd>
              <dd className="text-right">{formatValue(column.numeric.std)}</dd>
              <dt className="text-muted-foreground">Min · Max</dt>
              <dd className="text-right">{formatValue(column.numeric.min)}</dd>
              <dd className="text-right">{formatValue(column.numeric.max)}</dd>
              <dt className="text-muted-foreground">Quartiles 25 · 50 · 75</dt>
              <dd className="col-span-2 text-right">
                {formatValue(column.numeric.q25)} · {formatValue(column.numeric.q50)} ·{" "}
                {formatValue(column.numeric.q75)}
              </dd>
            </>
          )}
          {column.datetime && (
            <>
              <dt className="text-muted-foreground">From · To</dt>
              <dd className="col-span-2 text-right">
                {column.datetime.min.slice(0, 10)} · {column.datetime.max.slice(0, 10)}
              </dd>
            </>
          )}
        </dl>
        {notes.length > 0 && (
          <ul className="flex flex-col gap-1">
            {notes.map((note) => (
              <li
                key={note.text}
                className={cn(
                  "flex items-start gap-1.5 rounded-md px-2 py-1 text-xs",
                  note.tone === "privacy"
                    ? "bg-rose-500/10 text-rose-800 dark:text-rose-300"
                    : "bg-amber-500/10 text-amber-900 dark:text-amber-200",
                )}
              >
                {note.tone === "privacy" ? (
                  <ShieldAlert className="mt-px size-3.5 shrink-0" aria-hidden />
                ) : (
                  <CircleAlert className="mt-px size-3.5 shrink-0" aria-hidden />
                )}
                <span>{note.text}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </li>
  );
}

function Stat({ label, value, rows }: { label: string; value: number; rows: number }) {
  return (
    <>
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="text-right">{compact.format(value)}</dd>
      <dd className="text-right text-muted-foreground">{share(value, rows)}</dd>
    </>
  );
}

function QualityBar({ column, rows }: { column: ProfileColumn; rows: number }) {
  const parts = [
    { value: column.valid, className: "bg-emerald-500" },
    { value: column.coded, className: "bg-amber-500" },
    { value: column.mismatched, className: "bg-muted-foreground/50" },
    { value: column.missing, className: "bg-rose-500" },
  ];
  return (
    <div className="flex h-1.5 w-full overflow-hidden rounded-full bg-muted" aria-hidden>
      {parts.map((part, index) =>
        part.value > 0 ? (
          // biome-ignore lint/suspicious/noArrayIndexKey: the segments are fixed and ordered.
          <span key={index} className={part.className} style={{ width: `${(part.value / rows) * 100}%` }} />
        ) : null,
      )}
    </div>
  );
}

/** The histogram of a number or date column, the common values of any other; a masked column shows neither. */
export function ColumnShape({ column }: { column: ProfileColumn }) {
  if (column.masked) {
    return (
      <p className="font-mono text-muted-foreground text-xs tracking-widest">
        <span aria-hidden>•••••</span> Values hidden
      </p>
    );
  }
  if (column.histogram && column.histogram.length > 1 && column.unique > 2) {
    const max = Math.max(...column.histogram.map((b) => b.count), 1);
    const first = column.histogram[0];
    const last = column.histogram[column.histogram.length - 1];
    return (
      <figure className="flex flex-col gap-1">
        <div className="flex h-16 items-end gap-px" role="img" aria-label={`Distribution of ${column.name}`}>
          {column.histogram.map((bin, index) => (
            <span
              // biome-ignore lint/suspicious/noArrayIndexKey: bins are ordered and fixed.
              key={index}
              className="flex-1 rounded-t-sm bg-sky-500/85 dark:bg-sky-400/80"
              style={{ height: `${Math.max((bin.count / max) * 100, bin.count ? 3 : 0)}%` }}
              title={`${formatValue(bin.from)}${bin.to !== bin.from ? ` – ${formatValue(bin.to)}` : ""}: ${number.format(bin.count)}`}
            />
          ))}
        </div>
        <figcaption className="flex justify-between text-muted-foreground text-xs tabular-nums">
          <span>{formatValue(first.from)}</span>
          <span>{formatValue(last.to)}</span>
        </figcaption>
      </figure>
    );
  }
  const total = column.valid + column.missing + column.mismatched + column.coded;
  if (column.unique > 0 && column.unique === column.valid && column.valid > 20) {
    return (
      <div className="flex flex-col">
        <span className="font-heading font-semibold text-2xl tabular-nums">{number.format(column.unique)}</span>
        <span className="text-muted-foreground text-xs">unique values</span>
      </div>
    );
  }
  const top = (column.top ?? []).slice(0, 3);
  return (
    <ul className="flex flex-col gap-1 text-xs">
      {column.missing > 0 && (
        <li className="flex justify-between gap-3">
          <span className="text-rose-700 dark:text-rose-300">[empty]</span>
          <span className="text-muted-foreground tabular-nums">{share(column.missing, total)}</span>
        </li>
      )}
      {top.map((item) => (
        <li key={item.value} className="flex justify-between gap-3">
          <span className="truncate" title={item.value}>
            {item.value}
          </span>
          <span className="text-muted-foreground tabular-nums">{share(item.count, total)}</span>
        </li>
      ))}
      {(column.top?.length ?? 0) > 3 || (column.other ?? 0) > 0 ? (
        <li className="flex justify-between gap-3 text-muted-foreground">
          <span>Other ({number.format(Math.max(column.unique - top.length, 0))})</span>
          <span className="tabular-nums">
            {share(column.valid - top.reduce((sum, item) => sum + item.count, 0), total)}
          </span>
        </li>
      ) : null}
    </ul>
  );
}

function columnNotes(column: ProfileColumn, rows: number): { tone: "privacy" | "warning"; text: string }[] {
  const notes: { tone: "privacy" | "warning"; text: string }[] = [];
  if (column.personal) {
    notes.push({
      tone: "privacy",
      text: column.masked
        ? "Likely personal data: values are hidden here and from the agent."
        : "Likely personal data. Review it in Personal data.",
    });
  }
  if (column.coded > 0) {
    const codes = column.codes?.length ? column.codes.join(", ") : "A declared code";
    notes.push({
      tone: "warning",
      text: `${codes} appears ${number.format(column.coded)} times and may mean a missing value. It is not changed.`,
    });
  }
  if (column.mismatched > 0) {
    notes.push({
      tone: "warning",
      text: `${number.format(column.mismatched)} cells do not read as a ${TYPE_WORDS[column.type] ?? column.type}. They are kept as written.`,
    });
  }
  if (column.valid > 0 && column.unique === 1) {
    notes.push({ tone: "warning", text: "Every value is the same." });
  }
  if (rows > 0 && column.missing / rows >= 0.5) {
    notes.push({ tone: "warning", text: `${share(column.missing, rows)} of the cells are empty.` });
  }
  return notes;
}

/** Column types in words a researcher uses. */
const TYPE_WORDS: Record<string, string> = {
  integer: "whole number",
  float: "number",
  categorical: "category",
  datetime: "date",
  boolean: "yes / no",
};

/** Checks that read the same thing another way are shown as one issue. */
const SAME_ISSUE: Record<string, string> = { isolation_forest: "unusual_rows", mcd: "unusual_rows" };

const ISSUE_TITLES: Record<string, string> = {
  exact_duplicates: "Duplicate rows",
  label_variants: "One label written several ways",
  missing_words: "Words that may mean missing",
  end_codes: "Values that may be missing codes",
  floor_ceiling: "Values piled at one end",
  extreme_values: "Extreme values",
  unusual_rows: "Unusual rows",
  unit_scale: "Values on another scale or unit",
  cross_rules: "Values that break a rule between columns",
  intake_cells: "Cells that did not read as their type",
  sparse_levels: "Rare categories",
  zero_inflation: "Mostly zeros",
  scale_spread: "Columns on very different scales",
  structured_text: "Text that may hold structured values",
  unit_candidates: "Possible unit columns",
  keys_and_units: "Key and unit candidates",
  drift: "Values that drift along the row order",
  change_points: "Shifts along the row order",
  repeated_configuration: "Repeated measurements of one unit",
};

/** The issues that may need a decision before analysis; the others describe the table. */
const TO_REVIEW = new Set([
  "exact_duplicates",
  "label_variants",
  "missing_words",
  "end_codes",
  "floor_ceiling",
  "extreme_values",
  "unusual_rows",
  "unit_scale",
  "cross_rules",
  "intake_cells",
]);

const issueOf = (check: string) => SAME_ISSUE[check] ?? check;

/** How many issues may need a decision: the count the tab and the summary show. */
export function issuesToReview(findings: readonly ProfileFinding[]) {
  return new Set(findings.map((f) => issueOf(f.check)).filter((issue) => TO_REVIEW.has(issue))).size;
}

function humanize(value: string) {
  const text = value.replace(/_/g, " ");
  return text.charAt(0).toUpperCase() + text.slice(1);
}

type Issue = { key: string; findings: ProfileFinding[] };

function issuesOf(findings: readonly ProfileFinding[]): Issue[] {
  const groups = new Map<string, ProfileFinding[]>();
  for (const finding of findings) {
    const key = issueOf(finding.check);
    groups.set(key, [...(groups.get(key) ?? []), finding]);
  }
  return [...groups.entries()].map(([key, list]) => ({ key, findings: list }));
}

function count(finding: ProfileFinding, name: string): number | undefined {
  const value = finding.counts?.[name];
  return typeof value === "number" ? value : undefined;
}

/** One plain sentence with the numbers that make the issue concrete. */
function issueDetail(issue: Issue): string | null {
  const [first] = issue.findings;
  const plural = (n: number, one: string, many = `${one}s`) => `${number.format(n)} ${n === 1 ? one : many}`;
  switch (issue.key) {
    case "exact_duplicates": {
      const n = count(first, "n_duplicates");
      return n === undefined ? null : `${plural(n, "row repeats", "rows repeat")} another row exactly.`;
    }
    case "label_variants": {
      const n = count(first, "n_in_variants");
      return n === undefined
        ? null
        : `${plural(n, "cell spells", "cells spell")} a label another way, such as a different case.`;
    }
    case "unusual_rows": {
      const flagged = issue.findings.map((f) => count(f, "n_flagged") ?? 0);
      const most = Math.max(...flagged);
      const methods = issue.findings.length;
      return `Up to ${plural(most, "row stands", "rows stand")} apart from the rest${methods > 1 ? `, flagged by ${methods} methods` : ""}.`;
    }
    case "intake_cells": {
      const n = issue.findings.reduce((sum, finding) => sum + (count(finding, "n_minority") ?? 0), 0);
      return n === 0
        ? null
        : `${plural(n, "cell does", "cells do")} not fit the rest of the column, such as a word among numbers. Runs read ${n === 1 ? "it" : "them"} as empty; your file is unchanged.`;
    }
    case "end_codes": {
      const value = first.statistics?.value;
      const n = count(first, "n_rows");
      return value !== undefined && n !== undefined
        ? `${plural(n, "cell holds", "cells hold")} ${String(value).replace(/\.0$/, "")}, which may mean a missing value.`
        : null;
    }
    case "floor_ceiling": {
      const n = count(first, "n_at_end");
      return n === undefined ? null : `${plural(n, "row sits", "rows sit")} at the lowest or highest value.`;
    }
    case "zero_inflation": {
      const n = count(first, "n_zero");
      const rows = count(first, "n_rows");
      return n === undefined || !rows ? null : `${plural(n, "row is", "rows are")} 0 (${share(n, rows)}).`;
    }
    case "sparse_levels": {
      const n = count(first, "n_in_sparse");
      return n === undefined ? null : `A category holds only ${plural(n, "row")}.`;
    }
    case "unit_candidates":
      return "Columns whose values could name the unit each row describes.";
    case "structured_text":
      return "Text columns whose values may carry an order, a unit or a list.";
    default:
      return null;
  }
}

/** The findings of the data checks as issues: those to review first, the structural notes folded. */
export const FindingList = memo(function FindingList({
  table,
  onColumn,
}: {
  table: ProfileTable;
  /** Opens a column's details, when the caller can show them. */
  onColumn?: (name: string) => void;
}) {
  const [showReference, setShowReference] = useState(false);
  const suite = table.checks.find((c) => c.check === "suite");
  if (!table.findings) {
    if (suite?.status === "failed") {
      return (
        <p className="text-muted-foreground text-sm">Data checks are unavailable: {failureText(suite.error_kind)}.</p>
      );
    }
    return <Skeleton className="h-24 w-full rounded-xl" />;
  }
  const issues = issuesOf(table.findings);
  const review = issues.filter((issue) => TO_REVIEW.has(issue.key));
  const reference = issues.filter((issue) => !TO_REVIEW.has(issue.key));
  if (issues.length === 0) {
    return <p className="text-muted-foreground text-sm">The data checks found no issue.</p>;
  }
  return (
    <div className="flex flex-col gap-4">
      {review.length > 0 ? (
        <ul className="flex flex-col divide-y overflow-hidden rounded-xl border" aria-label="Issues to review">
          {review.map((issue) => (
            <IssueRow key={issue.key} issue={issue} onColumn={onColumn} />
          ))}
        </ul>
      ) : (
        <p className="text-muted-foreground text-sm">Nothing needs a decision before analysis.</p>
      )}
      {reference.length > 0 && (
        <div className="flex flex-col gap-2">
          <button
            type="button"
            onClick={() => setShowReference((open) => !open)}
            aria-expanded={showReference}
            className="inline-flex cursor-pointer items-center gap-1.5 self-start rounded-md text-muted-foreground text-xs transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <ChevronRight className={cn("size-3.5 transition-transform", showReference && "rotate-90")} aria-hidden />
            {reference.length} {reference.length === 1 ? "note" : "notes"} about the table's structure
          </button>
          {showReference && (
            <ul className="flex flex-col gap-2 pl-5" aria-label="Notes about the table's structure">
              {reference.map((issue) => (
                <IssueRow key={issue.key} issue={issue} onColumn={onColumn} quiet />
              ))}
            </ul>
          )}
        </div>
      )}
      <p className="text-muted-foreground text-xs">
        Found by the checks Data preparation runs before a role or an outcome is chosen. Nothing is changed here.
      </p>
    </div>
  );
});

function IssueRow({
  issue,
  onColumn,
  quiet = false,
}: {
  issue: Issue;
  onColumn?: (name: string) => void;
  quiet?: boolean;
}) {
  const columns = [...new Set(issue.findings.flatMap((f) => f.columns ?? []))];
  // a duplicate is a whole row: naming every column says nothing
  const wholeRow = issue.key === "exact_duplicates";
  const shown = wholeRow ? [] : columns.slice(0, 3);
  const detail = issueDetail(issue);
  return (
    <li className={cn("flex flex-wrap items-start justify-between gap-x-4 gap-y-1.5", !quiet && "px-4 py-3")}>
      <div className="flex min-w-0 flex-1 gap-2.5">
        {!quiet && <span className="mt-1.5 size-1.5 shrink-0 rounded-full bg-amber-500" aria-hidden />}
        <div className="flex min-w-0 flex-col gap-0.5">
          <span className={cn("font-medium", quiet ? "text-xs" : "text-sm")}>
            {ISSUE_TITLES[issue.key] ?? humanize(issue.key)}
          </span>
          {detail && <span className="text-muted-foreground text-xs">{detail}</span>}
        </div>
      </div>
      <div className="flex shrink-0 flex-wrap items-center gap-1">
        {wholeRow && <span className="text-[11px] text-muted-foreground">Whole row</span>}
        {shown.map((name) =>
          onColumn ? (
            <button
              key={name}
              type="button"
              onClick={() => onColumn(name)}
              title={`Open the details of ${name}`}
              className="cursor-pointer rounded bg-muted px-1.5 py-0.5 font-mono text-[11px] text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {name}
            </button>
          ) : (
            <span key={name} className="rounded bg-muted px-1.5 py-0.5 font-mono text-[11px] text-muted-foreground">
              {name}
            </span>
          ),
        )}
        {columns.length > shown.length && !wholeRow && (
          <span className="text-[11px] text-muted-foreground" title={columns.slice(3).join(", ")}>
            +{columns.length - shown.length}
          </span>
        )}
      </div>
    </li>
  );
}
