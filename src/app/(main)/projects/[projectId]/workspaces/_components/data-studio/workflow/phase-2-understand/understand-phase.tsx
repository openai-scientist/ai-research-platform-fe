"use client";

import { useMemo, useRef, useState } from "react";

import { useQueryClient } from "@tanstack/react-query";
import { BookOpen, Check, CheckCircle2, FileText, KeyRound, Pencil, Quote, Search, Upload } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import {
  invalidateDswWorkspace,
  useDswContextQuery,
  useDswDictionaryQuery,
  useDswFindingsQuery,
  useDswParamsQuery,
} from "@/hooks/use-dsw-workflow";
import {
  COLUMN_ROLES,
  type ColumnMeaningItem,
  type ColumnRole,
  DATASHEET_KEYS,
  type DatasheetKey,
  dswDictionaryContextDocuments,
} from "@/lib/api/services/dsw";

import type { StudioInlineError } from "../../data-studio-errors";
import { StudioErrorAlert } from "../../studio-error-alert";
import type { WorkflowPhaseProps } from "../types";
import { describeDswError } from "../workflow-errors";

const numFmt = new Intl.NumberFormat("en-US");

const DATASHEET_LABELS: Record<DatasheetKey, { label: string; placeholder: string }> = {
  unit_of_observation: {
    label: "Unit of observation",
    placeholder: "What does one row represent? (e.g. one patient visit, one household)",
  },
  collection: {
    label: "How data was collected",
    placeholder: "Instruments, logs, survey forms, or clinical workflow",
  },
  sampling: {
    label: "Sampling process",
    placeholder: "Inclusion criteria, random sample, convenience sample, or census",
  },
  time_and_place: {
    label: "Time & place",
    placeholder: "Collection window and geographic or institutional scope",
  },
  creator: {
    label: "Creator",
    placeholder: "Organization or authors who compiled the dataset",
  },
  purpose: {
    label: "Original purpose",
    placeholder: "Why this dataset was created",
  },
  funding: {
    label: "Funding",
    placeholder: "Grant or sponsor, if known",
  },
  intended_uses: {
    label: "Intended uses",
    placeholder: "Recommended or restricted downstream uses",
  },
};

const UNIT_FINDING_KINDS = new Set(["key_candidate", "unit_candidate", "repeated_configuration"]);

const ACCEPTED_DOC_TYPES = ".txt,.md,.markdown,.html,.htm,.pdf";

interface MergedColumnRow {
  name: string;
  schemaType: string | null;
  meaning: ColumnMeaningItem | null;
}

type SourceFilter = "all" | "sourced" | "unsourced";

function formatBytesLimit(bytes: unknown): string {
  if (typeof bytes !== "number" || !Number.isFinite(bytes) || bytes <= 0) return "10 MB";
  return `${Math.round((bytes / (1024 * 1024)) * 10) / 10} MB`;
}

export function UnderstandPhase({
  project,
  workspace,
  canWrite,
  progress,
  datasetInfo,
  schema,
  schemaLoading,
  onOpenAddData,
  onOpenSeal,
}: WorkflowPhaseProps) {
  const projectId = project.id;
  const queryClient = useQueryClient();
  const checked = Boolean(progress.clean_version);

  const dictionaryQuery = useDswDictionaryQuery(projectId, workspace.id, checked);
  const contextQuery = useDswContextQuery(projectId, workspace.id, checked);
  const findingsQuery = useDswFindingsQuery(projectId, workspace.id, checked);
  const paramsQuery = useDswParamsQuery(projectId, workspace.id, checked);

  const understandItem = progress.phases.find((p) => p.key === "understand");
  const declaredOutcome =
    typeof understandItem?.outcome === "string" && understandItem.outcome ? understandItem.outcome : null;

  // Dictionary filters
  const [search, setSearch] = useState("");
  const [roleFilter, setRoleFilter] = useState<string>("all");
  const [sourceFilter, setSourceFilter] = useState<SourceFilter>("all");

  // Role confirmation state
  const [confirmingColumn, setConfirmingColumn] = useState<string | null>(null);
  const [roleError, setRoleError] = useState<StudioInlineError | null>(null);
  const [roleNotice, setRoleNotice] = useState<string | null>(null);

  // Context correction state
  const [editingContext, setEditingContext] = useState(false);
  const [domainDraft, setDomainDraft] = useState("");
  const [datasheetDraft, setDatasheetDraft] = useState<Partial<Record<DatasheetKey, string>>>({});
  const [contextReason, setContextReason] = useState("");
  const [savingContext, setSavingContext] = useState(false);
  const [contextError, setContextError] = useState<StudioInlineError | null>(null);
  const [contextNotice, setContextNotice] = useState<string | null>(null);

  // Document upload state
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [uploadingDoc, setUploadingDoc] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);
  const [docError, setDocError] = useState<StudioInlineError | null>(null);
  const [docNotice, setDocNotice] = useState<string | null>(null);

  // Merge dictionary meanings with schema columns so every column is visible (never raw rows!)
  const mergedColumns = useMemo<MergedColumnRow[]>(() => {
    const meaningByName = new Map((dictionaryQuery.data?.columns ?? []).map((item) => [item.column, item]));
    const rows: MergedColumnRow[] = [];
    const seen = new Set<string>();

    for (const col of schema?.columns ?? []) {
      seen.add(col.name);
      rows.push({
        name: col.name,
        schemaType: col.type,
        meaning: meaningByName.get(col.name) ?? null,
      });
    }
    for (const item of dictionaryQuery.data?.columns ?? []) {
      if (seen.has(item.column)) continue;
      rows.push({
        name: item.column,
        schemaType: null,
        meaning: item,
      });
    }
    return rows;
  }, [dictionaryQuery.data?.columns, schema?.columns]);

  const filteredColumns = useMemo(() => {
    const q = search.trim().toLowerCase();
    return mergedColumns.filter((row) => {
      if (q) {
        const hay = `${row.name} ${row.meaning?.meaning ?? ""} ${row.meaning?.unit ?? ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      if (roleFilter === "unassigned") {
        if (row.meaning !== null) return false;
      } else if (roleFilter !== "all") {
        if (row.meaning?.role !== roleFilter) return false;
      }
      if (sourceFilter === "sourced" && !row.meaning?.sourced) return false;
      if (sourceFilter === "unsourced" && row.meaning?.sourced) return false;
      return true;
    });
  }, [mergedColumns, roleFilter, search, sourceFilter]);

  const unitFindings = useMemo(
    () => (findingsQuery.data ?? []).filter((f) => UNIT_FINDING_KINDS.has(f.kind) && f.source !== "rejected"),
    [findingsQuery.data],
  );

  const handleConfirmRole = async (column: string, nextRole: ColumnRole) => {
    if (!canWrite || confirmingColumn) return;
    setConfirmingColumn(column);
    setRoleError(null);
    setRoleNotice(null);
    try {
      const res = await dswDictionaryContextDocuments.confirmColumnRole(projectId, workspace.id, column, nextRole);
      const staleCount = res.data.stale.length;
      setRoleNotice(
        staleCount > 0
          ? `Confirmed ${column} as "${res.data.role}". ${staleCount} earlier finding${staleCount === 1 ? "" : "s"} marked stale.`
          : `Confirmed ${column} as "${res.data.role}".`,
      );
      await invalidateDswWorkspace(queryClient, projectId, workspace.id);
    } catch (error) {
      setRoleError(describeDswError(error, { area: "dictionary", projectId, datasetId: datasetInfo?.datasetId }));
    } finally {
      setConfirmingColumn(null);
    }
  };

  const startEditingContext = () => {
    const current = contextQuery.data;
    if (!current) return;
    setDomainDraft(current.domain);
    const nextDraft: Partial<Record<DatasheetKey, string>> = {};
    for (const key of DATASHEET_KEYS) {
      const val = current.datasheet[key];
      nextDraft[key] = val && val !== "unknown" ? val : "";
    }
    setDatasheetDraft(nextDraft);
    setContextReason("");
    setContextError(null);
    setContextNotice(null);
    setEditingContext(true);
  };

  const handleSaveContext = async () => {
    if (!canWrite || savingContext || !contextReason.trim()) return;
    setSavingContext(true);
    setContextError(null);
    setContextNotice(null);
    try {
      const cleanedSheet: Partial<Record<DatasheetKey, string>> = {};
      for (const key of DATASHEET_KEYS) {
        const value = datasheetDraft[key]?.trim();
        if (value) cleanedSheet[key] = value;
      }
      await dswDictionaryContextDocuments.correctContext(projectId, workspace.id, {
        reason: contextReason.trim(),
        domain: domainDraft.trim() || null,
        datasheet: cleanedSheet,
      });
      setEditingContext(false);
      setContextNotice("Data context corrected and recorded as a new version.");
      await invalidateDswWorkspace(queryClient, projectId, workspace.id);
    } catch (error) {
      setContextError(describeDswError(error, { area: "context", projectId, datasetId: datasetInfo?.datasetId }));
    } finally {
      setSavingContext(false);
    }
  };

  const handleUploadDocument = async (file: File | undefined) => {
    if (!file || !canWrite || uploadingDoc) return;
    setUploadingDoc(true);
    setUploadProgress(0);
    setDocError(null);
    setDocNotice(null);
    try {
      const res = await dswDictionaryContextDocuments.uploadDocument(projectId, workspace.id, file, (pct) =>
        setUploadProgress(pct),
      );
      setDocNotice(
        `Attached "${res.data.name}" (${numFmt.format(res.data.characters)} characters indexed in the Study Record).`,
      );
      await invalidateDswWorkspace(queryClient, projectId, workspace.id);
    } catch (error) {
      setDocError(describeDswError(error, { area: "documents", projectId, datasetId: datasetInfo?.datasetId }));
    } finally {
      setUploadingDoc(false);
      setUploadProgress(null);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  const handleErrorAction = (action: { kind: string }) => {
    if (action.kind === "choose_data") onOpenAddData("library");
    else if (action.kind === "open_seal") onOpenSeal();
  };

  const documents = dictionaryQuery.data?.documents ?? [];
  const extracts = dictionaryQuery.data?.extracts ?? [];
  const describedCount = dictionaryQuery.data?.columns.length ?? 0;
  const maxBytesLabel = formatBytesLimit(paramsQuery.data?.params.document_max_bytes);
  let uploadButtonLabel = "Attach document";
  if (uploadingDoc) {
    uploadButtonLabel = uploadProgress !== null ? `Uploading (${uploadProgress}%)…` : "Uploading…";
  }

  return (
    <div className="flex flex-col gap-4">
      {/* 1. Column Dictionary Table */}
      <Card>
        <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-2">
          <div className="flex min-w-0 flex-col gap-1">
            <CardTitle className="flex items-center gap-2 text-sm">
              <BookOpen className="size-4 text-muted-foreground" aria-hidden="true" />
              Column dictionary & roles
              <Badge variant="secondary" className="font-mono text-[11px]">
                {describedCount}/{mergedColumns.length} described
              </Badge>
            </CardTitle>
            <CardDescription>
              Column-level meanings, units, verified source quotes, and roles. Confirming a structural role (unit, time,
              weight, stratum, cluster) automatically re-runs affected checks.
            </CardDescription>
          </div>
        </CardHeader>

        <CardContent className="flex flex-col gap-3">
          {/* Filter controls */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative min-w-44 flex-1 sm:max-w-xs">
              <Search
                className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground"
                aria-hidden="true"
              />
              <Input
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Filter by column, meaning, or unit…"
                aria-label="Filter columns"
                className="pl-8 text-xs"
              />
            </div>

            <Select value={roleFilter} onValueChange={setRoleFilter}>
              <SelectTrigger aria-label="Filter by role" size="sm" className="w-40">
                <SelectValue placeholder="All roles" />
              </SelectTrigger>
              <SelectContent>
                <SelectGroup>
                  <SelectItem value="all">All roles</SelectItem>
                  {COLUMN_ROLES.map((role) => (
                    <SelectItem key={role} value={role} className="capitalize">
                      {role}
                    </SelectItem>
                  ))}
                  <SelectItem value="unassigned">Unassigned</SelectItem>
                </SelectGroup>
              </SelectContent>
            </Select>

            <ToggleGroup
              type="single"
              variant="outline"
              size="sm"
              spacing={0}
              value={sourceFilter}
              onValueChange={(value) => {
                if (value === "all" || value === "sourced" || value === "unsourced") {
                  setSourceFilter(value);
                }
              }}
              aria-label="Filter by source status"
            >
              <ToggleGroupItem value="all" className="text-xs">
                All
              </ToggleGroupItem>
              <ToggleGroupItem value="sourced" className="text-xs">
                Sourced
              </ToggleGroupItem>
              <ToggleGroupItem value="unsourced" className="text-xs">
                Unsourced
              </ToggleGroupItem>
            </ToggleGroup>
          </div>

          {roleNotice && (
            <p role="status" className="text-emerald-700 text-xs dark:text-emerald-300">
              {roleNotice}
            </p>
          )}
          {roleError && <StudioErrorAlert error={roleError} onAction={handleErrorAction} />}

          {(dictionaryQuery.isPending || schemaLoading) && (
            <div className="flex flex-col gap-2" role="status" aria-label="Loading column dictionary">
              <Skeleton className="h-9 w-full" />
              <Skeleton className="h-9 w-full" />
              <Skeleton className="h-9 w-full" />
            </div>
          )}
          {!dictionaryQuery.isPending && !schemaLoading && dictionaryQuery.isError && (
            <StudioErrorAlert
              error={describeDswError(dictionaryQuery.error, {
                area: "dictionary",
                projectId,
                datasetId: datasetInfo?.datasetId,
              })}
              onAction={handleErrorAction}
            />
          )}
          {!dictionaryQuery.isPending && !schemaLoading && !dictionaryQuery.isError && mergedColumns.length === 0 && (
            <Empty className="border">
              <EmptyHeader>
                <EmptyTitle>No columns available</EmptyTitle>
                <EmptyDescription>
                  Run intake checks on a dataset version to inspect its column schema.
                </EmptyDescription>
              </EmptyHeader>
            </Empty>
          )}
          {!dictionaryQuery.isPending && !schemaLoading && !dictionaryQuery.isError && mergedColumns.length > 0 && (
            <>
              {describedCount === 0 && (
                <div className="rounded-lg border border-dashed bg-muted/25 px-3 py-2 text-muted-foreground text-xs">
                  Showing column schema ({mergedColumns.length} columns). No column meanings have been proposed yet —
                  attach a codebook below or let the data agent propose meanings so you can confirm or adjust roles.
                </div>
              )}

              {filteredColumns.length === 0 ? (
                <Empty className="border">
                  <EmptyHeader>
                    <EmptyTitle>No matching columns</EmptyTitle>
                    <EmptyDescription>Adjust your search or filter to see columns.</EmptyDescription>
                  </EmptyHeader>
                  <Button
                    type="button"
                    size="xs"
                    variant="outline"
                    onClick={() => {
                      setSearch("");
                      setRoleFilter("all");
                      setSourceFilter("all");
                    }}
                  >
                    Clear filters
                  </Button>
                </Empty>
              ) : (
                <>
                  {/* Narrow screens: stacked cards (no horizontal scroll at 390px) */}
                  <ul className="flex flex-col divide-y rounded-lg border sm:hidden">
                    {filteredColumns.map((row) => {
                      const isOutcome = declaredOutcome === row.name;
                      const isBusy = confirmingColumn === row.name;
                      return (
                        <li key={row.name} className="flex flex-col gap-2 p-3 text-xs">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex min-w-0 items-center gap-1.5">
                              <span className="truncate font-mono font-semibold text-foreground">{row.name}</span>
                              {row.schemaType && (
                                <Badge variant="secondary" className="font-mono text-[10px]">
                                  {row.schemaType}
                                </Badge>
                              )}
                              {isOutcome && <Badge variant="default">Outcome</Badge>}
                            </div>
                            {row.meaning ? (
                              <Badge
                                variant="outline"
                                className={
                                  row.meaning.sourced
                                    ? "border-emerald-600/30 bg-emerald-500/12 text-emerald-800 dark:text-emerald-300"
                                    : "text-muted-foreground"
                                }
                              >
                                {row.meaning.sourced ? "Sourced" : "Unsourced"}
                              </Badge>
                            ) : (
                              <Badge variant="outline" className="text-muted-foreground">
                                Unassigned
                              </Badge>
                            )}
                          </div>

                          <p className="text-foreground/90 leading-relaxed">
                            {row.meaning?.meaning ?? <span className="text-muted-foreground">Not described yet</span>}
                          </p>

                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="text-muted-foreground">
                              Unit: <span className="text-foreground">{row.meaning?.unit ?? "—"}</span>
                            </span>
                            {row.meaning && canWrite && (
                              <div className="flex items-center gap-1.5">
                                {isBusy && <Spinner className="size-3" />}
                                <Select
                                  value={row.meaning.role}
                                  disabled={Boolean(confirmingColumn)}
                                  onValueChange={(value) => void handleConfirmRole(row.name, value as ColumnRole)}
                                >
                                  <SelectTrigger
                                    size="sm"
                                    aria-label={`Role for ${row.name}`}
                                    className="h-7 w-32 text-xs"
                                  >
                                    <SelectValue />
                                  </SelectTrigger>
                                  <SelectContent>
                                    <SelectGroup>
                                      {COLUMN_ROLES.map((role) => (
                                        <SelectItem key={role} value={role} className="capitalize">
                                          {role}
                                        </SelectItem>
                                      ))}
                                    </SelectGroup>
                                  </SelectContent>
                                </Select>
                              </div>
                            )}
                            {row.meaning && !canWrite && (
                              <Badge variant="secondary" className="capitalize">
                                {row.meaning.role}
                                {row.meaning.confirmed_by && <Check className="ml-1 size-3" />}
                              </Badge>
                            )}
                          </div>

                          {row.meaning?.quote && (
                            <blockquote className="flex items-start gap-1.5 rounded bg-muted/40 px-2 py-1.5 text-[11px] text-muted-foreground">
                              <Quote className="mt-0.5 size-3 shrink-0" aria-hidden="true" />
                              <span className="line-clamp-2">{row.meaning.quote}</span>
                            </blockquote>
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
                          <TableHead className="w-[22%]">Column</TableHead>
                          <TableHead className="w-[20%]">Role</TableHead>
                          <TableHead className="w-[32%]">Meaning</TableHead>
                          <TableHead className="w-[10%]">Unit</TableHead>
                          <TableHead className="w-[16%]">Source</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {filteredColumns.map((row) => {
                          const isOutcome = declaredOutcome === row.name;
                          const isBusy = confirmingColumn === row.name;
                          return (
                            <TableRow key={row.name}>
                              <TableCell className="align-top">
                                <div className="flex flex-col gap-1">
                                  <span className="font-medium font-mono text-foreground text-xs">{row.name}</span>
                                  <div className="flex flex-wrap items-center gap-1">
                                    {row.schemaType && (
                                      <Badge variant="secondary" className="font-mono text-[10px]">
                                        {row.schemaType}
                                      </Badge>
                                    )}
                                    {isOutcome && (
                                      <Badge variant="default" className="text-[10px]">
                                        Outcome
                                      </Badge>
                                    )}
                                  </div>
                                </div>
                              </TableCell>

                              <TableCell className="align-top">
                                {row.meaning ? (
                                  <div className="flex flex-col gap-1">
                                    {canWrite ? (
                                      <div className="flex items-center gap-1.5">
                                        <Select
                                          value={row.meaning.role}
                                          disabled={Boolean(confirmingColumn)}
                                          onValueChange={(value) =>
                                            void handleConfirmRole(row.name, value as ColumnRole)
                                          }
                                        >
                                          <SelectTrigger
                                            size="sm"
                                            aria-label={`Confirm or change role for ${row.name}`}
                                            className="h-7 w-32 capitalize"
                                          >
                                            <SelectValue />
                                          </SelectTrigger>
                                          <SelectContent>
                                            <SelectGroup>
                                              {COLUMN_ROLES.map((role) => (
                                                <SelectItem key={role} value={role} className="capitalize">
                                                  {role}
                                                </SelectItem>
                                              ))}
                                            </SelectGroup>
                                          </SelectContent>
                                        </Select>
                                        {isBusy && <Spinner className="size-3.5" />}
                                      </div>
                                    ) : (
                                      <Badge variant="secondary" className="w-fit capitalize">
                                        {row.meaning.role}
                                      </Badge>
                                    )}
                                    <span className="text-[11px] text-muted-foreground">
                                      {row.meaning.confirmed_by ? (
                                        <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-300">
                                          <Check className="size-3" aria-hidden="true" />
                                          Confirmed
                                        </span>
                                      ) : (
                                        "Inferred · unconfirmed"
                                      )}
                                    </span>
                                  </div>
                                ) : (
                                  <Badge variant="outline" className="text-muted-foreground">
                                    Unassigned
                                  </Badge>
                                )}
                              </TableCell>

                              <TableCell className="whitespace-normal align-top text-xs">
                                {row.meaning ? (
                                  <div className="flex flex-col gap-1">
                                    <span className="text-foreground leading-relaxed">{row.meaning.meaning}</span>
                                    {row.meaning.quote && (
                                      <span className="inline-flex items-start gap-1 text-[11px] text-muted-foreground">
                                        <Quote className="mt-0.5 size-3 shrink-0" aria-hidden="true" />
                                        <span className="line-clamp-2">{row.meaning.quote}</span>
                                      </span>
                                    )}
                                  </div>
                                ) : (
                                  <span className="text-muted-foreground">Not described yet</span>
                                )}
                              </TableCell>

                              <TableCell className="align-top text-muted-foreground text-xs">
                                {row.meaning?.unit ?? "—"}
                              </TableCell>

                              <TableCell className="align-top">
                                {row.meaning ? (
                                  <Badge
                                    variant="outline"
                                    className={
                                      row.meaning.sourced
                                        ? "border-emerald-600/30 bg-emerald-500/12 text-emerald-800 dark:text-emerald-300"
                                        : "text-muted-foreground"
                                    }
                                    title={row.meaning.label}
                                  >
                                    {row.meaning.sourced ? "Sourced" : "Unsourced"}
                                  </Badge>
                                ) : (
                                  <span className="text-muted-foreground text-xs">—</span>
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
            </>
          )}
        </CardContent>
      </Card>

      {/* Row 2: Unit of Observation & Data Context + Source Documents */}
      <div className="grid min-w-0 items-start gap-4 xl:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]">
        {/* Unit of observation, key signals & data generation context */}
        <Card>
          <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-2">
            <div className="flex min-w-0 flex-col gap-1">
              <CardTitle className="flex items-center gap-2 text-sm">
                <KeyRound className="size-4 text-muted-foreground" aria-hidden="true" />
                Unit of observation & data generation
              </CardTitle>
              <CardDescription>
                What each row represents, candidate keys detected by code, and how the dataset was generated (Datasheets
                for Datasets).
              </CardDescription>
            </div>
            {canWrite && contextQuery.data && !editingContext && (
              <Button type="button" variant="outline" size="xs" onClick={startEditingContext}>
                <Pencil data-icon="inline-start" />
                Correct context
              </Button>
            )}
          </CardHeader>

          <CardContent className="flex flex-col gap-4">
            {/* Key / unit structural findings from check suite */}
            {unitFindings.length > 0 && (
              <div className="flex flex-col gap-1.5 rounded-lg border bg-muted/25 p-3">
                <span className="font-medium text-foreground text-xs">Observed key & unit candidates</span>
                <ul className="flex flex-col gap-1.5 text-xs">
                  {unitFindings.map((finding) => (
                    <li key={finding.id} className="flex flex-wrap items-center gap-1.5">
                      <Badge variant="outline" className="font-mono text-[10px]">
                        {finding.kind}
                      </Badge>
                      <span className="font-mono text-foreground">{finding.columns.join(", ") || "table"}</span>
                      <span className="text-muted-foreground">
                        ({finding.check} · status: {finding.status})
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {contextNotice && (
              <p role="status" className="text-emerald-700 text-xs dark:text-emerald-300">
                {contextNotice}
              </p>
            )}
            {contextError && <StudioErrorAlert error={contextError} onAction={handleErrorAction} />}

            {contextQuery.isPending && (
              <div className="flex flex-col gap-2" role="status" aria-label="Loading data context">
                <Skeleton className="h-5 w-40" />
                <Skeleton className="h-20 w-full" />
              </div>
            )}
            {!contextQuery.isPending && contextQuery.isError && (
              <StudioErrorAlert
                error={describeDswError(contextQuery.error, {
                  area: "context",
                  projectId,
                  datasetId: datasetInfo?.datasetId,
                })}
                onAction={handleErrorAction}
              />
            )}
            {!contextQuery.isPending && !contextQuery.isError && !contextQuery.data && (
              <Empty className="border">
                <EmptyHeader>
                  <EmptyTitle>Data context not settled yet</EmptyTitle>
                  <EmptyDescription>
                    Attach a codebook or data description document so the data agent can settle domain, unit of
                    observation, and generation context with citations. Once settled, you can correct any field here.
                  </EmptyDescription>
                </EmptyHeader>
              </Empty>
            )}
            {!contextQuery.isPending && !contextQuery.isError && contextQuery.data && editingContext && (
              <FieldGroup>
                <Field>
                  <FieldLabel htmlFor="context-domain">Domain</FieldLabel>
                  <Input
                    id="context-domain"
                    value={domainDraft}
                    onChange={(event) => setDomainDraft(event.target.value)}
                    disabled={savingContext}
                  />
                </Field>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  {DATASHEET_KEYS.map((key) => (
                    <Field key={key}>
                      <FieldLabel htmlFor={`datasheet-${key}`}>{DATASHEET_LABELS[key].label}</FieldLabel>
                      <Input
                        id={`datasheet-${key}`}
                        value={datasheetDraft[key] ?? ""}
                        placeholder={DATASHEET_LABELS[key].placeholder}
                        onChange={(event) =>
                          setDatasheetDraft((prev) => ({
                            ...prev,
                            [key]: event.target.value,
                          }))
                        }
                        disabled={savingContext}
                      />
                    </Field>
                  ))}
                </div>

                <Field>
                  <FieldLabel htmlFor="context-reason">Reason for correction (required)</FieldLabel>
                  <Textarea
                    id="context-reason"
                    rows={2}
                    placeholder="Explain what changed and how you know it."
                    value={contextReason}
                    onChange={(event) => setContextReason(event.target.value)}
                    disabled={savingContext}
                  />
                </Field>

                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    type="button"
                    size="sm"
                    disabled={savingContext || !contextReason.trim()}
                    onClick={() => void handleSaveContext()}
                  >
                    {savingContext && <Spinner data-icon="inline-start" />}
                    Save context correction
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={savingContext}
                    onClick={() => setEditingContext(false)}
                  >
                    Cancel
                  </Button>
                </div>
              </FieldGroup>
            )}
            {!contextQuery.isPending && !contextQuery.isError && contextQuery.data && !editingContext && (
              <div className="flex flex-col gap-3">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold text-foreground text-sm">{contextQuery.data.domain}</span>
                  <Badge
                    variant="outline"
                    className={
                      contextQuery.data.certainty === "settled"
                        ? "border-emerald-600/30 bg-emerald-500/12 text-emerald-800 dark:text-emerald-300"
                        : "border-amber-600/30 bg-amber-500/12 text-amber-900 dark:text-amber-200"
                    }
                  >
                    {contextQuery.data.certainty}
                  </Badge>
                  <span className="font-mono text-[11px] text-muted-foreground">v{contextQuery.data.version}</span>
                </div>

                <dl className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  {DATASHEET_KEYS.map((key) => {
                    const value = contextQuery.data?.datasheet[key];
                    const isUnknown = !value || value === "unknown";
                    return (
                      <div key={key} className="flex flex-col gap-0.5 rounded-lg border bg-muted/20 px-3 py-2 text-xs">
                        <dt className="font-medium text-muted-foreground">{DATASHEET_LABELS[key].label}</dt>
                        <dd className={isUnknown ? "text-muted-foreground italic" : "text-foreground leading-relaxed"}>
                          {isUnknown ? "Unknown" : value}
                        </dd>
                      </div>
                    );
                  })}
                </dl>

                {contextQuery.data.evidence.length > 0 && (
                  <div className="flex flex-col gap-1.5">
                    <span className="font-medium text-muted-foreground text-xs">Evidence</span>
                    <ul className="flex flex-col gap-1 text-xs">
                      {contextQuery.data.evidence.map((item) => (
                        <li
                          key={`${item.ref}:${item.quote ?? ""}:${item.said ?? ""}`}
                          className="flex flex-wrap items-baseline gap-1.5"
                        >
                          <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-[11px]">{item.ref}</code>
                          {item.quote && <span className="text-muted-foreground">“{item.quote}”</span>}
                          {item.said && <span className="text-foreground/90">{item.said}</span>}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {contextQuery.data.alternatives.length > 0 && (
                  <div className="flex flex-col gap-1.5">
                    <span className="font-medium text-muted-foreground text-xs">Alternative readings set aside</span>
                    <ul className="flex flex-col gap-1 text-xs">
                      {contextQuery.data.alternatives.map((alt) => (
                        <li key={alt.reading} className="text-muted-foreground">
                          <strong className="font-medium text-foreground">{alt.reading}</strong>: {alt.why_not}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            )}
          </CardContent>
        </Card>

        {/* Source Documents (POST /documents + dictionary.documents & extracts) */}
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-sm">
              <FileText className="size-4 text-muted-foreground" aria-hidden="true" />
              Source documents
              <Badge variant="secondary" className="font-mono text-[11px]">
                {documents.length}
              </Badge>
            </CardTitle>
            <CardDescription>
              Attach a codebook, data dictionary, or paper (.txt, .md, .html, .pdf up to {maxBytesLabel}). Scanned PDFs
              without extractable text are refused.
            </CardDescription>
          </CardHeader>

          <CardContent className="flex flex-col gap-4">
            {canWrite ? (
              <div className="flex flex-wrap items-center gap-2">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept={ACCEPTED_DOC_TYPES}
                  disabled={uploadingDoc}
                  aria-label="Choose source document"
                  className="hidden"
                  onChange={(event) => void handleUploadDocument(event.target.files?.[0])}
                />
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={uploadingDoc}
                  onClick={() => fileInputRef.current?.click()}
                >
                  {uploadingDoc ? <Spinner data-icon="inline-start" /> : <Upload data-icon="inline-start" />}
                  {uploadButtonLabel}
                </Button>
                <span className="text-muted-foreground text-xs">TXT, Markdown, HTML, or text PDF</span>
              </div>
            ) : (
              <p className="text-muted-foreground text-xs">Write access required to attach source documents.</p>
            )}

            {docNotice && (
              <p role="status" className="flex items-center gap-1.5 text-emerald-700 text-xs dark:text-emerald-300">
                <CheckCircle2 className="size-3.5 shrink-0" />
                <span>{docNotice}</span>
              </p>
            )}
            {docError && <StudioErrorAlert error={docError} onAction={handleErrorAction} />}

            {dictionaryQuery.isPending && (
              <div className="flex flex-col gap-2" role="status" aria-label="Loading source documents">
                <Skeleton className="h-12 w-full" />
                <Skeleton className="h-12 w-full" />
              </div>
            )}
            {!dictionaryQuery.isPending && documents.length === 0 && (
              <Empty className="border">
                <EmptyHeader>
                  <EmptyTitle>No documents attached</EmptyTitle>
                  <EmptyDescription>
                    Attach a codebook or README so column meanings and data generation details can be cited verbatim.
                  </EmptyDescription>
                </EmptyHeader>
              </Empty>
            )}
            {!dictionaryQuery.isPending && documents.length > 0 && (
              <ul className="flex flex-col divide-y rounded-lg border">
                {documents.map((doc) => (
                  <li key={doc.sha256} className="flex flex-col gap-1 px-3 py-2.5 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="min-w-0 truncate font-medium text-foreground">{doc.name}</span>
                      <Badge variant="secondary" className="shrink-0 capitalize">
                        {doc.source}
                      </Badge>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground">
                      <span>{numFmt.format(doc.characters)} chars</span>
                      <span>·</span>
                      <code className="font-mono" title={doc.sha256}>
                        sha256:{doc.sha256.slice(0, 12)}
                      </code>
                    </div>
                  </li>
                ))}
              </ul>
            )}

            {extracts.length > 0 && (
              <>
                <Separator />
                <div className="flex flex-col gap-2">
                  <span className="font-medium text-foreground text-xs">
                    Verified document extracts ({extracts.length})
                  </span>
                  <ul className="flex flex-col gap-2">
                    {extracts.map((ext) => (
                      <li key={ext.id} className="flex flex-col gap-1 rounded-lg border bg-muted/20 p-2.5 text-xs">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <Badge variant="outline" className="font-mono text-[10px]">
                            {ext.kind}
                          </Badge>
                          {ext.columns.map((col) => (
                            <Badge key={col} variant="secondary" className="font-mono text-[10px]">
                              {col}
                            </Badge>
                          ))}
                          {ext.code && (
                            <code className="rounded bg-muted px-1 font-mono text-[10px]">code: {ext.code}</code>
                          )}
                        </div>
                        <p className="text-foreground leading-relaxed">{ext.content}</p>
                        <blockquote className="flex items-start gap-1 text-[11px] text-muted-foreground">
                          <Quote className="mt-0.5 size-3 shrink-0" aria-hidden="true" />
                          <span>{ext.quote}</span>
                        </blockquote>
                      </li>
                    ))}
                  </ul>
                </div>
              </>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
