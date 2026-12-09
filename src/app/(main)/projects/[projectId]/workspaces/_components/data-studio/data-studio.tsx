"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";

import { useQueryClient } from "@tanstack/react-query";
import { cn } from "cn";
import { AlertCircle, Check, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import {
  dataHandoffKey,
  dataProgressKey,
  dataSchemaKey,
  isDatasetFileMissingError,
  threadsKey,
  useDataHandoffQuery,
  useDataProgressQuery,
  useThreadQuery,
  useThreadsQuery,
  useWorkspaceDatasetInfo,
  useWorkspaceSchemaQuery,
} from "@/hooks/use-data-studio";
import { invalidateDswWorkspace, useDswHandoffQuery, useDswProgressQuery } from "@/hooks/use-dsw-workflow";
import { type DataJob, fetchDataAsk, formatJobErrorMessage, jobErrorCode } from "@/lib/api/services/fetch-data-ask";
import { type DataStep, fetchDataThreads } from "@/lib/api/services/fetch-data-threads";
import type { ProjectItem } from "@/lib/api/services/fetch-project";
import type { ProjectWorkspace } from "@/lib/api/services/fetch-workspaces";
import { ApiError } from "@/types/api";

import { AddDataDialog, type AddDataTab, type LoadWorkspaceSelection } from "./add-data-dialog";
import { affectTheme } from "./affect-theme";
import {
  datasetDetailHref,
  datasetsListHref,
  describeStudioError,
  type StudioErrorAction,
  type StudioInlineError,
} from "./data-studio-errors";
import { SealDialog } from "./seal-dialog";
import { StepResult } from "./step-result";
import { StudioComposer } from "./studio-composer";
import { StudioErrorAlert } from "./studio-error-alert";
import { StudioHeader } from "./studio-header";
import {
  buildFollowUpSuggestions,
  buildTableSuggestions,
  buildThreadChain,
  deriveComposerReason,
  deriveSealControl,
  deriveStudioPhase,
  deriveStudioStatus,
  formatSourceReadLabel,
  isStudioBroken,
  stepTitle,
} from "./studio-model";
import { type PendingStep, ThreadRail } from "./thread-rail";
import { canFollowUpStep, resolveFollowUpStep } from "./thread-tree";
import { defaultWorkflowPhase } from "./workflow/phase-status";
import type { StudioMode, WorkflowPhaseNumber } from "./workflow/types";
import { WorkflowShell } from "./workflow/workflow-shell";
import {
  buildStudioSearchParams,
  parseStudioMode,
  parseWorkflowPhase,
  readWorkspaceModePreference,
  resolveStudioMode,
  writeWorkspaceModePreference,
} from "./workflow/workflow-url";

const CHECK_ITEMS: { key: string; title: string }[] = [
  { key: "read", title: "Reading the file" },
  { key: "types", title: "Columns and types" },
  { key: "missing", title: "Missing values" },
  { key: "duplicates", title: "Duplicate rows" },
];

const EMPTY_SOURCES: { key: AddDataTab; tag: string; title: string; text: string }[] = [
  {
    key: "library",
    tag: "DS",
    title: "Project datasets",
    text: "Use a dataset already in this project.",
  },
  {
    key: "upload",
    tag: "UP",
    title: "Upload a file",
    text: "CSV or Excel; saved to the project too.",
  },
  {
    key: "connection",
    tag: "DB",
    title: "From a connection",
    text: "Google Sheets, BigQuery, PostgreSQL, MySQL.",
  },
];

export function DataStudioSkeleton() {
  return (
    <div role="status" className="flex min-h-0 flex-1 flex-col bg-background" aria-label="Loading data studio">
      <div className="flex h-11 shrink-0 items-center gap-3 border-b px-3">
        <Skeleton className="h-7 w-28" />
        <Skeleton className="h-6 w-20" />
        <Skeleton className="h-5 w-40" />
        <Skeleton className="ml-auto h-6 w-20 rounded-full" />
      </div>
      <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
        <div className="flex flex-1 flex-col gap-4 bg-muted/30 p-6">
          <Skeleton className="h-8 w-56" />
          <Skeleton className="h-64 w-full rounded-xl" />
        </div>
        <div className="flex w-full flex-col gap-3 border-t p-3.5 lg:w-[24.5rem] lg:border-t-0 lg:border-l">
          <Skeleton className="h-8 w-full rounded-lg" />
          <Skeleton className="h-9 w-full rounded-md" />
          <Skeleton className="h-24 w-full flex-1 rounded-lg" />
          <Skeleton className="h-20 w-full rounded-xl" />
        </div>
      </div>
    </div>
  );
}

/**
 * Two-pane Data studio: wide Result area on the left (tabs, chart, table / rows-hidden notice),
 * Data Formulator thread rail + follow-ups + pinned composer on the right, header with Seal button
 * and optional Full-screen toggle, and a source info Popover on the thread source node.
 */
export function DataStudio({
  project,
  userId,
  workspace,
  workspaces,
  canWrite,
  fullScreen,
  onToggleFullScreen,
  onNewDataWorkspace,
}: {
  project: ProjectItem;
  userId: string;
  workspace: ProjectWorkspace;
  workspaces: readonly ProjectWorkspace[];
  canWrite: boolean;
  fullScreen: boolean;
  onToggleFullScreen: () => void;
  onNewDataWorkspace: () => void;
}) {
  const projectId = project.id;
  const queryClient = useQueryClient();
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const progress = useDataProgressQuery(projectId, workspace.id);
  const progressBroken = isDatasetFileMissingError(progress.error);
  const checked = progress.data?.checked ?? false;
  const sealed = progress.data?.sealed ?? false;

  const dswProgress = useDswProgressQuery(projectId, workspace.id, true);
  const dswHandoff = useDswHandoffQuery(projectId, workspace.id, checked && !progressBroken);

  const handoff = useDataHandoffQuery(projectId, workspace.id, checked && !progressBroken);
  const datasetInfo = useWorkspaceDatasetInfo(projectId, handoff.data, checked && !progressBroken);
  const threads = useThreadsQuery(projectId, workspace.id);

  // Mode ("workflow" | "explore") and Workflow phase (1..8) synced with URL & localStorage
  const urlMode = parseStudioMode(searchParams.get("mode"));
  const urlPhase = parseWorkflowPhase(searchParams.get("phase"));
  const [studioMode, setStudioMode] = useState<StudioMode>(() =>
    resolveStudioMode({ urlMode, storedMode: readWorkspaceModePreference(workspace.id) }),
  );
  const [selectedPhase, setSelectedPhase] = useState<WorkflowPhaseNumber>(() => urlPhase ?? 1);
  const phaseInitializedRef = useRef(urlPhase !== null);

  useEffect(() => {
    if (urlMode && urlMode !== studioMode) {
      setStudioMode(urlMode);
      writeWorkspaceModePreference(workspace.id, urlMode);
    }
  }, [studioMode, urlMode, workspace.id]);

  useEffect(() => {
    if (urlPhase && urlPhase !== selectedPhase) {
      setSelectedPhase(urlPhase);
      phaseInitializedRef.current = true;
    }
  }, [selectedPhase, urlPhase]);

  useEffect(() => {
    if (!phaseInitializedRef.current && dswProgress.data) {
      setSelectedPhase(defaultWorkflowPhase(dswProgress.data));
      phaseInitializedRef.current = true;
    }
  }, [dswProgress.data]);

  const syncUrl = useCallback(
    (nextMode: StudioMode, nextPhase: WorkflowPhaseNumber) => {
      const nextSearch = buildStudioSearchParams(searchParams, {
        mode: nextMode,
        phase: nextMode === "workflow" ? nextPhase : null,
      });
      const currentSearch = searchParams.toString();
      if (nextSearch !== currentSearch) {
        router.replace(nextSearch ? `${pathname}?${nextSearch}` : pathname, { scroll: false });
      }
    },
    [pathname, router, searchParams],
  );

  const handleModeChange = useCallback(
    (nextMode: StudioMode) => {
      setStudioMode(nextMode);
      writeWorkspaceModePreference(workspace.id, nextMode);
      syncUrl(nextMode, selectedPhase);
    },
    [selectedPhase, syncUrl, workspace.id],
  );

  const handleSelectPhase = useCallback(
    (nextPhase: WorkflowPhaseNumber) => {
      setSelectedPhase(nextPhase);
      phaseInitializedRef.current = true;
      syncUrl("workflow", nextPhase);
    },
    [syncUrl],
  );

  // Reflect the active mode (and phase in workflow mode) in the URL once data is loaded so the view is linkable.
  useEffect(() => {
    if (!checked || urlMode !== null) return;
    syncUrl(studioMode, selectedPhase);
  }, [checked, selectedPhase, studioMode, syncUrl, urlMode]);

  // Dialog states
  const [addDataDialog, setAddDataDialog] = useState<{ open: boolean; tab: AddDataTab }>({
    open: false,
    tab: "library",
  });
  const [sealOpen, setSealOpen] = useState(false);

  // Checks job state
  const [checkingSelection, setCheckingSelection] = useState<LoadWorkspaceSelection | null>(null);
  const [checkingJob, setCheckingJob] = useState<DataJob | null>(null);
  const [checksError, setChecksError] = useState<StudioInlineError | null>(null);
  const [lastAttemptedSelection, setLastAttemptedSelection] = useState<LoadWorkspaceSelection | null>(null);
  const checksAbortRef = useRef<AbortController | null>(null);

  const loadedVersionId = checkingSelection?.versionId ?? handoff.data?.platformVersionId ?? null;
  const schemaQuery = useWorkspaceSchemaQuery(projectId, workspace.id, loadedVersionId, checked);

  // Thread & result state
  const [threadId, setThreadId] = useState<string | null>(null);
  const [selectedStepId, setSelectedStepId] = useState<string | null>(null);
  const [openTabIds, setOpenTabIds] = useState<string[]>([]);
  const [followHidden, setFollowHidden] = useState(false);
  const [pending, setPending] = useState<PendingStep | null>(null);
  const [threadBusy, setThreadBusy] = useState(false);
  const [askError, setAskError] = useState<StudioInlineError | null>(null);
  const [editRequest, setEditRequest] = useState<{ id: number; text: string } | null>(null);
  const askAbortRef = useRef<AbortController | null>(null);

  const threadList = threads.data ?? [];
  useEffect(() => {
    if (threadId === null && threadList.length > 0) setThreadId(threadList[0].id);
  }, [threadId, threadList]);

  useEffect(() => {
    return () => {
      checksAbortRef.current?.abort();
      askAbortRef.current?.abort();
    };
  }, []);

  const thread = useThreadQuery(projectId, workspace.id, threadId);
  const steps = useMemo(() => thread.data?.steps ?? [], [thread.data]);
  const chain = useMemo(() => buildThreadChain(steps), [steps]);
  const chainById = useMemo(() => new Map(chain.map((item) => [item.step.id, item])), [chain]);
  const selectedStep = useMemo(() => resolveFollowUpStep(steps, selectedStepId), [steps, selectedStepId]);
  const selectedChainItem = selectedStep ? (chainById.get(selectedStep.id) ?? null) : null;

  const isChecking = checkingSelection !== null;
  const broken = useMemo(
    () =>
      isStudioBroken({
        progressError: progress.error,
        handoffError: handoff.error,
        schemaError: schemaQuery.error,
        checksErrorCode: checksError?.code,
        askErrorCode: askError?.code,
        checking: isChecking,
      }),
    [progress.error, handoff.error, schemaQuery.error, checksError?.code, askError?.code, isChecking],
  );
  const phase = deriveStudioPhase({ checked, checking: isChecking, broken });

  const status = deriveStudioStatus({ phase, working: pending !== null, broken });
  const sealControl = deriveSealControl({
    phase,
    broken,
    canWrite,
    sealStatus: progress.data?.sealStatus ?? "not_sealed",
  });
  const composerReason = deriveComposerReason({ phase, broken, canWrite });

  const openAddData = (tab: AddDataTab = "library") => {
    setAddDataDialog({ open: true, tab });
  };

  const resetThreadView = (nextThreadId: string | null) => {
    setThreadId(nextThreadId);
    setSelectedStepId(null);
    setOpenTabIds([]);
    setFollowHidden(false);
    setAskError(null);
  };

  const openStep = (step: DataStep) => {
    if (!canFollowUpStep(step)) return;
    setSelectedStepId(step.id);
    setOpenTabIds((current) => (current.includes(step.id) ? current : [...current, step.id]));
    setFollowHidden(false);
  };

  const closeTab = (id: string) => {
    setOpenTabIds((current) => {
      const next = current.filter((item) => item !== id);
      if (selectedStepId === id) {
        setSelectedStepId(next[next.length - 1] ?? null);
      }
      return next;
    });
  };

  const runChecksForSelection = async (selection: LoadWorkspaceSelection) => {
    checksAbortRef.current?.abort();
    const controller = new AbortController();
    checksAbortRef.current = controller;

    setLastAttemptedSelection(selection);
    setCheckingSelection(selection);
    setCheckingJob(null);
    setChecksError(null);
    setAskError(null);
    setSelectedStepId(null);
    setOpenTabIds([]);

    try {
      const { data: createdJob } = await fetchDataAsk.runChecks(projectId, workspace.id, {
        dataset_version_id: selection.versionId,
        outcome: selection.outcome,
      });
      if (controller.signal.aborted) return;
      setCheckingJob(createdJob);

      const finished = await fetchDataAsk.waitForJob(
        projectId,
        workspace.id,
        createdJob.id,
        controller.signal,
        (updated) => {
          if (!controller.signal.aborted) setCheckingJob(updated);
        },
      );
      if (controller.signal.aborted) return;

      if (finished.status === "failed") {
        throw new ApiError(409, jobErrorCode(finished) ?? "CHECKS_FAILED", formatJobErrorMessage(finished, "Checks"));
      }

      await Promise.all([
        invalidateDswWorkspace(queryClient, projectId, workspace.id),
        queryClient.invalidateQueries({ queryKey: dataProgressKey(projectId, workspace.id) }),
        queryClient.invalidateQueries({ queryKey: dataHandoffKey(projectId, workspace.id) }),
        queryClient.invalidateQueries({ queryKey: dataSchemaKey(projectId, workspace.id, selection.versionId) }),
        queryClient.invalidateQueries({ queryKey: threadsKey(projectId, workspace.id) }),
      ]);
      setCheckingSelection(null);
      setCheckingJob(null);
    } catch (error) {
      if (controller.signal.aborted) return;
      setCheckingSelection(null);
      setCheckingJob(null);
      setChecksError(
        describeStudioError(error, {
          phase: "checks",
          projectId,
          datasetId: selection.datasetId,
          checked,
          sealed,
        }),
      );
    }
  };

  const ask = async (question: string, options?: { parentId?: string | null }) => {
    const trimmed = question.trim();
    if (!trimmed || !canWrite || phase !== "ready" || broken) return;

    const controller = new AbortController();
    askAbortRef.current = controller;
    const parentId = options && "parentId" in options ? (options.parentId ?? null) : (selectedStep?.id ?? null);
    setPending({ parentId, question: trimmed });
    setAskError(null);
    setFollowHidden(true);

    try {
      let id = threadId;
      if (!id) {
        id = (await fetchDataThreads.create(projectId, workspace.id)).data.id;
        setThreadId(id);
      }
      const step = (await fetchDataThreads.ask(projectId, workspace.id, id, trimmed, parentId, controller.signal)).data;
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: threadsKey(projectId, workspace.id) }),
        queryClient.invalidateQueries({ queryKey: dataProgressKey(projectId, workspace.id) }),
      ]);
      if (canFollowUpStep(step)) {
        openStep(step);
      }
    } catch (error) {
      if (controller.signal.aborted) return;
      setAskError(
        describeStudioError(error, {
          phase: "ask",
          projectId,
          datasetId: datasetInfo.data?.datasetId ?? null,
          checked,
          sealed,
        }),
      );
    } finally {
      setPending(null);
    }
  };

  const stopAsk = () => {
    askAbortRef.current?.abort();
    setPending(null);
    void queryClient.invalidateQueries({ queryKey: threadsKey(projectId, workspace.id) });
  };

  const handleErrorAction = (action: StudioErrorAction, source: "checks" | "ask") => {
    if (source === "checks") setChecksError(null);
    else setAskError(null);

    if (action.kind === "choose_data") {
      openAddData("library");
    } else if (action.kind === "open_seal") {
      setSealOpen(true);
    } else if (action.kind === "clear_parent") {
      setSelectedStepId(null);
    } else if (action.kind === "retry" && source === "checks" && lastAttemptedSelection) {
      void runChecksForSelection(lastAttemptedSelection);
    }
  };

  if (progress.isPending) {
    return <DataStudioSkeleton />;
  }

  const schemaColumns = schemaQuery.data?.columns ?? [];
  const activeDatasetName =
    checkingSelection?.datasetName ?? datasetInfo.data?.datasetName ?? datasetInfo.data?.filename ?? "Workspace table";
  const activeVersionNum = checkingSelection?.versionNumber ?? datasetInfo.data?.versionNumber ?? null;
  const datasetRailLabel =
    activeVersionNum !== null ? `${activeDatasetName} · v${activeVersionNum}` : activeDatasetName;
  const activeRowCount = checkingSelection?.rowCount ?? schemaQuery.data?.rows ?? datasetInfo.data?.rows ?? null;
  const activeColumnCount =
    checkingSelection?.columnCount ?? schemaQuery.data?.column_count ?? datasetInfo.data?.columns ?? null;

  const latestOkStep = selectedStep ?? [...steps].reverse().find((step) => canFollowUpStep(step)) ?? null;
  const readLabel = formatSourceReadLabel({
    sealed,
    tableRows: activeRowCount,
    latestStep: latestOkStep,
  });

  const checksFinished = checkingJob?.status === "finished";
  const checkProgressLabel = checksFinished ? "Checks passed" : "Checking…";

  const openTabs = openTabIds.flatMap((id) => {
    const item = chainById.get(id);
    return item && canFollowUpStep(item.step) ? [item] : [];
  });

  const resultTabs = (
    <div role="tablist" aria-label="Open results" className="flex min-w-0 items-center gap-1 overflow-x-auto">
      {openTabs.map((item) => {
        const active = item.step.id === selectedStep?.id;
        return (
          <div
            key={item.step.id}
            className={cn(
              "inline-flex h-7 shrink-0 items-center gap-1 rounded-md pr-1 pl-2.5 text-xs transition-colors",
              active
                ? "bg-muted font-medium text-foreground"
                : "text-muted-foreground hover:bg-muted/60 hover:text-foreground",
            )}
          >
            <button
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => openStep(item.step)}
              className="max-w-44 truncate whitespace-nowrap text-left outline-none focus-visible:underline"
            >
              {item.title}
            </button>
            <button
              type="button"
              aria-label={`Close ${item.title}`}
              onClick={() => closeTab(item.step.id)}
              className="inline-flex size-4.5 items-center justify-center rounded-sm text-muted-foreground transition-colors hover:bg-background hover:text-foreground"
            >
              <X className="size-3" />
            </button>
          </div>
        );
      })}
    </div>
  );

  const tableSuggestions = buildTableSuggestions(schemaColumns);
  const followUpSuggestions = selectedStep ? buildFollowUpSuggestions(selectedStep, schemaColumns) : [];
  const showFollowUps =
    phase === "ready" && Boolean(selectedStep) && !followHidden && !broken && pending === null && canWrite;

  let resolvedDatasetInfo = datasetInfo.data
    ? {
        ...datasetInfo.data,
        rows: activeRowCount,
        columns: activeColumnCount,
      }
    : undefined;
  if (checkingSelection) {
    resolvedDatasetInfo = {
      datasetId: checkingSelection.datasetId,
      versionId: checkingSelection.versionId,
      datasetName: checkingSelection.datasetName,
      versionNumber: checkingSelection.versionNumber,
      filename: null,
      sourceType: checkingSelection.sourceType,
      rows: activeRowCount,
      columns: activeColumnCount,
      positiveClass: null,
    };
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col bg-background" style={affectTheme}>
      <StudioHeader
        projectId={projectId}
        workspace={workspace}
        workspaces={workspaces}
        mode={studioMode}
        onModeChange={handleModeChange}
        status={status}
        sealControl={sealControl}
        onOpenSeal={() => setSealOpen(true)}
        fullScreen={fullScreen}
        onToggleFullScreen={onToggleFullScreen}
        canWrite={canWrite}
        onNewDataWorkspace={onNewDataWorkspace}
      />

      {phase === "ready" && studioMode === "workflow" ? (
        <WorkflowShell
          project={project}
          workspace={workspace}
          canWrite={canWrite}
          progress={dswProgress.data}
          progressLoading={dswProgress.isPending}
          broken={broken}
          brokenMessage={progress.error instanceof ApiError && progress.error.message ? progress.error.message : null}
          checksError={checksError}
          onChecksErrorAction={(action) => {
            if (action.kind === "choose_data") openAddData("library");
            else if (action.kind === "open_seal") setSealOpen(true);
            else if (action.kind === "retry" && lastAttemptedSelection) {
              void runChecksForSelection(lastAttemptedSelection);
            }
          }}
          selectedPhase={selectedPhase}
          onSelectPhase={handleSelectPhase}
          handoff={dswHandoff.data}
          handoffLoading={dswHandoff.isPending}
          datasetInfo={resolvedDatasetInfo}
          datasetInfoLoading={!checkingSelection && (handoff.isPending || datasetInfo.isPending)}
          schema={schemaQuery.data}
          schemaLoading={checked && (handoff.isPending || schemaQuery.isPending)}
          onOpenAddData={openAddData}
          onOpenSeal={() => setSealOpen(true)}
          onRunChecks={runChecksForSelection}
          checkingJob={checkingJob}
          isChecking={isChecking}
        />
      ) : (
        <div className="flex min-h-0 flex-1 flex-col overflow-y-auto lg:flex-row lg:overflow-hidden">
          {/* LEFT (wide): Empty / Checking / Result area */}
          <main aria-label="Result" className="flex min-h-[22rem] min-w-0 flex-1 flex-col bg-muted/30 lg:min-h-0">
            {/* EMPTY */}
            {phase === "empty" && (
              <div className="flex flex-1 flex-col items-center justify-center gap-5 px-6 py-8">
                {checksError && (
                  <div className="w-full max-w-xl">
                    <StudioErrorAlert error={checksError} onAction={(action) => handleErrorAction(action, "checks")} />
                  </div>
                )}

                <div className="flex max-w-md flex-col gap-1.5 text-center">
                  <h1 className="font-semibold text-foreground text-xl tracking-tight">Load data to start exploring</h1>
                  <p className="text-muted-foreground text-sm leading-relaxed">
                    Pick one table for this workspace. It is checked on its own, then you can ask Data Formulator about
                    it.
                  </p>
                </div>

                <div className="grid w-full max-w-2xl grid-cols-1 gap-3 sm:grid-cols-3">
                  {EMPTY_SOURCES.map((source) => (
                    <button
                      key={source.key}
                      type="button"
                      disabled={!canWrite}
                      onClick={() => openAddData(source.key)}
                      className="flex flex-col items-start gap-2 rounded-xl bg-card p-4 text-left shadow-2xs ring-1 ring-foreground/10 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50 enabled:cursor-pointer enabled:hover:bg-accent/50 disabled:cursor-not-allowed disabled:opacity-60"
                    >
                      <span className="grid size-8 place-items-center rounded-lg bg-muted font-mono font-semibold text-[11px] text-muted-foreground">
                        {source.tag}
                      </span>
                      <b className="font-semibold text-foreground text-sm">{source.title}</b>
                      <span className="text-muted-foreground text-xs leading-relaxed">{source.text}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* CHECKING */}
            {phase === "checking" && (
              <div className="flex flex-1 items-center justify-center px-6 py-8">
                <div className="flex w-full max-w-md flex-col gap-3.5">
                  <div className="flex flex-col gap-1">
                    <b className="font-semibold text-base text-foreground">Checking {activeDatasetName}</b>
                    <span className="text-muted-foreground text-xs">
                      A few seconds. You can write your first question meanwhile.
                    </span>
                  </div>

                  <ul className="flex flex-col divide-y rounded-xl bg-card px-3.5 py-1 shadow-2xs ring-1 ring-foreground/10">
                    {CHECK_ITEMS.map((item) => (
                      <li
                        key={item.key}
                        className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-2.5 py-2.5 text-xs"
                      >
                        <span
                          className={cn(
                            "grid size-5.5 place-items-center rounded-full font-bold text-[11px]",
                            checksFinished
                              ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                              : "bg-sky-500/15 text-sky-700 dark:text-sky-300",
                          )}
                        >
                          {checksFinished ? (
                            <Check className="size-3" strokeWidth={3} />
                          ) : (
                            <Spinner className="size-3" />
                          )}
                        </span>
                        <span className="flex min-w-0 items-center justify-between gap-2">
                          <span className="truncate font-medium text-foreground">{item.title}</span>
                          <span className="shrink-0 text-muted-foreground text-xs">
                            {checksFinished ? "done" : "Checking…"}
                          </span>
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            )}

            {/* READY */}
            {phase === "ready" && (
              <>
                {checksError && (
                  <div className="px-4 pt-4 sm:px-6">
                    <StudioErrorAlert error={checksError} onAction={(action) => handleErrorAction(action, "checks")} />
                  </div>
                )}

                {selectedStep && selectedChainItem && (
                  <StepResult
                    key={selectedStep.id}
                    step={selectedStep}
                    stepNumber={selectedChainItem.number}
                    parentNumber={selectedChainItem.parentNumber}
                    tabs={resultTabs}
                    schemaColumns={schemaColumns}
                    canWrite={canWrite}
                    askDisabled={broken || pending !== null}
                    onAskSuggestion={(suggestion) => void ask(suggestion, { parentId: selectedStep.id })}
                  />
                )}
                {(!selectedStep || !selectedChainItem) && broken && (
                  <div className="flex flex-1 flex-col items-center justify-center gap-3.5 px-6 py-8 text-center">
                    <span className="grid size-10 place-items-center rounded-full bg-destructive/10 text-destructive ring-1 ring-destructive/30">
                      <AlertCircle className="size-5" aria-hidden="true" />
                    </span>
                    <b className="font-semibold text-base text-foreground">File missing</b>
                    <p className="max-w-md text-muted-foreground text-xs leading-relaxed">
                      {progress.error instanceof ApiError && progress.error.message
                        ? progress.error.message
                        : "The file of this dataset version is no longer in storage; upload it again."}
                    </p>
                    <div className="flex flex-wrap items-center justify-center gap-2">
                      <Button asChild size="sm" variant="destructive">
                        <Link
                          href={
                            datasetInfo.data?.datasetId
                              ? datasetDetailHref(projectId, datasetInfo.data.datasetId)
                              : datasetsListHref(projectId)
                          }
                        >
                          Upload again
                        </Link>
                      </Button>
                      {canWrite && (
                        <Button type="button" size="sm" variant="outline" onClick={() => openAddData("library")}>
                          Change data
                        </Button>
                      )}
                    </div>
                  </div>
                )}
                {(!selectedStep || !selectedChainItem) && !broken && (
                  <div className="flex flex-1 flex-col items-center justify-center gap-3.5 px-6 py-8 text-center">
                    <b className="font-semibold text-base text-foreground">Ask about {activeDatasetName}</b>
                    <p className="max-w-sm text-muted-foreground text-xs leading-relaxed">
                      Data Formulator writes the code, runs it on the table and shows the answer here as a chart and a
                      table.
                    </p>
                    <div className="flex max-w-lg flex-wrap justify-center gap-2">
                      {tableSuggestions.map((suggestion) => (
                        <Button
                          key={suggestion}
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={!canWrite || broken || pending !== null}
                          onClick={() => void ask(suggestion, { parentId: null })}
                          className="h-auto whitespace-normal rounded-full bg-card px-3 py-1.5 font-normal text-xs"
                        >
                          {suggestion}
                        </Button>
                      ))}
                    </div>
                  </div>
                )}
              </>
            )}
          </main>

          {/* RIGHT (392-416px): Data Formulator thread rail + follow-ups + pinned composer */}
          <ThreadRail
            userId={userId}
            phase={phase}
            datasetLabel={datasetRailLabel}
            readLabel={readLabel}
            checkProgressLabel={checkProgressLabel}
            sourceInfo={{
              projectId,
              datasetInfo: resolvedDatasetInfo,
              datasetLoading: !checkingSelection && (handoff.isPending || datasetInfo.isPending),
              columns: schemaColumns,
              columnsLoading: checked && (handoff.isPending || schemaQuery.isPending),
              outcome: progress.data?.outcome ?? null,
              broken,
            }}
            threads={threadList}
            threadId={threadId}
            steps={steps}
            loading={threads.isPending || (threadId !== null && thread.isPending)}
            canWrite={canWrite}
            selectedStepId={selectedStep?.id ?? null}
            pending={pending}
            busy={threadBusy}
            onOpenAddData={() => openAddData("library")}
            onSelectSource={() => setSelectedStepId(null)}
            onSelectThread={resetThreadView}
            onNewThread={async () => {
              setThreadBusy(true);
              setAskError(null);
              try {
                const created = (await fetchDataThreads.create(projectId, workspace.id)).data;
                await queryClient.invalidateQueries({ queryKey: threadsKey(projectId, workspace.id) });
                resetThreadView(created.id);
              } catch (error) {
                setAskError(describeStudioError(error, { phase: "ask", projectId, checked, sealed }));
              } finally {
                setThreadBusy(false);
              }
            }}
            onRenameThread={async (id, nextTitle) => {
              setThreadBusy(true);
              try {
                await fetchDataThreads.rename(projectId, workspace.id, id, nextTitle);
                await queryClient.invalidateQueries({ queryKey: threadsKey(projectId, workspace.id) });
              } finally {
                setThreadBusy(false);
              }
            }}
            onDeleteThread={async (id) => {
              setThreadBusy(true);
              setAskError(null);
              try {
                await fetchDataThreads.remove(projectId, workspace.id, id);
                await queryClient.invalidateQueries({ queryKey: threadsKey(projectId, workspace.id) });
                if (id === threadId) resetThreadView(null);
              } catch (error) {
                setAskError(describeStudioError(error, { phase: "ask", projectId, checked, sealed }));
              } finally {
                setThreadBusy(false);
              }
            }}
            onSelectStep={openStep}
            onRetryStep={(failedStep) => void ask(failedStep.question, { parentId: failedStep.parent_step_id })}
            onEditStep={(failedStep) => {
              setSelectedStepId(failedStep.parent_step_id);
              setEditRequest((current) => ({ id: (current?.id ?? 0) + 1, text: failedStep.question }));
            }}
            composer={
              <StudioComposer
                datasetLabel={activeDatasetName}
                selectedStepTitle={selectedStep ? stepTitle(selectedStep) : null}
                selectedStepNumber={selectedChainItem?.number ?? null}
                followUps={followUpSuggestions}
                showFollowUps={showFollowUps}
                onHideFollowUps={() => setFollowHidden(true)}
                running={pending !== null}
                reason={composerReason}
                error={askError}
                editRequest={editRequest}
                onClearContext={() => setSelectedStepId(null)}
                onErrorAction={(action) => handleErrorAction(action, "ask")}
                onSubmit={(question) => void ask(question)}
                onStop={stopAsk}
              />
            }
          />
        </div>
      )}

      {/* Add data dialog */}
      {canWrite && (
        <AddDataDialog
          project={project}
          workspaceId={workspace.id}
          userId={userId}
          canWrite={canWrite}
          initialTab={addDataDialog.tab}
          open={addDataDialog.open}
          onOpenChange={(open) => setAddDataDialog((prev) => ({ ...prev, open }))}
          onLoad={(selection) => void runChecksForSelection(selection)}
        />
      )}

      {/* Seal dialog */}
      {canWrite && (
        <SealDialog
          projectId={projectId}
          workspaceId={workspace.id}
          datasetId={datasetInfo.data?.datasetId ?? null}
          rowCount={activeRowCount}
          currentOutcome={progress.data?.outcome ?? null}
          columns={schemaColumns}
          open={sealOpen}
          onOpenChange={setSealOpen}
          onChooseData={() => openAddData("library")}
        />
      )}
    </div>
  );
}
