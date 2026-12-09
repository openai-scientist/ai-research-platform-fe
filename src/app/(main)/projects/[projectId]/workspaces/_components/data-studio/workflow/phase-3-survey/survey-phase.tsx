"use client";

import { useMemo, useState } from "react";

import { useQueryClient } from "@tanstack/react-query";
import {
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Columns3,
  GitBranch,
  Layers,
  Lock,
  RefreshCw,
  Search,
  ShieldCheck,
} from "lucide-react";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { useApiQuery } from "@/hooks/use-api";
import { useDswJob } from "@/hooks/use-dsw-job";
import {
  dswCardsKey,
  dswCoverageKey,
  invalidateDswWorkspace,
  useDswDictionaryQuery,
  useDswFindingsQuery,
} from "@/hooks/use-dsw-workflow";
import {
  type ChecksJobResult,
  dswFindingsCoverageCardsCritique,
  dswProgressPhase,
  type FindingStatus,
} from "@/lib/api/services/dsw";

import type { StudioInlineError } from "../../data-studio-errors";
import { StudioErrorAlert } from "../../studio-error-alert";
import type { WorkflowPhaseProps } from "../types";
import {
  buildColumnProfiles,
  type ColumnProfileRow,
  describeSurveyError,
  type SurveyFindingEntry,
  selectFeatureRelationFindings,
  selectStructuralConstraints,
  selectStructuralFindings,
  summarizeSurvey,
} from "./survey-model";

const numFmt = new Intl.NumberFormat("en-US");

const SILENT_DSW_CODES = [
  "DATA_REFUSED",
  "NOT_SEALED",
  "DATASET_FILE_MISSING",
  "PARENT_UNREADABLE",
  "NOT_FOUND",
] as const;

type FlagFilter = "all" | "flagged" | "clean";

const STATUS_PILL_STYLE: Record<FindingStatus, { label: string; className: string }> = {
  error: {
    label: "Error",
    className: "border-destructive/40 bg-destructive/10 text-destructive",
  },
  signal: {
    label: "Signal",
    className: "border-emerald-600/30 bg-emerald-500/12 text-emerald-800 dark:text-emerald-300",
  },
  unknown: {
    label: "Unclassified",
    className: "border-amber-600/30 bg-amber-500/15 text-amber-900 dark:text-amber-200",
  },
};

function firstText(...values: Array<string | null | undefined>): string | null {
  return values.find((v): v is string => typeof v === "string" && v.length > 0) ?? null;
}

function FindingExplanationDrawer({ entry }: { entry: SurveyFindingEntry }) {
  const [open, setOpen] = useState(false);
  const { finding, card, kindLabel, keyMetric } = entry;
  const statusTone = STATUS_PILL_STYLE[finding.status];
  const shortText = firstText(card?.observed, card?.explanation.short);
  const paragraph = firstText(card?.explanation.paragraph);
  const technical = firstText(card?.explanation.technical.text);

  return (
    <Collapsible open={open} onOpenChange={setOpen} className="rounded-lg border bg-background/60 p-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="font-medium text-foreground text-xs">{kindLabel}</span>
            <Badge variant="secondary" className="font-mono text-[10px]">
              {finding.check}
            </Badge>
            <Badge variant="outline" className={`text-[10px] ${statusTone.className}`}>
              {statusTone.label}
            </Badge>
            {keyMetric && (
              <Badge variant="outline" className="font-mono text-[10px]">
                {keyMetric}
              </Badge>
            )}
          </div>

          {finding.columns.length > 0 && (
            <div className="flex flex-wrap items-center gap-1">
              {finding.columns.map((col) => (
                <code key={col} className="rounded bg-muted px-1.5 py-0.5 font-mono text-[11px] text-foreground/90">
                  {col}
                </code>
              ))}
            </div>
          )}

          {shortText && <p className="text-foreground/90 text-xs leading-relaxed">{shortText}</p>}
        </div>

        {(paragraph !== null || technical !== null) && (
          <CollapsibleTrigger asChild>
            <Button type="button" variant="ghost" size="xs" className="shrink-0">
              {open ? <ChevronDown data-icon="inline-start" /> : <ChevronRight data-icon="inline-start" />}
              {open ? "Less" : "Details"}
            </Button>
          </CollapsibleTrigger>
        )}
      </div>

      <CollapsibleContent className="mt-2.5 flex flex-col gap-2 border-t pt-2.5 text-xs">
        {paragraph && (
          <div className="flex flex-col gap-0.5">
            <span className="font-medium text-[11px] text-muted-foreground">Why it matters</span>
            <p className="text-foreground/90 leading-relaxed">{paragraph}</p>
          </div>
        )}
        {technical && (
          <div className="flex flex-col gap-0.5">
            <span className="font-medium text-[11px] text-muted-foreground">Technical method</span>
            <p className="font-mono text-[11px] text-muted-foreground leading-relaxed">{technical}</p>
          </div>
        )}
        {card?.readings && card.readings.length > 0 && (
          <div className="flex flex-col gap-1">
            <span className="font-medium text-[11px] text-muted-foreground">Possible interpretations</span>
            <ul className="list-disc space-y-0.5 pl-4 text-muted-foreground">
              {card.readings.map((reading) => (
                <li key={reading}>{reading}</li>
              ))}
            </ul>
          </div>
        )}
      </CollapsibleContent>
    </Collapsible>
  );
}

function ColumnFlagsExpanded({ row }: { row: ColumnProfileRow }) {
  if (row.flags.length === 0) {
    return (
      <p className="text-muted-foreground text-xs">
        No non-outcome flags detected on <code className="font-mono">{row.name}</code>
        {row.clearCount > 0 ? ` (${row.clearCount} check${row.clearCount === 1 ? "" : "s"} passed clear).` : "."}
      </p>
    );
  }
  return (
    <div className="flex flex-col gap-2">
      {row.flags.map((entry) => (
        <FindingExplanationDrawer key={entry.finding.id} entry={entry} />
      ))}
    </div>
  );
}

export function SurveyPhase({
  project,
  workspace,
  canWrite,
  progress,
  handoff,
  datasetInfo,
  schema,
  schemaLoading,
  onSelectPhase,
  onOpenAddData,
}: WorkflowPhaseProps) {
  const projectId = project.id;
  const queryClient = useQueryClient();
  const checked = Boolean(progress.clean_version);
  const platformVersionId = datasetInfo?.versionId ?? null;

  const understandItem = progress.phases.find((p) => p.key === "understand");
  const declaredOutcome =
    typeof understandItem?.outcome === "string" && understandItem.outcome
      ? understandItem.outcome
      : (handoff?.outcome ?? null);

  const dictionaryQuery = useDswDictionaryQuery(projectId, workspace.id, checked);
  const findingsQuery = useDswFindingsQuery(projectId, workspace.id, checked);
  const cardsQuery = useApiQuery(
    dswCardsKey(projectId, workspace.id),
    async (signal) => (await dswFindingsCoverageCardsCritique.getCards(projectId, workspace.id, signal)).data,
    {
      enabled: checked && Boolean(projectId && workspace.id),
      silentErrorCodes: SILENT_DSW_CODES,
      refetchOnWindowFocus: false,
    },
  );
  const coverageQuery = useApiQuery(
    dswCoverageKey(projectId, workspace.id),
    async (signal) => (await dswFindingsCoverageCardsCritique.getCoverage(projectId, workspace.id, signal)).data,
    {
      enabled: checked && Boolean(projectId && workspace.id),
      silentErrorCodes: SILENT_DSW_CODES,
      refetchOnWindowFocus: false,
    },
  );

  // Re-run checks job state
  const checksJob = useDswJob<ChecksJobResult>(projectId, workspace.id, { label: "Checks" });
  const [checksError, setChecksError] = useState<StudioInlineError | null>(null);
  const [lastCheckResult, setLastCheckResult] = useState<ChecksJobResult | null>(null);

  // Column table filter & expansion state
  const [search, setSearch] = useState("");
  const [typeFilter, setTypeFilter] = useState("all");
  const [flagFilter, setFlagFilter] = useState<FlagFilter>("all");
  const [expandedCol, setExpandedCol] = useState<string | null>(null);

  const findings = findingsQuery.data ?? [];
  const effectiveCoverage = coverageQuery.data ?? progress.coverage ?? undefined;

  const columnProfiles = useMemo(
    () =>
      buildColumnProfiles({
        schema,
        dictionary: dictionaryQuery.data,
        findings,
        cards: cardsQuery.data,
        declaredOutcome,
      }),
    [cardsQuery.data, declaredOutcome, dictionaryQuery.data, findings, schema],
  );

  const structuralFindings = useMemo(
    () => selectStructuralFindings(findings, cardsQuery.data),
    [cardsQuery.data, findings],
  );

  const relationFindings = useMemo(
    () => selectFeatureRelationFindings(findings, cardsQuery.data),
    [cardsQuery.data, findings],
  );

  const structuralConstraints = useMemo(
    () => selectStructuralConstraints(progress.constraints),
    [progress.constraints],
  );

  const summary = useMemo(
    () =>
      summarizeSurvey({
        columns: columnProfiles,
        findings,
        structural: structuralFindings,
        relations: relationFindings,
        coverage: effectiveCoverage,
      }),
    [columnProfiles, effectiveCoverage, findings, relationFindings, structuralFindings],
  );

  const availableTypes = useMemo(() => {
    const types = new Set<string>();
    for (const col of columnProfiles) {
      if (col.schemaType) types.add(col.schemaType);
    }
    return Array.from(types).sort();
  }, [columnProfiles]);

  const filteredColumns = useMemo(() => {
    const q = search.trim().toLowerCase();
    return columnProfiles.filter((col) => {
      if (q) {
        const flagNames = col.flags.map((f) => `${f.kindLabel} ${f.finding.check}`).join(" ");
        const hay = `${col.name} ${col.role ?? ""} ${col.meaning?.meaning ?? ""} ${flagNames}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      if (typeFilter !== "all" && col.schemaType !== typeFilter) return false;
      if (flagFilter === "flagged" && col.flags.length === 0) return false;
      if (flagFilter === "clean" && col.flags.length > 0) return false;
      return true;
    });
  }, [columnProfiles, flagFilter, search, typeFilter]);

  const handleRerunChecks = async () => {
    if (!canWrite || !platformVersionId || checksJob.isRunning) return;
    setChecksError(null);
    setLastCheckResult(null);
    try {
      const result = await checksJob.start(() =>
        dswProgressPhase.runChecks(projectId, workspace.id, {
          dataset_version_id: platformVersionId,
          outcome: declaredOutcome,
        }),
      );
      setLastCheckResult(result);
      await invalidateDswWorkspace(queryClient, projectId, workspace.id);
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return;
      setChecksError(describeSurveyError(error, { area: "checks", projectId, datasetId: datasetInfo?.datasetId }));
    }
  };

  const handleErrorAction = (action: { kind: string }) => {
    if (action.kind === "choose_data") {
      onOpenAddData("library");
    } else if (action.kind === "retry") {
      void findingsQuery.refetch();
      void cardsQuery.refetch();
      void coverageQuery.refetch();
      void dictionaryQuery.refetch();
    }
  };

  const rowsCount = schema?.rows ?? datasetInfo?.rows ?? handoff?.dataset_version.rows ?? null;
  const colsCount =
    schema?.column_count ?? datasetInfo?.columns ?? handoff?.dataset_version.columns ?? columnProfiles.length;
  const isInitialLoading = checked && (schemaLoading || findingsQuery.isPending || dictionaryQuery.isPending);

  if (!checked) {
    return (
      <Card>
        <CardContent className="py-8">
          <Empty className="border">
            <EmptyHeader>
              <EmptyTitle>No dataset checked yet</EmptyTitle>
              <EmptyDescription>
                Load a dataset version in Intake and run the check suite to survey column profiles, table structure, and
                inter-feature relationships.
              </EmptyDescription>
            </EmptyHeader>
            <div className="flex flex-wrap items-center justify-center gap-2">
              {canWrite && (
                <Button type="button" size="sm" onClick={() => onOpenAddData("library")}>
                  Load dataset
                </Button>
              )}
              <Button type="button" size="sm" variant="outline" onClick={() => onSelectPhase("intake")}>
                Go to Intake
              </Button>
            </div>
          </Empty>
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      {/* Top Action & Metric Strip */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 flex-wrap items-center gap-2 text-xs text-muted-foreground">
          <span className="inline-flex items-center gap-1.5 rounded-md border bg-background px-2.5 py-1 text-foreground">
            <Lock className="size-3.5 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
            Pre-outcome survey · column summaries only (no raw rows)
          </span>
          {declaredOutcome && (
            <Badge variant="secondary" className="font-mono text-[11px]">
              Outcome held aside: {declaredOutcome}
            </Badge>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {canWrite && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={!platformVersionId || checksJob.isRunning}
              onClick={() => void handleRerunChecks()}
            >
              {checksJob.isRunning ? <Spinner data-icon="inline-start" /> : <RefreshCw data-icon="inline-start" />}
              {checksJob.isRunning ? "Running checks…" : "Run checks again"}
            </Button>
          )}
          <Button type="button" size="sm" variant="secondary" onClick={() => onSelectPhase("diagnose")}>
            Diagnose findings
            <ArrowRight data-icon="inline-end" />
          </Button>
        </div>
      </div>

      {checksJob.isRunning && (
        <div role="status" className="flex items-center gap-2 rounded-lg border bg-sky-500/10 px-3 py-2 text-xs">
          <Spinner />
          <span className="text-sky-900 dark:text-sky-200">
            Check suite job {checksJob.state.job?.id ? `(${checksJob.state.job.id.slice(0, 8)}…)` : ""} is{" "}
            {checksJob.state.phase === "submitting" ? "starting" : "running"}…
          </span>
        </div>
      )}

      {lastCheckResult && (
        <Alert className="border-emerald-500/35 bg-emerald-500/10">
          <CheckCircle2 className="text-emerald-700 dark:text-emerald-300" />
          <AlertTitle className="text-emerald-950 dark:text-emerald-100">Survey checks refreshed</AlertTitle>
          <AlertDescription className="text-emerald-900/90 text-xs dark:text-emerald-200/90">
            Recorded {numFmt.format(lastCheckResult.findings)} finding{lastCheckResult.findings === 1 ? "" : "s"} (
            {numFmt.format(lastCheckResult.skipped)} skipped, {numFmt.format(lastCheckResult.looks)} looks). Recommended
            seal: <strong className="font-mono">{lastCheckResult.recommendation.method}</strong> —{" "}
            {lastCheckResult.recommendation.reason}
          </AlertDescription>
        </Alert>
      )}

      {checksError && <StudioErrorAlert error={checksError} onAction={handleErrorAction} />}

      {/* Summary metric tiles */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="flex flex-col gap-1 rounded-xl border bg-card px-3.5 py-3">
          <span className="text-muted-foreground text-xs">Table dimensions</span>
          <span className="font-mono font-semibold text-base text-foreground">
            {rowsCount !== null ? numFmt.format(rowsCount) : "—"} × {numFmt.format(colsCount)}
          </span>
          <span className="text-[11px] text-muted-foreground">Rows × columns (Tier 1)</span>
        </div>

        <div className="flex flex-col gap-1 rounded-xl border bg-card px-3.5 py-3">
          <span className="text-muted-foreground text-xs">Flagged columns</span>
          <span className="font-mono font-semibold text-base text-foreground">
            {summary.flaggedColumns} / {summary.totalColumns}
          </span>
          <span className="text-[11px] text-muted-foreground">
            {numFmt.format(summary.preOutcomeFindings)} pre-outcome finding
            {summary.preOutcomeFindings === 1 ? "" : "s"}
          </span>
        </div>

        <div className="flex flex-col gap-1 rounded-xl border bg-card px-3.5 py-3">
          <span className="text-muted-foreground text-xs">Structure & relations</span>
          <span className="font-mono font-semibold text-base text-foreground">
            {summary.structuralCount} · {summary.relationCount}
          </span>
          <span className="text-[11px] text-muted-foreground">
            {summary.structuralCount} structural · {summary.relationCount} feature relations
          </span>
        </div>

        <div className="flex flex-col gap-1 rounded-xl border bg-card px-3.5 py-3">
          <span className="text-muted-foreground text-xs">Check suite coverage</span>
          <span className="font-mono font-semibold text-base text-foreground">
            {summary.coverageTotal > 0 ? `${summary.coverageChecked} / ${summary.coverageTotal}` : "—"}
          </span>
          <span className="text-[11px] text-muted-foreground">
            {summary.coverageUnchecked > 0
              ? `${summary.coverageUnchecked} error kind${summary.coverageUnchecked === 1 ? "" : "s"} unchecked`
              : `${numFmt.format(summary.clearChecks)} checks clear`}
          </span>
        </div>
      </div>

      {/* Section 1: Per-column profile summaries */}
      <Card>
        <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-2">
          <div className="flex min-w-0 flex-col gap-1">
            <CardTitle className="flex items-center gap-2 text-sm">
              <Columns3 className="size-4 text-muted-foreground" aria-hidden="true" />
              Per-column profile & deterministic flags
              <Badge variant="secondary" className="font-mono text-[11px]">
                {filteredColumns.length} / {columnProfiles.length}
              </Badge>
            </CardTitle>
            <CardDescription>
              Schema types, confirmed roles, distinct/missingness signals reported by the check suite, and column-level
              flags. Select any column to inspect three-level explanations.
            </CardDescription>
          </div>
        </CardHeader>

        <CardContent className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative min-w-44 flex-1 sm:max-w-xs">
              <Search
                className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground"
                aria-hidden="true"
              />
              <Input
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Search columns, roles, or flags…"
                aria-label="Filter surveyed columns"
                className="pl-8 text-xs"
              />
            </div>

            {availableTypes.length > 0 && (
              <Select value={typeFilter} onValueChange={setTypeFilter}>
                <SelectTrigger aria-label="Filter by column type" size="sm" className="w-36">
                  <SelectValue placeholder="All types" />
                </SelectTrigger>
                <SelectContent>
                  <SelectGroup>
                    <SelectItem value="all">All types</SelectItem>
                    {availableTypes.map((type) => (
                      <SelectItem key={type} value={type} className="font-mono">
                        {type}
                      </SelectItem>
                    ))}
                  </SelectGroup>
                </SelectContent>
              </Select>
            )}

            <ToggleGroup
              type="single"
              variant="outline"
              size="sm"
              spacing={0}
              value={flagFilter}
              onValueChange={(value) => {
                if (value === "all" || value === "flagged" || value === "clean") setFlagFilter(value);
              }}
              aria-label="Filter by flag status"
            >
              <ToggleGroupItem value="all" className="text-xs">
                All
              </ToggleGroupItem>
              <ToggleGroupItem value="flagged" className="text-xs">
                Flagged
              </ToggleGroupItem>
              <ToggleGroupItem value="clean" className="text-xs">
                Clear
              </ToggleGroupItem>
            </ToggleGroup>
          </div>

          {findingsQuery.isError && (
            <StudioErrorAlert
              error={describeSurveyError(findingsQuery.error, {
                area: "findings",
                projectId,
                datasetId: datasetInfo?.datasetId,
              })}
              onAction={handleErrorAction}
            />
          )}

          {cardsQuery.isError && (
            <StudioErrorAlert
              error={describeSurveyError(cardsQuery.error, {
                area: "cards",
                projectId,
                datasetId: datasetInfo?.datasetId,
              })}
              onAction={handleErrorAction}
            />
          )}

          {isInitialLoading && (
            <div className="flex flex-col gap-2" role="status" aria-label="Loading column profiles">
              <Skeleton className="h-9 w-full" />
              <Skeleton className="h-9 w-full" />
              <Skeleton className="h-9 w-full" />
              <Skeleton className="h-9 w-full" />
            </div>
          )}

          {!isInitialLoading && columnProfiles.length === 0 && (
            <Empty className="border">
              <EmptyHeader>
                <EmptyTitle>No column profile available</EmptyTitle>
                <EmptyDescription>
                  Run intake checks on a dataset version to inspect column types and deterministic check flags.
                </EmptyDescription>
              </EmptyHeader>
            </Empty>
          )}

          {!isInitialLoading && columnProfiles.length > 0 && filteredColumns.length === 0 && (
            <Empty className="border">
              <EmptyHeader>
                <EmptyTitle>No matching columns</EmptyTitle>
                <EmptyDescription>Try clearing or broadening your column filters.</EmptyDescription>
              </EmptyHeader>
              <Button
                type="button"
                size="xs"
                variant="outline"
                onClick={() => {
                  setSearch("");
                  setTypeFilter("all");
                  setFlagFilter("all");
                }}
              >
                Clear filters
              </Button>
            </Empty>
          )}

          {!isInitialLoading && filteredColumns.length > 0 && (
            <>
              {/* Mobile / narrow stacked cards (works cleanly at 390px and 500px) */}
              <ul className="flex flex-col divide-y rounded-lg border sm:hidden">
                {filteredColumns.map((row) => {
                  const isOpen = expandedCol === row.name;
                  return (
                    <li key={row.name} className="flex flex-col gap-2 p-3 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                          <span className="truncate font-mono font-semibold text-foreground">{row.name}</span>
                          {row.schemaType && (
                            <Badge variant="secondary" className="font-mono text-[10px]">
                              {row.schemaType}
                            </Badge>
                          )}
                          {row.isOutcome && <Badge variant="default">Outcome</Badge>}
                          {row.role && !row.isOutcome && (
                            <Badge variant="outline" className="capitalize">
                              {row.role}
                              {row.roleConfirmed && <Check className="ml-1 size-3" />}
                            </Badge>
                          )}
                        </div>

                        <Button
                          type="button"
                          variant="ghost"
                          size="xs"
                          onClick={() => setExpandedCol(isOpen ? null : row.name)}
                          aria-expanded={isOpen}
                        >
                          {isOpen ? (
                            <ChevronDown data-icon="inline-start" />
                          ) : (
                            <ChevronRight data-icon="inline-start" />
                          )}
                          {row.flags.length > 0
                            ? `${row.flags.length} flag${row.flags.length === 1 ? "" : "s"}`
                            : "Clear"}
                        </Button>
                      </div>

                      <div className="grid grid-cols-2 gap-2 rounded-md bg-muted/30 px-2.5 py-1.5 text-[11px]">
                        <div>
                          <span className="text-muted-foreground">Distinct: </span>
                          <span className="font-mono text-foreground">{row.distinctReported ?? "—"}</span>
                        </div>
                        <div>
                          <span className="text-muted-foreground">Missing / codes: </span>
                          <span className="font-mono text-foreground">{row.missingSignal ?? "—"}</span>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-1">
                        {row.flags.length === 0 ? (
                          <Badge
                            variant="outline"
                            className="border-emerald-600/30 bg-emerald-500/12 text-[10px] text-emerald-800 dark:text-emerald-300"
                          >
                            <ShieldCheck className="mr-1 size-3" aria-hidden="true" />
                            Clear
                          </Badge>
                        ) : (
                          row.flags.map((flag) => (
                            <Badge
                              key={flag.finding.id}
                              variant="outline"
                              className={`text-[10px] ${STATUS_PILL_STYLE[flag.finding.status].className}`}
                            >
                              {flag.kindLabel}
                            </Badge>
                          ))
                        )}
                      </div>

                      {isOpen && (
                        <div className="mt-1 border-t pt-2">
                          <ColumnFlagsExpanded row={row} />
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>

              {/* Desktop structured table */}
              <div className="hidden overflow-hidden rounded-lg border sm:block">
                <Table>
                  <TableHeader>
                    <TableRow className="bg-muted/50">
                      <TableHead className="w-[24%]">Column & role</TableHead>
                      <TableHead className="w-[12%]">Type</TableHead>
                      <TableHead className="w-[16%]">Distinct</TableHead>
                      <TableHead className="w-[18%]">Missing / codes</TableHead>
                      <TableHead className="w-[30%]">Pre-outcome flags</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {filteredColumns.map((row) => {
                      const isOpen = expandedCol === row.name;
                      return (
                        <TableRow key={row.name} className="group">
                          <TableCell className="align-top">
                            <div className="flex flex-col gap-1">
                              <button
                                type="button"
                                onClick={() => setExpandedCol(isOpen ? null : row.name)}
                                className="flex items-center gap-1 text-left font-medium font-mono text-foreground text-xs hover:underline"
                                aria-expanded={isOpen}
                              >
                                {isOpen ? (
                                  <ChevronDown className="size-3.5 shrink-0 text-muted-foreground" />
                                ) : (
                                  <ChevronRight className="size-3.5 shrink-0 text-muted-foreground" />
                                )}
                                <span className="truncate">{row.name}</span>
                              </button>
                              <div className="flex flex-wrap items-center gap-1 pl-4">
                                {row.isOutcome ? (
                                  <Badge variant="default" className="text-[10px]">
                                    Outcome
                                  </Badge>
                                ) : row.role ? (
                                  <Badge variant="outline" className="text-[10px] capitalize">
                                    {row.role}
                                    {row.roleConfirmed && <Check className="ml-0.5 size-2.5" />}
                                  </Badge>
                                ) : null}
                                {row.meaning?.unit && (
                                  <span className="text-[11px] text-muted-foreground">({row.meaning.unit})</span>
                                )}
                              </div>
                            </div>
                          </TableCell>

                          <TableCell className="align-top">
                            {row.schemaType ? (
                              <Badge variant="secondary" className="font-mono text-[10px]">
                                {row.schemaType}
                              </Badge>
                            ) : (
                              <span className="text-muted-foreground text-xs">—</span>
                            )}
                          </TableCell>

                          <TableCell className="align-top font-mono text-foreground text-xs">
                            {row.distinctReported ?? <span className="text-muted-foreground">—</span>}
                          </TableCell>

                          <TableCell className="whitespace-normal align-top font-mono text-foreground text-xs">
                            {row.missingSignal ?? <span className="text-muted-foreground">—</span>}
                          </TableCell>

                          <TableCell className="whitespace-normal align-top">
                            <div className="flex flex-col gap-2">
                              <div className="flex flex-wrap items-center gap-1">
                                {row.flags.length === 0 ? (
                                  <Badge
                                    variant="outline"
                                    className="border-emerald-600/30 bg-emerald-500/12 text-[10px] text-emerald-800 dark:text-emerald-300"
                                  >
                                    <ShieldCheck className="mr-1 size-3" aria-hidden="true" />
                                    Clear
                                  </Badge>
                                ) : (
                                  row.flags.map((flag) => (
                                    <Badge
                                      key={flag.finding.id}
                                      variant="outline"
                                      className={`text-[10px] ${STATUS_PILL_STYLE[flag.finding.status].className}`}
                                      title={flag.keyMetric ?? flag.finding.check}
                                    >
                                      {flag.kindLabel}
                                    </Badge>
                                  ))
                                )}
                              </div>

                              {isOpen && (
                                <div className="mt-1">
                                  <ColumnFlagsExpanded row={row} />
                                </div>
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
        </CardContent>
      </Card>

      {/* Row 2: Table Structure & Ordering + Feature-to-Feature Relations */}
      <div className="grid min-w-0 items-start gap-4 xl:grid-cols-2">
        {/* Section 2: Table structure & ordering */}
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-sm">
              <Layers className="size-4 text-muted-foreground" aria-hidden="true" />
              Table structure & row ordering
              <Badge variant="secondary" className="font-mono text-[11px]">
                {structuralFindings.length}
              </Badge>
            </CardTitle>
            <CardDescription>
              Keys, repeated observation units, exact duplicates, row-order drift, time grids, and multivariate row
              anomalies.
            </CardDescription>
          </CardHeader>

          <CardContent className="flex flex-col gap-3">
            {structuralConstraints.length > 0 && (
              <div className="flex flex-col gap-1.5 rounded-lg border bg-muted/30 p-3 text-xs">
                <span className="font-medium text-foreground">Active structural constraints</span>
                <ul className="flex flex-col gap-1">
                  {structuralConstraints.map((constraint) => (
                    <li
                      key={`${constraint.kind}:${constraint.columns.join(",")}`}
                      className="flex flex-wrap items-center gap-1.5"
                    >
                      <Badge variant="outline" className="font-mono text-[10px]">
                        {constraint.kind}
                      </Badge>
                      {constraint.columns.length > 0 && (
                        <code className="font-mono text-[11px] text-foreground">{constraint.columns.join(", ")}</code>
                      )}
                      <span className="text-muted-foreground">— {constraint.rule}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {findingsQuery.isPending && (
              <div className="flex flex-col gap-2" role="status" aria-label="Loading structural findings">
                <Skeleton className="h-16 w-full" />
                <Skeleton className="h-16 w-full" />
              </div>
            )}

            {!findingsQuery.isPending && !findingsQuery.isError && structuralFindings.length === 0 && (
              <Empty className="border">
                <EmptyHeader>
                  <EmptyTitle>No structural issues flagged</EmptyTitle>
                  <EmptyDescription>
                    The check suite found no duplicate rows, row-order drift, or repeated-unit conflicts on this table.
                  </EmptyDescription>
                </EmptyHeader>
              </Empty>
            )}

            {!findingsQuery.isPending && structuralFindings.length > 0 && (
              <div className="flex flex-col gap-2">
                {structuralFindings.map((entry) => (
                  <FindingExplanationDrawer key={entry.finding.id} entry={entry} />
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        {/* Section 3: Feature-to-feature relations (excluding outcome) */}
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-sm">
              <GitBranch className="size-4 text-muted-foreground" aria-hidden="true" />
              Feature-to-feature relations
              <Badge variant="secondary" className="font-mono text-[11px]">
                {relationFindings.length}
              </Badge>
            </CardTitle>
            <CardDescription>
              Collinearity, co-missing blocks, non-random missingness, group clustering, and cross-column rules across
              predictors only.
            </CardDescription>
          </CardHeader>

          <CardContent className="flex flex-col gap-3">
            <div className="flex items-start gap-2 rounded-lg border border-dashed bg-muted/25 px-3 py-2 text-muted-foreground text-xs">
              <Lock className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
              <span>
                Outcome relations are excluded from Survey so feature screening stays blind to the target
                {summary.outcomeFindingsWithheld > 0
                  ? ` (${summary.outcomeFindingsWithheld} outcome-side finding${summary.outcomeFindingsWithheld === 1 ? "" : "s"} stay in Diagnose / Explore).`
                  : "."}
              </span>
            </div>

            {findingsQuery.isPending && (
              <div className="flex flex-col gap-2" role="status" aria-label="Loading feature relations">
                <Skeleton className="h-16 w-full" />
                <Skeleton className="h-16 w-full" />
              </div>
            )}

            {!findingsQuery.isPending && !findingsQuery.isError && relationFindings.length === 0 && (
              <Empty className="border">
                <EmptyHeader>
                  <EmptyTitle>No inter-feature anomalies detected</EmptyTitle>
                  <EmptyDescription>
                    No strong collinearity, co-missingness blocks, cross-column rule violations, or cluster ICC flags
                    were reported among predictor columns.
                  </EmptyDescription>
                </EmptyHeader>
              </Empty>
            )}

            {!findingsQuery.isPending && relationFindings.length > 0 && (
              <div className="flex flex-col gap-2">
                {relationFindings.map((entry) => (
                  <FindingExplanationDrawer key={entry.finding.id} entry={entry} />
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
