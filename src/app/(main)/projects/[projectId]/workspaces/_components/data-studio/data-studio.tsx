"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import Link from "next/link";
import { useSearchParams } from "next/navigation";

import { useQueries, useQueryClient } from "@tanstack/react-query";
import { AlertCircle, ArrowDown } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import {
  dataHandoffKey,
  dataProgressKey,
  dataSchemaKey,
  isDatasetFileMissingError,
  threadKey,
  threadsKey,
  useDataHandoffQuery,
  useDataProgressQuery,
  useThreadsQuery,
  useWorkspaceDatasetInfo,
  useWorkspaceSchemaQuery,
} from "@/hooks/use-data-studio";
import { invalidateDswWorkspace, useDswHandoffQuery, useDswProgressQuery } from "@/hooks/use-dsw-workflow";
import { useWorkspaceAgent } from "@/hooks/use-workspace-agent";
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
import { DataSheetCanvas } from "./sheet/data-sheet-canvas";
import { StepResult } from "./step-result";
import { StudioComposer } from "./studio-composer";
import { StudioErrorAlert } from "./studio-error-alert";
import { StudioHeader } from "./studio-header";
import {
  buildFollowUpSuggestions,
  buildThreadChain,
  deriveSealControl,
  deriveStudioPhase,
  isStudioBroken,
  stepTitle,
} from "./studio-model";
import { canFollowUpStep } from "./thread-tree";
import {
  type ApprovalRequestItem,
  type AskQuestionItem,
  type CanvasSelection,
  type ComposerTarget,
  computeFollowState,
  deriveHeaderPhaseSummary,
  deriveUnifiedComposerReason,
  deriveUnifiedStudioStatus,
  findLatestCanvasSelection,
  mergeTimelineWithExplore,
} from "./timeline-reducer";
import { ChoosePhase } from "./workflow/phase-0-choose";
import { PHASE_META_BY_KEY, parseWorkflowPhase } from "./workflow/phase-status";
import type { WorkflowPhaseKey } from "./workflow/types";
import { type PendingExploreAsk, WorkspaceTimeline } from "./workspace-timeline";

const EMPTY_PROGRESS_FALLBACK = {
  phases: [],
  critique: null,
  critique_limitations: [],
  constraints: [],
  readiness: null,
  verification: null,
  label: null,
  coverage: null,
  clean_version: null,
};

export function DataStudioSkeleton() {
  return (
    <div role="status" className="flex min-h-0 flex-1 flex-col bg-background" aria-label="Loading data studio">
      <div className="flex h-12 shrink-0 items-center gap-3 border-b px-3">
        <Skeleton className="h-7 w-24" />
        <Skeleton className="h-7 w-40 rounded-lg" />
        <Skeleton className="h-6 w-24 rounded-full" />
        <Skeleton className="ml-auto h-7 w-24 rounded-lg" />
      </div>
      <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
        <div className="flex flex-1 flex-col gap-4 bg-muted/25 p-6">
          <Skeleton className="h-14 w-full max-w-2xl" />
          <Skeleton className="h-56 w-full rounded-xl" />
        </div>
        <div className="flex w-full flex-col gap-3 border-t p-3.5 lg:w-[25rem] lg:border-t-0 lg:border-l">
          <Skeleton className="h-8 w-full rounded-lg" />
          <Skeleton className="h-24 w-full flex-1 rounded-lg" />
          <Skeleton className="h-24 w-full rounded-xl" />
        </div>
      </div>
    </div>
  );
}

/**
 * Unified Data studio:
 * - Single-row header with workspace switcher, 9-phase chip popover, status badge, Stop turn,
 *   involvement mode Select, Seal chip, and Full-screen toggle.
 * - Left canvas: approved Studio2 CHOOSE state for Phase 01, shared Studio4 Data Sheet + frosted
 *   docked decision panel for Phases 02–09 (and checking), or Data Formulator Explore results.
 * - Right ~400px affectUI timeline rail (stacked cleanly below the sheet at narrow ~500px widths).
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
  const searchParams = useSearchParams();
  const canvasRef = useRef<HTMLElement>(null);

  const progress = useDataProgressQuery(projectId, workspace.id);
  const progressBroken = isDatasetFileMissingError(progress.error);
  const checked = progress.data?.checked ?? false;
  const sealed = progress.data?.sealed ?? false;

  const dswProgress = useDswProgressQuery(projectId, workspace.id, true);
  const dswHandoff = useDswHandoffQuery(projectId, workspace.id, checked && !progressBroken);
  const handoff = useDataHandoffQuery(projectId, workspace.id, checked && !progressBroken);
  const datasetInfo = useWorkspaceDatasetInfo(projectId, handoff.data, checked && !progressBroken);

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

  // Live workspace agent session & SSE Study Record timeline
  const agent = useWorkspaceAgent({
    projectId,
    workspaceId: workspace.id,
    enabled: !progress.isPending,
    canWrite,
  });

  // Data Formulator Explore threads & steps (interleaved into the unified timeline by time)
  const threadsQuery = useThreadsQuery(projectId, workspace.id);
  const threadList = threadsQuery.data ?? [];
  const threadDetailQueries = useQueries({
    queries: threadList.map((t) => ({
      queryKey: threadKey(projectId, workspace.id, t.id),
      queryFn: async ({ signal }: { signal: AbortSignal }) =>
        (await fetchDataThreads.get(projectId, workspace.id, t.id, signal)).data,
      enabled: Boolean(projectId && workspace.id && t.id),
      refetchOnWindowFocus: false as const,
    })),
  });

  const allExploreSteps = useMemo(() => {
    const collected: DataStep[] = [];
    for (const q of threadDetailQueries) {
      if (q.data?.steps) collected.push(...q.data.steps);
    }
    return collected;
  }, [threadDetailQueries]);

  const exploreStepById = useMemo(() => new Map(allExploreSteps.map((step) => [step.id, step])), [allExploreSteps]);
  const exploreChainById = useMemo(
    () => new Map(buildThreadChain(allExploreSteps).map((item) => [item.step.id, item])),
    [allExploreSteps],
  );

  // Explore ask state
  const [activeThreadId, setActiveThreadId] = useState<string | null>(null);
  const [followUpStepId, setFollowUpStepId] = useState<string | null>(null);
  const [followUpsHidden, setFollowUpsHidden] = useState(false);
  const [pendingExplore, setPendingExplore] = useState<PendingExploreAsk | null>(null);
  const [askError, setAskError] = useState<StudioInlineError | null>(null);
  const [editRequest, setEditRequest] = useState<{ id: number; text: string } | null>(null);
  const askAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    if (activeThreadId === null && threadList.length > 0) {
      setActiveThreadId(threadList[0].id);
    }
  }, [activeThreadId, threadList]);

  useEffect(() => {
    return () => {
      checksAbortRef.current?.abort();
      askAbortRef.current?.abort();
    };
  }, []);

  // Dual-target composer
  const [composerTarget, setComposerTarget] = useState<ComposerTarget>("agent");

  // Selection & auto-follow state
  const urlPhase = parseWorkflowPhase(searchParams.get("phase"));
  const [following, setFollowing] = useState<boolean>(() => urlPhase === null);
  const [manualSelection, setManualSelection] = useState<CanvasSelection | null>(() =>
    urlPhase ? { kind: "phase", phase: urlPhase } : null,
  );
  const [detachedAtSeq, setDetachedAtSeq] = useState<number | null>(null);

  const mergedTimelineItems = useMemo(
    () => mergeTimelineWithExplore(agent.timeline.items, allExploreSteps),
    [agent.timeline.items, allExploreSteps],
  );

  const latestSelection = useMemo(
    () => findLatestCanvasSelection(mergedTimelineItems, dswProgress.data),
    [dswProgress.data, mergedTimelineItems],
  );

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
  const studioPhase = deriveStudioPhase({ checked, checking: isChecking, broken });

  const headerPhaseSummary = useMemo(() => deriveHeaderPhaseSummary(dswProgress.data), [dswProgress.data]);
  const phaseStates = headerPhaseSummary.states;
  const allPhasesDone =
    headerPhaseSummary.totalCount > 0 && headerPhaseSummary.doneCount === headerPhaseSummary.totalCount;
  const hasPendingApproval = agent.timeline.pendingCallIds.length > 0;
  const turnRunning = agent.timeline.turnStatus === "working" || agent.timeline.turnStatus === "starting";

  // Find active open ask_question / approval_request from the timeline so decisions dock on the sheet
  const openAsk = useMemo<AskQuestionItem | null>(() => {
    for (let i = agent.timeline.items.length - 1; i >= 0; i -= 1) {
      const item = agent.timeline.items[i];
      if (item.kind === "ask_question" && item.state === "open") return item;
    }
    return null;
  }, [agent.timeline.items]);

  const openApproval = useMemo<ApprovalRequestItem | null>(() => {
    for (let i = agent.timeline.items.length - 1; i >= 0; i -= 1) {
      const item = agent.timeline.items[i];
      if (item.kind === "approval_request" && item.state === "open") return item;
    }
    return null;
  }, [agent.timeline.items]);

  const { effective: effectiveSelection, showFollowButton } = useMemo(
    () =>
      computeFollowState({
        following,
        manualSelection,
        latestSelection,
        latestAgentArtifact: agent.timeline.latestAgentArtifact,
        detachedAtSeq,
        agentWorking: turnRunning,
      }),
    [agent.timeline.latestAgentArtifact, detachedAtSeq, following, latestSelection, manualSelection, turnRunning],
  );

  const status = deriveUnifiedStudioStatus({
    phase: studioPhase,
    broken,
    turnStatus: agent.timeline.turnStatus,
    hasPendingApproval,
    exploreWorking: pendingExplore !== null,
    allPhasesDone,
  });

  const sealControl = deriveSealControl({
    phase: studioPhase,
    broken,
    canWrite,
    sealStatus: progress.data?.sealStatus ?? "not_sealed",
  });

  const composerReason = deriveUnifiedComposerReason({
    phase: studioPhase,
    broken,
    canWrite,
    target: composerTarget,
    hasPendingApproval,
    hasOpenAskQuestion: openAsk !== null,
    agentModelUnavailable: agent.error?.code === "AGENT_UNAVAILABLE",
    formulatorUnavailable: askError?.code === "FORMULATOR_OFF",
  });

  const openAddData = useCallback((tab: AddDataTab = "library") => {
    setAddDataDialog({ open: true, tab });
  }, []);

  const handleSelectPhase = useCallback(
    (phaseKey: WorkflowPhaseKey, sourceId?: string) => {
      setManualSelection({ kind: "phase", phase: phaseKey, sourceId });
      setFollowing(false);
      setDetachedAtSeq(agent.timeline.lastSeq);
    },
    [agent.timeline.lastSeq],
  );

  const handleSelectExploreStep = useCallback(
    (step: DataStep) => {
      if (!canFollowUpStep(step)) return;
      setManualSelection({ kind: "explore", stepId: step.id, threadId: step.thread_id });
      setFollowing(false);
      setDetachedAtSeq(agent.timeline.lastSeq);
      setFollowUpStepId(step.id);
      setFollowUpsHidden(false);
      setActiveThreadId(step.thread_id);
    },
    [agent.timeline.lastSeq],
  );

  const handleFollowAgent = useCallback(() => {
    setFollowing(true);
    setManualSelection(null);
    setDetachedAtSeq(null);
  }, []);

  const focusSheet = useCallback(() => {
    canvasRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, []);

  const runChecksForSelection = async (selection: LoadWorkspaceSelection) => {
    checksAbortRef.current?.abort();
    const controller = new AbortController();
    checksAbortRef.current = controller;

    setLastAttemptedSelection(selection);
    setCheckingSelection(selection);
    setCheckingJob(null);
    setChecksError(null);
    setAskError(null);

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

  const askExplore = async (question: string, options?: { parentId?: string | null }) => {
    const trimmed = question.trim();
    if (!trimmed || !canWrite || studioPhase !== "ready" || broken) return;

    const controller = new AbortController();
    askAbortRef.current = controller;
    const parentId = options && "parentId" in options ? (options.parentId ?? null) : followUpStepId;
    setPendingExplore({ parentId, question: trimmed });
    setAskError(null);
    setFollowUpsHidden(true);

    try {
      let tid = activeThreadId;
      if (!tid) {
        tid = (await fetchDataThreads.create(projectId, workspace.id)).data.id;
        setActiveThreadId(tid);
      }
      const step = (await fetchDataThreads.ask(projectId, workspace.id, tid, trimmed, parentId, controller.signal))
        .data;
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: threadsKey(projectId, workspace.id) }),
        queryClient.invalidateQueries({ queryKey: threadKey(projectId, workspace.id, tid) }),
        queryClient.invalidateQueries({ queryKey: dataProgressKey(projectId, workspace.id) }),
      ]);
      if (canFollowUpStep(step)) {
        setFollowUpStepId(step.id);
        setFollowUpsHidden(false);
        setManualSelection({ kind: "explore", stepId: step.id, threadId: step.thread_id });
        setFollowing(false);
        setDetachedAtSeq(agent.timeline.lastSeq);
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
      setPendingExplore(null);
    }
  };

  const stopExploreAsk = () => {
    askAbortRef.current?.abort();
    setPendingExplore(null);
    void queryClient.invalidateQueries({ queryKey: threadsKey(projectId, workspace.id) });
  };

  const handleErrorAction = (action: StudioErrorAction, source: "checks" | "ask" | "agent") => {
    if (source === "checks") setChecksError(null);
    else if (source === "ask") setAskError(null);
    else agent.clearError();

    if (action.kind === "choose_data") {
      openAddData("library");
    } else if (action.kind === "open_seal") {
      setSealOpen(true);
    } else if (action.kind === "clear_parent") {
      setFollowUpStepId(null);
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

  const viewingPhaseKey: WorkflowPhaseKey | null =
    effectiveSelection.kind === "phase" ? effectiveSelection.phase : null;
  const activePhaseKey: WorkflowPhaseKey =
    studioPhase === "empty"
      ? "choose"
      : studioPhase === "checking"
        ? "intake"
        : (viewingPhaseKey ?? headerPhaseSummary.currentPhase);
  const selectedPhaseState = phaseStates.find((st) => st.key === activePhaseKey) ?? phaseStates[0];
  const selectedPhaseItem = dswProgress.data?.phases.find((item) => item.key === activePhaseKey) ?? null;
  const fallbackEmptyProgress = dswProgress.data ?? EMPTY_PROGRESS_FALLBACK;
  const latestAgentPhaseMeta =
    agent.timeline.latestAgentArtifact?.selection.kind === "phase"
      ? PHASE_META_BY_KEY[agent.timeline.latestAgentArtifact.selection.phase]
      : null;

  const selectedExploreStep =
    effectiveSelection.kind === "explore" ? (exploreStepById.get(effectiveSelection.stepId) ?? null) : null;
  const selectedExploreChain = selectedExploreStep ? (exploreChainById.get(selectedExploreStep.id) ?? null) : null;

  const followUpStep = followUpStepId ? (exploreStepById.get(followUpStepId) ?? null) : null;
  const followUpChain = followUpStep ? (exploreChainById.get(followUpStep.id) ?? null) : null;
  const followUpSuggestions = followUpStep ? buildFollowUpSuggestions(followUpStep, schemaColumns) : [];

  const activeComposerError = composerTarget === "agent" ? agent.error : askError;
  const activeComposerRunning = composerTarget === "agent" ? turnRunning || agent.busyAction : pendingExplore !== null;
  const showChooseView =
    studioPhase === "empty" ||
    (studioPhase === "ready" && !broken && !selectedExploreStep && activePhaseKey === "choose");
  const showSheetView =
    !broken &&
    !selectedExploreStep &&
    (studioPhase === "checking" || (studioPhase === "ready" && activePhaseKey !== "choose"));

  // Reminder text for the right timeline while a decision is open on the sheet
  let sheetDecisionReminder: string | null = null;
  if (showSheetView) {
    if (openAsk) {
      const who = openAsk.actor === "steward" ? "Steward" : openAsk.actor === "critic" ? "Critic" : "Data agent";
      sheetDecisionReminder = `${who} asks you`;
    } else if (openApproval) {
      const who =
        openApproval.actor === "steward" ? "Steward" : openApproval.actor === "critic" ? "Critic" : "Data agent";
      sheetDecisionReminder = `${who} asks for approval`;
    } else if (studioPhase === "ready" && activePhaseKey === "intake" && !sealed) {
      sheetDecisionReminder = "Steward asks you · Intake";
    }
  }

  const composer = (
    <StudioComposer
      target={composerTarget}
      onTargetChange={setComposerTarget}
      datasetLabel={datasetRailLabel}
      selectedStepTitle={followUpStep ? stepTitle(followUpStep) : null}
      selectedStepNumber={followUpChain?.number ?? null}
      followUps={followUpSuggestions}
      showFollowUps={Boolean(followUpStep) && !followUpsHidden && !broken && pendingExplore === null && canWrite}
      onHideFollowUps={() => setFollowUpsHidden(true)}
      running={activeComposerRunning}
      canQueueWhileRunning={composerTarget === "agent" && turnRunning}
      hasOpenDecision={composerTarget === "agent" && openAsk !== null}
      reason={composerReason}
      error={activeComposerError}
      editRequest={editRequest}
      onClearContext={() => setFollowUpStepId(null)}
      onErrorAction={(action) => handleErrorAction(action, composerTarget === "agent" ? "agent" : "ask")}
      onSubmit={(text) => {
        if (composerTarget === "agent") {
          if (openAsk) {
            void agent.answerAsk(openAsk.callId, { response: "answer", answer: text });
          } else {
            void agent.sendText(text);
          }
        } else {
          void askExplore(text);
        }
      }}
      onStop={() => {
        if (composerTarget === "agent") void agent.cancelTurn();
        else stopExploreAsk();
      }}
    />
  );

  return (
    <div className="flex min-h-0 flex-1 flex-col bg-background" style={affectTheme}>
      <StudioHeader
        projectId={projectId}
        workspace={workspace}
        workspaces={workspaces}
        currentPhase={!broken ? headerPhaseSummary.currentPhase : undefined}
        viewingPhase={!broken ? viewingPhaseKey : undefined}
        phaseStates={!broken ? phaseStates : undefined}
        doneCount={headerPhaseSummary.doneCount}
        onSelectPhase={(phaseKey) => handleSelectPhase(phaseKey)}
        status={status}
        turnRunning={turnRunning}
        stoppingTurn={agent.busyAction}
        onStopTurn={() => void agent.cancelTurn()}
        agentMode={agent.mode}
        onAgentModeChange={(nextMode) => void agent.changeMode(nextMode)}
        sealControl={sealControl}
        onOpenSeal={() => setSealOpen(true)}
        fullScreen={fullScreen}
        onToggleFullScreen={onToggleFullScreen}
        canWrite={canWrite}
        onNewDataWorkspace={onNewDataWorkspace}
      />

      {/* Responsive split: side-by-side on desktop (lg+), stacked with horizontally-scrolling sheet on top + chat below at ~500px */}
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto lg:flex-row lg:overflow-hidden">
        {/* LEFT / TOP CANVAS: Choose (Studio2) | Data Sheet (Studio4) | Explore Result */}
        <main
          ref={canvasRef}
          aria-label="Data sheet canvas"
          className="relative flex min-h-[26rem] min-w-0 flex-none flex-col overflow-hidden bg-muted/20 lg:min-h-0 lg:flex-1"
        >
          {/* PHASE 01: CHOOSE (Studio2 approved state) */}
          {showChooseView && (
            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain bg-background">
              {checksError && (
                <div className="mx-auto max-w-[820px] px-4 pt-5 sm:px-10">
                  <StudioErrorAlert error={checksError} onAction={(action) => handleErrorAction(action, "checks")} />
                </div>
              )}
              <ChoosePhase
                project={project}
                workspace={workspace}
                canWrite={canWrite}
                progress={fallbackEmptyProgress}
                phaseItem={selectedPhaseItem}
                phaseState={selectedPhaseState}
                handoff={dswHandoff.data}
                handoffLoading={dswHandoff.isPending}
                datasetInfo={resolvedDatasetInfo}
                datasetInfoLoading={false}
                schema={schemaQuery.data}
                schemaLoading={false}
                onSelectPhase={(phaseKey) => handleSelectPhase(phaseKey)}
                onOpenAddData={openAddData}
                onOpenSeal={() => setSealOpen(true)}
                onRunChecks={runChecksForSelection}
                checkingJob={checkingJob}
                isChecking={isChecking}
                chooseArtifacts={agent.timeline.chooseArtifacts}
                onAskAgent={(prompt) => void agent.sendText(prompt)}
                onPickCandidate={(candidateKey, candidateName) => {
                  if (openAsk) {
                    const matchedOpt = openAsk.options.find(
                      (o) => o.label.includes(candidateKey) || o.label.includes(candidateName),
                    );
                    void agent.answerAsk(openAsk.callId, {
                      response: matchedOpt ? "choose" : "answer",
                      answer: matchedOpt ? matchedOpt.label : `Use ${candidateKey} (${candidateName})`,
                    });
                  } else {
                    void agent.sendText(
                      `Use ${candidateKey} (${candidateName}) and take it in through platform intake.`,
                    );
                  }
                }}
                agentBusy={turnRunning || agent.busyAction}
              />
            </div>
          )}

          {/* BROKEN FILE */}
          {studioPhase === "ready" && broken && (
            <div className="flex flex-1 flex-col items-center justify-center gap-3.5 px-6 py-8 text-center">
              <span className="grid size-10 place-items-center rounded-full bg-destructive/10 text-destructive ring-1 ring-destructive/30">
                <AlertCircle className="size-5" aria-hidden="true" />
              </span>
              <b className="font-semibold text-base text-foreground">Dataset file missing</b>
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

          {/* EXPLORE RESULT VIEW (Data Formulator — unchanged) */}
          {studioPhase === "ready" && !broken && selectedExploreStep && selectedExploreChain && (
            <StepResult
              key={selectedExploreStep.id}
              step={selectedExploreStep}
              stepNumber={selectedExploreChain.number}
              parentNumber={selectedExploreChain.parentNumber}
              tabs={
                <div className="flex items-center gap-2">
                  <span className="rounded bg-sky-500/12 px-2 py-0.5 font-mono font-medium text-[11px] text-sky-700 dark:text-sky-300">
                    Explore · {selectedExploreChain.number}
                  </span>
                  <span className="truncate text-muted-foreground text-xs">{selectedExploreChain.title}</span>
                </div>
              }
              schemaColumns={schemaColumns}
              canWrite={canWrite}
              askDisabled={broken || pendingExplore !== null}
              onAskSuggestion={(suggestion) => {
                setComposerTarget("explore");
                void askExplore(suggestion, { parentId: selectedExploreStep.id });
              }}
            />
          )}

          {/* PHASES 02–09 & CHECKING: SHARED DATA SHEET + DOCKED DECISION PANEL */}
          {showSheetView && (
            <>
              {checksError && (
                <div className="mx-4 mt-3 shrink-0 sm:mx-6">
                  <StudioErrorAlert error={checksError} onAction={(action) => handleErrorAction(action, "checks")} />
                </div>
              )}
              <DataSheetCanvas
                project={project}
                workspace={workspace}
                canWrite={canWrite}
                activePhase={activePhaseKey}
                isChecking={isChecking}
                agentWorking={turnRunning}
                progress={dswProgress.data ?? EMPTY_PROGRESS_FALLBACK}
                handoff={dswHandoff.data}
                handoffLoading={dswHandoff.isPending}
                datasetInfo={resolvedDatasetInfo}
                schema={schemaQuery.data}
                openAsk={openAsk}
                openApproval={openApproval}
                submittingCallId={agent.submittingCallId}
                onAnswerAsk={(callId, payload) => void agent.answerAsk(callId, payload)}
                onDecideApproval={(input) => void agent.decideApproval(input)}
                onSelectPhase={(phaseKey) => handleSelectPhase(phaseKey)}
                onOpenAddData={openAddData}
                onOpenSeal={() => setSealOpen(true)}
              />
            </>
          )}

          {/* Docked bottom "Follow the agent" bar */}
          {studioPhase === "ready" && !broken && showFollowButton && (
            <div className="flex shrink-0 items-center justify-between gap-3 border-t bg-background/95 px-4 py-2 backdrop-blur">
              <span className="min-w-0 truncate text-muted-foreground text-xs">
                {latestAgentPhaseMeta
                  ? `Data agent is on ${String(latestAgentPhaseMeta.number).padStart(2, "0")} ${latestAgentPhaseMeta.title}`
                  : "Newer agent activity is available"}
              </span>
              <Button
                type="button"
                size="xs"
                variant="secondary"
                onClick={handleFollowAgent}
                className="h-7 shrink-0 whitespace-nowrap rounded-full px-3 text-xs"
              >
                <ArrowDown data-icon="inline-start" className="size-3" />
                Follow the agent
              </Button>
            </div>
          )}
        </main>

        {/* RIGHT / BOTTOM TIMELINE (~400px on desktop, stacks below sheet on narrow viewports) */}
        <div className="flex min-h-[24rem] flex-none flex-col border-t lg:h-full lg:min-h-0 lg:w-auto lg:border-t-0">
          <WorkspaceTimeline
            projectId={projectId}
            userId={userId}
            studioPhase={studioPhase}
            items={mergedTimelineItems}
            streaming={agent.timeline.streaming}
            turnStatus={agent.timeline.turnStatus}
            activeActor={agent.timeline.activeActor}
            streamStatus={agent.streamStatus}
            selection={effectiveSelection}
            pendingExplore={pendingExplore}
            canWrite={canWrite}
            busyAgentAction={agent.busyAction}
            submittingCallId={agent.submittingCallId}
            allPhasesDone={allPhasesDone}
            hasAgentActivity={agent.timeline.hasAgentActivity}
            decisionsLiveOnSheet={showSheetView}
            sheetDecisionReminder={sheetDecisionReminder}
            onFocusSheet={focusSheet}
            onStartAgent={() => void agent.startAgent()}
            onSelectPhaseCard={(phaseKey, sourceId) => handleSelectPhase(phaseKey, sourceId)}
            onSelectExploreStep={handleSelectExploreStep}
            onRetryExploreStep={(step) => {
              setComposerTarget("explore");
              void askExplore(step.question, { parentId: step.parent_step_id });
            }}
            onEditExploreStep={(step) => {
              setComposerTarget("explore");
              setFollowUpStepId(step.parent_step_id);
              setEditRequest({ id: Date.now(), text: step.question });
            }}
            onAnswerAsk={(callId, payload) => void agent.answerAsk(callId, payload)}
            onDecideApproval={(input) => void agent.decideApproval(input)}
            composer={composer}
          />
        </div>
      </div>

      <AddDataDialog
        project={project}
        workspaceId={workspace.id}
        userId={userId}
        canWrite={canWrite}
        open={addDataDialog.open}
        initialTab={addDataDialog.tab}
        onOpenChange={(open) => setAddDataDialog((current) => ({ ...current, open }))}
        onLoad={(selection) => {
          void runChecksForSelection(selection);
        }}
      />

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
    </div>
  );
}
