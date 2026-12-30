"use client";

import { useEffect, useRef, useState } from "react";

import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Spinner } from "@/components/ui/spinner";
import { isDataRunMismatch, useDataRunScope } from "@/hooks/use-data-run-scope";
import { invalidateDswWorkspace } from "@/hooks/use-dsw-workflow";
import {
  fetchDataAsk,
  formatJobErrorMessage,
  jobErrorCode,
  type SchemaColumn,
  type SealMethod,
} from "@/lib/api/services/fetch-data-ask";
import { ApiError } from "@/types/api";

import { describeStudioError, type StudioInlineError } from "./data-studio-errors";
import { StudioErrorAlert } from "./studio-error-alert";
import { rememberSeal } from "./workspace-adapter";

const count = new Intl.NumberFormat("en-US");

const TIME_COLUMN_NAME_RE =
  /(^|_)(date|datetime|timestamp|time|day|week|month|year|period|created_at|updated_at|recorded_at|observed_at)(_|$)/i;

/** Detects a likely temporal ordering column from schema column types or naming conventions. */
export function detectTimeColumn(
  columnNames: readonly string[],
  schemaColumns?: readonly SchemaColumn[],
): string | null {
  if (schemaColumns && schemaColumns.length > 0) {
    const byType = schemaColumns.find((col) => col.type && /(date|time)/i.test(String(col.type)));
    if (byType?.name) return byType.name;
  }
  return columnNames.find((name) => TIME_COLUMN_NAME_RE.test(name)) ?? null;
}

export const SEAL_METHOD_OPTIONS: { value: SealMethod; label: string; hint: string; needsColumn?: boolean }[] = [
  {
    value: "random",
    label: "Random split",
    hint: "Holds back a random fraction of rows (stratified for categorical outcomes).",
  },
  {
    value: "tail_by_order",
    label: "Tail by row order",
    hint: "Holds back the trailing rows in table order (or sorted by a column).",
  },
  {
    value: "by_time",
    label: "By time column",
    hint: "Holds back the latest observations ordered by a time column.",
    needsColumn: true,
  },
  {
    value: "by_group",
    label: "By group / entity",
    hint: "Keeps every unit or entity on one side of the split.",
    needsColumn: true,
  },
  {
    value: "none",
    label: "No holdout (exploratory only)",
    hint: "Reads all rows with no confirmation holdout; results stay tagged exploratory.",
  },
];

/**
 * Optional seal dialog opened from the aside SOURCE card's `Not sealed · Seal…` chip.
 * Never blocks asking; asks for an outcome column first only when none was declared yet.
 */
export function SealDialog({
  projectId,
  workspaceId,
  datasetId,
  versionId,
  rowCount,
  currentOutcome,
  columns,
  open,
  onOpenChange,
  onChooseData,
}: {
  projectId: string;
  workspaceId: string;
  datasetId: string | null;
  versionId?: string | null;
  rowCount: number | null;
  currentOutcome: string | null;
  columns: readonly SchemaColumn[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onChooseData: () => void;
}) {
  const getDataRunId = useDataRunScope();
  const queryClient = useQueryClient();
  const [selectedOutcome, setSelectedOutcome] = useState(currentOutcome ?? "");
  const [method, setMethod] = useState<SealMethod>("random");
  const [fractionInput, setFractionInput] = useState("0.2");
  const [splitColumn, setSplitColumn] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<StudioInlineError | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    if (open) {
      setSelectedOutcome(currentOutcome ?? "");
      setMethod("random");
      setFractionInput("0.2");
      setSplitColumn("");
      setError(null);
    }
    return () => {
      abortRef.current?.abort();
    };
  }, [open, currentOutcome]);

  const effectiveOutcome = currentOutcome ?? (selectedOutcome || null);
  const needOutcome = !currentOutcome;
  const methodMeta = SEAL_METHOD_OPTIONS.find((item) => item.value === method) ?? SEAL_METHOD_OPTIONS[0];
  const parsedFraction = method === "none" ? 0 : Number(fractionInput);
  const validFraction =
    method === "none" || (Number.isFinite(parsedFraction) && parsedFraction > 0 && parsedFraction < 1);
  const validColumn = !methodMeta.needsColumn || Boolean(splitColumn);
  const canSubmit = Boolean(effectiveOutcome) && validFraction && validColumn && !submitting;

  const handleSeal = async () => {
    if (!effectiveOutcome || !validFraction || !validColumn || submitting) return;
    const controller = new AbortController();
    abortRef.current = controller;
    setSubmitting(true);
    setError(null);

    try {
      if (!currentOutcome) {
        await fetchDataAsk.declareOutcome(
          projectId,
          workspaceId,
          effectiveOutcome,
          getDataRunId(projectId, workspaceId),
        );
      }

      const { data: job } = await fetchDataAsk.seal(
        projectId,
        workspaceId,
        {
          method,
          fraction: method === "none" ? 0 : parsedFraction,
          columns: splitColumn ? [splitColumn] : [],
        },
        getDataRunId(projectId, workspaceId),
      );
      const finished = await fetchDataAsk.waitForJob(projectId, workspaceId, job.id, controller.signal);
      if (finished.status === "failed") {
        throw new ApiError(409, jobErrorCode(finished) ?? "SEAL_FAILED", formatJobErrorMessage(finished, "Seal"));
      }

      rememberSeal(projectId, workspaceId, versionId, finished.result);
      await invalidateDswWorkspace(queryClient, projectId, workspaceId);
      toast.success(method === "none" ? "Recorded exploratory-only decision." : "Confirmation rows sealed.");
      onOpenChange(false);
    } catch (err) {
      if (isDataRunMismatch(err)) return;
      if (controller.signal.aborted) return;
      setError(
        describeStudioError(err, {
          phase: "seal",
          projectId,
          datasetId,
          checked: true,
          sealed: false,
        }),
      );
    } finally {
      setSubmitting(false);
    }
  };

  const splitColumnLabel = (() => {
    if (method === "by_group") return "Group / entity column";
    if (method === "by_time") return "Time column";
    return "Ordering column (optional)";
  })();

  const rowsPhrase = rowCount !== null ? `all ${count.format(rowCount)} rows` : "all rows";

  return (
    <Dialog open={open} onOpenChange={(next) => (submitting ? undefined : onOpenChange(next))}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Seal confirmation rows?</DialogTitle>
          <DialogDescription>
            Optional. Questions now read {rowsPhrase}. Sealing sets confirmation rows aside so later tests stay honest;
            after it, every answer here reads the exploration part only and is tagged{" "}
            <strong className="font-semibold text-foreground">Exploration</strong>.
          </DialogDescription>
        </DialogHeader>

        <FieldGroup>
          {needOutcome && (
            <Field>
              <FieldLabel htmlFor="seal-outcome-select">Outcome column (needed to seal)</FieldLabel>
              <Select value={selectedOutcome} onValueChange={setSelectedOutcome} disabled={submitting}>
                <SelectTrigger id="seal-outcome-select" className="w-full">
                  <SelectValue placeholder="Choose a column" />
                </SelectTrigger>
                <SelectContent>
                  <SelectGroup>
                    {columns.map((column) => (
                      <SelectItem key={column.name} value={column.name}>
                        {column.name}
                      </SelectItem>
                    ))}
                  </SelectGroup>
                </SelectContent>
              </Select>
            </Field>
          )}

          <Field>
            <FieldLabel htmlFor="seal-method-select">Seal method</FieldLabel>
            <Select
              value={method}
              onValueChange={(value) => {
                setMethod(value as SealMethod);
                setSplitColumn("");
              }}
              disabled={submitting}
            >
              <SelectTrigger id="seal-method-select" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectGroup>
                  {SEAL_METHOD_OPTIONS.map((option) => (
                    <SelectItem key={option.value} value={option.value}>
                      {option.label}
                    </SelectItem>
                  ))}
                </SelectGroup>
              </SelectContent>
            </Select>
            <FieldDescription>{methodMeta.hint}</FieldDescription>
          </Field>

          {method !== "none" && (
            <Field data-invalid={!validFraction || undefined}>
              <FieldLabel htmlFor="seal-fraction-input">Confirmation fraction (0 to 1)</FieldLabel>
              <Input
                id="seal-fraction-input"
                type="number"
                step="0.05"
                min="0.05"
                max="0.5"
                value={fractionInput}
                aria-invalid={!validFraction}
                onChange={(event) => setFractionInput(event.target.value)}
                disabled={submitting}
              />
              <FieldDescription>Default 0.2 holds 20% of rows aside for confirmation.</FieldDescription>
            </Field>
          )}

          {(method === "by_time" || method === "by_group" || method === "tail_by_order") && columns.length > 0 && (
            <Field>
              <FieldLabel htmlFor="seal-column-select">{splitColumnLabel}</FieldLabel>
              <Select value={splitColumn} onValueChange={setSplitColumn} disabled={submitting}>
                <SelectTrigger id="seal-column-select" className="w-full">
                  <SelectValue placeholder="Choose a column" />
                </SelectTrigger>
                <SelectContent>
                  <SelectGroup>
                    {columns
                      .filter((col) => col.name !== effectiveOutcome)
                      .map((column) => (
                        <SelectItem key={column.name} value={column.name}>
                          {column.name}
                        </SelectItem>
                      ))}
                  </SelectGroup>
                </SelectContent>
              </Select>
            </Field>
          )}
        </FieldGroup>

        {error && (
          <StudioErrorAlert
            error={error}
            onAction={(action) => {
              if (action.kind === "choose_data") {
                onOpenChange(false);
                onChooseData();
              } else if (action.kind === "retry") {
                void handleSeal();
              }
            }}
          />
        )}

        <DialogFooter>
          <Button type="button" variant="outline" disabled={submitting} onClick={() => onOpenChange(false)}>
            Not now
          </Button>
          <Button type="button" disabled={!canSubmit} onClick={() => void handleSeal()}>
            {submitting && <Spinner data-icon="inline-start" />}
            Seal now
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
