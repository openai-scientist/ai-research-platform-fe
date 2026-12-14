"use client";

import { useMemo, useRef, useState } from "react";

import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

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
import type { ColumnLike, StewardNote } from "./setup-adapter";
import { selectionOf } from "./setup-choose-step";
import { deriveSealHoverPreview } from "./sheet/sheet-model";
import type { useWorkspaceDataset } from "./use-workspace-dataset";
import { inheritSeal, type SetupNote, saveSetupNote } from "./workspace-adapter";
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
  const workspaceId = summary.home.id;
  const queryClient = useQueryClient();
  const [step, setStep] = useState<0 | 1 | 2>(summary.checked ? 1 : 0);
  const [choice, setChoice] = useState<DatasetItem | null>(null);
  const [picked, setPicked] = useState<LoadWorkspaceSelection | null>(null);
  const [checking, setChecking] = useState(false);
  const [progress, setProgress] = useState(0);
  const [readErrors, setReadErrors] = useState<number | null>(null);
  const [purpose, setPurpose] = useState("");
  const [outcome, setOutcome] = useState("");
  const [method, setMethod] = useState<SealMethod>("random");
  const [holdout, setHoldout] = useState("20");
  const [splitColumn, setSplitColumn] = useState("");
  const [locks, setLocks] = useState<string[]>([]);
  const [sealing, setSealing] = useState(false);
  const [sealed, setSealed] = useState<SealedInfo | null>(null);
  const abort = useRef<AbortController | null>(null);

  const versionId = picked?.versionId ?? summary.versionId ?? choice?.latest_version?.id ?? null;
  const schema = useWorkspaceSchemaQuery(
    projectId,
    workspaceId,
    picked?.versionId ?? summary.versionId,
    summary.checked,
  );
  const dictionary = useDictionaryQuery(projectId, workspaceId, summary.checked);
  const datasetName = picked?.datasetName ?? dataset.info?.datasetName ?? choice?.name ?? null;

  const columns: ColumnLike[] = useMemo(() => {
    const missing = new Map((dictionary.data ?? []).map((c) => [c.name, c.missing]));
    if (schema.data?.columns.length) {
      return schema.data.columns.map((c) => ({
        name: c.name,
        type: c.type ?? null,
        missing: missing.get(c.name) ?? null,
      }));
    }
    return (choice?.latest_version?.column_names ?? []).map((name) => ({ name, type: null, missing: null }));
  }, [schema.data, dictionary.data, choice]);
  const rows = schema.data?.rows ?? summary.rows ?? picked?.rowCount ?? choice?.latest_version?.row_count ?? null;

  const sealedElsewhere = others.find(
    (o) => o.home.id !== workspaceId && o.sealed && versionId !== null && o.versionId === versionId,
  );
  const usedBy = others.filter((o) => o.home.id !== workspaceId && versionId !== null && o.versionId === versionId);

  const methodMeta = SEAL_METHOD_OPTIONS.find((item) => item.value === method) ?? SEAL_METHOD_OPTIONS[0];
  const fraction = method === "none" ? 0 : Number(holdout) / 100;
  const validFraction = method === "none" || (Number.isFinite(fraction) && fraction > 0 && fraction <= 0.5);
  const split = deriveSealHoverPreview(rows, method, fraction);
  const canSeal = Boolean(outcome) && validFraction && (!methodMeta.needsColumn || Boolean(splitColumn)) && !sealing;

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

  const finish = async (note: SetupNote, inheritedFrom: string | null) => {
    await refresh(versionId ?? "");
    setSealed({ at: note.lockedAt ?? new Date().toISOString(), note, inheritedFrom });
    onSealed();
  };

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
      const done = await fetchDataAsk.waitForJob(projectId, workspaceId, job.id, new AbortController().signal);
      if (done.status === "failed") {
        throw new ApiError(409, jobErrorCode(done) ?? "SEAL_FAILED", formatJobErrorMessage(done, "Seal"));
      }
      const note: SetupNote = {
        purpose: purpose.trim(),
        outcome,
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

  /** Applies a Steward note to the form. */
  const apply = (note: StewardNote) => {
    const action = note.apply;
    if (!action) return;
    if (action.kind === "outcome") setOutcome(action.value);
    else if (action.kind === "split") {
      setMethod(action.value as SealMethod);
      setSplitColumn(action.column ?? "");
    } else if (action.kind === "stratify") setMethod("random");
    else setLocks((current) => (current.includes(action.value) ? current : [...current, action.value]));
  };

  return {
    step,
    setStep,
    choice,
    setChoice,
    picked,
    setPicked,
    checking,
    progress,
    readErrors,
    purpose,
    setPurpose,
    outcome,
    setOutcome,
    method,
    setMethod,
    holdout,
    setHoldout,
    splitColumn,
    setSplitColumn,
    locks,
    setLocks,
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
    confirmSeal,
    confirmInherited,
    apply,
    selectionOf,
  };
}

export type SetupFlow = ReturnType<typeof useSetupFlow>;
