"use client";

import { useMemo, useState } from "react";

import { useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, Ban, Check, Copy, Filter, Layers, Plus, Trash2 } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import { invalidateDswWorkspace } from "@/hooks/use-dsw-workflow";
import {
  type DataHandoffDocument,
  dswHandoff,
  type RowFilterOperator,
  type SchemaColumn,
} from "@/lib/api/services/dsw";

import type { StudioInlineError } from "../../data-studio-errors";
import { StudioErrorAlert } from "../../studio-error-alert";
import {
  buildPurposeViewPayload,
  describeHandoffError,
  ROW_FILTER_OPERATORS,
  type RowFilterDraft,
} from "./handoff-helpers";

const numFmt = new Intl.NumberFormat("en-US");

function CopyHashChip({ hash }: { hash: string }) {
  const [copied, setCopied] = useState(false);

  const handleCopy = () => {
    if (typeof navigator === "undefined" || !navigator.clipboard) return;
    void navigator.clipboard.writeText(hash).then(() => {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    });
  };

  return (
    <Badge
      variant="secondary"
      className="inline-flex items-center gap-1 rounded bg-muted px-1.5 py-0.5 font-mono text-[10px] text-foreground"
    >
      <span title={hash}>
        tier3:{hash.slice(0, 10)}…{hash.slice(-4)}
      </span>
      <Button
        variant="ghost"
        size="sm"
        type="button"
        onClick={handleCopy}
        aria-label="Copy tier 3 SHA-256"
        className="h-auto justify-start whitespace-normal text-muted-foreground hover:text-foreground"
      >
        {copied ? <Check className="size-3 text-emerald-600" /> : <Copy className="size-3" />}
      </Button>
    </Badge>
  );
}

export function PurposeViewsCard({
  projectId,
  workspaceId,
  datasetId,
  canWrite,
  checked,
  handoff,
  schemaColumns,
  forbiddenColumns,
}: {
  projectId: string;
  workspaceId: string;
  datasetId: string | null | undefined;
  canWrite: boolean;
  checked: boolean;
  handoff: DataHandoffDocument | undefined;
  schemaColumns: readonly SchemaColumn[];
  forbiddenColumns: readonly string[];
}) {
  const queryClient = useQueryClient();

  const views = handoff?.views ?? [];
  const outcome = handoff?.outcome ?? null;
  const scoped = handoff?.readiness.scoped ?? [];

  const [formOpen, setFormOpen] = useState(false);
  const [name, setName] = useState("");
  const [purpose, setPurpose] = useState("");
  const [reason, setReason] = useState("");
  const [selectedColumns, setSelectedColumns] = useState<string[]>([]);
  const [filters, setFilters] = useState<RowFilterDraft[]>([]);
  const [validationErrors, setValidationErrors] = useState<string[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<StudioInlineError | null>(null);
  const [submitNotice, setSubmitNotice] = useState<string | null>(null);

  const columnTypes = useMemo(() => new Map(schemaColumns.map((c) => [c.name, c.type])), [schemaColumns]);
  const allColumnNames = useMemo(() => schemaColumns.map((c) => c.name), [schemaColumns]);
  // Rows are never chosen by the outcome — exclude outcome from filterable columns
  const filterableColumns = useMemo(() => allColumnNames.filter((col) => col !== outcome), [allColumnNames, outcome]);

  const toggleColumn = (col: string) => {
    setSelectedColumns((prev) => (prev.includes(col) ? prev.filter((item) => item !== col) : [...prev, col]));
  };

  const selectAllowedColumns = () => {
    setSelectedColumns(allColumnNames.filter((c) => !forbiddenColumns.includes(c)));
  };

  const addFilterRow = () => {
    const defaultCol = filterableColumns[0] ?? "";
    setFilters((prev) => [
      ...prev,
      {
        id: `f-${Date.now()}-${prev.length}`,
        column: defaultCol,
        op: "not_missing",
        rawValue: "",
        reason: "",
      },
    ]);
  };

  const updateFilter = (id: string, patch: Partial<RowFilterDraft>) => {
    setFilters((prev) => prev.map((f) => (f.id === id ? { ...f, ...patch } : f)));
  };

  const removeFilter = (id: string) => {
    setFilters((prev) => prev.filter((f) => f.id !== id));
  };

  const handleCreateView = async () => {
    if (!canWrite || submitting) return;
    setSubmitError(null);
    setSubmitNotice(null);

    const validated = buildPurposeViewPayload({
      name,
      purpose,
      reason,
      columns: selectedColumns,
      filters,
      outcome,
      forbiddenColumns,
      columnTypes,
    });

    if (!validated.ok || !validated.payload) {
      setValidationErrors(validated.errors);
      return;
    }

    setValidationErrors([]);
    setSubmitting(true);
    try {
      const res = await dswHandoff.createPurposeView(projectId, workspaceId, validated.payload);
      const createdName = typeof res.data.name === "string" ? res.data.name : validated.payload.name;
      const createdRows = typeof res.data.rows === "number" ? res.data.rows : null;
      setSubmitNotice(
        createdRows !== null
          ? `Created Layer 3 view "${createdName}" (${numFmt.format(createdRows)} rows).`
          : `Created Layer 3 view "${createdName}".`,
      );
      setName("");
      setPurpose("");
      setReason("");
      setSelectedColumns([]);
      setFilters([]);
      setFormOpen(false);
      await invalidateDswWorkspace(queryClient, projectId, workspaceId);
    } catch (err) {
      setSubmitError(describeHandoffError(err, { area: "view", projectId, datasetId }));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Card>
      <Collapsible open={formOpen} onOpenChange={setFormOpen}>
        <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-2">
          <div className="flex min-w-0 flex-col gap-1">
            <CardTitle className="flex items-center gap-2 text-sm">
              <Layers className="size-4 text-muted-foreground" aria-hidden="true" />
              Purpose views (Layer 3)
              <Badge variant="secondary" className="font-mono text-[11px]">
                {views.length}
              </Badge>
            </CardTitle>
            <CardDescription>
              Named column & row projections derived from the clean version for a specific analysis purpose. Every row
              filter records its reason; rows are never chosen by the outcome, and views holding the outcome cannot
              include forbidden post-outcome columns.
            </CardDescription>
          </div>

          {canWrite && checked && (
            <CollapsibleTrigger asChild>
              <Button type="button" size="xs" variant={formOpen ? "outline" : "default"}>
                <Plus data-icon="inline-start" />
                {formOpen ? "Hide builder" : "New purpose view"}
              </Button>
            </CollapsibleTrigger>
          )}
        </CardHeader>

        <CardContent className="flex flex-col gap-4">
          {submitNotice && (
            <p role="status" className="text-emerald-700 text-xs dark:text-emerald-300">
              {submitNotice}
            </p>
          )}
          {submitError && <StudioErrorAlert error={submitError} />}

          {/* Create purpose view builder */}
          <CollapsibleContent>
            <div className="mb-2 flex flex-col gap-3 rounded-lg border bg-muted/20 p-3.5">
              <FieldGroup>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <Field>
                    <FieldLabel htmlFor="view-name">View name</FieldLabel>
                    <Input
                      id="view-name"
                      value={name}
                      disabled={submitting}
                      onChange={(e) => setName(e.target.value)}
                      placeholder="e.g. modeling_cohort"
                    />
                  </Field>
                  <Field>
                    <FieldLabel htmlFor="view-purpose">Purpose</FieldLabel>
                    <Input
                      id="view-purpose"
                      value={purpose}
                      disabled={submitting}
                      onChange={(e) => setPurpose(e.target.value)}
                      placeholder="e.g. Primary predictive model predictors & outcome"
                    />
                  </Field>
                </div>

                <Field>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <FieldLabel>Columns ({selectedColumns.length} selected)</FieldLabel>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Button
                        type="button"
                        size="xs"
                        variant="outline"
                        disabled={submitting || allColumnNames.length === 0}
                        onClick={selectAllowedColumns}
                      >
                        Select all allowed
                      </Button>
                      <Button
                        type="button"
                        size="xs"
                        variant="ghost"
                        disabled={submitting || selectedColumns.length === 0}
                        onClick={() => setSelectedColumns([])}
                      >
                        Clear
                      </Button>
                    </div>
                  </div>
                  <FieldDescription>
                    Columns marked forbidden were answered as known only after the outcome and cannot appear alongside{" "}
                    <code className="font-mono">{outcome ?? "the outcome"}</code>.
                  </FieldDescription>

                  {allColumnNames.length === 0 ? (
                    <p className="text-muted-foreground text-xs">Schema columns are still loading.</p>
                  ) : (
                    <div className="flex max-h-48 flex-wrap gap-2 overflow-y-auto rounded-md border bg-background p-2.5">
                      {allColumnNames.map((col) => {
                        const isSelected = selectedColumns.includes(col);
                        const isOutcome = col === outcome;
                        const isForbidden = forbiddenColumns.includes(col);
                        const checkboxId = `purpose-view-col-${col}`;
                        return (
                          <label
                            key={col}
                            htmlFor={checkboxId}
                            className="flex cursor-pointer items-center gap-1.5 rounded-md border px-2 py-1 text-xs transition-colors hover:bg-muted/50"
                          >
                            <Checkbox
                              id={checkboxId}
                              checked={isSelected}
                              disabled={submitting}
                              onCheckedChange={() => toggleColumn(col)}
                            />
                            <span className="font-mono text-foreground">{col}</span>
                            {isOutcome && (
                              <Badge variant="default" className="text-[9px]">
                                outcome
                              </Badge>
                            )}
                            {isForbidden && (
                              <Badge
                                variant="outline"
                                className="border-destructive/35 bg-destructive/10 text-[9px] text-destructive"
                              >
                                <Ban className="mr-0.5 size-2.5" aria-hidden="true" />
                                forbidden
                              </Badge>
                            )}
                          </label>
                        );
                      })}
                    </div>
                  )}
                </Field>

                {/* Row filters */}
                <div className="flex flex-col gap-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="flex items-center gap-1.5 font-medium text-foreground text-xs">
                      <Filter className="size-3.5 text-muted-foreground" aria-hidden="true" />
                      Row filters ({filters.length})
                    </span>
                    <Button
                      type="button"
                      size="xs"
                      variant="outline"
                      disabled={submitting || filterableColumns.length === 0}
                      onClick={addFilterRow}
                    >
                      <Plus data-icon="inline-start" />
                      Add row filter
                    </Button>
                  </div>
                  <p className="text-[11px] text-muted-foreground">
                    Optional. Every row filter must state why it keeps rows. The outcome column is excluded from row
                    filters.
                  </p>

                  {filters.map((f) => {
                    const opMeta = ROW_FILTER_OPERATORS.find((o) => o.value === f.op);
                    const needsValue = opMeta?.needsValue ?? true;
                    return (
                      <div
                        key={f.id}
                        className="grid grid-cols-1 gap-2 rounded-md border bg-background p-2.5 sm:grid-cols-12"
                      >
                        <div className="sm:col-span-3">
                          <Select
                            value={f.column}
                            disabled={submitting}
                            onValueChange={(value) => updateFilter(f.id, { column: value })}
                          >
                            <SelectTrigger size="sm" aria-label="Filter column" className="w-full font-mono text-xs">
                              <SelectValue placeholder="Column" />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectGroup>
                                {filterableColumns.map((col) => (
                                  <SelectItem key={col} value={col} className="font-mono text-xs">
                                    {col}
                                  </SelectItem>
                                ))}
                              </SelectGroup>
                            </SelectContent>
                          </Select>
                        </div>

                        <div className="sm:col-span-3">
                          <Select
                            value={f.op}
                            disabled={submitting}
                            onValueChange={(value) => updateFilter(f.id, { op: value as RowFilterOperator })}
                          >
                            <SelectTrigger size="sm" aria-label="Filter operator" className="w-full text-xs">
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectGroup>
                                {ROW_FILTER_OPERATORS.map((op) => (
                                  <SelectItem key={op.value} value={op.value} className="text-xs">
                                    {op.label}
                                  </SelectItem>
                                ))}
                              </SelectGroup>
                            </SelectContent>
                          </Select>
                        </div>

                        <div className="sm:col-span-2">
                          {needsValue ? (
                            <Input
                              value={f.rawValue}
                              disabled={submitting}
                              onChange={(e) => updateFilter(f.id, { rawValue: e.target.value })}
                              placeholder={f.op === "in" || f.op === "not_in" ? "a, b, c" : "Value"}
                              aria-label="Filter value"
                              className="h-8 text-xs"
                            />
                          ) : (
                            <span className="flex h-8 items-center text-[11px] text-muted-foreground">No value</span>
                          )}
                        </div>

                        <div className="flex items-center gap-1.5 sm:col-span-4">
                          <Input
                            value={f.reason}
                            disabled={submitting}
                            onChange={(e) => updateFilter(f.id, { reason: e.target.value })}
                            placeholder="Why keep these rows? (required)"
                            aria-label="Filter reason"
                            className="h-8 text-xs"
                          />
                          <Button
                            type="button"
                            size="icon-xs"
                            variant="ghost"
                            disabled={submitting}
                            aria-label="Remove row filter"
                            onClick={() => removeFilter(f.id)}
                          >
                            <Trash2 />
                          </Button>
                        </div>
                      </div>
                    );
                  })}
                </div>

                <Field>
                  <FieldLabel htmlFor="view-reason">Reason for this purpose view (required)</FieldLabel>
                  <Textarea
                    id="view-reason"
                    rows={2}
                    disabled={submitting}
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                    placeholder="Explain why downstream analysis needs this subset of columns and rows."
                  />
                </Field>

                {validationErrors.length > 0 && (
                  <div className="flex flex-col gap-1 rounded-md border border-destructive/40 bg-destructive/5 p-2.5 text-destructive text-xs">
                    {validationErrors.map((errText) => (
                      <span key={errText}>• {errText}</span>
                    ))}
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-2">
                  <Button type="button" size="sm" disabled={submitting} onClick={() => void handleCreateView()}>
                    {submitting && <Spinner data-icon="inline-start" />}
                    Create purpose view
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    disabled={submitting}
                    onClick={() => {
                      setValidationErrors([]);
                      setFormOpen(false);
                    }}
                  >
                    Cancel
                  </Button>
                </div>
              </FieldGroup>
            </div>
          </CollapsibleContent>

          {/* Existing Layer 3 views */}
          {views.length === 0 ? (
            <Empty className="border">
              <EmptyHeader>
                <EmptyTitle>No purpose views created yet</EmptyTitle>
                <EmptyDescription>
                  Create a Layer 3 purpose view to bundle the exact columns, row filters, and Tier 3 content hash needed
                  by downstream stages.
                </EmptyDescription>
              </EmptyHeader>
              {canWrite && checked && !formOpen && (
                <Button type="button" size="sm" variant="outline" onClick={() => setFormOpen(true)}>
                  <Plus data-icon="inline-start" />
                  Create first purpose view
                </Button>
              )}
            </Empty>
          ) : (
            <ul className="flex flex-col gap-3">
              {views.map((view) => {
                const viewLimits = scoped.filter((s) => s.views.includes(view.id));
                return (
                  <li key={view.id} className="flex flex-col gap-2 rounded-lg border bg-muted/15 p-3 text-xs">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-mono font-semibold text-foreground">{view.name}</span>
                        <Badge variant="secondary" className="font-mono text-[10px]">
                          {numFmt.format(view.rows)} rows
                        </Badge>
                        <Badge variant="outline" className="font-mono text-[10px]">
                          {view.columns.length} cols
                        </Badge>
                        {viewLimits.length > 0 && (
                          <Badge
                            variant="outline"
                            className="border-amber-600/35 bg-amber-500/15 text-[10px] text-amber-900 dark:text-amber-200"
                          >
                            <AlertTriangle className="mr-1 size-3" aria-hidden="true" />
                            Scoped to {viewLimits[0].level}
                          </Badge>
                        )}
                      </div>
                      <CopyHashChip hash={view.tier3_sha256} />
                    </div>

                    <p className="font-medium text-foreground">{view.purpose}</p>
                    <p className="text-muted-foreground leading-relaxed">{view.reason}</p>

                    <div className="flex flex-wrap gap-1">
                      {view.columns.map((col) => (
                        <Badge key={col} variant="outline" className="font-mono text-[10px]">
                          {col}
                        </Badge>
                      ))}
                    </div>

                    {view.filters.length > 0 && (
                      <div className="flex flex-col gap-1 rounded-md border bg-background p-2">
                        <span className="font-medium text-[11px] text-foreground">Row filters</span>
                        {view.filters.map((flt, idx) => (
                          <div key={`${view.id}:f:${idx}`} className="flex flex-wrap items-center gap-1.5 text-[11px]">
                            <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-foreground">
                              {flt.column} {flt.op}
                              {flt.value !== undefined ? ` ${JSON.stringify(flt.value)}` : ""}
                            </code>
                            <span className="text-muted-foreground">— {flt.reason}</span>
                          </div>
                        ))}
                      </div>
                    )}

                    {viewLimits.length > 0 && (
                      <div className="flex flex-col gap-1 rounded-md border border-amber-500/35 bg-amber-500/10 p-2 text-[11px] text-amber-900 dark:text-amber-200">
                        {viewLimits.map((lim) => (
                          <span key={lim.limitation}>
                            Scoped limitation ({lim.columns.join(", ")}): {lim.why}
                          </span>
                        ))}
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </CardContent>
      </Collapsible>
    </Card>
  );
}
