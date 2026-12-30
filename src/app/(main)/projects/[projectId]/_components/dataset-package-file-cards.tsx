"use client";

import type { ReactNode } from "react";
import { useMemo } from "react";

import { cn } from "cn";
import {
  AlertTriangle,
  ArrowRight,
  BookOpen,
  Check,
  FileText,
  KeyRound,
  Layers,
  Link2,
  Sheet,
  Sparkles,
  Trash2,
} from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import {
  assessResourceRoleOptions,
  buildRelationDiagramModel,
  type CombineReport,
  cleanResourceStem,
  formatCombinedTableSummary,
  inferRowEntity,
  type PackageRelationSuggestion,
  type PackageResourceRole,
} from "@/lib/api/services/dataset-package-schemas";
import { displayFilename } from "@/lib/display-filename";

import { formatSize } from "./dataset-format";
import { ResourceRoleBadge } from "./dataset-package-badge";

export interface FileCardResource {
  id: string;
  name: string;
  filename: string;
  format: string;
  bytes: number;
  row_count: number | null;
  column_names: readonly string[];
  isTabular: boolean;
  approximate: boolean;
  role: PackageResourceRole;
  key: string | null;
}

export interface DatasetPackageFileCardsProps {
  resources: readonly FileCardResource[];
  suggestion?: PackageRelationSuggestion | null;
  combineReport?: CombineReport | null;
  detecting?: boolean;
  disabled?: boolean;
  canRemoveFiles?: boolean;
  headerAction?: ReactNode;
  onChangeRole: (resourceName: string, nextRole: PackageResourceRole, preferredKey?: string | null) => void;
  onChangeKey: (resourceName: string, nextKey: string) => void;
  onApplySuggestion: (resourceName: string, role: PackageResourceRole, key?: string | null) => void;
  onRemoveFile?: (id: string) => void;
}

function formatShape(rows: number | null, cols: number, approximate = false): string {
  const parts: string[] = [];
  if (rows !== null) {
    parts.push(`${approximate ? "~" : ""}${rows.toLocaleString("en-US")} ${rows === 1 ? "row" : "rows"}`);
  }
  if (cols > 0) {
    parts.push(`${cols.toLocaleString("en-US")} ${cols === 1 ? "column" : "columns"}`);
  }
  return parts.join(" × ");
}

function formatColumnsPreview(columns: readonly string[]): string | null {
  if (columns.length === 0) return null;
  const shown = columns.slice(0, 5).join(", ");
  const extra = columns.length > 5 ? `, +${columns.length - 5} more` : "";
  return `${shown}${extra}`;
}

function SuggestionIcon({ isDoc, canApply }: { isDoc: boolean; canApply: boolean }) {
  if (isDoc) {
    return <BookOpen className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />;
  }
  if (canApply) {
    return <Sparkles className="mt-0.5 size-3.5 shrink-0 text-amber-600 dark:text-amber-400" aria-hidden="true" />;
  }
  return <FileText className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />;
}

function LookupKeyInput({
  row,
  keyOptions,
  needsManualKey,
  primaryLabel,
  disabled,
  onChangeKey,
}: {
  row: FileCardResource;
  keyOptions: readonly { key: string; via: string; chained: boolean }[];
  needsManualKey: boolean;
  primaryLabel: string;
  disabled: boolean;
  onChangeKey: (resourceName: string, nextKey: string) => void;
}) {
  if (keyOptions.length > 0) {
    return (
      <Select value={row.key ?? ""} disabled={disabled} onValueChange={(nextKey) => onChangeKey(row.name, nextKey)}>
        <SelectTrigger size="sm" className="w-full sm:w-56" aria-label={`Matching column for ${row.name}`}>
          <SelectValue placeholder="Choose matching column" />
        </SelectTrigger>
        <SelectContent>
          <SelectGroup>
            {keyOptions.map((opt) => (
              <SelectItem key={opt.key} value={opt.key}>
                <span>{opt.key}</span>
                {opt.chained && <span className="ml-1 text-muted-foreground text-xs">via {opt.via}</span>}
              </SelectItem>
            ))}
          </SelectGroup>
        </SelectContent>
      </Select>
    );
  }
  if (needsManualKey) {
    return (
      <Input
        value={row.key ?? ""}
        disabled={disabled}
        onChange={(event) => onChangeKey(row.name, event.target.value)}
        placeholder="Column name to match on"
        aria-label={`Matching column for ${row.name}`}
        className="h-8 w-full text-xs sm:w-56"
      />
    );
  }
  return <span className="text-muted-foreground text-xs">No shared column with {primaryLabel}</span>;
}

export function DatasetPackageFileCards({
  resources,
  suggestion = null,
  combineReport = null,
  detecting = false,
  disabled = false,
  canRemoveFiles = false,
  headerAction,
  onChangeRole,
  onChangeKey,
  onApplySuggestion,
  onRemoveFile,
}: DatasetPackageFileCardsProps) {
  const primary = useMemo(() => resources.find((item) => item.role === "primary") ?? null, [resources]);
  const tabularResources = useMemo(() => resources.filter((item) => item.isTabular), [resources]);
  const otherResources = useMemo(
    () => resources.filter((item) => !primary || item.id !== primary.id),
    [resources, primary],
  );
  const diagramModel = useMemo(
    () => buildRelationDiagramModel(resources, suggestion, combineReport),
    [resources, suggestion, combineReport],
  );
  const secondaryGroupByHead = useMemo(
    () => new Map(diagramModel.secondaryStackGroups.map((group) => [group.head.name, group])),
    [diagramModel.secondaryStackGroups],
  );

  const summaryLine = useMemo(() => formatCombinedTableSummary(resources, combineReport), [resources, combineReport]);

  const refused = Boolean(combineReport && (combineReport.status === "refused" || combineReport.refusals.length > 0));
  const hasCombinedExtras = resources.some((item) => item.role === "stack" || item.role === "lookup");

  const primaryRows = primary?.row_count ?? null;
  const primaryCols = primary && primary.column_names.length > 0 ? primary.column_names.length : null;
  const combinedRows = !refused && combineReport?.total_rows != null ? combineReport.total_rows : primaryRows;
  const combinedCols = !refused && combineReport?.total_columns != null ? combineReport.total_columns : primaryCols;
  const showBeforeAfterDelta =
    !refused &&
    hasCombinedExtras &&
    primaryRows !== null &&
    combinedRows !== null &&
    primaryCols !== null &&
    combinedCols !== null &&
    (primaryRows !== combinedRows || primaryCols !== combinedCols);

  const primaryEntity = useMemo(() => (primary ? inferRowEntity(primary.column_names) : null), [primary]);
  // Before a main table is chosen, the likeliest one comes first: a file named after what each of
  // its rows is (orders.csv whose first ID is order_id), then the inspection's suggestion, then the
  // one with the most rows. A file such as order_items.csv also starts with order_id but holds
  // many rows per order, so the row entity is said only for a file named after it.
  const mainCandidates = useMemo(() => {
    const named = (item: FileCardResource) => {
      const entity = inferRowEntity(item.column_names);
      const stem = cleanResourceStem(item.filename).toLowerCase();
      return entity && new RegExp(`(^|[^a-z])${entity.plural}([^a-z]|$)`).test(stem) ? entity : null;
    };
    const score = (item: FileCardResource) => (named(item) ? 2 : 0) + (suggestion?.primary === item.name ? 1 : 0);
    return [...tabularResources]
      .map((item) => ({ item, entity: named(item) }))
      .sort((a, b) => score(b.item) - score(a.item) || (b.item.row_count ?? 0) - (a.item.row_count ?? 0));
  }, [tabularResources, suggestion?.primary]);

  if (detecting) {
    return (
      <div
        role="status"
        aria-label="Inspecting package files"
        className="flex flex-col gap-3 rounded-xl border border-dashed bg-muted/20 p-4"
      >
        <div className="flex items-center gap-2 text-muted-foreground text-sm">
          <Spinner />
          <span>Inspecting files and checking how they relate…</span>
        </div>
        <p className="text-muted-foreground text-xs">
          Reading columns, row counts, and matching ID columns across your files.
        </p>
        <div className="flex flex-col gap-2.5">
          <Skeleton className="h-24 w-full rounded-xl" />
          <Skeleton className="h-36 w-full rounded-xl" />
        </div>
      </div>
    );
  }

  return (
    <TooltipProvider delayDuration={250}>
      <div className="flex min-w-0 flex-col gap-5" data-slot="package-guided-builder">
        {/* Live resulting analysis table bar */}
        <div
          data-slot="package-result-summary"
          className="flex flex-col gap-2.5 rounded-xl border bg-muted/30 px-3.5 py-3 sm:flex-row sm:items-center sm:justify-between"
        >
          <div className="flex min-w-0 flex-col gap-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-medium text-muted-foreground text-xs">Analysis table preview</span>
              {diagramModel.sampled && (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Badge variant="secondary" className="h-5 px-1.5 font-normal text-[11px]">
                      Estimated from sample
                    </Badge>
                  </TooltipTrigger>
                  <TooltipContent>Match rates were estimated from a sample of rows.</TooltipContent>
                </Tooltip>
              )}
              {refused && (
                <Badge
                  variant="outline"
                  className="h-5 gap-1 border-amber-500/40 bg-amber-500/10 px-1.5 font-normal text-[11px] text-amber-900 dark:text-amber-200"
                >
                  <AlertTriangle data-icon="inline-start" aria-hidden="true" />
                  Needs adjustment
                </Badge>
              )}
            </div>
            <p className="break-words font-medium text-foreground text-sm tabular-nums">{summaryLine}</p>
            {showBeforeAfterDelta && (
              <div className="flex flex-wrap items-center gap-1.5 text-muted-foreground text-xs tabular-nums">
                <span>
                  Before: {primaryRows.toLocaleString("en-US")} × {primaryCols}
                </span>
                <ArrowRight className="size-3 shrink-0" aria-hidden="true" />
                <span className="font-medium text-foreground">
                  After: {combinedRows.toLocaleString("en-US")} × {combinedCols}
                </span>
                {combinedRows > primaryRows && (
                  <span>(+{(combinedRows - primaryRows).toLocaleString("en-US")} rows)</span>
                )}
                {combinedCols > primaryCols && (
                  <span>(+{(combinedCols - primaryCols).toLocaleString("en-US")} cols)</span>
                )}
              </div>
            )}
          </div>
          {headerAction && <div className="flex shrink-0 flex-wrap items-center gap-2">{headerAction}</div>}
        </div>

        {/* Step 1: Main table */}
        <section
          aria-label="Main table selection"
          data-slot="package-main-table-step"
          className="flex flex-col gap-2.5"
        >
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="flex min-w-0 items-start gap-2.5">
              <span className="mt-0.5 grid size-5 shrink-0 place-items-center rounded-full bg-primary/10 font-semibold text-primary text-xs tabular-nums">
                1
              </span>
              <div className="flex min-w-0 flex-col gap-0.5">
                <h3 className="font-medium text-foreground text-sm">Which file is your main table?</h3>
                <p className="text-muted-foreground text-xs">
                  Choose the table with one row per observation (for example, one row per patient, sample, or order).
                </p>
              </div>
            </div>
            {tabularResources.length > 1 && primary && (
              <Select
                value={primary.name}
                disabled={disabled}
                onValueChange={(nextPrimaryName) => {
                  if (nextPrimaryName && nextPrimaryName !== primary.name) {
                    onChangeRole(nextPrimaryName, "primary");
                  }
                }}
              >
                <SelectTrigger size="sm" className="w-full sm:w-56" aria-label="Choose main table">
                  <SelectValue placeholder="Switch main table" />
                </SelectTrigger>
                <SelectContent>
                  <SelectGroup>
                    {tabularResources.map((item) => (
                      <SelectItem key={item.name} value={item.name}>
                        {displayFilename(item.filename)}
                      </SelectItem>
                    ))}
                  </SelectGroup>
                </SelectContent>
              </Select>
            )}
          </div>

          {primary ? (
            <div className="flex min-w-0 flex-col gap-2 rounded-xl border border-sky-500/40 bg-sky-500/[0.04] p-3.5">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="flex min-w-0 items-center gap-2">
                  <Sheet
                    className="size-4 shrink-0 text-sky-600 dark:text-sky-400"
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />
                  <span className="break-words font-medium text-foreground text-sm" title={primary.filename}>
                    {displayFilename(primary.filename)}
                  </span>
                  <ResourceRoleBadge role={primary.role} />
                  <Badge variant="outline" className="font-mono text-[10px] uppercase">
                    {primary.format}
                  </Badge>
                </div>
                <span className="shrink-0 text-muted-foreground text-xs tabular-nums">
                  {[
                    formatShape(primary.row_count, primary.column_names.length, primary.approximate),
                    formatSize(primary.bytes),
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-muted-foreground text-xs">
                {primaryEntity && (
                  <span className="inline-flex items-center gap-1 font-medium text-foreground">
                    One row per {primaryEntity.singular}
                    <span className="font-mono font-normal text-muted-foreground">({primaryEntity.idColumn})</span>
                  </span>
                )}
                {formatColumnsPreview(primary.column_names) && (
                  <span className="min-w-0 break-words font-mono text-[11px]">
                    Columns: {formatColumnsPreview(primary.column_names)}
                  </span>
                )}
              </div>
            </div>
          ) : tabularResources.length > 0 ? (
            <ul aria-label="Files that can be the main table" className="flex flex-col gap-2">
              {mainCandidates.map(({ item, entity }, index) => {
                const suggested = index === 0 && tabularResources.length > 1;
                return (
                  <li
                    key={item.id}
                    className={cn(
                      "flex flex-col gap-2 rounded-xl border p-3 sm:flex-row sm:items-center sm:justify-between",
                      suggested && "border-sky-500/40 bg-sky-500/[0.04]",
                    )}
                  >
                    <div className="flex min-w-0 flex-col gap-0.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <Sheet
                          className="size-4 shrink-0 text-muted-foreground"
                          strokeWidth={1.75}
                          aria-hidden="true"
                        />
                        <span className="break-words font-medium text-foreground text-sm" title={item.filename}>
                          {displayFilename(item.filename)}
                        </span>
                        {suggested && <Badge variant="secondary">Suggested</Badge>}
                      </div>
                      <span className="text-muted-foreground text-xs tabular-nums">
                        {[
                          entity ? `One row per ${entity.singular}` : null,
                          formatShape(item.row_count, item.column_names.length, item.approximate),
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </span>
                    </div>
                    <Button
                      size="sm"
                      variant={suggested ? "default" : "outline"}
                      disabled={disabled}
                      onClick={() => onChangeRole(item.name, "primary")}
                    >
                      Use as main table
                    </Button>
                  </li>
                );
              })}
            </ul>
          ) : (
            <div className="rounded-xl border border-dashed p-4 text-center text-muted-foreground text-sm">
              None of these files is a table. Add a CSV or Excel file to continue.
            </div>
          )}
        </section>

        {/* Step 2: Other files */}
        {primary && otherResources.length > 0 && (
          <section aria-label="Other files" data-slot="package-other-files-step" className="flex flex-col gap-3">
            <div className="flex min-w-0 items-start gap-2.5">
              <span className="mt-0.5 grid size-5 shrink-0 place-items-center rounded-full bg-primary/10 font-semibold text-primary text-xs tabular-nums">
                2
              </span>
              <div className="flex min-w-0 flex-col gap-0.5">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="font-medium text-foreground text-sm">
                    How does each other file relate to the main table?
                  </h3>
                  <Badge variant="secondary" className="h-5 px-1.5 font-normal text-[11px] tabular-nums">
                    {otherResources.length} {otherResources.length === 1 ? "file" : "files"}
                  </Badge>
                </div>
                <p className="text-muted-foreground text-xs">
                  Tell us whether each file adds more rows, adds extra columns by an ID, or stays as reference only.
                </p>
              </div>
            </div>

            <div className="flex min-w-0 flex-col gap-3">
              {otherResources.map((row) => {
                const assessment = assessResourceRoleOptions(resources, row.name, suggestion, combineReport);
                const secondaryGroup = secondaryGroupByHead.get(row.name);
                const shapeText = formatShape(row.row_count, row.column_names.length, row.approximate);
                const radioGroupName = `role-${row.id}`;
                const selectedLookupViaLabel = assessment.lookup.selectedVia
                  ? cleanResourceStem(assessment.lookup.selectedVia)
                  : assessment.primaryLabel;
                const rowStem = cleanResourceStem(row.filename);

                return (
                  <article
                    key={row.id}
                    data-slot="package-file-card"
                    data-resource={row.name}
                    className="flex min-w-0 flex-col gap-3 rounded-xl border bg-card p-3.5"
                  >
                    {/* File header */}
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="flex min-w-0 flex-1 items-start gap-2">
                        {row.isTabular ? (
                          <Sheet
                            className="mt-0.5 size-4 shrink-0 text-foreground/75"
                            strokeWidth={1.75}
                            aria-hidden="true"
                          />
                        ) : (
                          <FileText className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                        )}
                        <div className="flex min-w-0 flex-col gap-0.5">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="break-words font-medium text-foreground text-sm" title={row.filename}>
                              {displayFilename(row.filename)}
                            </span>
                            <Badge variant="outline" className="font-mono text-[10px] uppercase">
                              {row.format}
                            </Badge>
                          </div>
                          <span className="text-muted-foreground text-xs tabular-nums">
                            {[shapeText, formatSize(row.bytes)].filter(Boolean).join(" · ")}
                          </span>
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center gap-1.5">
                        <ResourceRoleBadge role={row.role} />
                        {canRemoveFiles && onRemoveFile && resources.length > 1 && (
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon-sm"
                            disabled={disabled}
                            aria-label={`Remove ${row.name}`}
                            onClick={() => onRemoveFile(row.id)}
                          >
                            <Trash2 />
                          </Button>
                        )}
                      </div>
                    </div>

                    {/* Smart suggestion / documentation recognition strip */}
                    {assessment.suggestion && (
                      <div
                        data-slot="package-file-suggestion"
                        className={cn(
                          "flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2 text-xs",
                          assessment.suggestion.canApply && assessment.suggestion.role !== "aside"
                            ? "border-amber-500/40 border-dashed bg-amber-500/8 text-amber-950 dark:text-amber-100"
                            : "border-border bg-muted/40 text-muted-foreground",
                        )}
                      >
                        <div className="flex min-w-0 flex-1 items-start gap-2">
                          <SuggestionIcon isDoc={assessment.docHint.isDoc} canApply={assessment.suggestion.canApply} />
                          <p className="min-w-0 break-words leading-relaxed">
                            <span className="font-medium text-foreground">{assessment.suggestion.badgeLabel}</span>
                            {" — "}
                            {assessment.suggestion.reason}
                          </p>
                        </div>
                        {assessment.suggestion.canApply && (
                          <Button
                            type="button"
                            size="xs"
                            variant="outline"
                            disabled={disabled}
                            className="shrink-0 whitespace-nowrap bg-background"
                            onClick={() =>
                              onApplySuggestion(
                                row.name,
                                assessment.suggestion?.role ?? "aside",
                                assessment.suggestion?.key ?? null,
                              )
                            }
                          >
                            <Check data-icon="inline-start" />
                            {assessment.suggestion.role === "aside" ? "Keep as reference" : "Apply"}
                          </Button>
                        )}
                      </div>
                    )}

                    {/* Secondary stackable group hint (when this file stacks with siblings if made main) */}
                    {secondaryGroup && (
                      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-dashed bg-muted/30 px-3 py-2 text-xs">
                        <span className="flex min-w-0 items-center gap-1.5 text-muted-foreground">
                          <Layers
                            className="size-3.5 shrink-0 text-emerald-600 dark:text-emerald-400"
                            aria-hidden="true"
                          />
                          <span className="break-words">
                            Same columns as{" "}
                            <span className="font-medium text-foreground">
                              {secondaryGroup.members.map((m) => m.name).join(", ")}
                            </span>{" "}
                            ({secondaryGroup.members.length + 1} files).
                          </span>
                        </span>
                        <Button
                          type="button"
                          size="xs"
                          variant="outline"
                          disabled={disabled}
                          className="shrink-0 whitespace-nowrap"
                          onClick={() => onChangeRole(row.name, "primary")}
                        >
                          Use as main table
                        </Button>
                      </div>
                    )}

                    {/* 3 plain-English role choices */}
                    <RadioGroup
                      aria-label={`How ${row.name} relates to the main table`}
                      value={row.role}
                      disabled={disabled}
                      onValueChange={(value) => {
                        if (value === "stack" || value === "lookup" || value === "aside") {
                          onChangeRole(
                            row.name,
                            value,
                            value === "lookup" ? (assessment.lookup.selectedKey ?? undefined) : undefined,
                          );
                        }
                      }}
                      className="grid gap-2"
                    >
                      {/* Choice 1: Stack */}
                      {(() => {
                        const stackDisabled =
                          Boolean(disabled) || (!assessment.stack.available && row.role !== "stack");
                        const stackSelected = row.role === "stack";
                        return (
                          <label
                            htmlFor={`${radioGroupName}-stack`}
                            className={cn(
                              "flex min-w-0 items-start gap-2.5 rounded-lg border px-3 py-2.5 text-left transition-colors",
                              stackSelected && "border-emerald-500/50 bg-emerald-500/[0.05]",
                              !stackSelected && !stackDisabled && "cursor-pointer hover:bg-muted/40",
                              stackDisabled && "cursor-not-allowed bg-muted/20 opacity-65",
                            )}
                          >
                            <RadioGroupItem
                              id={`${radioGroupName}-stack`}
                              value="stack"
                              disabled={stackDisabled}
                              className="mt-0.5"
                            />
                            <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <Layers
                                  className="size-3.5 shrink-0 text-emerald-600 dark:text-emerald-400"
                                  aria-hidden="true"
                                />
                                <span className="font-medium text-foreground text-xs sm:text-sm">
                                  More rows of the same table
                                </span>
                              </div>
                              <p className="text-muted-foreground text-xs leading-relaxed">
                                Appends this file&apos;s rows below the main table (must have the same columns).
                              </p>
                              {!assessment.stack.available && assessment.stack.unavailableReason && (
                                <p className="text-muted-foreground text-xs">
                                  Unavailable: {assessment.stack.unavailableReason}
                                </p>
                              )}
                              {assessment.stack.available && assessment.stack.effectSummary && (
                                <p
                                  className={cn(
                                    "text-xs tabular-nums",
                                    stackSelected
                                      ? "font-medium text-emerald-800 dark:text-emerald-300"
                                      : "text-muted-foreground",
                                  )}
                                >
                                  Effect: {assessment.stack.effectSummary}
                                </p>
                              )}
                            </div>
                          </label>
                        );
                      })()}

                      {/* Choice 2: Lookup */}
                      {(() => {
                        const lookupDisabled =
                          Boolean(disabled) || (!assessment.lookup.available && row.role !== "lookup");
                        const lookupSelected = row.role === "lookup";
                        return (
                          <div
                            className={cn(
                              "flex min-w-0 flex-col gap-2.5 rounded-lg border px-3 py-2.5 transition-colors",
                              lookupSelected && "border-violet-500/50 bg-violet-500/[0.05]",
                              !lookupSelected && !lookupDisabled && "hover:bg-muted/40",
                              lookupDisabled && "bg-muted/20 opacity-65",
                            )}
                          >
                            <label
                              htmlFor={`${radioGroupName}-lookup`}
                              className={cn(
                                "flex min-w-0 items-start gap-2.5 text-left",
                                lookupDisabled ? "cursor-not-allowed" : "cursor-pointer",
                              )}
                            >
                              <RadioGroupItem
                                id={`${radioGroupName}-lookup`}
                                value="lookup"
                                disabled={lookupDisabled}
                                className="mt-0.5"
                              />
                              <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <Link2
                                    className="size-3.5 shrink-0 text-violet-600 dark:text-violet-400"
                                    aria-hidden="true"
                                  />
                                  <span className="font-medium text-foreground text-xs sm:text-sm">
                                    Extra details by a matching column
                                  </span>
                                </div>
                                <p className="text-muted-foreground text-xs leading-relaxed">
                                  Adds extra columns to each row wherever a shared ID column matches.
                                </p>
                                {!assessment.lookup.available && assessment.lookup.unavailableReason && (
                                  <p className="text-muted-foreground text-xs">
                                    Unavailable: {assessment.lookup.unavailableReason}
                                  </p>
                                )}
                                {assessment.lookup.available && !lookupSelected && assessment.lookup.selectedKey && (
                                  <p className="break-words text-muted-foreground text-xs tabular-nums">
                                    Matches on{" "}
                                    <span className="font-mono text-foreground">
                                      {selectedLookupViaLabel}.{assessment.lookup.selectedKey} ↔ {rowStem}.
                                      {assessment.lookup.selectedKey}
                                    </span>
                                    {assessment.lookup.effectSummary ? ` · ${assessment.lookup.effectSummary}` : ""}
                                    {assessment.lookup.matchSummary ? ` · ${assessment.lookup.matchSummary}` : ""}
                                  </p>
                                )}
                              </div>
                            </label>

                            {/* Key selector & live match/column effect when Lookup is active */}
                            {lookupSelected && (
                              <div className="flex min-w-0 flex-col gap-2 border-t pt-2.5 pl-6">
                                <div className="flex flex-col gap-1.5 sm:flex-row sm:items-center sm:gap-2.5">
                                  <span className="inline-flex shrink-0 items-center gap-1 font-medium text-xs">
                                    <KeyRound
                                      className="size-3.5 text-violet-600 dark:text-violet-400"
                                      aria-hidden="true"
                                    />
                                    Matching column
                                  </span>
                                  <LookupKeyInput
                                    row={row}
                                    keyOptions={assessment.lookup.keyOptions}
                                    needsManualKey={assessment.lookup.needsManualKey}
                                    primaryLabel={assessment.primaryLabel}
                                    disabled={disabled}
                                    onChangeKey={onChangeKey}
                                  />
                                </div>

                                {row.key && (
                                  <p className="break-words text-muted-foreground text-xs">
                                    Key pair:{" "}
                                    <span className="font-mono text-foreground">
                                      {selectedLookupViaLabel}.{row.key} ↔ {rowStem}.{row.key}
                                    </span>
                                  </p>
                                )}

                                {assessment.lookup.effectSummary && (
                                  <p className="font-medium text-violet-800 text-xs tabular-nums dark:text-violet-300">
                                    Effect: {assessment.lookup.effectSummary}
                                  </p>
                                )}

                                {assessment.lookup.matchSummary && (
                                  <p className="text-muted-foreground text-xs tabular-nums">
                                    Row match: {assessment.lookup.matchSummary}
                                  </p>
                                )}

                                {assessment.lookup.repeatWarning && (
                                  <p className="flex items-start gap-1.5 text-amber-800 text-xs dark:text-amber-300">
                                    <AlertTriangle className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
                                    <span className="break-words">{assessment.lookup.repeatWarning}</span>
                                  </p>
                                )}
                              </div>
                            )}

                            {/* Show repeat warning even before selecting if known non-unique */}
                            {!lookupSelected && assessment.lookup.available && assessment.lookup.repeatWarning && (
                              <p className="pl-6 text-amber-800 text-xs dark:text-amber-300">
                                Note: {assessment.lookup.repeatWarning}
                              </p>
                            )}
                          </div>
                        );
                      })()}

                      {/* Choice 3: Reference only */}
                      {(() => {
                        const asideSelected = row.role === "aside";
                        return (
                          <label
                            htmlFor={`${radioGroupName}-aside`}
                            className={cn(
                              "flex min-w-0 cursor-pointer items-start gap-2.5 rounded-lg border px-3 py-2.5 text-left transition-colors",
                              asideSelected ? "border-foreground/25 bg-muted/40" : "hover:bg-muted/40",
                              disabled && "cursor-not-allowed opacity-65",
                            )}
                          >
                            <RadioGroupItem
                              id={`${radioGroupName}-aside`}
                              value="aside"
                              disabled={disabled}
                              className="mt-0.5"
                            />
                            <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <BookOpen className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
                                <span className="font-medium text-foreground text-xs sm:text-sm">
                                  Reference only — not part of the table
                                </span>
                              </div>
                              <p className="text-muted-foreground text-xs leading-relaxed">
                                Keep alongside the dataset (such as a data dictionary, codebook, or notes) without
                                changing the analysis table.
                              </p>
                              {asideSelected && (
                                <p className="text-muted-foreground text-xs tabular-nums">
                                  Effect: {assessment.aside.effectSummary}
                                </p>
                              )}
                            </div>
                          </label>
                        );
                      })()}
                    </RadioGroup>
                  </article>
                );
              })}
            </div>
          </section>
        )}
      </div>
    </TooltipProvider>
  );
}
