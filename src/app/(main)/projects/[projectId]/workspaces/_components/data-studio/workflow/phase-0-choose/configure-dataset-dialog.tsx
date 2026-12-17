"use client";

import { useEffect, useMemo, useState } from "react";

import { cn } from "cn";
import { ArrowRight, Check, ChevronsUpDown, Database, Eye, Lock, Sparkles } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import type { SealMethod } from "@/lib/api/services/fetch-data-ask";

import { useDatasetVersionPreview } from "../../../../../_components/dataset-sheet-utils";
import type { LoadWorkspaceSelection } from "../../add-data-dialog";
import { detectTimeColumn, SEAL_METHOD_OPTIONS } from "../../seal-dialog";
import { deriveSealHoverPreview } from "../../sheet/sheet-model";
import { formatCount } from "../../workspace-model";

type SetupIntent = "predict" | "explore";

const SETUP_WIZARD_STEPS = ["Dataset & goal", "Holdout & seal"] as const;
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

/**
 * 2-step dataset setup wizard matching NewRunSheet / NewRunForm shell & stepper:
 * Step 1: Dataset summary, intent (Predict & seal vs Explore first), target column & research goal.
 * Step 2 (Predict & seal only): Holdout fraction, split method (auto-detects time column), and split column.
 */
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
  const open = Boolean(selection);
  const [step, setStep] = useState(0);
  const [dir, setDir] = useState(1);
  const [intent, setIntent] = useState<SetupIntent>("predict");
  const [outcome, setOutcome] = useState("");
  const [purpose, setPurpose] = useState("");
  const [holdout, setHoldout] = useState<string>("20");
  const [method, setMethod] = useState<SealMethod>("random");
  const [splitColumn, setSplitColumn] = useState("");
  const [methodTouched, setMethodTouched] = useState(false);
  const [outcomeOpen, setOutcomeOpen] = useState(false);

  const selectionVersionId = selection?.versionId ?? "";
  useEffect(() => {
    if (!selectionVersionId) return;
    setStep(0);
    setDir(1);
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

  const showTwoSteps = intent === "predict";
  const canAdvanceStep0 = Boolean(selection) && !busy && (intent === "explore" || Boolean(outcome));
  const canSubmit =
    Boolean(selection) &&
    !busy &&
    (intent === "explore" || (Boolean(outcome) && (!methodMeta.needsColumn || Boolean(splitColumn))));

  const move = (to: number) => {
    setDir(to > step ? 1 : -1);
    setStep(to);
  };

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
      <DialogContent className="flex max-h-[calc(100%-2rem)] flex-col gap-0 overflow-hidden p-0 sm:max-w-2xl">
        <DialogHeader className="gap-1 px-5.5 pt-5">
          <DialogTitle className="text-base">Configure dataset setup</DialogTitle>
          <DialogDescription>
            {selection
              ? `${selection.datasetName} · v${selection.versionNumber}${
                  typeof selection.rowCount === "number" ? ` · ${formatCount(selection.rowCount)} rows` : ""
                }${
                  columnNames.length > 0
                    ? ` · ${columnNames.length} columns`
                    : selection.columnCount
                      ? ` · ${selection.columnCount} columns`
                      : ""
                }`
              : "Choose how this dataset will be used before running checks."}
          </DialogDescription>
        </DialogHeader>

        {showTwoSteps && (
          <div className="px-5.5 pt-3">
            <ol className="flex gap-3 border-b">
              {SETUP_WIZARD_STEPS.map((stepLabel, i) => {
                const clickable = i < step && !busy;
                const inner = (
                  <>
                    <span
                      className={cn(
                        "grid size-5 shrink-0 place-items-center rounded-full border font-mono font-semibold text-[11px] transition-colors",
                        i < step && "border-foreground bg-foreground text-background",
                        i === step && "border-foreground",
                      )}
                    >
                      {i < step ? <Check className="size-3" strokeWidth={3} /> : i + 1}
                    </span>
                    <span className="truncate">{stepLabel}</span>
                    <motion.span
                      className="absolute inset-x-0 -bottom-px h-0.5 origin-left bg-foreground"
                      initial={false}
                      animate={{ scaleX: i <= step ? 1 : 0 }}
                      transition={{ duration: 0.35, ease: [0.16, 1, 0.3, 1] }}
                    />
                  </>
                );
                return (
                  <li
                    key={stepLabel}
                    className={cn(
                      "relative min-w-0 flex-1 pb-3 text-[13px]",
                      i === step ? "font-medium text-foreground" : "text-muted-foreground",
                    )}
                  >
                    {clickable ? (
                      <button
                        type="button"
                        onClick={() => move(i)}
                        className="flex w-full cursor-pointer items-center gap-2 text-left outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        {inner}
                      </button>
                    ) : (
                      <div className="flex items-center gap-2">{inner}</div>
                    )}
                  </li>
                );
              })}
            </ol>
          </div>
        )}

        {selection && (
          <div className="min-h-[280px] flex-1 overflow-y-auto overflow-x-hidden px-5.5 py-5">
            <AnimatePresence mode="wait" initial={false} custom={dir}>
              <motion.div
                key={showTwoSteps ? step : "explore"}
                custom={dir}
                initial={{ opacity: 0, x: dir * 16 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: dir * -16 }}
                transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
                className="flex flex-col gap-4.5"
              >
                {step === 0 && (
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
                        onValueChange={(value) => {
                          const next = value as SetupIntent;
                          setIntent(next);
                          if (next === "explore") setStep(0);
                        }}
                        disabled={busy}
                        className="grid gap-2.5 sm:grid-cols-2"
                      >
                        <label
                          htmlFor="choose-mode-predict"
                          className={cn(
                            "grid cursor-pointer grid-cols-[auto_1fr] gap-x-2.5 gap-y-1 rounded-xl border px-3.5 py-3 transition-[background-color,box-shadow,border-color] hover:bg-muted/60",
                            intent === "predict" && "border-foreground ring-1 ring-foreground",
                          )}
                        >
                          <RadioGroupItem id="choose-mode-predict" value="predict" className="row-span-2 mt-0.5" />
                          <span className="flex flex-wrap items-center gap-1.5 font-semibold text-sm">
                            <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                              <Lock className="size-3.5 shrink-0" aria-hidden />
                              Predict &amp; seal
                            </span>
                            <span className="rounded-full bg-muted px-1.5 py-px font-medium text-[10.5px] text-muted-foreground">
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
                            "grid cursor-pointer grid-cols-[auto_1fr] gap-x-2.5 gap-y-1 rounded-xl border px-3.5 py-3 transition-[background-color,box-shadow,border-color] hover:bg-muted/60",
                            intent === "explore" && "border-foreground ring-1 ring-foreground",
                          )}
                        >
                          <RadioGroupItem id="choose-mode-explore" value="explore" className="row-span-2 mt-0.5" />
                          <span className="inline-flex items-center gap-1.5 whitespace-nowrap font-semibold text-sm">
                            <Sparkles className="size-3.5 shrink-0" aria-hidden />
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
                        <Popover modal open={outcomeOpen} onOpenChange={setOutcomeOpen}>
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
                          <PopoverContent align="start" className="w-(--radix-popover-trigger-width) p-0">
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
                          </PopoverContent>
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
                                <Badge
                                  variant={outcome === col ? "default" : "secondary"}
                                  className="font-mono text-[11px]"
                                >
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
                  </FieldGroup>
                )}

                {step === 1 && intent === "predict" && (
                  <FieldGroup className="gap-4">
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border bg-muted/30 px-3.5 py-2.5 text-xs">
                      <span className="text-muted-foreground">
                        Target outcome: <strong className="font-mono text-foreground">{outcome}</strong>
                      </span>
                      {split.explorationRows !== null && split.confirmationRows !== null && (
                        <span className="font-mono text-foreground tabular-nums">
                          ≈ {formatCount(split.explorationRows)} explore · ≈ {formatCount(split.confirmationRows)}{" "}
                          sealed
                        </span>
                      )}
                    </div>

                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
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
                        <FieldDescription>Rows sealed away before exploration or cleaning.</FieldDescription>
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
                          <SelectTrigger
                            id="choose-config-split-col"
                            className="w-full bg-background font-mono text-xs"
                          >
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

                    <div className="flex gap-3 rounded-xl border border-teal-500/25 bg-teal-500/5 p-3.5 text-xs">
                      <Lock aria-hidden className="mt-0.5 size-4 shrink-0 text-teal-700 dark:text-teal-300" />
                      <div className="flex min-w-0 flex-col gap-0.5">
                        <b className="font-medium text-foreground text-sm">Confirmation holdout protection</b>
                        <p className="text-muted-foreground leading-relaxed">
                          Sealed rows stay unseen during profiling, cleaning, and EDA. They unlock only when a locked
                          test plan requests final validation.
                        </p>
                      </div>
                    </div>
                  </FieldGroup>
                )}
              </motion.div>
            </AnimatePresence>
          </div>
        )}

        <div className="flex flex-row items-center gap-2.5 border-t bg-muted/40 px-5.5 py-3.5 sm:justify-between">
          {step === 0 ? (
            <Button type="button" variant="outline" disabled={busy} onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
          ) : (
            <Button type="button" variant="outline" disabled={busy} onClick={() => move(0)}>
              Back
            </Button>
          )}
          {showTwoSteps && (
            <span className="ml-auto text-muted-foreground text-xs max-sm:hidden">
              Step {step + 1} of {SETUP_WIZARD_STEPS.length}
            </span>
          )}
          {showTwoSteps && step === 0 ? (
            <Button type="button" disabled={!canAdvanceStep0} onClick={() => move(1)}>
              Next: {SETUP_WIZARD_STEPS[1]}
              <ArrowRight />
            </Button>
          ) : (
            <Button type="button" disabled={!canSubmit} onClick={handleConfirm}>
              {intent === "predict" ? (
                <>
                  <Lock data-icon="inline-start" className="size-3.5" />
                  Load &amp; seal dataset
                </>
              ) : (
                <>
                  Load &amp; run checks
                  <ArrowRight data-icon="inline-end" />
                </>
              )}
            </Button>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
