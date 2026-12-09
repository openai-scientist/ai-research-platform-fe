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

const STATE_PILL: Record<CoverageEntry["state"], { label: string; className: string }> = {
  checked: {
    label: "Checked",
    className: "border-emerald-600/30 bg-emerald-500/12 text-emerald-800 dark:text-emerald-300",
  },
  unchecked: {
    label: "Unchecked",
    className: "border-amber-600/35 bg-amber-500/15 text-amber-900 dark:text-amber-200",
  },
  not_applicable: {
    label: "Not applicable",
    className: "text-muted-foreground",
  },
};

function StateIcon({ state }: { state: CoverageEntry["state"] }) {
  if (state === "checked") {
    return <CheckCircle2 className="size-3.5 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />;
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
}: {
  coverage: CoverageCard | undefined;
  isLoading: boolean;
  isError: boolean;
  error: unknown;
  projectId: string;
  datasetId?: string | null;
  onErrorAction: (action: { kind: string }) => void;
}) {
  const [filter, setFilter] = useState<CoverageFilter>("all");
  const summary = useMemo(() => summarizeCoverage(coverage), [coverage]);

  const filteredEntries = useMemo(() => {
    const entries = coverage?.entries ?? [];
    if (filter === "all") return entries;
    return entries.filter((entry) => entry.state === filter);
  }, [coverage?.entries, filter]);

  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-2">
        <div className="flex min-w-0 flex-col gap-1">
          <CardTitle className="flex flex-wrap items-center gap-2 text-sm">
            <ClipboardCheck className="size-4 text-muted-foreground" aria-hidden="true" />
            <span>Coverage card (Phiếu phủ)</span>
            {coverage?.suite_version && (
              <Badge variant="secondary" className="font-mono text-[11px]">
                Suite v{coverage.suite_version}
              </Badge>
            )}
          </CardTitle>
          <CardDescription>
            Every error class in the catalogue is accounted for: checked by suite, not applicable to this table, or
            unchecked (carried forward as an explicit limitation so no gap passes in silence).
          </CardDescription>
        </div>
      </CardHeader>

      <CardContent className="flex flex-col gap-4">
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
            onAction={onErrorAction}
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
            {/* Summary strip */}
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
              <div className="flex items-center justify-between rounded-lg border bg-emerald-500/8 px-3 py-2 text-xs">
                <span className="font-medium text-emerald-900 dark:text-emerald-200">Checked</span>
                <span className="font-mono font-semibold text-emerald-900 text-sm dark:text-emerald-200">
                  {summary.checked} / {summary.total}
                </span>
              </div>
              <div className="flex items-center justify-between rounded-lg border bg-amber-500/10 px-3 py-2 text-xs">
                <span className="font-medium text-amber-900 dark:text-amber-200">Unchecked gaps</span>
                <span className="font-mono font-semibold text-amber-900 text-sm dark:text-amber-200">
                  {summary.unchecked}
                </span>
              </div>
              <div className="flex items-center justify-between rounded-lg border bg-muted/40 px-3 py-2 text-xs">
                <span className="font-medium text-muted-foreground">Not applicable</span>
                <span className="font-mono font-semibold text-foreground text-sm">{summary.notApplicable}</span>
              </div>
            </div>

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
                              <code key={check} className="rounded bg-muted px-1.5 py-0.5 font-mono text-[10px]">
                                {check}
                              </code>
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
                            {linkedFindings.map((f) => (
                              <Badge key={f.id} variant="secondary" className="font-mono text-[10px]">
                                {f.columns.join(", ") || f.check} ({f.status})
                              </Badge>
                            ))}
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
                  <Table>
                    <TableHeader>
                      <TableRow className="bg-muted/50">
                        <TableHead className="w-[26%]">Error class</TableHead>
                        <TableHead className="w-[14%]">Status</TableHead>
                        <TableHead className="w-[30%]">Checks / reason</TableHead>
                        <TableHead className="w-[30%]">Linked findings & skill</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {filteredEntries.map((entry) => {
                        const pill = STATE_PILL[entry.state];
                        const notConsidered = readCoverageNotConsidered(entry);
                        const linkedFindings = entry.findings ?? [];
                        return (
                          <TableRow key={entry.kind}>
                            <TableCell className="whitespace-normal align-top">
                              <div className="flex items-start gap-2">
                                <span className="mt-0.5 shrink-0">
                                  <StateIcon state={entry.state} />
                                </span>
                                <div className="flex flex-col gap-0.5">
                                  <span className="font-medium text-foreground text-xs">
                                    {formatCoverageKind(entry.kind, entry.name)}
                                  </span>
                                  <code className="font-mono text-[10px] text-muted-foreground">{entry.kind}</code>
                                </div>
                              </div>
                            </TableCell>

                            <TableCell className="align-top">
                              <Badge variant="outline" className={`text-[10px] ${pill.className}`}>
                                {pill.label}
                              </Badge>
                            </TableCell>

                            <TableCell className="whitespace-normal align-top text-xs">
                              <div className="flex flex-col gap-1">
                                {entry.checks.length > 0 && (
                                  <div className="flex flex-wrap gap-1">
                                    {entry.checks.map((check) => (
                                      <code
                                        key={check}
                                        className="rounded bg-muted px-1.5 py-0.5 font-mono text-[10px] text-foreground"
                                      >
                                        {check}
                                      </code>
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

                            <TableCell className="whitespace-normal align-top text-xs">
                              <div className="flex flex-col gap-1.5">
                                {linkedFindings.length > 0 ? (
                                  <div className="flex flex-wrap gap-1">
                                    {linkedFindings.map((f) => (
                                      <Badge key={f.id} variant="secondary" className="font-mono text-[10px]">
                                        {f.columns.join(", ") || f.check} · {f.status}
                                      </Badge>
                                    ))}
                                  </div>
                                ) : (
                                  <span className="text-[11px] text-muted-foreground">
                                    {entry.state === "checked" ? "No issues detected" : "—"}
                                  </span>
                                )}
                                {entry.skill && (
                                  <span className="font-mono text-[10px] text-muted-foreground">
                                    skill: {entry.skill}
                                  </span>
                                )}
                              </div>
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
                  Unknown findings on columns not used by active purpose views — recorded on the coverage card without
                  lowering the main quality label.
                </p>
                <ul className="flex flex-wrap gap-1.5">
                  {coverage.see_also.map((item, idx) => {
                    const id = typeof item.id === "string" ? item.id : `aside-${idx}`;
                    const check = typeof item.check === "string" ? item.check : "finding";
                    const cols = Array.isArray(item.columns)
                      ? item.columns.filter((c): c is string => typeof c === "string").join(", ")
                      : "";
                    return (
                      <li key={id}>
                        <Badge variant="outline" className="font-mono text-[10px]">
                          {check}
                          {cols ? `: ${cols}` : ""}
                        </Badge>
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}
