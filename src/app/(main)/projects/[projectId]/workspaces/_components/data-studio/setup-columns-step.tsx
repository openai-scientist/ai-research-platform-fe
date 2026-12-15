"use client";

import { Fragment, useMemo, useState } from "react";

import { Search } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Progress } from "@/components/ui/progress";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";

import type { SetupFlow } from "./setup-flow";
import { SetupFooter } from "./setup-footer";
import { SampleQualityMap } from "./setup-sample-visuals";
import { dswTone } from "./studio-tone";
import { useSetupHeading } from "./use-setup-heading";
import { formatCount } from "./workspace-model";

export type ColumnReviewIssue = { name: string; reason: string; choices: string[]; choice?: string };

export function SetupColumnsStep({
  flow,
  slot,
  issues = [],
  onReview,
  distribution,
  sample,
  hideHeader = false,
}: {
  flow: SetupFlow;
  checked: boolean;
  slot: HTMLElement | null;
  issues?: ColumnReviewIssue[];
  onReview?: (name: string, choice: string) => void;
  distribution?: React.ReactNode;
  sample?: boolean;
  hideHeader?: boolean;
}) {
  const heading = useSetupHeading();
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("all");
  const [selectedField, setSelectedField] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<string | null>(null);
  const reading = flow.checking || !flow.checksComplete;
  const hasMissing = reading || flow.profileLoading || flow.columns.some((column) => column.missing != null);
  const pending = issues.filter((issue) => !issue.choice).length;
  const columns = useMemo(
    () =>
      flow.columns
        .filter(
          (column) =>
            (!selectedField || column.name === selectedField) &&
            column.name.toLowerCase().includes(search.trim().toLowerCase()) &&
            (filter !== "review" || issues.some((issue) => issue.name === column.name && !issue.choice)),
        )
        .slice()
        .sort(
          (a, b) =>
            Number(issues.some((issue) => issue.name === b.name && !issue.choice)) -
              Number(issues.some((issue) => issue.name === a.name && !issue.choice)) ||
            (b.missing ?? -1) - (a.missing ?? -1),
        ),
    [flow.columns, search, filter, issues, selectedField],
  );
  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-3">
      {!hideHeader && (
        <section className="flex flex-col gap-0.5">
          <h2
            ref={heading}
            tabIndex={-1}
            className={
              slot
                ? "font-heading font-semibold text-2xl tracking-tight outline-none"
                : "font-medium text-sm tracking-tight outline-none"
            }
          >
            {slot ? "Review columns" : "Column profile"}
          </h2>
          <p className="text-muted-foreground text-xs">
            {formatCount(flow.rows)} {flow.rows === 1 ? "row" : "rows"} · {flow.columns.length}{" "}
            {flow.columns.length === 1 ? "column" : "columns"}
            {flow.readErrors !== null ? ` · ${flow.readErrors} read errors` : ""}
          </p>
          {reading && (
            <p role="status" className={`mt-2 flex items-center gap-2 text-sm ${dswTone.analysisIcon}`}>
              <Spinner /> Checks are running. Column profiles will appear when available.
            </p>
          )}
        </section>
      )}
      {sample && (
        <SampleQualityMap
          flow={flow}
          reviewNames={issues.filter((issue) => !issue.choice).map((issue) => issue.name)}
          onSelect={(name) => {
            setSearch(name);
            setSelectedField(name);
            setFilter("all");
            setExpanded(name);
          }}
        />
      )}
      {distribution}
      <div className="relative">
        <Search aria-hidden className="pointer-events-none absolute top-2 left-2.5 size-4 text-muted-foreground" />
        <Input
          aria-label="Search columns"
          placeholder="Search columns"
          value={search}
          onChange={(event) => {
            setSearch(event.target.value);
            setSelectedField(null);
          }}
          className="pl-8"
        />
      </div>
      {issues.length > 0 && (
        <ToggleGroup
          type="single"
          variant="outline"
          size="sm"
          value={filter}
          onValueChange={(value) => value && setFilter(value)}
          aria-label="Filter column review"
        >
          <ToggleGroupItem value="all">All</ToggleGroupItem>
          <ToggleGroupItem value="review">Needs review ({pending})</ToggleGroupItem>
        </ToggleGroup>
      )}
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-xl border bg-card">
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain [&_[data-slot=table-container]]:overflow-visible">
          <Table className="table-fixed">
            <TableHeader className="sticky top-0 z-10 bg-muted/60 backdrop-blur-xs">
              <TableRow>
                <TableHead className={hasMissing ? "w-[45%] px-3" : "w-[65%] px-3"}>Column</TableHead>
                <TableHead className={hasMissing ? "w-[27%] px-3" : "px-3"}>Type</TableHead>
                {hasMissing && <TableHead className="w-[28%] px-3">Missing</TableHead>}
              </TableRow>
            </TableHeader>
            <TableBody>
              {columns.map((column) => {
                const issue = issues.find((entry) => entry.name === column.name);
                return (
                  <Fragment key={column.name}>
                    <TableRow>
                      <TableCell className="wrap-anywhere whitespace-normal px-3 font-medium font-mono text-xs">
                        {issue ? (
                          <Button
                            type="button"
                            variant="link"
                            className={`h-auto max-w-full whitespace-normal p-0 text-left text-xs ${issue.choice ? dswTone.completeIcon : dswTone.attentionIcon}`}
                            aria-expanded={expanded === column.name}
                            onClick={() => setExpanded(expanded === column.name ? null : column.name)}
                          >
                            {column.name} {issue.choice ? "· Reviewed" : "· Review"}
                          </Button>
                        ) : (
                          column.name
                        )}
                      </TableCell>
                      <TableCell className="wrap-anywhere whitespace-normal px-3 text-xs">
                        {column.type || (reading || flow.profileLoading ? <Skeleton className="h-4 w-10" /> : "—")}
                      </TableCell>
                      {hasMissing && (
                        <TableCell className="px-3 text-xs">
                          {column.missing == null ? (
                            reading || flow.profileLoading ? (
                              <Skeleton className="h-4 w-10" />
                            ) : (
                              "—"
                            )
                          ) : (
                            <div className="flex min-w-0 items-center gap-2">
                              <Progress
                                className="hidden h-1.5 sm:block [&_[data-slot=progress-indicator]]:bg-amber-500"
                                value={Math.max(0, Math.min(100, column.missing * 100))}
                                aria-label={`${column.name} missing`}
                              />
                              <span className="tabular-nums">{(column.missing * 100).toFixed(1)}%</span>
                            </div>
                          )}
                        </TableCell>
                      )}
                    </TableRow>
                    {issue && expanded === column.name && (
                      <TableRow>
                        <TableCell colSpan={hasMissing ? 3 : 2} className="whitespace-normal px-3 py-3">
                          <p className="text-sm">{issue.reason}</p>
                          <div className="mt-2 flex flex-wrap gap-2">
                            {issue.choices.map((choice) => (
                              <Button
                                key={choice}
                                size="sm"
                                type="button"
                                variant={issue.choice === choice ? "secondary" : "outline"}
                                aria-pressed={issue.choice === choice}
                                onClick={() => onReview?.(issue.name, choice)}
                              >
                                {choice}
                              </Button>
                            ))}
                          </div>
                        </TableCell>
                      </TableRow>
                    )}
                  </Fragment>
                );
              })}
            </TableBody>
          </Table>
          {columns.length === 0 && (
            <p className="py-6 text-center text-muted-foreground text-sm">
              {flow.columns.length ? "No columns match your search." : "Column details are not available yet."}
            </p>
          )}
        </div>
      </div>
      <SetupFooter
        slot={slot}
        back={{ onClick: () => flow.setStep(1), disabled: reading }}
        status={reading ? "Checking data…" : `${flow.columns.length} columns`}
        primary={{ label: "Review locks", disabled: reading, onClick: () => flow.setStep(3) }}
      />
    </div>
  );
}
