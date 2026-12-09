"use client";

import { useEffect, useMemo, useRef, useState } from "react";

import { useQueryClient } from "@tanstack/react-query";
import { cn } from "cn";
import { Check, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import {
  dataHandoffKey,
  dataProgressKey,
  dictionaryKey,
  threadsKey,
  useDataHandoffQuery,
  useDataProgressQuery,
  useDictionaryQuery,
  useThreadQuery,
  useThreadsQuery,
  useWorkspaceDatasetInfo,
} from "@/hooks/use-data-studio";
import { type DataJob, fetchDataAsk, formatJobErrorMessage, jobErrorCode } from "@/lib/api/services/fetch-data-ask";
import { type DataStep, fetchDataThreads } from "@/lib/api/services/fetch-data-threads";
import type { ProjectItem } from "@/lib/api/services/fetch-project";
import type { ProjectWorkspace } from "@/lib/api/services/fetch-workspaces";
import { ApiError } from "@/types/api";

import { AddDataDialog, type AddDataTab, type LoadWorkspaceSelection } from "./add-data-dialog";
import { affectTheme } from "./affect-theme";
import { describeStudioError, type StudioErrorAction, type StudioInlineError } from "./data-studio-errors";
import { SealDialog } from "./seal-dialog";
import { StepResult } from "./step-result";
import { StudioAside } from "./studio-aside";
import { StudioComposer } from "./studio-composer";
import { StudioErrorAlert } from "./studio-error-alert";
import { StudioHeader } from "./studio-header";
import {
  buildFollowUpSuggestions,
  buildStudioActivity,
  buildTableSuggestions,
  buildThreadChain,
  deriveComposerReason,
  deriveNowCard,
  deriveStudioPhase,
  deriveStudioStatus,
  formatSourceReadLabel,
  stepTitle,
} from "./studio-model";
import { type PendingStep, ThreadRail } from "./thread-rail";
import { canFollowUpStep, resolveFollowUpStep } from "./thread-tree";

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
      <div className="flex h-14 shrink-0 items-center gap-3 border-b px-4">
        <Skeleton className="h-7 w-28" />
        <Skeleton className="h-6 w-20" />
        <Skeleton className="h-5 w-40" />
        <Skeleton className="ml-auto h-6 w-20 rounded-full" />
      </div>
      <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
        <div className="flex w-full flex-col gap-3 border-r p-3.5 lg:w-[22.5rem]">
          <Skeleton className="h-8 w-full rounded-lg" />
          <Skeleton className="h-9 w-full rounded-md" />
          <Skeleton className="h-24 w-full flex-1 rounded-lg" />
          <Skeleton className="h-20 w-full rounded-xl" />
        </div>
        <div className="flex flex-1 flex-col gap-4 bg-muted/30 p-6">
          <Skeleton className="h-8 w-56" />
          <Skeleton className="h-64 w-full rounded-xl" />
        </div>
        <div className="hidden w-[300px] flex-col gap-3 border-l bg-sidebar p-3.5 lg:flex">
          <Skeleton className="h-24 w-full rounded-xl" />
          <Skeleton className="h-28 w-full rounded-xl" />
          <Skeleton className="h-40 w-full rounded-xl" />
        </div>
      </div>
    </div>
  );
}

/**
 * Full-screen Data studio rebuilt to match the approved `Main.dc.html` mockup:
 * Research-run header + left Data Formulator thread rail + centre result area + right Data/Activity aside.
 */
export function DataStudio({
  project,
  userId,
  workspace,
  workspaces,
  canWrite,
  onNewDataWorkspace,
}: {
  project: ProjectItem;
  userId: string;
  workspace: ProjectWorkspace;
  workspaces: readonly ProjectWorkspace[];
  canWrite: boolean;
  onNewDataWorkspace: () => void;
}) {
  const projectId = project.id;
  const queryClient = useQueryClient();

  const progress = useDataProgressQuery(projectId, workspace.id);
  const checked = progress.data?.checked ?? false;
  const sealed = progress.data?.sealed ?? false;

  const dictionary = useDictionaryQuery(projectId, workspace.id, checked);
  const handoff = useDataHandoffQuery(projectId, workspace.id, checked);
  const datasetInfo = useWorkspaceDatasetInfo(projectId, handoff.data, checked);
  const threads = useThreadsQuery(projectId, workspace.id);

  // Shell UI states
  const [asideOpen, setAsideOpen] = useState(true);
  const [mobileAsideOpen, setMobileAsideOpen] = useState(false);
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

  // Thread & result state
  const [threadId, setThreadId] = useState<string | null>(null);
  const [selectedStepId, setSelectedStepId] = useState<string | null>(null);
  const [openTabIds, setOpenTabIds] = useState<string[]>([]);
  const [followHidden, setFollowHidden] = useState(false);
  const [pending, setPending] = useState<PendingStep | null>(null);
  const [threadBusy, setThreadBusy] = useState(false);
  const [askError, setAskError] = useState<StudioInlineError | null>(null);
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
  const phase = deriveStudioPhase({ checked, checking: isChecking });

  const broken = useMemo(() => {
    const codes = [
      checksError?.code,
      askError?.code,
      handoff.error instanceof ApiError ? handoff.error.code : null,
      dictionary.error instanceof ApiError ? dictionary.error.code : null,
    ];
    return codes.includes("DATASET_FILE_MISSING");
  }, [checksError, askError, handoff.error, dictionary.error]);

  const status = deriveStudioStatus({ phase, working: pending !== null, broken });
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
        queryClient.invalidateQueries({ queryKey: dataProgressKey(projectId, workspace.id) }),
        queryClient.invalidateQueries({ queryKey: dictionaryKey(projectId, workspace.id) }),
        queryClient.invalidateQueries({ queryKey: dataHandoffKey(projectId, workspace.id) }),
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

  const columns = dictionary.data ?? [];
  const activeDatasetName =
    checkingSelection?.datasetName ?? datasetInfo.data?.datasetName ?? datasetInfo.data?.filename ?? "Workspace table";
  const activeVersionNum = checkingSelection?.versionNumber ?? datasetInfo.data?.versionNumber ?? null;
  const datasetRailLabel =
    activeVersionNum !== null ? `${activeDatasetName} · v${activeVersionNum}` : activeDatasetName;
  const activeRowCount = checkingSelection?.rowCount ?? datasetInfo.data?.rows ?? null;
  const latestOkStep = selectedStep ?? [...steps].reverse().find((step) => canFollowUpStep(step)) ?? null;
  const readLabel = formatSourceReadLabel({
    sealed,
    tableRows: activeRowCount,
    latestStep: latestOkStep,
  });

  const checksFinished = checkingJob?.status === "finished";
  const checkProgressLabel = checksFinished ? "Checks passed" : "Checking…";

  const nowCard = deriveNowCard({
    phase,
    broken,
    working: pending !== null,
    selectedStep,
    selectedStepNumber: selectedChainItem?.number ?? null,
  });

  const activeSourceType = checkingSelection?.sourceType ?? datasetInfo.data?.sourceType;
  let sourceOriginLabel = "From project datasets";
  if (activeSourceType === "connection") sourceOriginLabel = "From a connection";
  else if (activeSourceType === "public") sourceOriginLabel = "From a public repository";

  let activityDatasetLabel: string | null = null;
  if (phase !== "empty") {
    activityDatasetLabel = activeVersionNum !== null ? `${activeDatasetName} v${activeVersionNum}` : activeDatasetName;
  }

  const activity = buildStudioActivity({
    phase,
    broken,
    sealed,
    datasetLabel: activityDatasetLabel,
    sourceOriginLabel,
    steps,
    pendingQuestion: pending?.question ?? null,
  });

  const openTabs = openTabIds.flatMap((id) => {
    const item = chainById.get(id);
    return item && canFollowUpStep(item.step) ? [item] : [];
  });

  const tableSuggestions = buildTableSuggestions(columns);
  const followUpSuggestions = selectedStep ? buildFollowUpSuggestions(selectedStep, columns) : [];
  const showFollowUps =
    phase === "ready" && Boolean(selectedStep) && !followHidden && !broken && pending === null && canWrite;

  const asideContent = (
    <StudioAside
      projectId={projectId}
      phase={phase}
      broken={broken}
      state={progress.data}
      datasetInfo={
        checkingSelection
          ? {
              datasetId: checkingSelection.datasetId,
              versionId: checkingSelection.versionId,
              datasetName: checkingSelection.datasetName,
              versionNumber: checkingSelection.versionNumber,
              filename: null,
              sourceType: checkingSelection.sourceType,
              rows: checkingSelection.rowCount,
              columns: checkingSelection.columnCount,
              positiveClass: null,
            }
          : datasetInfo.data
      }
      datasetLoading={!checkingSelection && (handoff.isPending || datasetInfo.isPending)}
      columns={columns}
      columnsLoading={checked && dictionary.isPending}
      checkProgressLabel={checkProgressLabel}
      nowCard={nowCard}
      activity={activity}
      canWrite={canWrite}
      onOpenAddData={() => openAddData("library")}
      onOpenSeal={() => setSealOpen(true)}
    />
  );

  return (
    <div className="flex min-h-0 flex-1 flex-col bg-background" style={affectTheme}>
      <StudioHeader
        projectId={projectId}
        workspace={workspace}
        workspaces={workspaces}
        status={status}
        canWrite={canWrite}
        asideOpen={asideOpen}
        onToggleAside={() => setAsideOpen((open) => !open)}
        onOpenMobileAside={() => setMobileAsideOpen(true)}
        onNewDataWorkspace={onNewDataWorkspace}
      />

      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto lg:flex-row lg:overflow-hidden">
        {/* Left: Data Formulator thread rail */}
        <ThreadRail
          phase={phase}
          datasetLabel={datasetRailLabel}
          readLabel={readLabel}
          checkProgressLabel={checkProgressLabel}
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
              onClearContext={() => setSelectedStepId(null)}
              onErrorAction={(action) => handleErrorAction(action, "ask")}
              onSubmit={(question) => void ask(question)}
              onStop={stopAsk}
            />
          }
        />

        {/* Centre: Empty / Checking / Ready result area */}
        <main aria-label="Result" className="flex min-h-[26rem] min-w-0 flex-1 flex-col bg-muted/30 lg:min-h-0">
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
                        {checksFinished ? <Check className="size-3" strokeWidth={3} /> : <Spinner className="size-3" />}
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
              <div
                role="tablist"
                aria-label="Open results"
                className="flex min-h-10.5 shrink-0 items-end gap-1 overflow-x-auto border-b bg-background/60 px-3 pt-2"
              >
                {openTabs.map((item) => {
                  const active = item.step.id === selectedStep?.id;
                  return (
                    <div
                      key={item.step.id}
                      className={cn(
                        "-mb-px inline-flex h-8 shrink-0 items-center gap-1.5 rounded-t-lg border pr-1.5 pl-3 text-xs transition-colors",
                        active
                          ? "border-border border-b-muted/30 bg-muted/30 font-medium text-foreground"
                          : "border-transparent text-muted-foreground hover:bg-muted/40 hover:text-foreground",
                      )}
                    >
                      <button
                        type="button"
                        role="tab"
                        aria-selected={active}
                        onClick={() => openStep(item.step)}
                        className="max-w-48 truncate whitespace-nowrap text-left outline-none focus-visible:underline"
                      >
                        {item.title}
                      </button>
                      <button
                        type="button"
                        aria-label={`Close ${item.title}`}
                        onClick={() => closeTab(item.step.id)}
                        className="inline-flex size-4.5 items-center justify-center rounded-sm text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                      >
                        <X className="size-3" />
                      </button>
                    </div>
                  );
                })}
              </div>

              {checksError && (
                <div className="px-5 pt-4">
                  <StudioErrorAlert error={checksError} onAction={(action) => handleErrorAction(action, "checks")} />
                </div>
              )}

              {selectedStep && selectedChainItem ? (
                <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4" role="tabpanel">
                  <StepResult
                    key={selectedStep.id}
                    step={selectedStep}
                    stepNumber={selectedChainItem.number}
                    parentNumber={selectedChainItem.parentNumber}
                  />
                </div>
              ) : (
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

        {/* Right: Data & Activity aside (desktop) */}
        {asideOpen && (
          <aside className="hidden min-h-0 w-[300px] shrink-0 border-l lg:flex lg:flex-col xl:w-[320px]">
            {asideContent}
          </aside>
        )}
      </div>

      {/* Narrow-screen aside Sheet */}
      <Sheet open={mobileAsideOpen} onOpenChange={setMobileAsideOpen}>
        <SheetContent side="bottom" className="h-[80vh] p-0">
          <SheetHeader className="sr-only">
            <SheetTitle>Data and activity</SheetTitle>
          </SheetHeader>
          {asideContent}
        </SheetContent>
      </Sheet>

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
          columns={columns}
          open={sealOpen}
          onOpenChange={setSealOpen}
          onChooseData={() => openAddData("library")}
        />
      )}
    </div>
  );
}
