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
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Spinner } from "@/components/ui/spinner";
import { dataHandoffKey, dataProgressKey, dictionaryKey } from "@/hooks/use-data-studio";
import { type ColumnProfile, fetchDataAsk, jobErrorCode, jobErrorMessage } from "@/lib/api/services/fetch-data-ask";
import { ApiError } from "@/types/api";

import { describeStudioError, type StudioInlineError } from "./data-studio-errors";
import { StudioErrorAlert } from "./studio-error-alert";

const count = new Intl.NumberFormat("en-US");

/**
 * Optional seal dialog opened from the aside SOURCE card's `Not sealed · Seal…` chip.
 * Never blocks asking; asks for an outcome column first only when none was declared yet.
 */
export function SealDialog({
  projectId,
  workspaceId,
  datasetId,
  datasetVersionId,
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
  datasetVersionId: string | null;
  rowCount: number | null;
  currentOutcome: string | null;
  columns: readonly ColumnProfile[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onChooseData: () => void;
}) {
  const queryClient = useQueryClient();
  const [selectedOutcome, setSelectedOutcome] = useState(currentOutcome ?? "");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<StudioInlineError | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    if (open) {
      setSelectedOutcome(currentOutcome ?? "");
      setError(null);
    }
    return () => {
      abortRef.current?.abort();
    };
  }, [open, currentOutcome]);

  const effectiveOutcome = currentOutcome ?? (selectedOutcome || null);
  const needOutcome = !currentOutcome;
  const canSubmit = Boolean(effectiveOutcome) && !submitting;

  const handleSeal = async () => {
    if (!effectiveOutcome || submitting) return;
    const controller = new AbortController();
    abortRef.current = controller;
    setSubmitting(true);
    setError(null);

    try {
      if (!currentOutcome) {
        const outcomeJob = await fetchDataAsk.declareOutcome(
          projectId,
          workspaceId,
          effectiveOutcome,
          datasetVersionId,
          controller.signal,
        );
        if (outcomeJob && outcomeJob.status === "failed") {
          throw new ApiError(409, jobErrorCode(outcomeJob) ?? "CHECKS_FAILED", jobErrorMessage(outcomeJob));
        }
      }

      const { data: job } = await fetchDataAsk.seal(projectId, workspaceId, {
        method: "random",
        fraction: 0.2,
        columns: [],
        outcome: effectiveOutcome,
      });
      const finished = await fetchDataAsk.waitForJob(projectId, workspaceId, job.id, controller.signal);
      if (finished.status === "failed") {
        throw new ApiError(409, jobErrorCode(finished) ?? "SEAL_FAILED", jobErrorMessage(finished));
      }

      await Promise.all([
        queryClient.invalidateQueries({ queryKey: dataProgressKey(projectId, workspaceId) }),
        queryClient.invalidateQueries({ queryKey: dictionaryKey(projectId, workspaceId) }),
        queryClient.invalidateQueries({ queryKey: dataHandoffKey(projectId, workspaceId) }),
      ]);
      toast.success("Confirmation rows sealed.");
      onOpenChange(false);
    } catch (err) {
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

        {needOutcome && (
          <FieldGroup>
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
          </FieldGroup>
        )}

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
