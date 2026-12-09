"use client";

import { useMemo, useState } from "react";

import Link from "next/link";

import { useQueryClient } from "@tanstack/react-query";
import {
  ArrowRight,
  Check,
  CheckCircle2,
  Circle,
  Copy,
  Database,
  ExternalLink,
  FolderOpen,
  Lock,
  LockOpen,
  RefreshCw,
  Search,
  ShieldAlert,
  SlidersHorizontal,
} from "lucide-react";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import { useDswJob } from "@/hooks/use-dsw-job";
import { invalidateDswWorkspace, useDswParamsQuery } from "@/hooks/use-dsw-workflow";
import {
  type ChecksJobResult,
  dswProgressPhase,
  dswStepsParamsVersions,
  type OpenedWorkspaceResponse,
  type PhaseKey,
  type WorkspacePurpose,
} from "@/lib/api/services/dsw";

import { datasetDetailHref, type StudioInlineError } from "../../data-studio-errors";
import { StudioErrorAlert } from "../../studio-error-alert";
import { PHASE_NUMBER_BY_KEY, WORKFLOW_PHASES } from "../phase-status";
import type { WorkflowPhaseKey, WorkflowPhaseProps } from "../types";
import { describeDswError } from "../workflow-errors";

const numFmt = new Intl.NumberFormat("en-US");

const PURPOSE_OPTIONS: { value: WorkspacePurpose; label: string; hint: string }[] = [
  {
    value: "predict_or_test",
    label: "Predict or test a hypothesis",
    hint: "Recommends a confirmation seal before looking at outcome relations.",
  },
  {
    value: "explore",
    label: "Explore data",
    hint: "Exploratory study; reads of the outcome are still logged as Looks.",
  },
  {
    value: "describe",
    label: "Describe a population",
    hint: "Focuses on unit of observation and survey weights; no outcome required.",
  },
  {
    value: "prepare_for_others",
    label: "Prepare data for others",
    hint: "Focuses on cleaning, documentation, and publishing a clean dataset version.",
  },
];

const FEATURED_PARAMS = [
  "min_cell",
  "seal_fraction",
  "small_n",
  "missing_share_max",
  "missing_model_alpha",
  "leakage_q",
  "outlier_distance",
  "document_max_bytes",
  "document_row_values",
  "document_row_share",
] as const;

function HashRow({ label, value }: { label: string; value: string | null | undefined }) {
  const [copied, setCopied] = useState(false);

  const handleCopy = () => {
    if (!value || typeof navigator === "undefined" || !navigator.clipboard) return;
    void navigator.clipboard.writeText(value).then(() => {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    });
  };

  return (
    <div className="flex min-w-0 items-center justify-between gap-2 py-1.5 text-xs">
      <span className="shrink-0 text-muted-foreground">{label}</span>
      {value ? (
        <span className="flex min-w-0 items-center gap-1.5">
          <code className="truncate font-mono text-[11px] text-foreground" title={value}>
            {value.length > 20 ? `${value.slice(0, 12)}…${value.slice(-6)}` : value}
          </code>
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            onClick={handleCopy}
            aria-label={`Copy ${label}`}
            className="shrink-0"
          >
            {copied ? <Check className="text-emerald-600" /> : <Copy />}
          </Button>
        </span>
      ) : (
        <span className="text-muted-foreground">—</span>
      )}
    </div>
  );
}

function parseParamInput(raw: string, currentValue: unknown): unknown {
  const trimmed = raw.trim();
  if (typeof currentValue === "number") {
    const parsed = Number(trimmed);
    return Number.isFinite(parsed) ? parsed : trimmed;
  }
  if (typeof currentValue === "boolean") {
    if (trimmed === "true") return true;
    if (trimmed === "false") return false;
  }
  return trimmed;
}

export function IntakePhase({
  project,
  workspace,
  canWrite,
  progress,
  phaseItem,
  handoff,
  handoffLoading,
  datasetInfo,
  datasetInfoLoading,
  schema,
  schemaLoading,
  onSelectPhase,
  onOpenAddData,
  onOpenSeal,
}: WorkflowPhaseProps) {
  const projectId = project.id;
  const queryClient = useQueryClient();

  const checked = Boolean(progress.clean_version);
  const sealed =
    phaseItem?.sealed === true || (phaseItem?.exit?.some((e) => e.key === "seal_decided" && e.met) ?? false);
  const exploratoryOnly = progress.constraints.some((c) => c.kind === "exploratory_only");
  const understandItem = progress.phases.find((p) => p.key === "understand");
  const surveyItem = progress.phases.find((p) => p.key === "survey");
  const currentOutcome =
    typeof understandItem?.outcome === "string" && understandItem.outcome ? understandItem.outcome : null;
  const platformVersionId = datasetInfo?.versionId ?? null;

  const paramsQuery = useDswParamsQuery(projectId, workspace.id, true);

  // Re-run checks job state
  const checksJob = useDswJob<ChecksJobResult>(projectId, workspace.id, { label: "Checks" });
  const [checksError, setChecksError] = useState<StudioInlineError | null>(null);
  const [lastCheckResult, setLastCheckResult] = useState<ChecksJobResult | null>(null);

  // Declare outcome state
  const [outcomeChoice, setOutcomeChoice] = useState("");
  const [declaringOutcome, setDeclaringOutcome] = useState(false);
  const [outcomeError, setOutcomeError] = useState<StudioInlineError | null>(null);
  const [outcomeNotice, setOutcomeNotice] = useState<string | null>(null);

  // Open workspace with purpose state
  const [openPurposeOpen, setOpenPurposeOpen] = useState(false);
  const [openPurpose, setOpenPurpose] = useState<WorkspacePurpose>("predict_or_test");
  const [openOutcome, setOpenOutcome] = useState("");
  const [openingWorkspace, setOpeningWorkspace] = useState(false);
  const [openError, setOpenError] = useState<StudioInlineError | null>(null);
  const [openedResult, setOpenedResult] = useState<OpenedWorkspaceResponse | null>(null);

  // Phase transition state
  const currentBackendPhase = progress.phases.find((p) => p.current) ?? phaseItem;
  const [targetPhaseKey, setTargetPhaseKey] = useState<PhaseKey>("understand");
  const [phaseSummary, setPhaseSummary] = useState("");
  const [phaseBackReason, setPhaseBackReason] = useState("");
  const [movingPhase, setMovingPhase] = useState(false);
  const [phaseError, setPhaseError] = useState<StudioInlineError | null>(null);
  const [phaseNotice, setPhaseNotice] = useState<string | null>(null);

  // Params threshold editor state
  const [paramsOpen, setParamsOpen] = useState(false);
  const [paramSearch, setParamSearch] = useState("");
  const [selectedParamField, setSelectedParamField] = useState<string>("min_cell");
  const [paramValue, setParamValue] = useState("");
  const [paramReason, setParamReason] = useState("");
  const [savingParam, setSavingParam] = useState(false);
  const [paramError, setParamError] = useState<StudioInlineError | null>(null);
  const [paramNotice, setParamNotice] = useState<string | null>(null);

  const currentPhaseIndex = currentBackendPhase?.phase ?? 1;
  const targetPhaseIndex = progress.phases.find((p) => p.key === targetPhaseKey)?.phase ?? 2;
  const isMovingBack = targetPhaseIndex < currentPhaseIndex;

  const sealConstraints = useMemo(
    () => progress.constraints.filter((c) => c.kind === "sealed_part" || c.kind === "exploratory_only"),
    [progress.constraints],
  );

  const editableParamKeys = useMemo(() => {
    const all = Object.keys(paramsQuery.data?.params ?? {}).filter((key) => key !== "chart_weights");
    return all.sort();
  }, [paramsQuery.data?.params]);

  const displayedParamKeys = useMemo(() => {
    const query = paramSearch.trim().toLowerCase();
    if (!query) {
      return FEATURED_PARAMS.filter((key) => key in (paramsQuery.data?.params ?? {}));
    }
    return editableParamKeys.filter((key) => key.toLowerCase().includes(query)).slice(0, 24);
  }, [editableParamKeys, paramSearch, paramsQuery.data?.params]);

  const handleRerunChecks = async () => {
    if (!canWrite || !platformVersionId || checksJob.isRunning) return;
    setChecksError(null);
    setLastCheckResult(null);
    try {
      const result = await checksJob.start(() =>
        dswProgressPhase.runChecks(projectId, workspace.id, {
          dataset_version_id: platformVersionId,
          outcome: currentOutcome,
        }),
      );
      setLastCheckResult(result);
      await invalidateDswWorkspace(queryClient, projectId, workspace.id);
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return;
      setChecksError(describeDswError(error, { area: "checks", projectId, datasetId: datasetInfo?.datasetId }));
    }
  };

  const handleDeclareOutcome = async () => {
    if (!canWrite || !outcomeChoice || declaringOutcome) return;
    setDeclaringOutcome(true);
    setOutcomeError(null);
    setOutcomeNotice(null);
    try {
      const res = await dswProgressPhase.declareOutcome(projectId, workspace.id, outcomeChoice);
      setOutcomeNotice(`Outcome column declared: ${res.data.outcome}.`);
      setOutcomeChoice("");
      await invalidateDswWorkspace(queryClient, projectId, workspace.id);
    } catch (error) {
      setOutcomeError(describeDswError(error, { area: "outcome", projectId, datasetId: datasetInfo?.datasetId }));
    } finally {
      setDeclaringOutcome(false);
    }
  };

  const handleOpenWithPurpose = async () => {
    if (!canWrite || !platformVersionId || openingWorkspace) return;
    setOpeningWorkspace(true);
    setOpenError(null);
    try {
      const res = await dswProgressPhase.openWorkspace(projectId, workspace.id, {
        version_id: platformVersionId,
        purpose: openPurpose,
        outcome: openOutcome || currentOutcome || null,
      });
      setOpenedResult(res.data);
      await invalidateDswWorkspace(queryClient, projectId, workspace.id);
    } catch (error) {
      setOpenError(describeDswError(error, { area: "open", projectId, datasetId: datasetInfo?.datasetId }));
    } finally {
      setOpeningWorkspace(false);
    }
  };

  const handleMovePhase = async () => {
    if (!canWrite || movingPhase || !phaseSummary.trim()) return;
    if (isMovingBack && !phaseBackReason.trim()) return;
    setMovingPhase(true);
    setPhaseError(null);
    setPhaseNotice(null);
    try {
      const res = await dswProgressPhase.changePhase(projectId, workspace.id, {
        to: targetPhaseKey,
        summary: phaseSummary.trim(),
        reason: isMovingBack ? phaseBackReason.trim() : null,
      });
      const limitsCount = res.data.limitations.length;
      setPhaseNotice(
        limitsCount > 0
          ? `Moved to ${targetPhaseKey}. ${limitsCount} unmet exit condition${limitsCount === 1 ? "" : "s"} recorded as open limitation${limitsCount === 1 ? "" : "s"}.`
          : `Moved workspace phase to ${targetPhaseKey}.`,
      );
      setPhaseSummary("");
      setPhaseBackReason("");
      await invalidateDswWorkspace(queryClient, projectId, workspace.id);
      if (targetPhaseKey in PHASE_NUMBER_BY_KEY) {
        onSelectPhase(PHASE_NUMBER_BY_KEY[targetPhaseKey as WorkflowPhaseKey]);
      }
    } catch (error) {
      setPhaseError(describeDswError(error, { area: "phase", projectId, datasetId: datasetInfo?.datasetId }));
    } finally {
      setMovingPhase(false);
    }
  };

  const handleSaveParam = async () => {
    if (!canWrite || savingParam || !selectedParamField || !paramValue.trim() || !paramReason.trim()) return;
    setSavingParam(true);
    setParamError(null);
    setParamNotice(null);
    try {
      const currentVal = paramsQuery.data?.params[selectedParamField];
      const parsed = parseParamInput(paramValue, currentVal);
      const res = await dswStepsParamsVersions.changeParam(projectId, workspace.id, {
        field: selectedParamField,
        value: parsed,
        reason: paramReason.trim(),
      });
      setParamNotice(
        `Updated ${res.data.change.field} from ${String(res.data.change.old)} to ${String(res.data.change.new)}. ` +
          `${res.data.stale} downstream object${res.data.stale === 1 ? "" : "s"} marked stale.`,
      );
      setParamValue("");
      setParamReason("");
      await invalidateDswWorkspace(queryClient, projectId, workspace.id);
    } catch (error) {
      setParamError(describeDswError(error, { area: "params", projectId, datasetId: datasetInfo?.datasetId }));
    } finally {
      setSavingParam(false);
    }
  };

  const handleInlineErrorAction = (action: { kind: string }) => {
    if (action.kind === "choose_data") {
      onOpenAddData("library");
    } else if (action.kind === "open_seal") {
      onOpenSeal();
    } else if (action.kind === "retry") {
      void handleRerunChecks();
    }
  };

  const rowsCount = schema?.rows ?? datasetInfo?.rows ?? handoff?.dataset_version.rows ?? null;
  const colsCount = schema?.column_count ?? datasetInfo?.columns ?? handoff?.dataset_version.columns ?? null;
  const findingsCount = typeof surveyItem?.findings === "number" ? surveyItem.findings : null;
  const schemaColumns = schema?.columns ?? [];

  return (
    <div className="flex flex-col gap-4">
      {/* Row 1: Dataset & Hashes + Seal Decision */}
      <div className="grid min-w-0 items-start gap-4 xl:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
        {/* Dataset · Version · Hash / Source */}
        <Card>
          <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-2">
            <div className="flex min-w-0 flex-col gap-1">
              <CardTitle className="flex items-center gap-2 text-sm">
                <Database className="size-4 text-muted-foreground" aria-hidden="true" />
                Dataset & provenance hashes
              </CardTitle>
              <CardDescription>
                Immutable content hashes of Layer 0 (raw file) and Layer 1 (readable table). Raw rows never leave the
                backend.
              </CardDescription>
            </div>
            {canWrite && (
              <Button type="button" variant="outline" size="xs" onClick={() => onOpenAddData("library")}>
                Switch dataset
              </Button>
            )}
          </CardHeader>

          <CardContent className="flex flex-col gap-4">
            {(handoffLoading || datasetInfoLoading) && (
              <div className="flex flex-col gap-2" role="status" aria-label="Loading dataset provenance">
                <Skeleton className="h-5 w-48" />
                <Skeleton className="h-4 w-full" />
                <Skeleton className="h-4 w-5/6" />
                <Skeleton className="h-4 w-2/3" />
              </div>
            )}
            {!handoffLoading && !datasetInfoLoading && !checked && (
              <Empty className="border">
                <EmptyHeader>
                  <EmptyTitle>No dataset version loaded</EmptyTitle>
                  <EmptyDescription>Choose a project dataset version to run intake checks.</EmptyDescription>
                </EmptyHeader>
                {canWrite && (
                  <Button type="button" size="sm" onClick={() => onOpenAddData("library")}>
                    Load dataset
                  </Button>
                )}
              </Empty>
            )}
            {!handoffLoading && !datasetInfoLoading && checked && (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-muted/40 px-3 py-2.5">
                  <div className="flex min-w-0 flex-col gap-0.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="truncate font-semibold text-foreground text-sm">
                        {datasetInfo?.datasetName ?? datasetInfo?.filename ?? "Workspace dataset"}
                      </span>
                      {datasetInfo?.versionNumber !== null && datasetInfo?.versionNumber !== undefined && (
                        <Badge variant="secondary" className="font-mono text-[11px]">
                          v{datasetInfo.versionNumber}
                        </Badge>
                      )}
                      {datasetInfo?.sourceType && (
                        <Badge variant="outline" className="capitalize">
                          {datasetInfo.sourceType}
                        </Badge>
                      )}
                    </div>
                    <span className="text-muted-foreground text-xs">
                      {[
                        datasetInfo?.filename,
                        rowsCount !== null ? `${numFmt.format(rowsCount)} rows` : null,
                        colsCount !== null ? `${numFmt.format(colsCount)} columns` : null,
                        handoff?.suite_version ? `Suite v${handoff.suite_version}` : null,
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </span>
                  </div>

                  {datasetInfo?.datasetId && (
                    <Button asChild variant="ghost" size="xs">
                      <Link href={datasetDetailHref(projectId, datasetInfo.datasetId)}>
                        Dataset
                        <ExternalLink data-icon="inline-end" />
                      </Link>
                    </Button>
                  )}
                </div>

                <div className="flex flex-col divide-y rounded-lg border px-3 py-1">
                  <HashRow label="Source" value={handoff?.dataset_version.source} />
                  <HashRow label="Layer 0 (raw SHA-256)" value={handoff?.dataset_version.raw_sha256} />
                  <HashRow label="Layer 1 (tier 1 SHA-256)" value={handoff?.dataset_version.tier1_sha256} />
                  <HashRow label="Layer 2 (tier 2 SHA-256)" value={handoff?.clean_version.tier2_sha256} />
                  <HashRow label="Recipe SHA-256" value={handoff?.clean_version.recipe_sha256} />
                </div>
              </>
            )}
          </CardContent>
        </Card>

        {/* Seal decision state */}
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-sm">
              {sealed ? (
                <Lock className="size-4 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
              ) : (
                <LockOpen className="size-4 text-amber-600 dark:text-amber-400" aria-hidden="true" />
              )}
              Confirmation seal decision
            </CardTitle>
            <CardDescription>
              Decide before looking at outcome relations whether to seal confirmation rows aside or proceed exploratory
              only.
            </CardDescription>
          </CardHeader>

          <CardContent className="flex flex-col gap-3">
            {!sealed ? (
              <>
                <Alert className="border-amber-500/35 bg-amber-500/10">
                  <ShieldAlert className="text-amber-700 dark:text-amber-300" />
                  <AlertTitle className="text-amber-950 dark:text-amber-100">Seal decision needed</AlertTitle>
                  <AlertDescription className="text-amber-900/90 text-xs dark:text-amber-200/90">
                    Outcome-dependent checks and Phase 6 outcome charts stay locked until you seal confirmation rows (or
                    explicitly choose exploratory-only with no holdout).
                  </AlertDescription>
                </Alert>

                <div className="flex flex-wrap items-center gap-2">
                  <Button type="button" size="sm" disabled={!canWrite || !checked} onClick={onOpenSeal}>
                    <Lock data-icon="inline-start" />
                    Decide seal
                  </Button>
                  {!canWrite && (
                    <span className="text-muted-foreground text-xs">Write access required to apply a seal.</span>
                  )}
                </div>
              </>
            ) : (
              <div className="flex flex-col gap-2.5">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge
                    variant="outline"
                    className={
                      exploratoryOnly
                        ? "border-amber-600/30 bg-amber-500/15 text-amber-900 dark:text-amber-200"
                        : "border-emerald-600/30 bg-emerald-500/15 text-emerald-900 dark:text-emerald-200"
                    }
                  >
                    {exploratoryOnly ? "Exploratory only · no holdout" : "Confirmation rows sealed"}
                  </Badge>
                  {progress.readiness && (
                    <Badge variant="secondary" className="capitalize">
                      Readiness: {progress.readiness.level}
                    </Badge>
                  )}
                </div>

                {sealConstraints.length > 0 && (
                  <ul className="flex flex-col gap-1.5 rounded-lg border bg-muted/30 p-3 text-xs">
                    {sealConstraints.map((constraint) => (
                      <li
                        key={`${constraint.kind}:${String(constraint.value ?? "")}`}
                        className="flex flex-col gap-0.5"
                      >
                        <span className="font-medium text-foreground">{constraint.rule}</span>
                        {typeof constraint.value === "string" && (
                          <code className="font-mono text-[11px] text-muted-foreground">{constraint.value}</code>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Row 2: Checks job + Outcome declaration */}
      <Card>
        <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-2">
          <div className="flex min-w-0 flex-col gap-1">
            <CardTitle className="text-sm">Check suite & outcome column</CardTitle>
            <CardDescription>
              Re-run the deterministic check suite on the loaded version or declare the outcome column before sealing.
            </CardDescription>
          </div>
          {canWrite && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={!platformVersionId || checksJob.isRunning}
              onClick={() => void handleRerunChecks()}
            >
              {checksJob.isRunning ? <Spinner data-icon="inline-start" /> : <RefreshCw data-icon="inline-start" />}
              {checksJob.isRunning ? "Running checks…" : "Re-run checks"}
            </Button>
          )}
        </CardHeader>

        <CardContent className="flex flex-col gap-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="flex flex-col gap-1 rounded-lg border bg-muted/25 px-3 py-2.5">
              <span className="text-muted-foreground text-xs">Outcome column</span>
              <span className="font-mono font-semibold text-foreground text-sm">
                {currentOutcome ?? "Not declared"}
              </span>
            </div>
            <div className="flex flex-col gap-1 rounded-lg border bg-muted/25 px-3 py-2.5">
              <span className="text-muted-foreground text-xs">Library findings</span>
              <span className="font-mono font-semibold text-foreground text-sm">
                {findingsCount !== null ? numFmt.format(findingsCount) : "—"}
              </span>
            </div>
            <div className="flex flex-col gap-1 rounded-lg border bg-muted/25 px-3 py-2.5">
              <span className="text-muted-foreground text-xs">Clean version</span>
              <span className="truncate font-mono text-foreground text-xs" title={progress.clean_version ?? undefined}>
                {progress.clean_version ?? "Not built"}
              </span>
            </div>
          </div>

          {checksJob.isRunning && (
            <div role="status" className="flex items-center gap-2 rounded-lg border bg-sky-500/10 px-3 py-2 text-xs">
              <Spinner />
              <span className="text-sky-900 dark:text-sky-200">
                Check job {checksJob.state.job?.id ? `(${checksJob.state.job.id.slice(0, 8)}…)` : ""} is{" "}
                {checksJob.state.phase === "submitting" ? "starting" : "running"}…
              </span>
            </div>
          )}

          {lastCheckResult && (
            <Alert className="border-emerald-500/35 bg-emerald-500/10">
              <CheckCircle2 className="text-emerald-700 dark:text-emerald-300" />
              <AlertTitle className="text-emerald-950 dark:text-emerald-100">Checks completed</AlertTitle>
              <AlertDescription className="text-emerald-900/90 text-xs dark:text-emerald-200/90">
                Found {numFmt.format(lastCheckResult.findings)} issues ({numFmt.format(lastCheckResult.skipped)}{" "}
                skipped, {numFmt.format(lastCheckResult.looks)} looks). Recommended seal:{" "}
                <strong className="font-mono">{lastCheckResult.recommendation.method}</strong> —{" "}
                {lastCheckResult.recommendation.reason}
              </AlertDescription>
            </Alert>
          )}

          {checksError && <StudioErrorAlert error={checksError} onAction={handleInlineErrorAction} />}

          {/* Declare outcome synchronously when not yet declared */}
          {!currentOutcome && checked && (
            <>
              <Separator />
              <div className="flex flex-col gap-3">
                <div className="flex flex-col gap-0.5">
                  <span className="font-medium text-foreground text-xs">Declare outcome column</span>
                  <span className="text-muted-foreground text-xs">
                    Sets the outcome immediately without re-running the full check suite (required before sealing).
                  </span>
                </div>

                {schemaLoading && <Skeleton className="h-8 w-64" />}
                {!schemaLoading && canWrite && (
                  <div className="flex flex-wrap items-end gap-2">
                    <Field className="min-w-52 flex-1 sm:max-w-xs">
                      <FieldLabel htmlFor="intake-outcome-select">Outcome column</FieldLabel>
                      <Select value={outcomeChoice} onValueChange={setOutcomeChoice} disabled={declaringOutcome}>
                        <SelectTrigger id="intake-outcome-select" className="w-full">
                          <SelectValue placeholder="Choose a column" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectGroup>
                            {schemaColumns.map((col) => (
                              <SelectItem key={col.name} value={col.name}>
                                <span className="font-mono">{col.name}</span>
                                <span className="text-muted-foreground text-xs">({col.type})</span>
                              </SelectItem>
                            ))}
                          </SelectGroup>
                        </SelectContent>
                      </Select>
                    </Field>
                    <Button
                      type="button"
                      size="sm"
                      disabled={!outcomeChoice || declaringOutcome}
                      onClick={() => void handleDeclareOutcome()}
                    >
                      {declaringOutcome && <Spinner data-icon="inline-start" />}
                      Declare outcome
                    </Button>
                  </div>
                )}
                {!schemaLoading && !canWrite && (
                  <p className="text-muted-foreground text-xs">Write access required to declare the outcome column.</p>
                )}

                {outcomeNotice && (
                  <p role="status" className="text-emerald-700 text-xs dark:text-emerald-300">
                    {outcomeNotice}
                  </p>
                )}
                {outcomeError && <StudioErrorAlert error={outcomeError} onAction={handleInlineErrorAction} />}
              </div>
            </>
          )}
        </CardContent>
      </Card>

      {/* Row 3: Phase transition & Open with purpose */}
      <div className="grid min-w-0 items-start gap-4 xl:grid-cols-2">
        {/* Phase transition (POST /phase) */}
        <Card>
          <CardHeader>
            <CardTitle className="text-sm">Phase status & transition</CardTitle>
            <CardDescription>
              Exit conditions checked by code for the current phase. Moving forward with unmet conditions records them
              as open limitations; moving back requires a reason.
            </CardDescription>
          </CardHeader>

          <CardContent className="flex flex-col gap-4">
            {currentBackendPhase && currentBackendPhase.exit.length > 0 && (
              <ul className="flex flex-col gap-1.5 rounded-lg border bg-muted/25 p-3 text-xs">
                {currentBackendPhase.exit.map((cond) => (
                  <li key={cond.key} className="flex items-start gap-2">
                    {cond.met ? (
                      <CheckCircle2 className="mt-0.5 size-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
                    ) : (
                      <Circle className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" />
                    )}
                    <span className={cond.met ? "text-foreground" : "text-muted-foreground"}>{cond.text}</span>
                  </li>
                ))}
              </ul>
            )}

            {canWrite ? (
              <FieldGroup>
                <Field>
                  <FieldLabel htmlFor="intake-next-phase">Move workspace phase to</FieldLabel>
                  <Select
                    value={targetPhaseKey}
                    onValueChange={(value) => setTargetPhaseKey(value as PhaseKey)}
                    disabled={movingPhase}
                  >
                    <SelectTrigger id="intake-next-phase" className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectGroup>
                        {WORKFLOW_PHASES.map((phase) => (
                          <SelectItem
                            key={phase.key}
                            value={phase.key}
                            disabled={phase.key === currentBackendPhase?.key}
                          >
                            {String(phase.number).padStart(2, "0")} · {phase.title}
                            {phase.key === currentBackendPhase?.key ? " (current)" : ""}
                          </SelectItem>
                        ))}
                      </SelectGroup>
                    </SelectContent>
                  </Select>
                </Field>

                <Field>
                  <FieldLabel htmlFor="intake-phase-summary">Summary of what was done</FieldLabel>
                  <Textarea
                    id="intake-phase-summary"
                    rows={2}
                    placeholder="e.g. Loaded dataset v1, verified hashes, and recorded seal decision."
                    value={phaseSummary}
                    onChange={(event) => setPhaseSummary(event.target.value)}
                    disabled={movingPhase}
                  />
                </Field>

                {isMovingBack && (
                  <Field>
                    <FieldLabel htmlFor="intake-phase-reason">Reason for returning to an earlier phase</FieldLabel>
                    <Input
                      id="intake-phase-reason"
                      placeholder="Required when moving backward"
                      value={phaseBackReason}
                      onChange={(event) => setPhaseBackReason(event.target.value)}
                      disabled={movingPhase}
                    />
                  </Field>
                )}

                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    type="button"
                    size="sm"
                    disabled={
                      !checked ||
                      movingPhase ||
                      !phaseSummary.trim() ||
                      targetPhaseKey === currentBackendPhase?.key ||
                      (isMovingBack && !phaseBackReason.trim())
                    }
                    onClick={() => void handleMovePhase()}
                  >
                    {movingPhase ? <Spinner data-icon="inline-start" /> : <ArrowRight data-icon="inline-start" />}
                    Record phase transition
                  </Button>
                </div>
              </FieldGroup>
            ) : (
              <p className="text-muted-foreground text-xs">Write access required to move workspace phases.</p>
            )}

            {phaseNotice && (
              <p role="status" className="text-emerald-700 text-xs dark:text-emerald-300">
                {phaseNotice}
              </p>
            )}
            {phaseError && <StudioErrorAlert error={phaseError} onAction={handleInlineErrorAction} />}
          </CardContent>
        </Card>

        {/* Open Workspace with Purpose (POST /data/open) */}
        <Card>
          <Collapsible open={openPurposeOpen} onOpenChange={setOpenPurposeOpen}>
            <CardHeader className="flex flex-row items-start justify-between gap-2">
              <div className="flex min-w-0 flex-col gap-1">
                <CardTitle className="flex items-center gap-2 text-sm">
                  <FolderOpen className="size-4 text-muted-foreground" aria-hidden="true" />
                  Open revision with study purpose
                </CardTitle>
                <CardDescription>
                  Commits recipe revision 1 from an <code className="font-mono">intake</code> or{" "}
                  <code className="font-mono">published</code> version (not raw uploads) to set readiness rules.
                </CardDescription>
              </div>
              <CollapsibleTrigger asChild>
                <Button type="button" variant="outline" size="xs">
                  {openPurposeOpen ? "Hide" : "Configure"}
                </Button>
              </CollapsibleTrigger>
            </CardHeader>

            <CollapsibleContent>
              <CardContent className="flex flex-col gap-3">
                {canWrite ? (
                  <FieldGroup>
                    <Field>
                      <FieldLabel htmlFor="intake-purpose-select">Study purpose</FieldLabel>
                      <Select
                        value={openPurpose}
                        onValueChange={(value) => setOpenPurpose(value as WorkspacePurpose)}
                        disabled={openingWorkspace}
                      >
                        <SelectTrigger id="intake-purpose-select" className="w-full">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectGroup>
                            {PURPOSE_OPTIONS.map((option) => (
                              <SelectItem key={option.value} value={option.value}>
                                {option.label}
                              </SelectItem>
                            ))}
                          </SelectGroup>
                        </SelectContent>
                      </Select>
                      <FieldDescription>
                        {PURPOSE_OPTIONS.find((item) => item.value === openPurpose)?.hint}
                      </FieldDescription>
                    </Field>

                    {schemaColumns.length > 0 && !currentOutcome && (
                      <Field>
                        <FieldLabel htmlFor="intake-open-outcome">Outcome column (optional)</FieldLabel>
                        <Select value={openOutcome} onValueChange={setOpenOutcome} disabled={openingWorkspace}>
                          <SelectTrigger id="intake-open-outcome" className="w-full">
                            <SelectValue placeholder="None selected" />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectGroup>
                              {schemaColumns.map((col) => (
                                <SelectItem key={col.name} value={col.name}>
                                  {col.name}
                                </SelectItem>
                              ))}
                            </SelectGroup>
                          </SelectContent>
                        </Select>
                      </Field>
                    )}

                    <div>
                      <Button
                        type="button"
                        size="sm"
                        disabled={!platformVersionId || openingWorkspace}
                        onClick={() => void handleOpenWithPurpose()}
                      >
                        {openingWorkspace && <Spinner data-icon="inline-start" />}
                        Open revision 1
                      </Button>
                    </div>
                  </FieldGroup>
                ) : (
                  <p className="text-muted-foreground text-xs">
                    Write access required to open a workspace revision with a study purpose.
                  </p>
                )}

                {openedResult && (
                  <Alert className="border-emerald-500/35 bg-emerald-500/10">
                    <CheckCircle2 className="text-emerald-700 dark:text-emerald-300" />
                    <AlertTitle>Revision {openedResult.revision.number} opened</AlertTitle>
                    <AlertDescription className="flex flex-col gap-1 text-xs">
                      <span>
                        Purpose: <strong className="font-mono">{openedResult.revision.purpose}</strong> · Claim level:{" "}
                        <strong className="capitalize">{openedResult.claim_level}</strong>
                      </span>
                      {openedResult.seal_suggestion && <span>{openedResult.seal_suggestion.reason}</span>}
                      {openedResult.warnings.map((warning) => (
                        <span key={warning.code} className="text-amber-800 dark:text-amber-300">
                          {warning.message}
                          {warning.reason ? ` (${warning.reason})` : ""}
                        </span>
                      ))}
                    </AlertDescription>
                  </Alert>
                )}

                {openError && <StudioErrorAlert error={openError} onAction={handleInlineErrorAction} />}
              </CardContent>
            </CollapsibleContent>
          </Collapsible>
        </Card>
      </div>

      {/* Row 4: Workspace Thresholds (GET/POST /params) */}
      <Card>
        <Collapsible open={paramsOpen} onOpenChange={setParamsOpen}>
          <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-2">
            <div className="flex min-w-0 flex-col gap-1">
              <CardTitle className="flex items-center gap-2 text-sm">
                <SlidersHorizontal className="size-4 text-muted-foreground" aria-hidden="true" />
                Check suite thresholds & integrity bounds
                {paramsQuery.data && paramsQuery.data.changes.length > 0 && (
                  <Badge variant="secondary">{paramsQuery.data.changes.length} modified</Badge>
                )}
              </CardTitle>
              <CardDescription>
                Workspace-level thresholds with immutable integrity bounds enforced in code. Changing a threshold marks
                prior findings stale without silently re-running them.
              </CardDescription>
            </div>
            <CollapsibleTrigger asChild>
              <Button type="button" variant="outline" size="xs">
                {paramsOpen ? "Hide thresholds" : "Inspect thresholds"}
              </Button>
            </CollapsibleTrigger>
          </CardHeader>

          <CollapsibleContent>
            <CardContent className="flex flex-col gap-4">
              {paramsQuery.isPending && (
                <div className="flex flex-col gap-2" role="status" aria-label="Loading workspace thresholds">
                  <Skeleton className="h-8 w-full" />
                  <Skeleton className="h-24 w-full" />
                </div>
              )}
              {!paramsQuery.isPending && paramsQuery.isError && (
                <StudioErrorAlert
                  error={describeDswError(paramsQuery.error, {
                    area: "params",
                    projectId,
                    datasetId: datasetInfo?.datasetId,
                  })}
                />
              )}
              {!paramsQuery.isPending && !paramsQuery.isError && paramsQuery.data && (
                <>
                  {/* Integrity bounds summary */}
                  <div className="flex flex-wrap items-center gap-2 rounded-lg border bg-muted/30 px-3 py-2 text-xs">
                    <span className="font-medium text-foreground">Fixed integrity bounds:</span>
                    {Object.entries(paramsQuery.data.integrity).map(([field, bound]) => (
                      <Badge key={field} variant="outline" className="font-mono text-[11px]">
                        {field} {bound.side === "min" ? "≥" : "≤"} {bound.limit}
                      </Badge>
                    ))}
                  </div>

                  {/* Threshold list with search */}
                  <div className="flex flex-col gap-2">
                    <div className="relative max-w-sm">
                      <Search
                        className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground"
                        aria-hidden="true"
                      />
                      <Input
                        value={paramSearch}
                        onChange={(event) => setParamSearch(event.target.value)}
                        placeholder="Filter thresholds (e.g. min_cell, missing, outlier)…"
                        aria-label="Filter thresholds"
                        className="pl-8 text-xs"
                      />
                    </div>

                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                      {displayedParamKeys.map((field) => {
                        const value = paramsQuery.data.params[field];
                        const bound = paramsQuery.data.integrity[field];
                        return (
                          <button
                            key={field}
                            type="button"
                            onClick={() => {
                              setSelectedParamField(field);
                              setParamValue(String(value ?? ""));
                            }}
                            className="flex items-center justify-between gap-2 rounded-lg border bg-card px-3 py-2 text-left text-xs transition-colors hover:bg-muted/50"
                          >
                            <span className="min-w-0 truncate font-mono text-foreground" title={field}>
                              {field}
                            </span>
                            <span className="flex shrink-0 items-center gap-1.5 font-mono text-muted-foreground">
                              <span>{String(value)}</span>
                              {bound && (
                                <span className="text-[10px] text-amber-700 dark:text-amber-300">
                                  ({bound.side === "min" ? "≥" : "≤"}
                                  {bound.limit})
                                </span>
                              )}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Writer-only threshold editor */}
                  {canWrite && (
                    <>
                      <Separator />
                      <FieldGroup>
                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                          <Field>
                            <FieldLabel htmlFor="param-field-select">Threshold field</FieldLabel>
                            <Select
                              value={selectedParamField}
                              onValueChange={(field) => {
                                setSelectedParamField(field);
                                setParamValue(String(paramsQuery.data.params[field] ?? ""));
                              }}
                              disabled={savingParam}
                            >
                              <SelectTrigger id="param-field-select" className="w-full font-mono text-xs">
                                <SelectValue />
                              </SelectTrigger>
                              <SelectContent>
                                <SelectGroup>
                                  {editableParamKeys.map((field) => (
                                    <SelectItem key={field} value={field} className="font-mono text-xs">
                                      {field}
                                    </SelectItem>
                                  ))}
                                </SelectGroup>
                              </SelectContent>
                            </Select>
                          </Field>

                          <Field>
                            <FieldLabel htmlFor="param-value-input">New value</FieldLabel>
                            <Input
                              id="param-value-input"
                              value={paramValue}
                              onChange={(event) => setParamValue(event.target.value)}
                              placeholder={String(paramsQuery.data.params[selectedParamField] ?? "")}
                              disabled={savingParam}
                            />
                          </Field>

                          <Field>
                            <FieldLabel htmlFor="param-reason-input">Reason (required)</FieldLabel>
                            <Input
                              id="param-reason-input"
                              value={paramReason}
                              onChange={(event) => setParamReason(event.target.value)}
                              placeholder="Why this threshold fits the study"
                              disabled={savingParam}
                            />
                          </Field>
                        </div>

                        <div>
                          <Button
                            type="button"
                            size="sm"
                            disabled={savingParam || !paramValue.trim() || !paramReason.trim()}
                            onClick={() => void handleSaveParam()}
                          >
                            {savingParam && <Spinner data-icon="inline-start" />}
                            Save threshold change
                          </Button>
                        </div>
                      </FieldGroup>
                    </>
                  )}

                  {paramNotice && (
                    <p role="status" className="text-emerald-700 text-xs dark:text-emerald-300">
                      {paramNotice}
                    </p>
                  )}
                  {paramError && <StudioErrorAlert error={paramError} />}

                  {/* Audit log of previous threshold changes */}
                  {paramsQuery.data.changes.length > 0 && (
                    <div className="flex flex-col gap-1.5">
                      <span className="font-medium text-foreground text-xs">Recorded threshold changes</span>
                      <ul className="flex flex-col divide-y rounded-lg border text-xs">
                        {paramsQuery.data.changes.map((change) => (
                          <li key={change.id} className="flex flex-wrap items-baseline justify-between gap-2 px-3 py-2">
                            <span className="font-mono text-foreground">
                              #{change.number} {change.field}: {String(change.old)} → {String(change.new)}
                            </span>
                            <span className="text-muted-foreground">{change.reason}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </>
              )}
            </CardContent>
          </CollapsibleContent>
        </Collapsible>
      </Card>
    </div>
  );
}
