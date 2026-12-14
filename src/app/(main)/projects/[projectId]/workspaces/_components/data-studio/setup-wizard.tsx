"use client";

import { useRef, useState } from "react";

import { useQueryClient } from "@tanstack/react-query";
import { Check, Database, Lock, Plug, Sparkles, Upload } from "lucide-react";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Progress } from "@/components/ui/progress";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Spinner } from "@/components/ui/spinner";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { dataHandoffKey, dataProgressKey, dataSchemaKey, useWorkspaceSchemaQuery } from "@/hooks/use-data-studio";
import { invalidateDswWorkspace } from "@/hooks/use-dsw-workflow";
import { fetchDataAsk, formatJobErrorMessage, jobErrorCode, type SealMethod } from "@/lib/api/services/fetch-data-ask";
import type { DatasetItem } from "@/lib/api/services/fetch-datasets";
import type { ProjectItem } from "@/lib/api/services/fetch-project";
import { ApiError } from "@/types/api";

import { AddDataDialog, type AddDataTab, type LoadWorkspaceSelection } from "./add-data-dialog";
import { describeStudioError } from "./data-studio-errors";
import { SEAL_METHOD_OPTIONS } from "./seal-dialog";
import { SetupChooseStep, selectionOf } from "./setup-choose-step";
import { deriveSealHoverPreview } from "./sheet/sheet-model";
import { inheritSeal, saveSetupNote } from "./workspace-adapter";
import { formatCount, type WorkspaceSummary } from "./workspace-model";

const INTAKE_STAGES = [
  { label: "Reading the file", at: 30 },
  { label: "Inferring column types", at: 60 },
  { label: "Scanning rows for read errors", at: 90 },
] as const;

const STEPS = [
  { label: "Choose", hint: "Pick the dataset" },
  { label: "Intake", hint: "Read and check it" },
  { label: "Seal", hint: "Set the holdout aside" },
] as const;

function Stepper({ step }: { step: number }) {
  return (
    <ol aria-label="Setup steps" className="grid gap-3 sm:grid-cols-3">
      {STEPS.map((item, index) => (
        <li
          key={item.label}
          aria-current={index === step ? "step" : undefined}
          className="flex items-center gap-3 rounded-lg border p-3 aria-[current=step]:border-foreground aria-[current=step]:bg-accent/40"
        >
          <Badge
            variant={index === step ? "default" : index < step ? "secondary" : "outline"}
            className="size-6 shrink-0 justify-center p-0"
          >
            {index < step ? <Check /> : index + 1}
          </Badge>
          <span className="flex min-w-0 flex-col">
            <span className={index > step ? "font-medium text-muted-foreground text-sm" : "font-medium text-sm"}>
              {item.label}
            </span>
            <span className="truncate text-muted-foreground text-xs">{item.hint}</span>
          </span>
        </li>
      ))}
    </ol>
  );
}

/**
 * Setup runs once per workspace: Choose the dataset, Intake reads it, Seal sets the holdout aside.
 * It works on the workspace's own record, so checks and seals are the real data-stage calls.
 */
export function SetupWizard({
  project,
  userId,
  summary,
  others,
  canWrite,
  onFinished,
  onAskSteward,
}: {
  project: ProjectItem;
  userId: string;
  summary: WorkspaceSummary;
  /** The project's other workspaces, to find a dataset that is already sealed. */
  others: readonly WorkspaceSummary[];
  canWrite: boolean;
  onFinished: () => void;
  onAskSteward: () => void;
}) {
  const projectId = project.id;
  const workspaceId = summary.home.id;
  const queryClient = useQueryClient();
  const [step, setStep] = useState(summary.checked ? 1 : 0);
  const [tab, setTab] = useState<AddDataTab | null>(null);
  const [picked, setPicked] = useState<LoadWorkspaceSelection | null>(null);
  const [choice, setChoice] = useState<DatasetItem | null>(null);
  const [checking, setChecking] = useState(false);
  const [progress, setProgress] = useState(0);
  const [readErrors, setReadErrors] = useState<number | null>(null);
  const abort = useRef<AbortController | null>(null);

  const versionId = picked?.versionId ?? summary.versionId;
  const schema = useWorkspaceSchemaQuery(projectId, workspaceId, versionId, summary.checked);
  const columns = schema.data?.columns ?? [];
  const rows = schema.data?.rows ?? summary.rows ?? picked?.rowCount ?? null;
  const datasetName = picked?.datasetName ?? null;

  const refresh = async (selectedVersion: string) => {
    await Promise.all([
      invalidateDswWorkspace(queryClient, projectId, workspaceId),
      queryClient.invalidateQueries({ queryKey: dataProgressKey(projectId, workspaceId) }),
      queryClient.invalidateQueries({ queryKey: dataHandoffKey(projectId, workspaceId) }),
      queryClient.invalidateQueries({ queryKey: dataSchemaKey(projectId, workspaceId, selectedVersion) }),
    ]);
  };

  const runChecks = async (selection: LoadWorkspaceSelection) => {
    abort.current?.abort();
    const controller = new AbortController();
    abort.current = controller;
    setPicked(selection);
    setChecking(true);
    setProgress(8);
    setStep(1);
    const tick = window.setInterval(() => setProgress((value) => Math.min(92, value + 6)), 700);
    try {
      const { data: job } = await fetchDataAsk.runChecks(projectId, workspaceId, {
        dataset_version_id: selection.versionId,
        outcome: selection.outcome,
      });
      const finished = await fetchDataAsk.waitForJob(projectId, workspaceId, job.id, controller.signal);
      if (finished.status === "failed") {
        throw new ApiError(409, jobErrorCode(finished) ?? "CHECKS_FAILED", formatJobErrorMessage(finished, "Checks"));
      }
      const result = finished.result as { read_errors?: unknown } | null | undefined;
      setReadErrors(typeof result?.read_errors === "number" ? result.read_errors : null);
      await refresh(selection.versionId);
      setProgress(100);
    } catch (error) {
      if (controller.signal.aborted) return;
      toast.error(
        describeStudioError(error, {
          phase: "checks",
          projectId,
          datasetId: selection.datasetId,
          checked: false,
          sealed: false,
        }).message,
      );
      setStep(0);
      setPicked(null);
    } finally {
      window.clearInterval(tick);
      setChecking(false);
    }
  };

  // Seal step
  const sealedElsewhere = others.find((o) => o.home.id !== workspaceId && o.sealed && o.versionId === versionId);
  const [purpose, setPurpose] = useState("");
  const [outcome, setOutcome] = useState("");
  const [method, setMethod] = useState<SealMethod>("random");
  const [holdout, setHoldout] = useState("20");
  const [splitColumn, setSplitColumn] = useState("");
  const [sealing, setSealing] = useState(false);
  const methodMeta = SEAL_METHOD_OPTIONS.find((item) => item.value === method) ?? SEAL_METHOD_OPTIONS[0];
  const fraction = method === "none" ? 0 : Number(holdout) / 100;
  const validFraction = method === "none" || (Number.isFinite(fraction) && fraction > 0 && fraction <= 0.5);
  const split = deriveSealHoverPreview(rows, method, fraction);
  const canSeal = Boolean(outcome) && validFraction && (!methodMeta.needsColumn || Boolean(splitColumn)) && !sealing;

  const confirmSeal = async () => {
    if (!canSeal) return;
    setSealing(true);
    try {
      await fetchDataAsk.declareOutcome(projectId, workspaceId, outcome);
      const { data: job } = await fetchDataAsk.seal(projectId, workspaceId, {
        method,
        fraction: method === "none" ? 0 : fraction,
        columns: splitColumn ? [splitColumn] : [],
      });
      const finished = await fetchDataAsk.waitForJob(projectId, workspaceId, job.id, new AbortController().signal);
      if (finished.status === "failed") {
        throw new ApiError(409, jobErrorCode(finished) ?? "SEAL_FAILED", formatJobErrorMessage(finished, "Seal"));
      }
      saveSetupNote(projectId, workspaceId, {
        purpose: purpose.trim(),
        outcome,
        method,
        fraction: method === "none" ? 0 : fraction,
      });
      await refresh(versionId ?? "");
      toast.success("Workspace sealed", { description: summary.name });
      onFinished();
    } catch (error) {
      toast.error(
        describeStudioError(error, {
          phase: "seal",
          projectId,
          datasetId: picked?.datasetId ?? null,
          checked: true,
          sealed: false,
        }).message,
      );
    } finally {
      setSealing(false);
    }
  };
  const confirmInherited = () => {
    if (!sealedElsewhere) return;
    inheritSeal(projectId, workspaceId, { id: sealedElsewhere.home.id, name: sealedElsewhere.name });
    saveSetupNote(projectId, workspaceId, { purpose: purpose.trim(), outcome: null, method: null, fraction: null });
    toast.success("Seal inherited", { description: `From ${sealedElsewhere.name}` });
    onFinished();
  };

  const schemaTable = (
    <div className="max-h-72 overflow-auto rounded-lg border">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Column</TableHead>
            <TableHead>Type</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {columns.map((column) => (
            <TableRow key={column.name}>
              <TableCell className="font-mono text-xs">{column.name}</TableCell>
              <TableCell className="text-muted-foreground text-xs">{column.type ?? "unknown"}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-6 rounded-xl border bg-card p-6 shadow-xs">
      <div className="flex flex-col gap-1">
        <h2 className="font-heading text-xl tracking-tight">Set up this workspace</h2>
        <p className="text-muted-foreground text-sm">
          Pick the dataset and decide the seal once. Every run in this workspace inherits both.
        </p>
      </div>
      <Stepper step={step} />

      {step === 0 && (
        <>
          <SetupChooseStep
            projectId={projectId}
            canWrite={canWrite}
            selectedId={choice?.id ?? null}
            onSelect={setChoice}
            onOther={(key) => (key === "steward" ? onAskSteward() : setTab(key))}
          />
          <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-4">
            <p className="text-muted-foreground text-sm">
              {choice ? (
                <>
                  Selected <b className="font-medium text-foreground">{choice.name}</b>
                  {choice.latest_version ? ` · v${choice.latest_version.version_number}, the latest version` : ""}
                </>
              ) : (
                "Choose a dataset to continue."
              )}
            </p>
            <Button
              disabled={!choice || !canWrite || selectionOf(choice) === null}
              onClick={() => {
                const selection = choice ? selectionOf(choice) : null;
                if (selection) void runChecks(selection);
              }}
            >
              Read this dataset
            </Button>
          </div>
        </>
      )}

      {step === 1 && (
        <>
          {checking || !summary.checked ? (
            <div role="status" className="flex flex-col gap-4 rounded-lg border p-4">
              <p className="flex items-center gap-2 font-medium text-sm">
                <Spinner />
                Reading {datasetName ?? "the dataset"}
              </p>
              <Progress value={progress} aria-label="Intake progress" />
              <ul className="flex flex-col gap-1.5 text-sm">
                {INTAKE_STAGES.map((stage, index) => {
                  const done = progress >= stage.at;
                  const current = !done && (index === 0 || progress >= INTAKE_STAGES[index - 1].at);
                  return (
                    <li
                      key={stage.label}
                      className={
                        done
                          ? "flex items-center gap-2"
                          : current
                            ? "flex items-center gap-2 font-medium"
                            : "flex items-center gap-2 text-muted-foreground"
                      }
                    >
                      {done ? (
                        <Check aria-hidden className="size-4 text-emerald-600 dark:text-emerald-400" />
                      ) : current ? (
                        <Spinner className="size-4" />
                      ) : (
                        <span aria-hidden className="size-4" />
                      )}
                      {stage.label}
                      <span className="sr-only">{done ? " done" : current ? " in progress" : " not started"}</span>
                    </li>
                  );
                })}
              </ul>
            </div>
          ) : (
            <div className="flex flex-col gap-4">
              <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                {[
                  ["Rows", formatCount(rows)],
                  ["Columns", columns.length ? String(columns.length) : formatCount(summary.columns)],
                  ["Read errors", readErrors === null ? "Not reported" : String(readErrors)],
                  ["Exceptions", "Not reported"],
                ].map(([label, value]) => (
                  <div key={label} className="rounded-lg border p-3">
                    <dt className="text-muted-foreground text-xs">{label}</dt>
                    <dd className="font-medium text-lg tabular-nums">{value}</dd>
                  </div>
                ))}
              </dl>
              {schemaTable}
              <div className="flex justify-end">
                <Button
                  variant="outline"
                  onClick={() => {
                    setStep(0);
                    setPicked(null);
                  }}
                >
                  Choose another dataset
                </Button>
                <Button onClick={() => setStep(2)}>Continue to seal</Button>
              </div>
            </div>
          )}
        </>
      )}

      {step === 2 && (
        <div className="grid gap-6 lg:grid-cols-2">
          <section aria-label="Dataset summary" className="flex min-w-0 flex-col gap-3">
            <h3 className="font-medium">{datasetName ?? "Dataset"}</h3>
            <p className="text-muted-foreground text-sm">
              {formatCount(rows)} rows · {columns.length || (summary.columns ?? "—")} columns
            </p>
            {schemaTable}
            <p className="flex items-center gap-2 text-muted-foreground text-xs">
              <Lock aria-hidden className="size-3.5" />
              Row-level preview is disabled until the seal is decided.
            </p>
          </section>
          <section aria-label="Seal" className="flex min-w-0 flex-col gap-4">
            <FieldGroup>
              <Field>
                <FieldLabel htmlFor="setup-purpose">Purpose</FieldLabel>
                <Textarea
                  id="setup-purpose"
                  rows={2}
                  value={purpose}
                  onChange={(event) => setPurpose(event.target.value)}
                  placeholder="What will this data be used for?"
                />
              </Field>
              {sealedElsewhere ? (
                <div className="flex gap-3 rounded-lg border bg-muted/40 p-3">
                  <Lock aria-hidden className="mt-0.5 size-4 shrink-0" />
                  <div className="flex flex-col gap-1 text-sm">
                    <b className="font-medium">Inherited seal</b>
                    <p className="text-muted-foreground text-xs">
                      This dataset is already sealed by {sealedElsewhere.name}. This workspace uses the same protected
                      rows, so no new partition is made.
                    </p>
                  </div>
                </div>
              ) : (
                <>
                  <Field>
                    <FieldLabel htmlFor="setup-outcome">Outcome</FieldLabel>
                    <Select value={outcome} onValueChange={setOutcome} disabled={sealing}>
                      <SelectTrigger id="setup-outcome" className="w-full">
                        <SelectValue placeholder="Choose a column" />
                      </SelectTrigger>
                      <SelectContent position="popper">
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
                  <Field>
                    <FieldLabel htmlFor="setup-method">Split strategy</FieldLabel>
                    <Select
                      value={method}
                      onValueChange={(value) => {
                        setMethod(value as SealMethod);
                        setSplitColumn("");
                      }}
                      disabled={sealing}
                    >
                      <SelectTrigger id="setup-method" className="w-full">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent position="popper">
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
                  {methodMeta.needsColumn && (
                    <Field>
                      <FieldLabel htmlFor="setup-split-column">Split column</FieldLabel>
                      <Select value={splitColumn} onValueChange={setSplitColumn} disabled={sealing}>
                        <SelectTrigger id="setup-split-column" className="w-full">
                          <SelectValue placeholder="Choose a column" />
                        </SelectTrigger>
                        <SelectContent position="popper">
                          <SelectGroup>
                            {columns
                              .filter((column) => column.name !== outcome)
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
                  {method !== "none" && (
                    <Field data-invalid={!validFraction || undefined}>
                      <FieldLabel htmlFor="setup-holdout">Holdout %</FieldLabel>
                      <Input
                        id="setup-holdout"
                        type="number"
                        min={5}
                        max={50}
                        step={5}
                        value={holdout}
                        aria-invalid={!validFraction}
                        onChange={(event) => setHoldout(event.target.value)}
                        disabled={sealing}
                      />
                    </Field>
                  )}
                  <div className="flex flex-col gap-1.5">
                    <Progress
                      value={split.explorationRows !== null && rows ? (split.explorationRows / rows) * 100 : 100}
                      aria-label="Working rows"
                    />
                    <p className="flex justify-between gap-2 text-muted-foreground text-xs tabular-nums">
                      <span>Working {split.explorationRows === null ? "—" : formatCount(split.explorationRows)}</span>
                      <span>Sealed {split.confirmationRows === null ? "—" : formatCount(split.confirmationRows)}</span>
                    </p>
                  </div>
                </>
              )}
            </FieldGroup>
            <p className="rounded-lg bg-amber-500/10 px-3 py-2 text-amber-900 text-xs dark:text-amber-200">
              Sealing cannot be undone. Sealed rows stay hidden from every run and every workspace that uses this
              dataset.
            </p>
            <div className="flex justify-between gap-2">
              <Button variant="outline" onClick={() => setStep(1)} disabled={sealing}>
                Back
              </Button>
              {sealedElsewhere ? (
                <Button onClick={confirmInherited} disabled={!canWrite}>
                  Use inherited seal
                </Button>
              ) : (
                <Button onClick={() => void confirmSeal()} disabled={!canWrite || !canSeal}>
                  {sealing && <Spinner data-icon="inline-start" />}
                  Confirm and seal
                </Button>
              )}
            </div>
          </section>
        </div>
      )}

      <AddDataDialog
        project={project}
        userId={userId}
        workspaceId={workspaceId}
        canWrite={canWrite}
        open={tab !== null}
        initialTab={tab ?? "library"}
        onOpenChange={(open) => {
          if (!open) setTab(null);
        }}
        onLoad={(selection) => void runChecks(selection)}
      />
    </div>
  );
}
