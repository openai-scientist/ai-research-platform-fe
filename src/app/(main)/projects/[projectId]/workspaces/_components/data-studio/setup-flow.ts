"use client";

import { useMemo, useRef, useState } from "react";

import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

import { isDataRunMismatch, useDataRunScope } from "@/hooks/use-data-run-scope";
import {
  dataHandoffKey,
  dataProgressKey,
  dataSchemaKey,
  useDictionaryQuery,
  useWorkspaceSchemaQuery,
} from "@/hooks/use-data-studio";
import { invalidateDswWorkspace } from "@/hooks/use-dsw-workflow";
import { fetchDataAsk, formatJobErrorMessage, jobErrorCode, type SealMethod } from "@/lib/api/services/fetch-data-ask";
import type { DatasetItem } from "@/lib/api/services/fetch-datasets";
import { ApiError } from "@/types/api";

import type { LoadWorkspaceSelection } from "./add-data-dialog";
import { describeStudioError } from "./data-studio-errors";
import { SEAL_METHOD_OPTIONS } from "./seal-dialog";
import type { ColumnLike, Strategy } from "./setup-adapter";
import { selectionOf } from "./setup-dataset-step";
import { deriveSealHoverPreview } from "./sheet/sheet-model";
import type { useWorkspaceDataset } from "./use-workspace-dataset";
import { inheritSeal, rememberSeal, type SetupNote, saveSetupNote } from "./workspace-adapter";
import type { WorkspaceSummary } from "./workspace-model";

export interface SealedInfo {
  at: string;
  note: SetupNote;
  inheritedFrom: string | null;
}

/**
 * Everything the setup screen shares: the step, the decisions made so far and the calls that make them. The wizard,
 * the preview, the contract in the explorer and Steward's notes all read this one object.
 */
export function useSetupFlow({
  projectId,
  summary,
  others,
  dataset,
  onSealed,
}: {
  projectId: string;
  summary: WorkspaceSummary;
  others: readonly WorkspaceSummary[];
  dataset: ReturnType<typeof useWorkspaceDataset>;
  onSealed: () => void;
}) {
  const getDataRunId = useDataRunScope();
  const workspaceId = summary.home.id;
  const queryClient = useQueryClient();
  const [step, setStep] = useState<0 | 1 | 2 | 3 | 4>(summary.checked ? 4 : 0);
  const [choice, setChoice] = useState<DatasetItem | null>(null);
  const [picked, setPicked] = useState<LoadWorkspaceSelection | null>(null);
  const [checking, setChecking] = useState(false);
  const [checkStage, setCheckStage] = useState<"submitting" | "running" | "sealing" | "refreshing" | null>(null);
  const [checksComplete, setChecksComplete] = useState(summary.checked);
  const [readErrors, setReadErrors] = useState<number | null>(null);
  const [purpose, setPurpose] = useState("");
  const [outcome, setOutcome] = useState("");
  const [intent, setIntent] = useState<"explore" | "predict">("predict");
  const [intentChosen, setIntentChosen] = useState(true);
  const [strategy, setStrategy] = useState<Strategy>("random");
  const [confirmations, setConfirmations] = useState<Record<string, string>>({});
  const [holdout, setHoldout] = useState("20");
  const [splitColumn, setSplitColumn] = useState("");
  const [locks, setLocks] = useState<string[]>([]);
  const [locksInitialized, setLocksInitialized] = useState(false);
  const [sealing, setSealing] = useState(false);
  const [sealed, setSealed] = useState<SealedInfo | null>(null);
  const abort = useRef<AbortController | null>(null);
  const completedCheck = useRef<string | null>(null);
  const checkingLock = useRef(false);

  const versionId = picked?.versionId ?? choice?.latest_version?.id ?? summary.versionId ?? null;
  const schema = useWorkspaceSchemaQuery(
    projectId,
    workspaceId,
    picked?.versionId ?? summary.versionId,
    checksComplete,
  );
  const dictionary = useDictionaryQuery(projectId, workspaceId, checksComplete);
  const datasetName = picked?.datasetName ?? choice?.name ?? dataset.info?.datasetName ?? null;

  const columns: ColumnLike[] = useMemo(() => {
    const missing = new Map((dictionary.data ?? []).map((c) => [c.name, c.missing]));
    if (checksComplete && schema.data?.columns.length) {
      return schema.data.columns.map((c) => ({
        name: c.name,
        type: c.type ?? null,
        missing: missing.get(c.name) ?? null,
      }));
    }
    return (picked?.columnNames ?? choice?.latest_version?.column_names ?? []).map((name) => ({
      name,
      type: null,
      missing: null,
    }));
  }, [schema.data, dictionary.data, choice, picked, checksComplete]);
  const rows =
    (checksComplete ? schema.data?.rows : null) ??
    picked?.rowCount ??
    choice?.latest_version?.row_count ??
    summary.rows ??
    null;

  const sealedElsewhere = others.find(
    (o) => o.home.id !== workspaceId && o.sealed && versionId !== null && o.versionId === versionId,
  );
  const usedBy = others.filter((o) => o.home.id !== workspaceId && versionId !== null && o.versionId === versionId);

  const method: SealMethod = strategy === "group" ? "by_group" : strategy === "time" ? "by_time" : "random";
  const methodMeta = SEAL_METHOD_OPTIONS.find((item) => item.value === method) ?? SEAL_METHOD_OPTIONS[0];
  const fraction = Number(holdout) / 100;
  const validFraction = Number.isFinite(fraction) && fraction > 0 && fraction <= 0.5;
  const split = deriveSealHoverPreview(rows, method, fraction);
  const canSeal =
    validFraction &&
    Boolean(outcome) &&
    (!methodMeta.needsColumn || Boolean(splitColumn)) &&
    strategy !== "stratified" &&
    !sealing;

  const refresh = async (selectedVersion: string) => {
    await Promise.all([
      invalidateDswWorkspace(queryClient, projectId, workspaceId),
      queryClient.invalidateQueries({ queryKey: dataProgressKey(projectId, workspaceId) }),
      queryClient.invalidateQueries({ queryKey: dataHandoffKey(projectId, workspaceId) }),
      queryClient.invalidateQueries({ queryKey: dataSchemaKey(projectId, workspaceId, selectedVersion) }),
    ]);
  };

  const selectDataset = (selection: LoadWorkspaceSelection, item: DatasetItem | null = null) => {
    if (versionId !== selection.versionId) {
      abort.current?.abort();
      checkingLock.current = false;
      setChecking(false);
      setCheckStage(null);
      setChecksComplete(false);
      completedCheck.current = null;
      setReadErrors(null);
      setOutcome(selection.outcome ?? "");
      setIntent("predict");
      setIntentChosen(true);
      setConfirmations({});
      setLocks([]);
      setLocksInitialized(false);
      setStrategy("random");
      setSplitColumn("");
    } else if (selection.outcome && selection.outcome !== outcome) {
      setOutcome(selection.outcome);
      setIntent("predict");
      setLocks([]);
      setLocksInitialized(false);
    }
    setChoice(item);
    setPicked(selection);
  };

  const runChecks = async (selection: LoadWorkspaceSelection) => {
    if (checkingLock.current) return;
    const checkKey = JSON.stringify([selection.versionId, outcome]);
    if (completedCheck.current === checkKey && checksComplete) {
      setStep(4);
      return;
    }
    abort.current?.abort();
    const controller = new AbortController();
    abort.current = controller;
    checkingLock.current = true;
    setPicked(selection);
    setChecksComplete(false);
    setChecking(true);
    setCheckStage("submitting");
    setStep(2);
    try {
      const { data: job } = await fetchDataAsk.runChecks(
        projectId,
        workspaceId,
        {
          dataset_version_id: selection.versionId,
          outcome: outcome || null,
        },
        controller.signal,
        getDataRunId(projectId, workspaceId),
      );
      setCheckStage("running");
      const finished = await fetchDataAsk.waitForJob(projectId, workspaceId, job.id, controller.signal);
      if (finished.status === "failed") {
        throw new ApiError(409, jobErrorCode(finished) ?? "CHECKS_FAILED", formatJobErrorMessage(finished, "Checks"));
      }
      rememberSeal(projectId, workspaceId, selection.versionId, finished.result);
      const result = finished.result as { read_errors?: unknown } | null | undefined;
      setReadErrors(typeof result?.read_errors === "number" ? result.read_errors : null);
      setCheckStage("refreshing");
      await refresh(selection.versionId);
      setChecksComplete(true);
      completedCheck.current = checkKey;
      setStep(4);
    } catch (error) {
      if (isDataRunMismatch(error)) return;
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
      setStep(1);
    } finally {
      if (abort.current === controller) {
        checkingLock.current = false;
        setChecking(false);
        setCheckStage(null);
      }
    }
  };

  const cancelChecks = () => {
    abort.current?.abort();
    checkingLock.current = false;
    setChecking(false);
    setCheckStage(null);
    setStep(0);
  };

  const finish = async (note: SetupNote, inheritedFrom: string | null) => {
    await refresh(versionId ?? "");
    setSealed({ at: note.lockedAt ?? new Date().toISOString(), note, inheritedFrom });
    onSealed();
  };

  const confirmSeal = async () => {
    if (!canSeal) return;
    setSealing(true);
    setCheckStage("sealing");
    try {
      if (outcome)
        await fetchDataAsk.declareOutcome(projectId, workspaceId, outcome, getDataRunId(projectId, workspaceId));
      const { data: job } = await fetchDataAsk.seal(
        projectId,
        workspaceId,
        {
          method,
          fraction,
          columns: splitColumn ? [splitColumn] : [],
        },
        getDataRunId(projectId, workspaceId),
      );
      const done = await fetchDataAsk.waitForJob(projectId, workspaceId, job.id, new AbortController().signal);
      if (done.status === "failed") {
        throw new ApiError(409, jobErrorCode(done) ?? "SEAL_FAILED", formatJobErrorMessage(done, "Seal"));
      }
      rememberSeal(projectId, workspaceId, versionId, done.result);
      const note: SetupNote = {
        purpose: purpose.trim(),
        outcome: outcome || null,
        method,
        fraction,
        locks,
        splitColumn: splitColumn || null,
        lockedAt: new Date().toISOString(),
      };
      saveSetupNote(projectId, workspaceId, note);
      toast.success("Workspace sealed", { description: summary.name });
      await finish(note, null);
    } catch (error) {
      if (isDataRunMismatch(error)) return;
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
      setCheckStage(null);
    }
  };

  /** Single-click Predict completion: runs checks if needed, then seals and unlocks Phase 3-9. */
  const checkAndSeal = async (selection: LoadWorkspaceSelection) => {
    if (checkingLock.current || sealing) return;
    const sameCheckedVersion =
      checksComplete && (summary.versionId === selection.versionId || completedCheck.current !== null);
    if (sameCheckedVersion) {
      if (sealedElsewhere) {
        await confirmInherited();
      } else {
        await confirmSeal();
      }
      return;
    }
    await runChecks(selection);
    if (completedCheck.current) {
      if (sealedElsewhere) {
        await confirmInherited();
      } else {
        await confirmSeal();
      }
    }
  };

  const confirmInherited = async () => {
    if (!sealedElsewhere) return;
    inheritSeal(projectId, workspaceId, { id: sealedElsewhere.home.id, name: sealedElsewhere.name });
    const note: SetupNote = {
      purpose: purpose.trim(),
      outcome: null,
      method: null,
      fraction: null,
      locks,
      lockedAt: new Date().toISOString(),
    };
    saveSetupNote(projectId, workspaceId, note);
    toast.success("Seal inherited", { description: `From ${sealedElsewhere.name}` });
    await finish(note, sealedElsewhere.name);
  };

  return {
    step,
    setStep,
    choice,
    setChoice,
    picked,
    setPicked,
    selectDataset,
    checking,
    checkStage,
    cancelChecks,
    checksComplete,
    invalidateChecks: () => {
      completedCheck.current = null;
      setChecksComplete(false);
    },
    profileLoading: checksComplete && (schema.isPending || dictionary.isPending),
    readErrors,
    purpose,
    setPurpose,
    outcome,
    setOutcome,
    intent,
    setIntent,
    intentChosen,
    setIntentChosen,
    method,
    strategy,
    setStrategy,
    confirmations,
    setConfirmations,
    holdout,
    setHoldout,
    splitColumn,
    setSplitColumn,
    locks,
    setLocks,
    locksInitialized,
    setLocksInitialized,
    sealing,
    sealed,
    versionId,
    columns,
    rows,
    datasetName,
    sealedElsewhere,
    usedBy,
    methodMeta,
    fraction,
    validFraction,
    split,
    canSeal,
    runChecks,
    checkAndSeal,
    confirmSeal,
    confirmInherited,
    selectionOf,
  };
}

export type SetupFlow = ReturnType<typeof useSetupFlow>;
