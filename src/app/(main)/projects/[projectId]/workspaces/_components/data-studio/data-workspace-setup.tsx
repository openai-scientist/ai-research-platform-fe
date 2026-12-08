"use client";

import { type FormEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";

import Link from "next/link";

import { useQueryClient } from "@tanstack/react-query";
import { cn } from "cn";
import { ArrowUpRight, Check, CheckCircle2, Database, ShieldCheck } from "lucide-react";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Progress } from "@/components/ui/progress";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Spinner } from "@/components/ui/spinner";
import { useDatasetsQuery, useDatasetVersionsQuery } from "@/hooks/use-datasets-query";
import { workspacesKey } from "@/hooks/use-workspaces-query";
import { fetchDataAsk, jobErrorMessage, type SealMethod } from "@/lib/api/services/fetch-data-ask";
import type { ProjectWorkspace } from "@/lib/api/services/fetch-workspaces";
import { ApiError } from "@/types/api";

import {
  datasetDetailHref,
  datasetsListHref,
  describeStudioError,
  type StudioErrorAction,
  type StudioInlineError,
} from "./data-studio-errors";
import { StudioErrorAlert } from "./studio-error-alert";

export type PrepareStep = "data" | "checks" | "seal";

const NO_OUTCOME = "__none__";
const count = new Intl.NumberFormat("en-US");

const STEPS: { key: PrepareStep; number: number; title: string }[] = [
  { key: "data", number: 1, title: "Choose data" },
  { key: "checks", number: 2, title: "Run checks" },
  { key: "seal", number: 3, title: "Seal or skip" },
];

const SEAL_METHODS: { value: SealMethod; label: string; hint: string }[] = [
  { value: "random", label: "Random rows", hint: "A random share of rows is held back for confirmation." },
  { value: "tail_by_order", label: "Last rows by order", hint: "The last rows in order of a chosen column." },
  { value: "by_time", label: "Latest by time", hint: "The most recent rows by a date or time column." },
  { value: "by_group", label: "Whole groups", hint: "Whole groups (such as sites or patients) stay together." },
  { value: "none", label: "No seal (exploratory)", hint: "Every row stays open now; results are marked exploratory." },
];

type Busy = "checks" | "seal" | null;

function stepIndex(step: PrepareStep): number {
  return STEPS.findIndex((item) => item.key === step);
}

/** Smoothly advances an indeterminate job progress indicator toward 90% until the job settles. */
function useJobProgress(active: boolean): number {
  const [value, setValue] = useState(16);
  useEffect(() => {
    if (!active) {
      setValue(16);
      return;
    }
    const timer = setInterval(() => {
      setValue((prev) => Math.min(90, Math.round(prev + (92 - prev) * 0.16)));
    }, 600);
    return () => clearInterval(timer);
  }, [active]);
  return value;
}

export interface DataWorkspacePrepareProps {
  projectId: string;
  workspace: ProjectWorkspace;
  initialStep?: "data" | "seal";
  knownColumns?: readonly string[];
  initialDatasetId?: string | null;
  onBusyChange?: (busy: boolean) => void;
  onComplete: () => void;
  onCancel?: () => void;
}

/**
 * The 3-step preparation flow shared by the main-area guided setup (when a workspace is unchecked)
 * and the prepare dialog (when updating data or sealing from inside the studio).
 */
export function DataWorkspacePrepareFlow({
  projectId,
  workspace,
  initialStep = "data",
  knownColumns = [],
  initialDatasetId = null,
  onBusyChange,
  onComplete,
  onCancel,
}: DataWorkspacePrepareProps) {
  const queryClient = useQueryClient();
  const [step, setStep] = useState<PrepareStep>(initialStep);
  const [datasetId, setDatasetId] = useState(initialDatasetId ?? "");
  const [versionId, setVersionId] = useState("");
  const [outcome, setOutcome] = useState(NO_OUTCOME);
  const [positive, setPositive] = useState("");
  const [method, setMethod] = useState<SealMethod>("random");
  const [percent, setPercent] = useState("30");
  const [sealColumn, setSealColumn] = useState("");
  const [busy, setBusy] = useState<Busy>(null);

  const [dataFieldError, setDataFieldError] = useState<string | null>(null);
  const [percentError, setPercentError] = useState<string | null>(null);
  const [columnError, setColumnError] = useState<string | null>(null);
  const [checkError, setCheckError] = useState<StudioInlineError | null>(null);
  const [sealError, setSealError] = useState<StudioInlineError | null>(null);

  const abort = useRef<AbortController | null>(null);
  useEffect(() => () => abort.current?.abort(), []);
  useEffect(() => {
    onBusyChange?.(busy !== null);
  }, [busy, onBusyChange]);

  const datasets = useDatasetsQuery(projectId, { limit: 100 }, { enabled: step === "data" || Boolean(datasetId) });
  const datasetList = datasets.data?.data ?? [];
  const selectedDataset = datasetList.find((item) => item.id === datasetId) ?? null;

  const versions = useDatasetVersionsQuery(projectId, datasetId, { limit: 100 }, { enabled: Boolean(datasetId) });
  const versionList = versions.data?.data ?? [];
  const version = versionList.find((item) => item.id === versionId) ?? null;
  const columns = useMemo(
    () => (version?.column_names.length ? version.column_names : [...knownColumns]),
    [version, knownColumns],
  );
  const stored = version ? version.storage !== "local" : true;

  const latestVersion = useMemo(
    () => [...versionList].sort((a, b) => b.version_number - a.version_number)[0],
    [versionList],
  );
  useEffect(() => {
    if (latestVersion && !versionList.some((item) => item.id === versionId)) {
      setVersionId(latestVersion.id);
    }
  }, [latestVersion, versionList, versionId]);

  const progressValue = useJobProgress(busy !== null);
  const refresh = useCallback(
    () => queryClient.invalidateQueries({ queryKey: [...workspacesKey(projectId), workspace.id] }),
    [queryClient, projectId, workspace.id],
  );

  const startChecks = async () => {
    if (!version) {
      setDataFieldError("Choose a dataset and a version before running checks.");
      setStep("data");
      return;
    }
    if (!stored) {
      setStep("data");
      return;
    }
    setDataFieldError(null);
    setCheckError(null);
    setStep("checks");
    setBusy("checks");

    const controller = new AbortController();
    abort.current = controller;
    const hasOutcome = outcome !== NO_OUTCOME;
    try {
      const started = await fetchDataAsk.runChecks(projectId, workspace.id, {
        dataset_version_id: version.id,
        outcome: hasOutcome ? outcome : null,
        positive: hasOutcome && positive.trim() ? positive.trim() : null,
      });
      const job = await fetchDataAsk.waitForJob(projectId, workspace.id, started.data.id, controller.signal);
      if (job.status === "failed") {
        setCheckError(
          describeStudioError(new Error(jobErrorMessage(job)), {
            phase: "checks",
            projectId,
            datasetId: datasetId || null,
          }),
        );
        return;
      }
      await refresh();
      setStep("seal");
    } catch (error) {
      if (controller.signal.aborted) return;
      setCheckError(
        describeStudioError(error, {
          phase: "checks",
          projectId,
          datasetId: datasetId || null,
        }),
      );
    } finally {
      setBusy(null);
      void refresh();
    }
  };

  const handleDataSubmit = (event: FormEvent) => {
    event.preventDefault();
    void startChecks();
  };

  const startSeal = async () => {
    setPercentError(null);
    setColumnError(null);
    setSealError(null);

    const fraction = Number(percent) / 100;
    const needsColumn = method !== "none" && method !== "random";
    if (method !== "none" && !(Number.isFinite(fraction) && fraction > 0 && fraction < 1)) {
      setPercentError("Enter a percentage between 1% and 99%.");
      return;
    }
    if (needsColumn && !sealColumn.trim()) {
      setColumnError("Choose the column used to partition rows.");
      return;
    }

    const controller = new AbortController();
    abort.current = controller;
    setBusy("seal");
    try {
      const started = await fetchDataAsk.seal(projectId, workspace.id, {
        method,
        fraction: method === "none" ? 0 : fraction,
        columns: needsColumn ? [sealColumn.trim()] : [],
      });
      const job = await fetchDataAsk.waitForJob(projectId, workspace.id, started.data.id, controller.signal);
      if (job.status === "failed") {
        setSealError(
          describeStudioError(new Error(jobErrorMessage(job)), {
            phase: "seal",
            projectId,
            datasetId: datasetId || null,
          }),
        );
        return;
      }
      await refresh();
      toast.success("Data workspace ready", { description: workspace.name });
      onComplete();
    } catch (error) {
      if (controller.signal.aborted) return;
      setSealError(
        describeStudioError(error, {
          phase: "seal",
          projectId,
          datasetId: datasetId || null,
        }),
      );
    } finally {
      setBusy(null);
      void refresh();
    }
  };

  const handleSealSubmit = (event: FormEvent) => {
    event.preventDefault();
    void startSeal();
  };

  const handleCheckErrorAction = (action: StudioErrorAction) => {
    if (action.kind === "choose_data") {
      setCheckError(null);
      setStep("data");
    } else if (action.kind === "retry") {
      void startChecks();
    }
  };

  const handleSealErrorAction = (action: StudioErrorAction) => {
    if (action.kind === "choose_data") {
      setSealError(null);
      setStep("data");
    } else if (action.kind === "retry") {
      void startSeal();
    }
  };

  const working = busy !== null;
  const currentIdx = stepIndex(step);
  const needsColumn = method !== "none" && method !== "random";
  const methodHint = SEAL_METHODS.find((item) => item.value === method)?.hint;
  const localVersionError =
    version && !stored
      ? describeStudioError(
          new ApiError(
            422,
            "PLATFORM_STORAGE_REQUIRED",
            "This version stays on the uploader's device. Only versions stored on the platform can be checked.",
          ),
          { phase: "checks", projectId, datasetId },
        )
      : null;

  return (
    <div className="flex flex-col gap-5">
      <ol aria-label="Workspace setup steps" className="grid grid-cols-1 gap-2 sm:grid-cols-3">
        {STEPS.map((item, idx) => {
          const done = idx < currentIdx;
          const active = idx === currentIdx;
          let stepTone = "border-border/60 bg-transparent text-muted-foreground";
          let badgeTone = "bg-muted text-muted-foreground";
          if (active) {
            stepTone = "border-primary/40 bg-primary/5 font-medium text-foreground";
            badgeTone = "bg-primary text-primary-foreground";
          } else if (done) {
            stepTone = "border-border bg-muted/40 text-foreground";
            badgeTone = "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300";
          }
          return (
            <li
              key={item.key}
              aria-current={active ? "step" : undefined}
              className={cn(
                "flex items-center gap-2.5 rounded-lg border px-3 py-2 text-xs transition-colors",
                stepTone,
              )}
            >
              <span
                className={cn(
                  "flex size-5 shrink-0 items-center justify-center rounded-full font-medium text-[11px] tabular-nums",
                  badgeTone,
                )}
              >
                {done ? <Check className="size-3" /> : item.number}
              </span>
              <span className="truncate">{item.title}</span>
            </li>
          );
        })}
      </ol>

      {step === "data" && (
        <form onSubmit={handleDataSubmit} className="flex flex-col gap-4">
          <FieldGroup>
            <Field data-invalid={Boolean(dataFieldError) || undefined}>
              <FieldLabel htmlFor="data-workspace-dataset">Dataset</FieldLabel>
              <Select
                value={datasetId}
                onValueChange={(value) => {
                  setDatasetId(value);
                  setVersionId("");
                  setOutcome(NO_OUTCOME);
                  setPositive("");
                  setDataFieldError(null);
                  setCheckError(null);
                }}
                disabled={working}
              >
                <SelectTrigger
                  id="data-workspace-dataset"
                  className="w-full"
                  aria-invalid={Boolean(dataFieldError) || undefined}
                >
                  <SelectValue placeholder={datasets.isPending ? "Loading datasets…" : "Choose a dataset"} />
                </SelectTrigger>
                <SelectContent>
                  <SelectGroup>
                    {datasetList.map((dataset) => (
                      <SelectItem key={dataset.id} value={dataset.id}>
                        {dataset.name}
                      </SelectItem>
                    ))}
                  </SelectGroup>
                </SelectContent>
              </Select>
              {datasets.data && datasetList.length === 0 && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-muted/40 px-3 py-2 text-xs">
                  <span className="text-muted-foreground">
                    This project has no datasets yet. Upload a CSV dataset first.
                  </span>
                  <Button asChild size="xs" variant="outline">
                    <Link href={datasetsListHref(projectId)}>
                      Open Datasets
                      <ArrowUpRight data-icon="inline-end" />
                    </Link>
                  </Button>
                </div>
              )}
              {dataFieldError && <FieldError>{dataFieldError}</FieldError>}
            </Field>

            {datasetId && (
              <Field>
                <FieldLabel htmlFor="data-workspace-version">Version</FieldLabel>
                <Select
                  value={versionId}
                  onValueChange={(next) => {
                    setVersionId(next);
                    setDataFieldError(null);
                    setCheckError(null);
                  }}
                  disabled={working}
                >
                  <SelectTrigger id="data-workspace-version" className="w-full">
                    <SelectValue placeholder={versions.isPending ? "Loading versions…" : "Choose a version"} />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectGroup>
                      {versionList.map((item) => (
                        <SelectItem key={item.id} value={item.id}>
                          {`Version ${item.version_number} · ${item.original_filename}`}
                        </SelectItem>
                      ))}
                    </SelectGroup>
                  </SelectContent>
                </Select>
                {version && (
                  <FieldDescription>
                    {count.format(version.row_count)} rows · {version.column_names.length} columns
                  </FieldDescription>
                )}
                {localVersionError && <StudioErrorAlert error={localVersionError} />}
              </Field>
            )}

            {version && stored && (
              <>
                <Field>
                  <FieldLabel htmlFor="data-workspace-outcome">Outcome column</FieldLabel>
                  <Select value={outcome} onValueChange={setOutcome} disabled={working}>
                    <SelectTrigger id="data-workspace-outcome" className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectGroup>
                        <SelectItem value={NO_OUTCOME}>No outcome</SelectItem>
                        {version.column_names.map((column) => (
                          <SelectItem key={column} value={column}>
                            {column}
                          </SelectItem>
                        ))}
                      </SelectGroup>
                    </SelectContent>
                  </Select>
                  <FieldDescription>
                    The target column the study explains or predicts. Choose “No outcome” for descriptive tables.
                  </FieldDescription>
                </Field>
                {outcome !== NO_OUTCOME && (
                  <Field>
                    <FieldLabel htmlFor="data-workspace-positive">Positive class (optional)</FieldLabel>
                    <Input
                      id="data-workspace-positive"
                      value={positive}
                      autoComplete="off"
                      placeholder="For a categorical outcome, e.g. yes"
                      disabled={working}
                      onChange={(event) => setPositive(event.target.value)}
                    />
                  </Field>
                )}
              </>
            )}
          </FieldGroup>

          <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
            {onCancel && (
              <Button type="button" variant="ghost" disabled={working} onClick={onCancel}>
                Cancel
              </Button>
            )}
            <Button type="submit" disabled={working || !version || !stored}>
              Run checks
            </Button>
          </div>
        </form>
      )}

      {step === "checks" && (
        <div className="flex flex-col gap-4">
          <div className="flex flex-col gap-2 rounded-lg border bg-muted/30 p-3 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="flex min-w-0 items-center gap-1.5 font-medium text-foreground">
                <Database className="size-3.5 shrink-0 text-muted-foreground" />
                <span className="truncate">{selectedDataset?.name ?? "Selected dataset"}</span>
                {version && <Badge variant="secondary">{`v${version.version_number}`}</Badge>}
              </span>
              {selectedDataset && (
                <Link
                  href={datasetDetailHref(projectId, selectedDataset.id)}
                  className="text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
                >
                  View dataset
                </Link>
              )}
            </div>
            <div className="flex flex-wrap gap-x-3 gap-y-1 text-muted-foreground">
              {version && (
                <span>
                  {count.format(version.row_count)} rows · {version.column_names.length} columns
                </span>
              )}
              <span>Outcome: {outcome === NO_OUTCOME ? "None" : outcome}</span>
            </div>
          </div>

          {busy === "checks" && (
            <div className="flex flex-col gap-2.5 py-2" role="status" aria-live="polite">
              <div className="flex items-center justify-between gap-2 text-sm">
                <span className="flex items-center gap-2 font-medium">
                  <Spinner className="size-4" />
                  Running checks on dataset version…
                </span>
                <span className="text-muted-foreground text-xs tabular-nums">{progressValue}%</span>
              </div>
              <Progress value={progressValue} className="h-1.5" aria-label="Checks progress" />
              <p className="text-muted-foreground text-xs">
                Inspecting table integrity, profiling column meanings and roles, and preparing the workspace table.
              </p>
            </div>
          )}

          {checkError && <StudioErrorAlert error={checkError} onAction={handleCheckErrorAction} />}

          {!working && checkError && (
            <div className="flex flex-wrap items-center justify-end gap-2">
              <Button
                type="button"
                variant="ghost"
                onClick={() => {
                  setCheckError(null);
                  setStep("data");
                }}
              >
                Back to Choose data
              </Button>
              <Button type="button" onClick={() => void startChecks()}>
                Run checks again
              </Button>
            </div>
          )}
        </div>
      )}

      {step === "seal" && (
        <form onSubmit={handleSealSubmit} className="flex flex-col gap-4">
          <div className="flex flex-col gap-1.5 rounded-lg border bg-muted/30 p-3">
            <div className="flex items-center gap-1.5 font-medium text-emerald-700 text-xs dark:text-emerald-300">
              <CheckCircle2 className="size-3.5 shrink-0" />
              <span>Checks passed</span>
            </div>
            <p className="text-muted-foreground text-xs leading-relaxed">
              Sealing holds back a share of rows for final confirmation so you can explore the remaining rows now
              without spoiling later tests.
            </p>
          </div>

          <FieldGroup>
            <Field>
              <FieldLabel htmlFor="data-workspace-method">Seal method</FieldLabel>
              <Select
                value={method}
                onValueChange={(value) => {
                  setMethod(value as SealMethod);
                  setPercentError(null);
                  setColumnError(null);
                  setSealError(null);
                }}
                disabled={working}
              >
                <SelectTrigger id="data-workspace-method" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectGroup>
                    {SEAL_METHODS.map((item) => (
                      <SelectItem key={item.value} value={item.value}>
                        {item.label}
                      </SelectItem>
                    ))}
                  </SelectGroup>
                </SelectContent>
              </Select>
              <FieldDescription>{methodHint}</FieldDescription>
            </Field>

            {method !== "none" && (
              <Field data-invalid={Boolean(percentError) || undefined}>
                <FieldLabel htmlFor="data-workspace-percent">Share kept aside (%)</FieldLabel>
                <Input
                  id="data-workspace-percent"
                  type="number"
                  inputMode="decimal"
                  min={1}
                  max={99}
                  value={percent}
                  disabled={working}
                  aria-invalid={Boolean(percentError) || undefined}
                  onChange={(event) => {
                    setPercent(event.target.value);
                    setPercentError(null);
                  }}
                />
                {percentError && <FieldError>{percentError}</FieldError>}
              </Field>
            )}

            {needsColumn && (
              <Field data-invalid={Boolean(columnError) || undefined}>
                <FieldLabel htmlFor="data-workspace-seal-column">Partition column</FieldLabel>
                {columns.length > 0 ? (
                  <Select
                    value={sealColumn}
                    onValueChange={(value) => {
                      setSealColumn(value);
                      setColumnError(null);
                    }}
                    disabled={working}
                  >
                    <SelectTrigger
                      id="data-workspace-seal-column"
                      className="w-full"
                      aria-invalid={Boolean(columnError) || undefined}
                    >
                      <SelectValue placeholder="Choose a column" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectGroup>
                        {columns.map((column) => (
                          <SelectItem key={column} value={column}>
                            {column}
                          </SelectItem>
                        ))}
                      </SelectGroup>
                    </SelectContent>
                  </Select>
                ) : (
                  <Input
                    id="data-workspace-seal-column"
                    value={sealColumn}
                    autoComplete="off"
                    placeholder="Column name"
                    disabled={working}
                    aria-invalid={Boolean(columnError) || undefined}
                    onChange={(event) => {
                      setSealColumn(event.target.value);
                      setColumnError(null);
                    }}
                  />
                )}
                {columnError && <FieldError>{columnError}</FieldError>}
              </Field>
            )}
          </FieldGroup>

          {busy === "seal" && (
            <div className="flex flex-col gap-2" role="status" aria-live="polite">
              <Progress value={progressValue} className="h-1.5" aria-label="Seal progress" />
              <span className="flex items-center gap-1.5 text-muted-foreground text-xs">
                <Spinner className="size-3.5" />
                Applying seal decision…
              </span>
            </div>
          )}

          {sealError && <StudioErrorAlert error={sealError} onAction={handleSealErrorAction} />}

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <Button type="button" variant="ghost" size="sm" disabled={working} onClick={() => setStep("data")}>
              Change data
            </Button>
            <div className="flex flex-wrap items-center gap-2">
              <Button type="button" variant="outline" disabled={working} onClick={onComplete}>
                Skip for now
              </Button>
              <Button type="submit" disabled={working}>
                {busy === "seal" && <Spinner data-icon="inline-start" />}
                {busy === "seal" && "Saving…"}
                {busy !== "seal" && (method === "none" ? "Continue without seal" : "Seal workspace")}
              </Button>
            </div>
          </div>
        </form>
      )}
    </div>
  );
}

/**
 * Main-area guided setup shown when a data workspace has not been checked yet,
 * replacing the empty studio dead-end.
 */
export function DataWorkspaceSetup({
  projectId,
  workspace,
  canWrite,
  onReady,
}: {
  projectId: string;
  workspace: ProjectWorkspace;
  canWrite: boolean;
  onReady: () => void;
}) {
  if (!canWrite) {
    return (
      <Card className="mx-auto w-full max-w-xl">
        <CardHeader>
          <CardTitle>Workspace not set up yet</CardTitle>
          <CardDescription>
            No dataset version has been checked in this workspace yet. You have read-only access to this project, so a
            researcher or project manager needs to run setup first.
          </CardDescription>
        </CardHeader>
      </Card>
    );
  }

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-4 py-2">
      <Card>
        <CardHeader>
          <div className="flex items-center gap-2">
            <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
              <ShieldCheck className="size-4" />
            </span>
            <div className="flex min-w-0 flex-col">
              <CardTitle>Set up this data workspace</CardTitle>
              <CardDescription>
                Choose a dataset version, run integrity checks, and decide whether to seal confirmation rows before
                exploring with Data Formulator.
              </CardDescription>
            </div>
          </div>
        </CardHeader>
        <CardContent>
          <DataWorkspacePrepareFlow
            projectId={projectId}
            workspace={workspace}
            initialStep="data"
            onComplete={onReady}
          />
        </CardContent>
      </Card>
    </div>
  );
}
