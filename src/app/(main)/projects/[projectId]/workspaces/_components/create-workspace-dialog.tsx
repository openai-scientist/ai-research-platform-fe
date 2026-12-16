"use client";

import { type FormEvent, useMemo, useState } from "react";

import { useRouter } from "next/navigation";

import { useQueryClient } from "@tanstack/react-query";
import { cn } from "cn";
import { ArrowRight, Check, ChevronsUpDown, Database, Lock, Sparkles } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { toast } from "sonner";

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
import { Input } from "@/components/ui/input";
import { Popover, PopoverTrigger } from "@/components/ui/popover";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import { dataHandoffKey, dataProgressKey } from "@/hooks/use-data-studio";
import { useDatasetsQuery } from "@/hooks/use-datasets-query";
import { invalidateDswWorkspace } from "@/hooks/use-dsw-workflow";
import { useCreateWorkspaceMutation, workspacesKey } from "@/hooks/use-workspaces-query";
import { dswAgentChat, ensureWorkspaceOpened } from "@/lib/api/services/dsw";
import { fetchDataAsk, formatJobErrorMessage, jobErrorCode, type SealMethod } from "@/lib/api/services/fetch-data-ask";
import { type ProjectWorkspace, WORKSPACE_KIND_INFO, type WorkspaceKind } from "@/lib/api/services/fetch-workspaces";
import { ApiError } from "@/types/api";

import { useDatasetVersionPreview } from "../../_components/dataset-sheet-utils";
import { CreateQuestionWorkspaceDialog } from "./create-question-workspace-dialog";
import { describeStudioError } from "./data-studio/data-studio-errors";
import { SEAL_METHOD_OPTIONS } from "./data-studio/seal-dialog";
import { whyUnavailable } from "./data-studio/setup-dataset-step";
import { deriveSealHoverPreview } from "./data-studio/sheet/sheet-model";
import { rememberSeal, saveSetupNote } from "./data-studio/workspace-adapter";
import { formatCount } from "./data-studio/workspace-model";
import { DialogPopoverContent } from "./dialog-popover-content";
import { workspaceUrl } from "./workspace-links";

type SetupIntent = "predict" | "explore";
type SubmitStage = "creating" | "checking" | "sealing" | null;

const DATA_STEPS = ["Workspace & data", "Goal & target", "Holdout & review"] as const;
const HOLDOUT_PRESETS = ["10", "20", "30"] as const;
const DATA_SEAL_METHODS = SEAL_METHOD_OPTIONS.filter(
  (option) => option.value === "random" || option.value === "by_time" || option.value === "by_group",
);
const NO_DATASET = "__none__";

function quickTargetSuggestions(names: readonly string[]): string[] {
  const matched = names.filter((name) =>
    /(^|_)(score|outcome|result|completed|rating|target|label|churn|status|quality|y)(_|$)/i.test(name),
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
 * Creates a new workspace. For `data` workspaces, uses a 3-step wizard matching StartRunDialog
 * (1. Workspace & data → 2. Goal & target → 3. Holdout & review) so the user lands ready for Run #001.
 */
export function CreateWorkspaceDialog({
  projectId,
  kind: fixedKind,
  open,
  onOpenChange,
  onCreated,
}: {
  projectId: string;
  kind: WorkspaceKind | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreated?: (workspace: ProjectWorkspace) => void;
}) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const create = useCreateWorkspaceMutation(projectId);

  const chosen: WorkspaceKind = fixedKind ?? "data";
  const isData = chosen === "data";
  const isQuestion = chosen === "question";
  const label = WORKSPACE_KIND_INFO[chosen].label;

  const [step, setStep] = useState(0);
  const [dir, setDir] = useState(1);
  const [name, setName] = useState("");
  const [datasetId, setDatasetId] = useState<string>("");
  const [intent, setIntent] = useState<SetupIntent>("predict");
  const [outcome, setOutcome] = useState("");
  const [holdout, setHoldout] = useState<string>("20");
  const [method, setMethod] = useState<SealMethod>("random");
  const [splitColumn, setSplitColumn] = useState("");
  const [purpose, setPurpose] = useState("");
  const [stage, setStage] = useState<SubmitStage>(null);
  const [datasetOpen, setDatasetOpen] = useState(false);
  const [outcomeOpen, setOutcomeOpen] = useState(false);
  const [dialogContainer, setDialogContainer] = useState<HTMLDivElement | null>(null);

  const datasetsQuery = useDatasetsQuery(projectId, { limit: 100 }, { enabled: open && isData });
  const datasets = datasetsQuery.data?.data ?? [];

  const selectedDataset = useMemo(() => datasets.find((item) => item.id === datasetId) ?? null, [datasets, datasetId]);
  const selectedVersion = selectedDataset?.latest_version ?? null;
  const needsPreview =
    open && isData && Boolean(selectedDataset && selectedVersion && selectedVersion.column_names.length === 0);
  const previewQuery = useDatasetVersionPreview(
    projectId,
    selectedDataset?.id ?? "",
    selectedVersion?.id ?? "",
    needsPreview,
  );

  const columnNames = useMemo(() => {
    if (selectedVersion?.column_names.length) return selectedVersion.column_names;
    return previewQuery.data?.columns ?? [];
  }, [selectedVersion, previewQuery.data]);

  const targetSuggestions = useMemo(() => quickTargetSuggestions(columnNames), [columnNames]);
  const methodMeta = DATA_SEAL_METHODS.find((item) => item.value === method) ?? DATA_SEAL_METHODS[0];
  const fraction = Number(holdout) / 100;
  const split = deriveSealHoverPreview(selectedVersion?.row_count ?? null, method, fraction);
  const busy = create.isPending || stage !== null;

  const move = (to: number) => {
    setDir(to > step ? 1 : -1);
    setStep(to);
  };

  const resetForm = () => {
    setStep(0);
    setDir(1);
    setName("");
    setDatasetId("");
    setIntent("predict");
    setOutcome("");
    setHoldout("20");
    setMethod("random");
    setSplitColumn("");
    setPurpose("");
    setStage(null);
    setDatasetOpen(false);
    setOutcomeOpen(false);
  };

  const handleOpenChange = (next: boolean) => {
    if (busy) return;
    if (!next) resetForm();
    onOpenChange(next);
  };

  const handleDatasetChange = (nextId: string) => {
    if (nextId === NO_DATASET) {
      setDatasetId("");
      setOutcome("");
      setSplitColumn("");
      return;
    }
    setDatasetId(nextId);
    setOutcome("");
    setSplitColumn("");
    const picked = datasets.find((item) => item.id === nextId);
    if (picked && !name.trim()) {
      setName(picked.name);
    }
  };

  const validateStep = (currentStep: number): boolean => {
    if (currentStep === 0) {
      if (!name.trim()) {
        toast.error("Name the workspace.");
        return false;
      }
      return true;
    }
    if (currentStep === 1 && selectedDataset && intent === "predict") {
      if (!outcome) {
        toast.error("Choose a target column to seal the holdout split.");
        return false;
      }
    }
    return true;
  };

  const handleNext = () => {
    if (!validateStep(step)) return;
    move(step + 1);
  };

  const runCreate = async () => {
    const trimmed = name.trim();
    if (!trimmed) return void toast.error("Name the workspace.");

    if (isData && selectedDataset && selectedVersion && intent === "predict") {
      if (!outcome) return void toast.error("Choose a target column to seal the holdout split.");
      if (methodMeta.needsColumn && !splitColumn) {
        return void toast.error("Choose a split column for the selected holdout method.");
      }
    }

    let createdWorkspace: ProjectWorkspace | null = null;
    try {
      setStage("creating");
      createdWorkspace = await create.mutateAsync({ kind: chosen, name: trimmed });
      onCreated?.(createdWorkspace);

      if (!isData || !selectedDataset || !selectedVersion) {
        toast.success("Workspace created", { description: createdWorkspace.name });
        resetForm();
        onOpenChange(false);
        router.push(workspaceUrl(projectId, createdWorkspace.id));
        return;
      }

      setStage("checking");
      const signal = new AbortController().signal;
      const opened = await ensureWorkspaceOpened({
        projectId,
        workspaceId: createdWorkspace.id,
        datasetId: selectedDataset.id,
        versionId: selectedVersion.id,
        purpose: intent === "predict" ? "predict_or_test" : "explore",
        outcome: intent === "predict" ? outcome : null,
        signal,
      }).catch(() => ({ opened: false, alreadyOpen: false, openedVersionId: null }));
      const targetVersionId = opened.openedVersionId ?? selectedVersion.id;

      const { data: checkJob } = await fetchDataAsk.runChecks(
        projectId,
        createdWorkspace.id,
        {
          dataset_version_id: targetVersionId,
          outcome: intent === "predict" ? outcome : null,
        },
        signal,
      );
      const checked = await fetchDataAsk.waitForJob(projectId, createdWorkspace.id, checkJob.id, signal);
      if (checked.status === "failed") {
        throw new ApiError(409, jobErrorCode(checked) ?? "CHECKS_FAILED", formatJobErrorMessage(checked, "Checks"));
      }

      rememberSeal(projectId, createdWorkspace.id, targetVersionId, checked.result);
      if (intent === "predict") {
        setStage("sealing");
        await fetchDataAsk.declareOutcome(projectId, createdWorkspace.id, outcome);
        const { data: sealJob } = await fetchDataAsk.seal(projectId, createdWorkspace.id, {
          method,
          fraction,
          columns: splitColumn ? [splitColumn] : [],
        });
        const sealed = await fetchDataAsk.waitForJob(projectId, createdWorkspace.id, sealJob.id, signal);
        if (sealed.status === "failed") {
          throw new ApiError(409, jobErrorCode(sealed) ?? "SEAL_FAILED", formatJobErrorMessage(sealed, "Seal"));
        }
        rememberSeal(projectId, createdWorkspace.id, targetVersionId, sealed.result);
        saveSetupNote(projectId, createdWorkspace.id, {
          purpose: purpose.trim(),
          outcome,
          method,
          fraction,
          locks: [],
          splitColumn: splitColumn || null,
          lockedAt: new Date().toISOString(),
        });
        const initialPrompt = purpose.trim()
          ? `Work through the data stage. Goal: ${purpose.trim()}`
          : "Work through the data stage";
        try {
          const { data: session } = await dswAgentChat.openSession(projectId, createdWorkspace.id, {
            mode: "together",
            role: "assistant",
          });
          await dswAgentChat.sendTurn(projectId, createdWorkspace.id, session.id, initialPrompt);
        } catch {
          // Non-fatal: the user can still start the agent from the run screen.
        }
      }

      await Promise.all([
        invalidateDswWorkspace(queryClient, projectId, createdWorkspace.id),
        queryClient.invalidateQueries({ queryKey: dataProgressKey(projectId, createdWorkspace.id) }),
        queryClient.invalidateQueries({ queryKey: dataHandoffKey(projectId, createdWorkspace.id) }),
        queryClient.invalidateQueries({ queryKey: workspacesKey(projectId) }),
      ]);

      toast.success(intent === "predict" ? "Workspace created and sealed" : "Workspace created and checked", {
        description: createdWorkspace.name,
      });
      const destination =
        intent === "predict"
          ? `${workspaceUrl(projectId, createdWorkspace.id)}?view=run`
          : workspaceUrl(projectId, createdWorkspace.id);
      resetForm();
      onOpenChange(false);
      router.push(destination);
    } catch (error) {
      if (createdWorkspace) {
        toast.error(
          describeStudioError(error, {
            phase: stage === "sealing" ? "seal" : "checks",
            projectId,
            datasetId: selectedDataset?.id ?? null,
            checked: stage === "sealing",
            sealed: false,
          }).message,
        );
        resetForm();
        onOpenChange(false);
        router.push(workspaceUrl(projectId, createdWorkspace.id));
      }
    } finally {
      setStage(null);
    }
  };

  const handleSimpleSubmit = (event: FormEvent) => {
    event.preventDefault();
    void runCreate();
  };

  if (isQuestion) {
    return (
      <CreateQuestionWorkspaceDialog
        projectId={projectId}
        open={open}
        onOpenChange={onOpenChange}
        onCreated={onCreated}
      />
    );
  }

  if (!isData) {
    return (
      <Dialog open={open} onOpenChange={handleOpenChange}>
        <DialogContent className="sm:max-w-md">
          <form onSubmit={handleSimpleSubmit} className="flex flex-col gap-4">
            <DialogHeader>
              <DialogTitle>{`New ${label} workspace`}</DialogTitle>
              <DialogDescription>Name it and open it.</DialogDescription>
            </DialogHeader>
            <FieldGroup>
              <Field>
                <FieldLabel htmlFor="new-workspace-name">Name</FieldLabel>
                <Input
                  id="new-workspace-name"
                  value={name}
                  maxLength={120}
                  autoComplete="off"
                  autoFocus
                  disabled={busy}
                  placeholder={`${label} workspace`}
                  onChange={(event) => setName(event.target.value)}
                />
              </Field>
            </FieldGroup>
            <DialogFooter>
              <Button type="button" variant="outline" disabled={busy} onClick={() => handleOpenChange(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={busy || !name.trim()}>
                {busy && <Spinner data-icon="inline-start" />}
                Create and open
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    );
  }

  const showStepper = Boolean(selectedDataset);
  const isFinalStep = !showStepper || step === DATA_STEPS.length - 1;
  const canCreateNow =
    Boolean(name.trim()) &&
    (!selectedDataset ||
      intent === "explore" ||
      (Boolean(outcome) && (!methodMeta.needsColumn || Boolean(splitColumn))));

  const finalLabel = (() => {
    if (stage === "creating") return "Creating workspace…";
    if (stage === "checking") return "Running intake checks…";
    if (stage === "sealing") return "Sealing holdout split…";
    if (!selectedDataset) return "Create and open";
    return intent === "predict" ? "Create & seal workspace" : "Create & run checks";
  })();

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent
        ref={setDialogContainer}
        className="flex max-h-[calc(100%-2rem)] flex-col gap-0 overflow-visible p-0 sm:max-w-2xl"
      >
        <DialogHeader className="gap-1 px-5.5 pt-5">
          <DialogTitle className="text-base">
            <Database className="mr-2 inline size-4" aria-hidden />
            New Data workspace
          </DialogTitle>
          <DialogDescription>
            Choose a dataset for guided setup or create an empty workspace and add data later.
          </DialogDescription>

          <ol className={cn("mt-4 flex gap-3 border-b", !showStepper && "hidden")}>
            {DATA_STEPS.map((stepLabel, i) => {
              const clickable = showStepper && i < step && !busy;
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
                  <span className="step-label truncate">{stepLabel}</span>
                  <motion.span
                    className="absolute inset-x-0 -bottom-px h-0.5 origin-left bg-foreground"
                    initial={false}
                    animate={{ scaleX: i <= step ? 1 : 0 }}
                    transition={{ duration: 0.4, ease: [0.16, 1, 0.3, 1] }}
                  />
                </>
              );
              return (
                <li
                  key={stepLabel}
                  className={cn(
                    "relative min-w-0 flex-1 pb-3 text-[13px]",
                    i === step ? "font-medium text-foreground" : "text-muted-foreground",
                    i > step && "max-sm:[&_.step-label]:hidden",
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
        </DialogHeader>

        <div className="min-h-[300px] overflow-y-auto overflow-x-hidden px-5.5 py-5">
          <AnimatePresence mode="wait" initial={false} custom={dir}>
            <motion.div
              key={step}
              custom={dir}
              initial={{ opacity: 0, x: dir * 18 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: dir * -18 }}
              transition={{ duration: 0.25, ease: [0.16, 1, 0.3, 1] }}
              className="flex flex-col gap-4.5"
            >
              {step === 0 && (
                <>
                  <Field>
                    <FieldLabel htmlFor="new-workspace-name">Workspace name</FieldLabel>
                    <Input
                      id="new-workspace-name"
                      value={name}
                      maxLength={120}
                      autoComplete="off"
                      autoFocus
                      disabled={busy}
                      placeholder="e.g. Loan approval data prep"
                      onChange={(event) => setName(event.target.value)}
                    />
                  </Field>

                  <Field>
                    <FieldLabel htmlFor="new-workspace-dataset">Dataset</FieldLabel>
                    <Popover open={datasetOpen} onOpenChange={setDatasetOpen}>
                      <PopoverTrigger asChild>
                        <Button
                          id="new-workspace-dataset"
                          type="button"
                          variant="outline"
                          role="combobox"
                          aria-expanded={datasetOpen}
                          disabled={busy || datasetsQuery.isPending}
                          className="w-full justify-between font-normal"
                        >
                          <span className="truncate">
                            {datasetsQuery.isPending
                              ? "Loading project datasets…"
                              : selectedDataset
                                ? selectedDataset.name
                                : "Create empty workspace"}
                          </span>
                          <ChevronsUpDown className="ml-2 size-4 shrink-0 opacity-50" aria-hidden />
                        </Button>
                      </PopoverTrigger>
                      <DialogPopoverContent container={dialogContainer}>
                        <Command>
                          <CommandInput autoFocus placeholder="Search project datasets…" />
                          <CommandList className="max-h-60 overflow-y-auto overscroll-contain">
                            <CommandEmpty>No matching dataset found.</CommandEmpty>
                            <CommandGroup>
                              <CommandItem
                                value="Skip for now Create empty workspace"
                                onSelect={() => {
                                  handleDatasetChange(NO_DATASET);
                                  setDatasetOpen(false);
                                }}
                                data-checked={!datasetId}
                              >
                                <span className="truncate text-muted-foreground">
                                  Skip for now (set up inside workspace)
                                </span>
                              </CommandItem>
                              {datasets.map((item) => {
                                const reason = whyUnavailable(item);
                                const v = item.latest_version;
                                const meta = v
                                  ? [
                                      `v${v.version_number}`,
                                      typeof v.row_count === "number" ? `${formatCount(v.row_count)} rows` : null,
                                      v.column_names.length > 0 ? `${v.column_names.length} cols` : null,
                                    ]
                                      .filter(Boolean)
                                      .join(" · ")
                                  : "No version";
                                return (
                                  <CommandItem
                                    key={item.id}
                                    value={`${item.name} ${item.id}`}
                                    disabled={Boolean(reason)}
                                    data-checked={datasetId === item.id}
                                    onSelect={() => {
                                      handleDatasetChange(item.id);
                                      setDatasetOpen(false);
                                    }}
                                    className="items-start py-2"
                                  >
                                    <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                                      <span className="truncate font-medium text-foreground">{item.name}</span>
                                      <span className="truncate text-[11px] text-muted-foreground">
                                        {reason ? reason : meta}
                                      </span>
                                    </div>
                                  </CommandItem>
                                );
                              })}
                            </CommandGroup>
                          </CommandList>
                        </Command>
                      </DialogPopoverContent>
                    </Popover>
                    <FieldDescription>
                      Pick a dataset from this project library, or skip to upload a new file inside the workspace.
                    </FieldDescription>
                  </Field>

                  {selectedDataset && selectedVersion && (
                    <div className="flex items-center gap-3 rounded-xl border bg-muted/30 px-3.5 py-3 text-xs">
                      <span className="grid size-8 shrink-0 place-items-center rounded-lg border bg-background">
                        <Database className="size-4 text-teal-600 dark:text-teal-400" aria-hidden />
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="truncate font-medium text-foreground text-sm">{selectedDataset.name}</p>
                        <p className="text-muted-foreground">
                          v{selectedVersion.version_number}
                          {typeof selectedVersion.row_count === "number"
                            ? ` · ${formatCount(selectedVersion.row_count)} rows`
                            : ""}
                          {columnNames.length > 0 ? ` · ${columnNames.length} columns` : ""}
                        </p>
                      </div>
                      <Badge variant="secondary" className="shrink-0 font-mono text-[11px]">
                        Ready
                      </Badge>
                    </div>
                  )}
                </>
              )}

              {step === 1 && selectedDataset && (
                <>
                  <Field>
                    <FieldLabel>How will this dataset be used?</FieldLabel>
                    <RadioGroup
                      value={intent}
                      onValueChange={(value) => setIntent(value as SetupIntent)}
                      disabled={busy}
                      className="grid gap-2 sm:grid-cols-2"
                    >
                      <label
                        htmlFor="dsw-mode-predict"
                        className={cn(
                          "grid cursor-pointer grid-cols-[auto_1fr] gap-x-2.5 gap-y-0.5 rounded-xl border px-3.5 py-3 transition-[background-color,box-shadow,border-color] hover:bg-muted/60",
                          intent === "predict" && "border-foreground ring-1 ring-foreground",
                        )}
                      >
                        <RadioGroupItem id="dsw-mode-predict" value="predict" className="row-span-2 mt-0.5" />
                        <span className="flex items-center gap-2 font-semibold text-sm">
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
                        htmlFor="dsw-mode-explore"
                        className={cn(
                          "grid cursor-pointer grid-cols-[auto_1fr] gap-x-2.5 gap-y-0.5 rounded-xl border px-3.5 py-3 transition-[background-color,box-shadow,border-color] hover:bg-muted/60",
                          intent === "explore" && "border-foreground ring-1 ring-foreground",
                        )}
                      >
                        <RadioGroupItem id="dsw-mode-explore" value="explore" className="row-span-2 mt-0.5" />
                        <span className="flex items-center gap-2 font-semibold text-sm">
                          <Sparkles className="size-3.5" aria-hidden />
                          Explore first
                        </span>
                        <span className="text-muted-foreground text-xs leading-snug">
                          Run intake checks now without locking a target or holdout split yet.
                        </span>
                      </label>
                    </RadioGroup>
                  </Field>

                  {intent === "predict" && (
                    <Field>
                      <FieldLabel htmlFor="new-workspace-outcome">Target column (outcome)</FieldLabel>
                      <Popover open={outcomeOpen} onOpenChange={setOutcomeOpen}>
                        <PopoverTrigger asChild>
                          <Button
                            id="new-workspace-outcome"
                            type="button"
                            variant="outline"
                            role="combobox"
                            aria-expanded={outcomeOpen}
                            disabled={busy || previewQuery.loading || columnNames.length === 0}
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

                  <Field>
                    <FieldLabel htmlFor="new-workspace-purpose">Research goal (optional)</FieldLabel>
                    <Textarea
                      id="new-workspace-purpose"
                      value={purpose}
                      rows={3}
                      disabled={busy}
                      placeholder="What question or modeling task is this dataset preparing for?"
                      onChange={(event) => setPurpose(event.target.value)}
                    />
                  </Field>
                </>
              )}

              {step === 2 && selectedDataset && (
                <>
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 rounded-lg border border-border/70 bg-muted/25 px-3.5 py-2.5 text-xs">
                    <span className="text-muted-foreground">
                      Workspace: <strong className="font-medium text-foreground">{name.trim()}</strong>
                    </span>
                    <span className="text-muted-foreground">
                      Dataset: <strong className="font-medium text-foreground">{selectedDataset.name}</strong>
                    </span>
                    <span className="text-muted-foreground">
                      Mode:{" "}
                      <strong className="font-medium text-foreground">
                        {intent === "predict" ? "Predict & seal" : "Explore first"}
                      </strong>
                    </span>
                    {intent === "predict" && outcome && (
                      <span className="text-muted-foreground">
                        Target: <strong className="font-mono font-medium text-foreground">{outcome}</strong>
                      </span>
                    )}
                  </div>

                  {intent === "predict" ? (
                    <>
                      <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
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
                          <FieldDescription>Rows sealed away before any exploration or cleaning.</FieldDescription>
                        </Field>

                        <Field>
                          <FieldLabel htmlFor="new-workspace-method">Split method</FieldLabel>
                          <Select
                            value={method}
                            onValueChange={(next) => {
                              setMethod(next as SealMethod);
                              setSplitColumn("");
                            }}
                            disabled={busy}
                          >
                            <SelectTrigger id="new-workspace-method" className="w-full">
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
                          <FieldDescription>{methodMeta.hint}</FieldDescription>
                        </Field>
                      </div>

                      {methodMeta.needsColumn && (
                        <Field>
                          <FieldLabel htmlFor="new-workspace-split-col">
                            {method === "by_time" ? "Time column" : "Group / entity column"}
                          </FieldLabel>
                          <Select
                            value={splitColumn || undefined}
                            onValueChange={setSplitColumn}
                            disabled={busy || columnNames.length === 0}
                          >
                            <SelectTrigger id="new-workspace-split-col" className="w-full">
                              <SelectValue placeholder="Choose column for splitting" />
                            </SelectTrigger>
                            <SelectContent position="popper">
                              <SelectGroup>
                                {columnNames.map((col) => (
                                  <SelectItem key={col} value={col}>
                                    {col}
                                  </SelectItem>
                                ))}
                              </SelectGroup>
                            </SelectContent>
                          </Select>
                        </Field>
                      )}

                      <div className="flex flex-col gap-2 rounded-xl border bg-muted/35 p-4 text-xs">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-medium text-foreground text-sm">Row split preview</span>
                          <span className="text-muted-foreground">Locked permanently for this workspace</span>
                        </div>
                        <div className="flex items-center justify-between gap-2 text-muted-foreground">
                          <span>
                            Explore{" "}
                            <strong className="font-mono text-foreground tabular-nums">
                              {Math.round((1 - fraction) * 100)}%
                            </strong>
                            {split.explorationRows !== null ? ` (~${formatCount(split.explorationRows)} rows)` : ""}
                          </span>
                          <span>
                            Sealed holdout{" "}
                            <strong className="font-mono text-foreground tabular-nums">
                              {Math.round(fraction * 100)}%
                            </strong>
                            {split.confirmationRows !== null ? ` (~${formatCount(split.confirmationRows)} rows)` : ""}
                          </span>
                        </div>
                        <div className="flex h-2 w-full overflow-hidden rounded-full bg-muted">
                          <div
                            className="h-full bg-teal-500 transition-all"
                            style={{ width: `${Math.round((1 - fraction) * 100)}%` }}
                          />
                          <div
                            className="h-full bg-amber-500 transition-all"
                            style={{ width: `${Math.round(fraction * 100)}%` }}
                          />
                        </div>
                      </div>
                    </>
                  ) : (
                    <div className="flex flex-col gap-1.5 rounded-xl border bg-muted/35 p-4 text-xs">
                      <p className="font-medium text-foreground text-sm">Ready to run intake checks</p>
                      <p className="text-muted-foreground leading-relaxed">
                        The workspace will profile <strong>{selectedDataset.name}</strong> and run automated quality
                        checks right away. You can declare a target and seal a holdout split later inside the workspace.
                      </p>
                    </div>
                  )}
                </>
              )}
            </motion.div>
          </AnimatePresence>
        </div>

        <DialogFooter className="m-0 flex-row items-center gap-2.5 border-t bg-muted/40 px-5.5 py-3.5 sm:justify-between">
          <Button
            type="button"
            variant="outline"
            disabled={busy}
            onClick={() => (step === 0 ? handleOpenChange(false) : move(step - 1))}
          >
            {step === 0 ? "Cancel" : "Back"}
          </Button>
          <span className="ml-auto text-muted-foreground text-xs max-sm:hidden">
            {showStepper ? `Step ${step + 1} of ${DATA_STEPS.length}` : "Set up later"}
          </span>
          {!isFinalStep ? (
            <Button type="button" disabled={busy || !name.trim()} onClick={handleNext}>
              Next: {DATA_STEPS[step + 1]}
              <ArrowRight />
            </Button>
          ) : (
            <Button type="button" disabled={busy || !canCreateNow} onClick={() => void runCreate()}>
              {busy && <Spinner data-icon="inline-start" />}
              {finalLabel}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
