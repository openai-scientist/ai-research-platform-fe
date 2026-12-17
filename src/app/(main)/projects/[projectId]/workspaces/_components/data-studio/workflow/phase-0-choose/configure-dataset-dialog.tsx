"use client";

import { useEffect, useMemo, useState } from "react";

import { cn } from "cn";
import { ArrowRight, ChevronsUpDown, Database, Eye, Lock, Sparkles } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Popover, PopoverTrigger } from "@/components/ui/popover";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import type { SealMethod } from "@/lib/api/services/fetch-data-ask";

import { useDatasetVersionPreview } from "../../../../../_components/dataset-sheet-utils";
import { DialogPopoverContent } from "../../../dialog-popover-content";
import type { LoadWorkspaceSelection } from "../../add-data-dialog";
import { detectTimeColumn, SEAL_METHOD_OPTIONS } from "../../seal-dialog";
import { deriveSealHoverPreview } from "../../sheet/sheet-model";
import { formatCount } from "../../workspace-model";

type SetupIntent = "predict" | "explore";

const HOLDOUT_PRESETS = ["10", "20", "30"] as const;
const DATA_SEAL_METHODS = SEAL_METHOD_OPTIONS.filter(
  (option) =>
    option.value === "random" ||
    option.value === "by_time" ||
    option.value === "tail_by_order" ||
    option.value === "by_group",
);

function quickTargetSuggestions(names: readonly string[]): string[] {
  const matched = names.filter((name) =>
    /(^|_)(score|outcome|result|completed|rating|target|label|churn|status|quality|approved|default|y)(_|$)/i.test(
      name,
    ),
  );
  if (matched.length >= 3) return matched.slice(0, 4);
  const extras: string[] = [];
  if (names.length > 0 && !matched.includes(names[names.length - 1])) {
    extras.push(names[names.length - 1]);
  }
  for (const name of names) {
    if (matched.length + extras.length >= 4) break;
    if (!matched.includes(name) && !extras.includes(name)) extras.push(name);
  }
  return [...matched, ...extras].slice(0, 4);
}

export function ConfigureDatasetDialog({
  projectId,
  selection,
  busy = false,
  onOpenChange,
  onPreview,
  onConfirm,
}: {
  projectId: string;
  selection: LoadWorkspaceSelection | null;
  busy?: boolean;
  onOpenChange: (open: boolean) => void;
  onPreview?: (selection: LoadWorkspaceSelection) => void;
  onConfirm: (configured: LoadWorkspaceSelection) => void;
}) {
  const open = selection !== null;
  const [intent, setIntent] = useState<SetupIntent>("predict");
  const [outcome, setOutcome] = useState("");
  const [purpose, setPurpose] = useState("");
  const [holdout, setHoldout] = useState<string>("20");
  const [method, setMethod] = useState<SealMethod>("random");
  const [splitColumn, setSplitColumn] = useState("");
  const [methodTouched, setMethodTouched] = useState(false);
  const [outcomeOpen, setOutcomeOpen] = useState(false);
  const [dialogContainer, setDialogContainer] = useState<HTMLDivElement | null>(null);

  const selectionVersionId = selection?.versionId ?? "";
  useEffect(() => {
    if (!selectionVersionId) return;
    setIntent("predict");
    setOutcome("");
    setPurpose("");
    setHoldout("20");
    setMethod("random");
    setSplitColumn("");
    setMethodTouched(false);
    setOutcomeOpen(false);
  }, [selectionVersionId]);

  const knownColumns = selection?.columnNames ?? [];
  const needsPreview = open && Boolean(selection) && knownColumns.length === 0;
  const previewQuery = useDatasetVersionPreview(
    projectId,
    selection?.datasetId ?? "",
    selection?.versionId ?? "",
    needsPreview,
  );

  const columnNames = useMemo(() => {
    if (knownColumns.length > 0) return knownColumns;
    return previewQuery.data?.columns ?? [];
  }, [knownColumns, previewQuery.data]);

  const detectedTimeColumn = useMemo(() => detectTimeColumn(columnNames), [columnNames]);

  useEffect(() => {
    if (methodTouched || !detectedTimeColumn) return;
    setMethod("by_time");
    setSplitColumn(detectedTimeColumn);
  }, [detectedTimeColumn, methodTouched]);

  const targetSuggestions = useMemo(() => quickTargetSuggestions(columnNames), [columnNames]);
  const methodMeta = DATA_SEAL_METHODS.find((item) => item.value === method) ?? DATA_SEAL_METHODS[0];
  const fraction = Number(holdout) / 100;
  const split = deriveSealHoverPreview(selection?.rowCount ?? null, method, fraction);

  const canSubmit =
    Boolean(selection) &&
    !busy &&
    (intent === "explore" || (Boolean(outcome) && (!methodMeta.needsColumn || Boolean(splitColumn))));

  const handleConfirm = () => {
    if (!selection || !canSubmit) return;
    onConfirm({
      ...selection,
      outcome: intent === "predict" ? outcome : null,
      purpose: purpose.trim(),
      sealConfig:
        intent === "predict"
          ? {
              method,
              fraction,
              splitColumn: methodMeta.needsColumn ? splitColumn || null : null,
            }
          : null,
    });
  };

  return (
    <Dialog open={open} onOpenChange={(next) => !busy && onOpenChange(next)}>
      <DialogContent
        ref={setDialogContainer}
        className="flex max-h-[88dvh] flex-col gap-0 overflow-visible p-0 sm:max-w-xl"
      >
        <DialogHeader className="shrink-0 border-b px-6 pt-5 pb-4">
          <DialogTitle>Configure dataset setup</DialogTitle>
          <DialogDescription>
            Choose how this dataset will be used, set your research goal, and configure the holdout split before running
            checks.
          </DialogDescription>
        </DialogHeader>

        {selection && (
          <div className="min-h-0 flex-1 overflow-y-auto px-6 py-4">
            <FieldGroup className="gap-4">
              {/* Selected dataset summary */}
              <div className="flex items-center gap-3 rounded-xl border bg-muted/30 px-3.5 py-2.5 text-xs">
                <span className="grid size-8 shrink-0 place-items-center rounded-lg border bg-background">
                  <Database className="size-4 text-teal-600 dark:text-teal-400" aria-hidden />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium text-foreground text-sm">{selection.datasetName}</p>
                  <p className="text-muted-foreground">
                    v{selection.versionNumber}
                    {typeof selection.rowCount === "number" ? ` · ${formatCount(selection.rowCount)} rows` : ""}
                    {columnNames.length > 0
                      ? ` · ${columnNames.length} columns`
                      : selection.columnCount
                        ? ` · ${selection.columnCount} columns`
                        : ""}
                  </p>
                </div>
                {onPreview && (
                  <Button
                    type="button"
                    size="xs"
                    variant="outline"
                    disabled={busy}
                    onClick={() => onPreview(selection)}
                    className="h-7 shrink-0 whitespace-nowrap bg-background px-2.5 text-xs"
                  >
                    <Eye data-icon="inline-start" className="size-3.5" />
                    Preview
                  </Button>
                )}
              </div>

              {/* Intent selector */}
              <Field>
                <FieldLabel>How will this dataset be used?</FieldLabel>
                <RadioGroup
                  value={intent}
                  onValueChange={(value) => setIntent(value as SetupIntent)}
                  disabled={busy}
                  className="grid gap-2 sm:grid-cols-2"
                >
                  <label
                    htmlFor="choose-mode-predict"
                    className={cn(
                      "grid cursor-pointer grid-cols-[auto_1fr] gap-x-2.5 gap-y-0.5 rounded-xl border px-3.5 py-3 transition-[background-color,box-shadow,border-color] hover:bg-muted/60",
                      intent === "predict" && "border-foreground ring-1 ring-foreground",
                    )}
                  >
                    <RadioGroupItem id="choose-mode-predict" value="predict" className="row-span-2 mt-0.5" />
                    <span className="flex items-center gap-1.5 font-semibold text-sm">
                      <Lock className="size-3.5" aria-hidden />
                      Predict &amp; seal
                      <span className="rounded-full bg-muted px-1.5 py-px font-medium text-[11px] text-muted-foreground">
                        Recommended
                      </span>
                    </span>
                    <span className="text-muted-foreground text-xs leading-snug">
                      Declare a target column and lock a confirmation split before modeling.
                    </span>
                  </label>

                  <label
                    htmlFor="choose-mode-explore"
                    className={cn(
                      "grid cursor-pointer grid-cols-[auto_1fr] gap-x-2.5 gap-y-0.5 rounded-xl border px-3.5 py-3 transition-[background-color,box-shadow,border-color] hover:bg-muted/60",
                      intent === "explore" && "border-foreground ring-1 ring-foreground",
                    )}
                  >
                    <RadioGroupItem id="choose-mode-explore" value="explore" className="row-span-2 mt-0.5" />
                    <span className="flex items-center gap-1.5 font-semibold text-sm">
                      <Sparkles className="size-3.5" aria-hidden />
                      Explore first
                    </span>
                    <span className="text-muted-foreground text-xs leading-snug">
                      Run intake checks now without locking a target or holdout split yet.
                    </span>
                  </label>
                </RadioGroup>
              </Field>

              {/* Outcome column picker */}
              {intent === "predict" && (
                <Field>
                  <FieldLabel htmlFor="choose-config-outcome">Target column (outcome)</FieldLabel>
                  <Popover open={outcomeOpen} onOpenChange={setOutcomeOpen}>
                    <PopoverTrigger asChild>
                      <Button
                        id="choose-config-outcome"
                        type="button"
                        variant="outline"
                        role="combobox"
                        aria-expanded={outcomeOpen}
                        disabled={Boolean(busy) || previewQuery.loading || columnNames.length === 0}
                        className="w-full justify-between font-normal"
                      >
                        <span className={cn("truncate", outcome ? "font-mono" : "text-muted-foreground")}>
                          {previewQuery.loading ? "Loading columns…" : outcome || "Select the column to predict"}
                        </span>
                        <ChevronsUpDown className="ml-2 size-4 shrink-0 opacity-50" aria-hidden />
                      </Button>
                    </PopoverTrigger>
                    <DialogPopoverContent container={dialogContainer}>
                      <Command>
                        <CommandInput autoFocus placeholder="Search columns…" />
                        <CommandList className="max-h-56 overflow-y-auto overscroll-contain">
                          <CommandEmpty>No matching column found.</CommandEmpty>
                          <CommandGroup>
                            {columnNames.map((col) => (
                              <CommandItem
                                key={col}
                                value={col}
                                data-checked={outcome === col}
                                onSelect={() => {
                                  setOutcome(col);
                                  setOutcomeOpen(false);
                                }}
                              >
                                <span className="truncate font-mono text-xs">{col}</span>
                              </CommandItem>
                            ))}
                          </CommandGroup>
                        </CommandList>
                      </Command>
                    </DialogPopoverContent>
                  </Popover>
                  {targetSuggestions.length > 0 && (
                    <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                      <span className="text-[11px] text-muted-foreground">Suggested:</span>
                      {targetSuggestions.map((col) => (
                        <button
                          key={col}
                          type="button"
                          disabled={busy}
                          onClick={() => setOutcome(col)}
                          className="cursor-pointer"
                        >
                          <Badge variant={outcome === col ? "default" : "secondary"} className="font-mono text-[11px]">
                            {col}
                          </Badge>
                        </button>
                      ))}
                    </div>
                  )}
                </Field>
              )}

              {/* Research goal */}
              <Field>
                <FieldLabel htmlFor="choose-config-purpose">Research goal (optional)</FieldLabel>
                <Textarea
                  id="choose-config-purpose"
                  value={purpose}
                  rows={2}
                  disabled={busy}
                  placeholder="What question or modeling task is this dataset preparing for?"
                  onChange={(event) => setPurpose(event.target.value)}
                />
              </Field>

              {/* Holdout & split settings */}
              {intent === "predict" && (
                <div className="flex flex-col gap-3 rounded-xl border border-border/70 bg-muted/20 p-3.5">
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <Field>
                      <FieldLabel>Holdout fraction</FieldLabel>
                      <div className="flex items-center gap-1.5">
                        {HOLDOUT_PRESETS.map((pct) => (
                          <Button
                            key={pct}
                            type="button"
                            size="sm"
                            variant={holdout === pct ? "default" : "outline"}
                            disabled={busy}
                            className="flex-1 tabular-nums"
                            onClick={() => setHoldout(pct)}
                          >
                            {pct}%
                          </Button>
                        ))}
                      </div>
                      <FieldDescription>
                        {split.explorationRows !== null && split.confirmationRows !== null
                          ? `≈ ${formatCount(split.explorationRows)} to explore · ≈ ${formatCount(split.confirmationRows)} held back`
                          : "Rows sealed away before exploration or cleaning."}
                      </FieldDescription>
                    </Field>

                    <Field>
                      <FieldLabel htmlFor="choose-config-method">Split method</FieldLabel>
                      <Select
                        value={method}
                        onValueChange={(next) => {
                          const nextMethod = next as SealMethod;
                          setMethodTouched(true);
                          setMethod(nextMethod);
                          setSplitColumn(nextMethod === "by_time" && detectedTimeColumn ? detectedTimeColumn : "");
                        }}
                        disabled={busy}
                      >
                        <SelectTrigger id="choose-config-method" className="w-full bg-background">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent position="popper">
                          <SelectGroup>
                            {DATA_SEAL_METHODS.map((option) => (
                              <SelectItem key={option.value} value={option.value}>
                                {option.label}
                              </SelectItem>
                            ))}
                          </SelectGroup>
                        </SelectContent>
                      </Select>
                      <FieldDescription>
                        {detectedTimeColumn && method === "random"
                          ? `Detected time column "${detectedTimeColumn}". Consider "By time column" or "Tail by row order" to preserve time order.`
                          : methodMeta.hint}
                      </FieldDescription>
                    </Field>
                  </div>

                  {methodMeta.needsColumn && (
                    <Field>
                      <FieldLabel htmlFor="choose-config-split-col">
                        {method === "by_time" ? "Time column" : "Group / entity column"}
                      </FieldLabel>
                      <Select value={splitColumn} onValueChange={setSplitColumn} disabled={busy}>
                        <SelectTrigger id="choose-config-split-col" className="w-full bg-background font-mono text-xs">
                          <SelectValue
                            placeholder={
                              method === "by_time" ? "Select date/time column…" : "Select group/entity ID column…"
                            }
                          />
                        </SelectTrigger>
                        <SelectContent position="popper">
                          <SelectGroup>
                            {columnNames
                              .filter((col) => col !== outcome)
                              .map((col) => (
                                <SelectItem key={col} value={col} className="font-mono text-xs">
                                  {col}
                                </SelectItem>
                              ))}
                          </SelectGroup>
                        </SelectContent>
                      </Select>
                    </Field>
                  )}
                </div>
              )}
            </FieldGroup>
          </div>
        )}

        <DialogFooter className="shrink-0 border-t px-6 py-3.5">
          <Button type="button" variant="outline" disabled={busy} onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button type="button" disabled={!canSubmit} onClick={handleConfirm}>
            {intent === "predict" ? (
              <>
                <Lock data-icon="inline-start" className="size-3.5" />
                Load &amp; seal dataset
              </>
            ) : (
              <>
                Load &amp; run checks
                <ArrowRight data-icon="inline-end" className="size-3.5" />
              </>
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
