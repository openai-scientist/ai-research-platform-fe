"use client";

import { useMemo, useState } from "react";

import { AlertTriangle, CheckCircle2, ClipboardCheck, MinusCircle } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import type { CoverageCard, CoverageEntry } from "@/lib/api/services/dsw";

import { StudioErrorAlert } from "../../studio-error-alert";
import {
  describeDiagnoseError,
  formatCoverageKind,
  formatCoverageReason,
  readCoverageNotConsidered,
  summarizeCoverage,
} from "./diagnose-model";

type CoverageFilter = "all" | "unchecked" | "checked" | "not_applicable";

const CHECK_NAME_LABELS: Record<string, string> = {
  co_missing: "Co-missingness",
  little_mcar: "Little's MCAR",
  missing_words: "Missing tokens",
  end_codes: "Sentinel codes",
  exact_duplicates: "Exact duplicates",
  key_candidates: "Key candidates",
  unit_candidates: "Unit candidates",
  repeated_configuration: "Repeated patterns",
  extreme_values: "Extreme values",
  mcd: "MCD outlier",
  isolation_forest: "Isolation forest",
  unit_scale: "Unit scale",
  sorted_by_outcome: "Sorted by outcome",
  out_of_range: "Range bounds",
};

function formatCheckTag(check: string): string {
  return (
    CHECK_NAME_LABELS[check] ??
    check
      .replaceAll("_", " ")
      .replace(/^\w/, (c) => c.toUpperCase())
      .trim()
  );
}

function formatFindingSummary(
  columns: readonly string[],
  check: string,
): { text: string; tooltip: string | undefined } {
  if (columns.length === 0) return { text: formatCheckTag(check), tooltip: undefined };
  if (columns.length <= 2) return { text: columns.join(", "), tooltip: undefined };
  return {
    text: `${columns.slice(0, 2).join(", ")} +${columns.length - 2}`,
    tooltip: columns.join(", "),
  };
}

const STATE_PILL: Record<CoverageEntry["state"], { label: string; className: string }> = {
  checked: {
    label: "Checked",
    className: "border-teal-600/30 bg-teal-500/10 text-teal-800 dark:border-teal-400/35 dark:text-teal-300",
  },
  unchecked: {
    label: "Unchecked",
    className: "border-amber-600/35 bg-amber-500/12 text-amber-900 dark:border-amber-400/35 dark:text-amber-200",
  },
  not_applicable: {
    label: "N/A",
    className: "text-muted-foreground",
  },
};

function StateIcon({ state }: { state: CoverageEntry["state"] }) {
  if (state === "checked") {
    return <CheckCircle2 className="size-3.5 text-teal-600 dark:text-teal-400" aria-hidden="true" />;
  }
  if (state === "unchecked") {
    return <AlertTriangle className="size-3.5 text-amber-600 dark:text-amber-400" aria-hidden="true" />;
  }
  return <MinusCircle className="size-3.5 text-muted-foreground" aria-hidden="true" />;
}

export function CoveragePanel({
  coverage,
  isLoading,
  isError,
  error,
  projectId,
  datasetId,
  onErrorAction,
  embedded = false,
}: {
  coverage: CoverageCard | undefined;
  isLoading: boolean;
  isError: boolean;
  error: unknown;
  projectId: string;
  datasetId?: string | null;
  onErrorAction?: (action: { kind: string }) => void;
  embedded?: boolean;
}) {
  const [filter, setFilter] = useState<CoverageFilter>("all");
  const summary = useMemo(() => summarizeCoverage(coverage), [coverage]);

  const filteredEntries = useMemo(() => {
    const entries = coverage?.entries ?? [];
    if (filter === "all") return entries;
    return entries.filter((entry) => entry.state === filter);
  }, [coverage?.entries, filter]);

  const body = (
    <div className="flex flex-col gap-3.5">
      {isLoading && (
        <div className="flex flex-col gap-2" role="status" aria-label="Loading coverage card">
          <Skeleton className="h-12 w-full" />
          <Skeleton className="h-10 w-full" />
          <Skeleton className="h-10 w-full" />
          <Skeleton className="h-10 w-full" />
        </div>
      )}

      {!isLoading && isError && (
        <StudioErrorAlert
          error={describeDiagnoseError(error, { area: "coverage", projectId, datasetId })}
          onAction={onErrorAction ?? (() => undefined)}
        />
      )}

      {!isLoading && !isError && !coverage && (
        <Empty className="border">
          <EmptyHeader>
            <EmptyTitle>Coverage card not available</EmptyTitle>
            <EmptyDescription>Run the check suite to generate the coverage card for this dataset.</EmptyDescription>
          </EmptyHeader>
        </Empty>
      )}

      {!isLoading && !isError && coverage && (
        <>
          {/* Summary strip + filter row */}
          <div className="grid grid-cols-3 gap-2">
            <div className="flex items-center justify-between rounded-lg border border-teal-600/20 bg-teal-500/[0.06] px-3 py-2 text-xs dark:border-teal-400/20">
              <span className="font-medium text-teal-900 dark:text-teal-200">Checked</span>
              <span className="font-mono font-semibold text-sm text-teal-900 tabular-nums dark:text-teal-200">
                {summary.checked}/{summary.total}
              </span>
            </div>
            <div className="flex items-center justify-between rounded-lg border border-amber-500/25 bg-amber-500/[0.06] px-3 py-2 text-xs dark:border-amber-400/25">
              <span className="font-medium text-amber-900 dark:text-amber-200">Unchecked</span>
              <span className="font-mono font-semibold text-amber-900 text-sm tabular-nums dark:text-amber-200">
                {summary.unchecked}
              </span>
            </div>
            <div className="flex items-center justify-between rounded-lg border bg-muted/35 px-3 py-2 text-xs">
              <span className="font-medium text-muted-foreground">Not applicable</span>
              <span className="font-mono font-semibold text-foreground text-sm tabular-nums">
                {summary.notApplicable}
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <ToggleGroup
              type="single"
              variant="outline"
              size="sm"
              spacing={0}
              value={filter}
              onValueChange={(value) => {
                if (value === "all" || value === "unchecked" || value === "checked" || value === "not_applicable") {
                  setFilter(value);
                }
              }}
              aria-label="Filter coverage entries"
            >
              <ToggleGroupItem value="all" className="text-xs">
                All ({summary.total})
              </ToggleGroupItem>
              <ToggleGroupItem value="unchecked" className="text-xs">
                Unchecked ({summary.unchecked})
              </ToggleGroupItem>
              <ToggleGroupItem value="checked" className="text-xs">
                Checked ({summary.checked})
              </ToggleGroupItem>
              <ToggleGroupItem value="not_applicable" className="text-xs">
                N/A ({summary.notApplicable})
              </ToggleGroupItem>
            </ToggleGroup>
          </div>

          {filteredEntries.length === 0 ? (
            <Empty className="border">
              <EmptyHeader>
                <EmptyTitle>No error classes in this filter</EmptyTitle>
                <EmptyDescription>Switch coverage filters to view the full catalogue.</EmptyDescription>
              </EmptyHeader>
            </Empty>
          ) : (
            <>
              {/* Narrow viewport cards */}
              <ul className="flex flex-col divide-y rounded-lg border sm:hidden">
                {filteredEntries.map((entry) => {
                  const pill = STATE_PILL[entry.state];
                  const notConsidered = readCoverageNotConsidered(entry);
                  const linkedFindings = entry.findings ?? [];
                  return (
                    <li key={entry.kind} className="flex flex-col gap-2 p-3 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5">
                          <StateIcon state={entry.state} />
                          <span className="font-medium text-foreground">
                            {formatCoverageKind(entry.kind, entry.name)}
                          </span>
                        </div>
                        <Badge variant="outline" className={`text-[10px] ${pill.className}`}>
                          {pill.label}
                        </Badge>
                      </div>

                      {entry.checks.length > 0 && (
                        <div className="flex flex-wrap items-center gap-1">
                          {entry.checks.map((check) => (
                            <span
                              key={check}
                              className="rounded border border-border/70 bg-muted/45 px-1.5 py-0.5 text-[11px] text-foreground/85"
                            >
                              {formatCheckTag(check)}
                            </span>
                          ))}
                        </div>
                      )}

                      {entry.reasons.length > 0 && (
                        <p className="text-[11px] text-muted-foreground">
                          {entry.reasons.map(formatCoverageReason).join(" · ")}
                        </p>
                      )}

                      {linkedFindings.length > 0 && (
                        <div className="flex flex-wrap items-center gap-1">
                          {linkedFindings.map((f) => {
                            const summaryCol = formatFindingSummary(f.columns, f.check);
                            return (
                              <span
                                key={f.id}
                                title={summaryCol.tooltip}
                                className="inline-flex max-w-full items-center gap-1 rounded border border-border/75 bg-muted/40 px-1.5 py-0.5 font-mono text-[10.5px] text-foreground"
                              >
                                <span className="truncate">{summaryCol.text}</span>
                                <span className="shrink-0 text-muted-foreground">· {f.status}</span>
                              </span>
                            );
                          })}
                        </div>
                      )}

                      {notConsidered && (
                        <p className="text-[11px] text-amber-800 dark:text-amber-300">
                          Excluded from leakage check ({notConsidered.n}): {notConsidered.columns.join(", ")}
                        </p>
                      )}
                    </li>
                  );
                })}
              </ul>

              {/* Desktop table */}
              <div className="hidden overflow-hidden rounded-lg border sm:block">
                <Table className="w-full table-fixed text-xs">
                  <TableHeader>
                    <TableRow className="bg-muted/35 hover:bg-muted/35">
                      <TableHead className="h-9 w-[28%] font-mono font-normal text-[10.5px] text-muted-foreground uppercase tracking-wider">
                        Error class
                      </TableHead>
                      <TableHead className="h-9 w-[14%] font-mono font-normal text-[10.5px] text-muted-foreground uppercase tracking-wider">
                        Status
                      </TableHead>
                      <TableHead className="h-9 w-[26%] font-mono font-normal text-[10.5px] text-muted-foreground uppercase tracking-wider">
                        Checks run
                      </TableHead>
                      <TableHead className="h-9 w-[32%] font-mono font-normal text-[10.5px] text-muted-foreground uppercase tracking-wider">
                        Findings
                      </TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {filteredEntries.map((entry) => {
                      const pill = STATE_PILL[entry.state];
                      const notConsidered = readCoverageNotConsidered(entry);
                      const linkedFindings = entry.findings ?? [];
                      return (
                        <TableRow key={entry.kind} className="border-border/60">
                          <TableCell className="whitespace-normal py-2.5 align-top">
                            <div className="flex items-start gap-2">
                              <span className="mt-0.5 shrink-0">
                                <StateIcon state={entry.state} />
                              </span>
                              <span className="min-w-0 font-medium text-foreground text-xs leading-snug">
                                {formatCoverageKind(entry.kind, entry.name)}
                              </span>
                            </div>
                          </TableCell>

                          <TableCell className="py-2.5 align-top">
                            <Badge variant="outline" className={`h-5 px-2 text-[10.5px] ${pill.className}`}>
                              {pill.label}
                            </Badge>
                          </TableCell>

                          <TableCell className="whitespace-normal py-2.5 align-top text-xs">
                            <div className="flex flex-col gap-1">
                              {entry.checks.length > 0 && (
                                <div className="flex flex-wrap gap-1">
                                  {entry.checks.map((check) => (
                                    <span
                                      key={check}
                                      className="rounded border border-border/70 bg-muted/45 px-1.5 py-0.5 text-[11px] text-foreground/90"
                                    >
                                      {formatCheckTag(check)}
                                    </span>
                                  ))}
                                </div>
                              )}
                              {entry.reasons.length > 0 && (
                                <span className="text-[11px] text-muted-foreground leading-relaxed">
                                  {entry.reasons.map(formatCoverageReason).join(" · ")}
                                </span>
                              )}
                              {notConsidered && (
                                <span className="text-[11px] text-amber-800 dark:text-amber-300">
                                  Left out ({notConsidered.n}): {notConsidered.columns.join(", ")}
                                </span>
                              )}
                            </div>
                          </TableCell>

                          <TableCell className="whitespace-normal py-2.5 align-top text-xs">
                            {linkedFindings.length > 0 ? (
                              <div className="flex flex-col gap-1">
                                {linkedFindings.map((f) => {
                                  const summaryCol = formatFindingSummary(f.columns, f.check);
                                  return (
                                    <div
                                      key={f.id}
                                      title={summaryCol.tooltip}
                                      className="inline-flex max-w-full items-center gap-1.5 rounded border border-border/75 bg-muted/35 px-2 py-0.5 text-[11px]"
                                    >
                                      <code className="min-w-0 truncate font-mono text-foreground">
                                        {summaryCol.text}
                                      </code>
                                      <span className="shrink-0 text-muted-foreground capitalize">· {f.status}</span>
                                    </div>
                                  );
                                })}
                              </div>
                            ) : (
                              <span className="text-[11px] text-muted-foreground">
                                {entry.state === "checked" ? "No issues detected" : "—"}
                              </span>
                            )}
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </div>
            </>
          )}

          {/* See-also unknown findings outside active views */}
          {coverage.see_also && coverage.see_also.length > 0 && (
            <div className="flex flex-col gap-1.5 rounded-lg border border-dashed bg-muted/25 p-3 text-xs">
              <span className="font-medium text-foreground">Set aside (see also · {coverage.see_also.length})</span>
              <p className="text-[11px] text-muted-foreground">
                Unknown findings on columns not used by active purpose views — recorded without lowering the main
                quality label.
              </p>
              <ul className="flex flex-wrap gap-1.5">
                {coverage.see_also.map((item, idx) => {
                  const id = typeof item.id === "string" ? item.id : `aside-${idx}`;
                  const check = typeof item.check === "string" ? formatCheckTag(item.check) : "Finding";
                  const cols = Array.isArray(item.columns)
                    ? item.columns.filter((c): c is string => typeof c === "string")
                    : [];
                  const summaryCol = formatFindingSummary(cols, check);
                  return (
                    <li key={id}>
                      <Badge variant="outline" className="font-mono text-[10px]" title={summaryCol.tooltip}>
                        {check}
                        {cols.length > 0 ? `: ${summaryCol.text}` : ""}
                      </Badge>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
        </>
      )}
    </div>
  );

  if (embedded) return body;

  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-2">
        <div className="flex min-w-0 flex-col gap-1">
          <CardTitle className="flex flex-wrap items-center gap-2 text-sm">
            <ClipboardCheck className="size-4 text-muted-foreground" aria-hidden="true" />
            <span>Check coverage</span>
            {coverage?.suite_version && (
              <Badge variant="secondary" className="font-mono text-[11px]">
                Suite v{coverage.suite_version}
              </Badge>
            )}
          </CardTitle>
          <CardDescription>
            Every error class in the catalogue is accounted for: checked by suite, not applicable to this table, or
            unchecked.
          </CardDescription>
        </div>
      </CardHeader>

      <CardContent>{body}</CardContent>
    </Card>
  );
}
