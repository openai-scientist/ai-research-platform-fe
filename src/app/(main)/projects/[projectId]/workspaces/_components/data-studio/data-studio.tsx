"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import Link from "next/link";
import { useSearchParams } from "next/navigation";

import { useQueries, useQueryClient } from "@tanstack/react-query";
import { cn } from "cn";
import { AlertCircle, ArrowDown, Check, Play, Sparkles } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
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
  type CanvasSelection,
  type ComposerTarget,
  computeFollowState,
  deriveHeaderPhaseSummary,
  deriveUnifiedComposerReason,
  deriveUnifiedStudioStatus,
  findLatestCanvasSelection,
  mergeTimelineWithExplore,
} from "./timeline-reducer";
import { PHASE_META_BY_KEY, parseWorkflowPhase } from "./workflow/phase-status";
import { PHASE_COMPONENTS } from "./workflow/phases";
import { WorkflowSceneHeader } from "./workflow/scene-header";
import type { WorkflowPhaseKey } from "./workflow/types";
import { type PendingExploreAsk, WorkspaceTimeline } from "./workspace-timeline";

const CHECK_ITEMS: { key: string; title: string }[] = [
  { key: "read", title: "Reading the file" },
  { key: "types", title: "Columns and types" },
  { key: "missing", title: "Missing values" },
  { key: "duplicates", title: "Duplicate rows" },
];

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
 * - Single-row header with workspace switcher, phase chip popover (`02 Understand ●●●●●●●● n/8 ▾`),
 *   status badge, Stop turn button, involvement mode Select, Seal chip, and Full-screen toggle.
 * - Left canvas showing the selected phase artifact (from the 8 DSW phase screens) or a selected
 *   Data Formulator Explore result, auto-following the agent with a floating "Follow the agent" button.
 * - Right ~400px workspace timeline rail with live streamed records, ask_researcher / approval cards,
 *   interleaved Explore Q&A, and a dual-target composer (`Data agent` | `Explore`).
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

  // Dual-target composer & mobile pane toggle (< lg)
  const [composerTarget, setComposerTarget] = useState<ComposerTarget>("agent");
  const [mobilePane, setMobilePane] = useState<"canvas" | "timeline">("canvas");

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

  const headerPhaseSummary = useMemo(
    () =>
      deriveHeaderPhaseSummary({
        progress: dswProgress.data,
        phaseEnteredKey: agent.timeline.phaseEnteredKey,
        timelineCurrentPhase: agent.timeline.currentPhase,
      }),
    [agent.timeline.currentPhase, agent.timeline.phaseEnteredKey, dswProgress.data],
  );
  const phaseStates = headerPhaseSummary.states;
  const allPhasesDone =
    headerPhaseSummary.totalCount > 0 && headerPhaseSummary.doneCount === headerPhaseSummary.totalCount;
  const hasPendingApproval = agent.timeline.pendingCallIds.length > 0;
  const turnRunning = agent.timeline.turnStatus === "working" || agent.timeline.turnStatus === "starting";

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
      setMobilePane("canvas");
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
      setMobilePane("canvas");
    },
    [agent.timeline.lastSeq],
  );

  const handleFollowAgent = useCallback(() => {
    setFollowing(true);
    setManualSelection(null);
    setDetachedAtSeq(null);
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

  const checksFinished = checkingJob?.status === "finished";
  const viewingPhaseKey: WorkflowPhaseKey | null =
    effectiveSelection.kind === "phase" ? effectiveSelection.phase : null;
  const activePhaseKey: WorkflowPhaseKey =
    studioPhase === "empty" ? "choose" : (viewingPhaseKey ?? headerPhaseSummary.currentPhase);
  const selectedPhaseMeta = PHASE_META_BY_KEY[activePhaseKey];
  const selectedPhaseState = phaseStates.find((st) => st.key === activePhaseKey) ?? phaseStates[0];
  const selectedPhaseItem = dswProgress.data?.phases.find((item) => item.key === activePhaseKey) ?? null;
  const PhaseComponent = PHASE_COMPONENTS[activePhaseKey];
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
      reason={composerReason}
      error={activeComposerError}
      editRequest={editRequest}
      onClearContext={() => setFollowUpStepId(null)}
      onErrorAction={(action) => handleErrorAction(action, composerTarget === "agent" ? "agent" : "ask")}
      onSubmit={(text) => {
        if (composerTarget === "agent") {
          void agent.sendText(text);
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

      {/* Narrow-viewport switcher (< lg) so 390–500px viewports stay clean with zero horizontal scroll */}
      <div className="flex shrink-0 items-center justify-between gap-2 border-b bg-muted/20 px-3 py-1.5 lg:hidden">
        <fieldset aria-label="Studio pane" className="inline-flex border-0 rounded-lg bg-muted p-0.5">
          <button
            type="button"
            aria-pressed={mobilePane === "canvas"}
            onClick={() => setMobilePane("canvas")}
            className={cn(
              "h-6.5 cursor-pointer whitespace-nowrap rounded-md px-2.5 text-xs transition-colors",
              mobilePane === "canvas"
                ? "bg-background font-medium text-foreground shadow-2xs"
                : "text-muted-foreground",
            )}
          >
            Canvas
          </button>
          <button
            type="button"
            aria-pressed={mobilePane === "timeline"}
            onClick={() => setMobilePane("timeline")}
            className={cn(
              "inline-flex h-6.5 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md px-2.5 text-xs transition-colors",
              mobilePane === "timeline"
                ? "bg-background font-medium text-foreground shadow-2xs"
                : "text-muted-foreground",
            )}
          >
            <span>Timeline</span>
            {hasPendingApproval && (
              <>
                <span className="size-2 rounded-full bg-amber-500" aria-hidden="true" />
                <span className="sr-only">Needs your answer</span>
              </>
            )}
          </button>
        </fieldset>
        <span className="truncate text-muted-foreground text-xs">{status.label}</span>
      </div>

      <div className="flex min-h-0 flex-1 overflow-hidden">
        {/* LEFT CANVAS: Phase screens as artifacts + Data Formulator Explore results */}
        <main
          aria-label="Selected artifact"
          className={cn(
            "relative min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-muted/20",
            mobilePane === "canvas" ? "flex" : "hidden lg:flex",
          )}
        >
          {/* EMPTY: Phase 01 Choose (direct Add data flow + agent catalogue search path) */}
          {studioPhase === "empty" && (
            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
              <div className="mx-auto flex w-full min-w-0 max-w-5xl flex-col gap-5 px-4 py-5 pb-12 sm:px-6">
                {checksError && (
                  <StudioErrorAlert error={checksError} onAction={(action) => handleErrorAction(action, "checks")} />
                )}
                <WorkflowSceneHeader
                  meta={selectedPhaseMeta}
                  state={selectedPhaseState}
                  goalOverride={selectedPhaseItem?.goal}
                />
                <PhaseComponent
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
                  agentBusy={turnRunning || agent.busyAction}
                />
              </div>
            </div>
          )}

          {/* CHECKING */}
          {studioPhase === "checking" && (
            <div className="flex flex-1 items-center justify-center overflow-y-auto px-6 py-8">
              <div className="flex w-full max-w-md flex-col gap-3.5">
                <div className="flex flex-col gap-1">
                  <b className="font-semibold text-base text-foreground">Checking {activeDatasetName}</b>
                  <span className="text-muted-foreground text-xs">
                    Running deterministic intake checks. This takes a few seconds.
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

          {/* READY: EXPLORE RESULT VIEW */}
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

          {/* READY: WORKFLOW PHASE ARTIFACT VIEW */}
          {studioPhase === "ready" && !broken && !selectedExploreStep && (
            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
              <div className="mx-auto flex w-full min-w-0 max-w-5xl flex-col gap-5 px-4 py-5 pb-16 sm:px-6">
                {checksError && (
                  <StudioErrorAlert error={checksError} onAction={(action) => handleErrorAction(action, "checks")} />
                )}

                {!agent.timeline.hasAgentActivity && !turnRunning && canWrite && (
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-card px-4 py-3 shadow-2xs ring-1 ring-sky-500/30">
                    <div className="flex min-w-0 items-center gap-2.5">
                      <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-sky-500/12 text-sky-700 dark:text-sky-300">
                        <Sparkles className="size-4" aria-hidden="true" />
                      </span>
                      <div className="min-w-0">
                        <p className="font-semibold text-foreground text-sm">Ready to run the data stage</p>
                        <p className="text-muted-foreground text-xs">
                          Start the data agent to work through all 9 phases and ask whenever a decision is yours.
                        </p>
                      </div>
                    </div>
                    <Button
                      type="button"
                      size="sm"
                      disabled={agent.busyAction}
                      onClick={() => void agent.startAgent()}
                      className="shrink-0 whitespace-nowrap"
                    >
                      {agent.busyAction ? <Spinner className="size-3.5" /> : <Play className="size-3.5" />}
                      Start the data agent
                    </Button>
                  </div>
                )}

                {dswProgress.isPending && !dswProgress.data ? (
                  <div role="status" aria-label="Loading phase" className="flex flex-col gap-4">
                    <Skeleton className="h-16 w-full max-w-2xl" />
                    <Skeleton className="h-44 w-full rounded-xl" />
                    <Skeleton className="h-44 w-full rounded-xl" />
                  </div>
                ) : dswProgress.data ? (
                  <>
                    <WorkflowSceneHeader
                      meta={selectedPhaseMeta}
                      state={selectedPhaseState}
                      goalOverride={selectedPhaseItem?.goal}
                    />
                    <PhaseComponent
                      project={project}
                      workspace={workspace}
                      canWrite={canWrite}
                      progress={dswProgress.data}
                      phaseItem={selectedPhaseItem}
                      phaseState={selectedPhaseState}
                      handoff={dswHandoff.data}
                      handoffLoading={dswHandoff.isPending}
                      datasetInfo={resolvedDatasetInfo}
                      datasetInfoLoading={!checkingSelection && (handoff.isPending || datasetInfo.isPending)}
                      schema={schemaQuery.data}
                      schemaLoading={checked && (handoff.isPending || schemaQuery.isPending)}
                      onSelectPhase={(phaseKey) => handleSelectPhase(phaseKey)}
                      onOpenAddData={openAddData}
                      onOpenSeal={() => setSealOpen(true)}
                      onRunChecks={runChecksForSelection}
                      checkingJob={checkingJob}
                      isChecking={isChecking}
                      chooseArtifacts={agent.timeline.chooseArtifacts}
                      onAskAgent={(prompt) => void agent.sendText(prompt)}
                      agentBusy={turnRunning || agent.busyAction}
                    />
                  </>
                ) : null}
              </div>
            </div>
          )}

          {/* Docked bottom "Follow the agent" bar — never floats over tables or content mid-page */}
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

        {/* RIGHT TIMELINE (~400px) */}
        <div
          className={cn(
            "min-h-0 flex-col",
            mobilePane === "timeline" ? "flex w-full flex-1 lg:w-auto lg:flex-none" : "hidden lg:flex",
          )}
        >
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
            onStartAgent={() => void agent.startAgent()}
            onSelectPhaseCard={(phaseNumber, sourceId) => handleSelectPhase(phaseNumber, sourceId)}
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
