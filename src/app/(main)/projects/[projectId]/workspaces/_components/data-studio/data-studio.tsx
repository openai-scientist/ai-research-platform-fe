"use client";

import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";

import { useQueryClient } from "@tanstack/react-query";
import { AlertCircle } from "lucide-react";
import { toast } from "sonner";

import { useRunAnswerGate } from "@/components/run-answer-gate";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { isDataRunMismatch, useDataRunScope } from "@/hooks/use-data-run-scope";
import {
  dataHandoffKey,
  dataProgressKey,
  dataSchemaKey,
  isDatasetFileMissingError,
  useDataHandoffQuery,
  useDataProgressQuery,
  useWorkspaceDatasetInfo,
  useWorkspaceSchemaQuery,
} from "@/hooks/use-data-studio";
import { invalidateDswWorkspace, useDswHandoffQuery, useDswProgressQuery } from "@/hooks/use-dsw-workflow";
import { useWorkspaceAgent } from "@/hooks/use-workspace-agent";
import { useCreateWorkspaceMutation, workspacesKey } from "@/hooks/use-workspaces-query";
import { dswAgentChat, dswProgressPhase, ensureWorkspaceOpened, outcomeOf } from "@/lib/api/services/dsw";
import { type DataJob, fetchDataAsk, formatJobErrorMessage, jobErrorCode } from "@/lib/api/services/fetch-data-ask";
import type { ProjectItem } from "@/lib/api/services/fetch-project";
import type { ProjectWorkspace } from "@/lib/api/services/fetch-workspaces";
import type { RunDetail } from "@/lib/api/services/stage-runs";
import { projectRefOf } from "@/lib/projects/project-ref";
import { workspaceUrl } from "@/lib/projects/project-url";
import { workspaceLabel } from "@/lib/projects/stage-name";
import { ApiError } from "@/types/api";

import { RunStarter } from "../../../_components/run-starter";
import { exploreUrl } from "../../../explore/_components/explore-url";
import { EndRunButton } from "../end-run-dialog";
import { useNextHandoff } from "../next-handoff";
import { RunClosingCard } from "../run-closing";
import { StudioLayout } from "../studio-layout";
import { useEndedRun } from "../use-ended-run";
import { useStudioLoading } from "../use-studio-loading";
import { askScreen, questionForWorkspaceFocus, WorkspaceAskContext, type WorkspaceAskFocus } from "../workspace-ask";
import { AddDataDialog, type AddDataTab, type LoadWorkspaceSelection } from "./add-data-dialog";
import { affectTheme } from "./affect-theme";
import { runName } from "./data-runs";
import {
  datasetDetailHref,
  datasetsListHref,
  describeStudioError,
  type StudioErrorAction,
  type StudioInlineError,
} from "./data-studio-errors";
import { handedOnSays } from "./handoff-next";
import { recordStart } from "./run-adapter";
import { RunBar } from "./run-bar";
import { RunEditor, type View, viewOf } from "./run-editor";
import { dataRunResult } from "./run-result";
import { DataSheetCanvas } from "./sheet/data-sheet-canvas";
import { PausedRunBanner } from "./sheet/live-agent-choreography";
import { useDataSheetWorkspace } from "./sheet/use-data-sheet-workspace";
import { summarizeBindingConstraints } from "./steward-context";
import { StudioComposer, useNowComposerMode } from "./studio-composer";
import { StudioErrorAlert, toastStudioError } from "./studio-error-alert";
import { AgentControls } from "./studio-header";
import { deriveSealControl, deriveStudioPhase, isStudioBroken } from "./studio-model";
import {
  askLeftForLater,
  type CanvasSelection,
  computeFollowState,
  deriveHeaderPhaseSummary,
  derivePauseExplanation,
  deriveUnifiedComposerReason,
  deriveUnifiedStudioStatus,
  findLatestCanvasSelection,
  type TimelineItem,
} from "./timeline-reducer";
import { useGoalDecision } from "./use-goal-decision";
import { useFinishRun } from "./use-handoffs";
import { ChoosePhase } from "./workflow/phase-0-choose";
import { PHASE_META_BY_KEY, parseWorkflowPhase } from "./workflow/phase-status";
import type { DerivedPhaseState, WorkflowPhaseKey } from "./workflow/types";
import { rememberSeal, saveSetupNote } from "./workspace-adapter";
import { isRunPhase } from "./workspace-model";
import { useOpenDecisions, WorkspaceTimeline } from "./workspace-timeline";

type OptimisticTimelineItem = TimelineItem & { afterSeq?: number };

function monotonicIso(items: readonly TimelineItem[]): string {
  let latestMs = Date.now();
  for (const item of items) {
    const parsed = Date.parse(item.createdAt);
    if (Number.isFinite(parsed) && parsed >= latestMs) {
      latestMs = parsed + 1;
    }
  }
  return new Date(latestMs).toISOString();
}

const runStatus = {
  done: "completed",
  needs_you: "waiting",
  working: "running",
  checking: "running",
  starting: "running",
  paused: "paused",
  ready: "paused",
  no_data: "waiting",
} as const;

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
    <div
      role="status"
      className="fixed inset-0 z-50 flex min-h-0 flex-col overflow-hidden bg-background"
      aria-label="Loading workspace studio"
    >
      {/* Top bar matching StudioLayout */}
      <div className="flex min-h-11 shrink-0 items-center gap-2 border-b px-3.5">
        <Skeleton className="h-6 w-28 rounded-md" />
        <Skeleton className="h-6 w-44 rounded-md" />
        <div className="ml-auto flex items-center gap-2">
          <Skeleton className="h-6 w-24 rounded-full" />
          <Skeleton className="h-6 w-24 rounded-md" />
          <Skeleton className="size-7 rounded-md" />
          <Skeleton className="size-7 rounded-md" />
        </div>
      </div>

      {/* 3-column shell matching StudioLayout: Left sidebar | Center canvas | Right agent rail */}
      <div className="grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)] lg:grid-cols-[15.5rem_minmax(0,1fr)] xl:grid-cols-[15.5rem_minmax(0,1fr)_23rem]">
        {/* Left sidebar */}
        <aside className="flex min-h-0 flex-col border-r bg-sidebar max-lg:hidden">
          <div className="flex flex-col gap-2 border-b border-border/70 px-3 py-3">
            <div className="flex items-center gap-2">
              <Skeleton className="size-7 shrink-0 rounded-md" />
              <div className="flex min-w-0 flex-1 flex-col gap-1">
                <Skeleton className="h-3.5 w-24" />
                <Skeleton className="h-3 w-28" />
              </div>
            </div>
            <Skeleton className="h-8 w-full rounded-lg" />
            <Skeleton className="h-7 w-full rounded-lg" />
          </div>

          <div className="flex flex-1 flex-col gap-3 px-3 py-4">
            <div className="flex items-baseline justify-between">
              <Skeleton className="h-6 w-14" />
              <Skeleton className="h-3 w-16" />
            </div>
            <div className="flex flex-col gap-2.5 pt-1">
              {[1, 2, 3, 4, 5, 6].map((item) => (
                <div key={item} className="flex items-center gap-2.5 px-1">
                  <Skeleton className="size-6 shrink-0 rounded-full" />
                  <div className="flex flex-1 flex-col gap-1">
                    <Skeleton className="h-3.5 w-24" />
                    <Skeleton className="h-2.5 w-32" />
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="flex flex-col gap-2 border-t border-border/70 px-3 py-3">
            <Skeleton className="h-3 w-20" />
            <Skeleton className="h-6 w-28 rounded-md" />
            <Skeleton className="h-6 w-24 rounded-md" />
            <Skeleton className="h-6 w-24 rounded-md" />
          </div>
        </aside>

        {/* Center canvas */}
        <div className="flex min-h-0 min-w-0 flex-col overflow-hidden bg-background">
          <div className="mx-auto flex w-full max-w-[1200px] flex-1 flex-col gap-4 px-4 pt-4 pb-8 md:px-6">
            {/* Step header */}
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="flex min-w-0 flex-1 items-start gap-3">
                <Skeleton className="h-9 w-10 shrink-0 rounded-md" />
                <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                  <Skeleton className="h-3 w-36" />
                  <Skeleton className="h-6 w-72 max-w-full" />
                  <Skeleton className="h-3.5 w-96 max-w-full" />
                </div>
              </div>
              <div className="flex items-center gap-2">
                <Skeleton className="h-7 w-24 rounded-full" />
                <Skeleton className="h-7 w-32 rounded-lg" />
              </div>
            </div>

            {/* Step rail */}
            <Skeleton className="h-1.5 w-full rounded-full" />

            {/* KPI row */}
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
              {[1, 2, 3, 4].map((card) => (
                <Skeleton key={card} className="h-16 w-full rounded-xl" />
              ))}
            </div>

            {/* Main workspace surface */}
            <Skeleton className="min-h-72 w-full flex-1 rounded-2xl" />
          </div>
        </div>

        {/* Right agent rail */}
        <aside className="flex min-h-0 flex-col border-l bg-sidebar max-xl:hidden">
          <div className="flex items-center gap-4 border-b px-3.5 py-2.5">
            <Skeleton className="h-4 w-10" />
            <Skeleton className="h-4 w-16" />
            <Skeleton className="h-4 w-24" />
          </div>
          <div className="flex flex-1 flex-col gap-3.5 p-3">
            <Skeleton className="h-16 w-full rounded-xl" />
            <div className="grid grid-cols-3 gap-2">
              {[1, 2, 3].map((tile) => (
                <Skeleton key={tile} className="h-16 w-full rounded-xl" />
              ))}
            </div>
            <Skeleton className="h-44 w-full rounded-xl" />
            <Skeleton className="mt-auto h-20 w-full rounded-xl" />
          </div>
        </aside>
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
  renderSidebar,
  project,
  userId,
  workspace,
  homeWorkspace,
  runId,
  runLabel,
  runTitle,
  runStatus: serverRunStatus,
  runDatasets,
  publishedVersionId = null,
  runPlan,
  runStartedBy,
  runFinishedBy,
  runReason,
  researchGoal,
  goalReview,
  historyHref,
  galleryHref,
  canWrite,
  canAsk = canWrite,
}: {
  renderSidebar: (
    active: WorkflowPhaseKey,
    states: readonly DerivedPhaseState[],
    select: (phase: WorkflowPhaseKey) => void,
  ) => ReactNode;
  project: ProjectItem;
  userId: string;
  /** The run's own record. */
  workspace: ProjectWorkspace;
  homeWorkspace: ProjectWorkspace;
  runId: string;
  runLabel: string;
  runTitle: string;
  runStatus: RunDetail["status"];
  runDatasets?: RunDetail["datasets"];
  /** The dataset version this run published, which its Data Card describes. */
  publishedVersionId?: string | null;
  runPlan?: RunDetail["plan"];
  runStartedBy?: RunDetail["started_by"];
  runFinishedBy?: RunDetail["finished_by"];
  /** Why the run was ended early. */
  runReason?: RunDetail["reason"];
  researchGoal?: string | null;
  goalReview?: RunDetail["goal_review"];
  /** The workspace's run history, where the run bar's back link goes. */
  historyHref: string;
  /** The Data workspaces gallery, where the run bar's exit goes. */
  galleryHref: string;
  canWrite: boolean;
  /** May ask the read-only assistant, also once the run is finished. */
  canAsk?: boolean;
}) {
  const getDataRunId = useDataRunScope();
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

  // Dialog states
  const [addDataDialog, setAddDataDialog] = useState<{ open: boolean; tab: AddDataTab }>({
    open: false,
    tab: "library",
  });
  const [openChatRequest, setOpenChatRequest] = useState(0);

  // Checks job state
  const [checkingSelection, setCheckingSelection] = useState<LoadWorkspaceSelection | null>(null);
  const [checkingJob, setCheckingJob] = useState<DataJob | null>(null);
  const [checksError, setChecksError] = useState<StudioInlineError | null>(null);
  const [lastAttemptedSelection, setLastAttemptedSelection] = useState<LoadWorkspaceSelection | null>(null);
  const checksAbortRef = useRef<AbortController | null>(null);

  const loadedVersionId = checkingSelection?.versionId ?? handoff.data?.platformVersionId ?? null;
  const schemaQuery = useWorkspaceSchemaQuery(projectId, workspace.id, loadedVersionId, checked);
  const publishedSchema = useWorkspaceSchemaQuery(
    projectId,
    workspace.id,
    publishedVersionId,
    checked && Boolean(publishedVersionId),
  );
  const datasetInfo = useWorkspaceDatasetInfo(projectId, handoff.data, checked && !progressBroken, schemaQuery.data);

  // Live workspace agent session & SSE Study Record timeline
  const gate = useRunAnswerGate();
  const agent = useWorkspaceAgent({
    projectId,
    workspaceId: workspace.id,
    enabled: !progress.isPending,
    canWrite,
    canAsk,
  });

  const { error: agentError, clearError: clearAgentError } = agent;
  useEffect(() => {
    if (!agentError) return;
    toastStudioError(agentError);
    if (agentError.code !== "AGENT_UNAVAILABLE") {
      clearAgentError();
    }
  }, [agentError, clearAgentError]);

  useEffect(() => {
    return () => {
      checksAbortRef.current?.abort();
    };
  }, []);

  // Selection & auto-follow state
  const rawUrlPhase = parseWorkflowPhase(searchParams.get("phase"));
  const urlPhase = rawUrlPhase === "choose" ? null : rawUrlPhase;
  const [following, setFollowing] = useState<boolean>(() => urlPhase === null);
  const [manualSelection, setManualSelection] = useState<CanvasSelection | null>(() =>
    urlPhase ? { kind: "phase", phase: urlPhase } : null,
  );
  const [detachedAtSeq, setDetachedAtSeq] = useState<number | null>(null);

  const router = useRouter();
  const create = useCreateWorkspaceMutation(projectId);
  const [branchPhase, setBranchPhase] = useState<WorkflowPhaseKey | null>(null);
  const [branching, setBranching] = useState(false);

  const [local, setLocal] = useState<OptimisticTimelineItem[]>([]);
  const [localTutor, setLocalTutor] = useState<OptimisticTimelineItem[]>([]);
  const timelineItems = useMemo(() => {
    const serverMessages = agent.timeline.items.filter((i) => i.kind === "user_message");
    const pendingLocal = local.filter((item) => {
      if (item.kind !== "user_message" || !item.id.startsWith("optimistic-")) return true;
      const needle = item.text.trim();
      const afterSeq = item.afterSeq ?? -1;
      return !serverMessages.some((serverItem) => {
        if (serverItem.seq <= afterSeq) return false;
        const display = (agent.userTextOverrides.get(serverItem.id) ?? serverItem.text).trim();
        const raw = serverItem.text.trim();
        return display === needle || display.startsWith(needle) || raw === needle || raw.includes(needle);
      });
    });
    return [...agent.timeline.items, ...pendingLocal].sort((a, b) => a.seq - b.seq);
  }, [agent.timeline.items, agent.userTextOverrides, local]);

  const tutorTimeline = useMemo(() => {
    const serverTutorMessages = agent.timeline.tutor.items.filter((i) => i.kind === "user_message");
    const pendingTutor = localTutor.filter((item) => {
      if (item.kind !== "user_message" || !item.id.startsWith("optimistic-tutor-")) return true;
      const needle = item.text.trim();
      const afterSeq = item.afterSeq ?? -1;
      return !serverTutorMessages.some((serverItem) => {
        if (serverItem.seq <= afterSeq) return false;
        const raw = serverItem.text.trim();
        return raw === needle || raw.includes(needle);
      });
    });
    return {
      ...agent.timeline.tutor,
      items: [...agent.timeline.tutor.items, ...pendingTutor].sort((a, b) => a.seq - b.seq),
    };
  }, [agent.timeline.tutor, localTutor]);

  const latestSelection = useMemo(
    () => findLatestCanvasSelection(agent.timeline.items, dswProgress.data),
    [dswProgress.data, agent.timeline.items],
  );

  const isChecking = checkingSelection !== null;
  const broken = useMemo(
    () =>
      isStudioBroken({
        progressError: progress.error,
        handoffError: handoff.error,
        schemaError: schemaQuery.error,
        checksErrorCode: checksError?.code,
        checking: isChecking,
      }),
    [progress.error, handoff.error, schemaQuery.error, checksError?.code, isChecking],
  );
  const completed = serverRunStatus === "completed";
  const studioPhase = deriveStudioPhase({ checked: checked || completed, checking: isChecking, broken });

  const headerPhaseSummary = useMemo(() => deriveHeaderPhaseSummary(dswProgress.data), [dswProgress.data]);
  const dswActiveRunId = getDataRunId(projectId, workspace.id);
  const [advancingPhase, setAdvancingPhase] = useState(false);
  const reviewCode = dswProgress.data?.publication_review?.code;
  const published = dswProgress.data?.phases.some((p) => p.key === "handoff" && p.published) === true;
  const resolvedPhaseStates = useMemo(
    () =>
      completed
        ? headerPhaseSummary.states.map((state) => ({
            ...state,
            status: "done" as const,
            summary: "Done",
            needsYou: false,
            isCurrent: state.key === "handoff",
            progressPercent: 100,
          }))
        : headerPhaseSummary.states,
    [completed, headerPhaseSummary.states],
  );

  const donePhaseCount = useMemo(
    () => resolvedPhaseStates.filter((s) => s.status === "done").length,
    [resolvedPhaseStates],
  );
  const allPhasesDone = resolvedPhaseStates.length > 0 && donePhaseCount === resolvedPhaseStates.length;
  const hasPendingApproval = agent.timeline.pendingCallIds.length > 0;
  const turnRunning = agent.timeline.turnStatus === "working" || agent.timeline.turnStatus === "starting";
  const tutorRunning =
    agent.timeline.tutor.turnStatus === "working" || agent.timeline.tutor.turnStatus === "starting" || agent.tutorBusy;

  // Find active open ask_question / approval_request from the timeline so decisions dock on the sheet
  const { openAsk, openApproval, openApprovals } = useOpenDecisions(agent.timeline.items);
  const deferredAsk = useMemo(
    () => askLeftForLater(agent.timeline.items, agent.timeline.deferredMoves),
    [agent.timeline.items, agent.timeline.deferredMoves],
  );

  const showDswPausedBanner =
    !turnRunning &&
    !hasPendingApproval &&
    !openAsk &&
    !openApproval &&
    !allPhasesDone &&
    !isChecking &&
    !completed &&
    agent.timeline.hasAgentActivity;
  const endedRun = useEndedRun(projectId, { status: serverRunStatus, finished_by: runFinishedBy, reason: runReason });
  const dswPauseExplanation = useMemo(
    () => endedRun ?? (showDswPausedBanner ? derivePauseExplanation(agent.timeline) : null),
    [agent.timeline, endedRun, showDswPausedBanner],
  );

  // Automatically finalize the Data run once all 9 steps reach done (covers both UI publish and agent-driven publish).
  const autoCompletedDswRunRef = useRef<Set<string>>(new Set());
  /** The run whose toast already said it is completed, and where it went. */
  const saidCompletedRef = useRef<string | null>(null);
  const prevDswStatusRef = useRef<{ id: string | null; status: RunDetail["status"] }>({
    id: dswActiveRunId,
    status: serverRunStatus,
  });
  const dswRunToastDescription = [runLabel, runTitle || workspaceLabel("data", workspace.name)]
    .filter(Boolean)
    .join(" · ");

  useEffect(() => {
    const prev = prevDswStatusRef.current;
    prevDswStatusRef.current = { id: dswActiveRunId, status: serverRunStatus };
    if (
      dswActiveRunId &&
      prev.id === dswActiveRunId &&
      prev.status === "running" &&
      serverRunStatus === "completed" &&
      saidCompletedRef.current !== dswActiveRunId
    ) {
      toast.success("Data run completed", {
        id: `dsw-run-completed-${dswActiveRunId}`,
        description: dswRunToastDescription || undefined,
      });
    }
  }, [dswActiveRunId, dswRunToastDescription, serverRunStatus]);

  const dswCompletedReady =
    canWrite &&
    Boolean(dswActiveRunId) &&
    serverRunStatus === "running" &&
    published &&
    allPhasesDone &&
    !turnRunning &&
    !hasPendingApproval &&
    !openAsk &&
    !openApproval &&
    !agent.isReplaying;
  const { mutateAsync: finishRun, isError: finishFailed } = useFinishRun(projectId, workspace.id);
  const nextStage = useNextHandoff(project, "data", {
    id: runId,
    workspaceId: workspace.id,
    title: runTitle,
    finishing: dswCompletedReady && !finishFailed,
  });
  useEffect(() => {
    if (!dswCompletedReady || !dswActiveRunId) return;
    if (autoCompletedDswRunRef.current.has(dswActiveRunId)) return;
    autoCompletedDswRunRef.current.add(dswActiveRunId);
    const finish = async () => {
      try {
        const done = await finishRun(dswActiveRunId);
        // the page may show the run as completed before this answer: the same toast then also says where it went
        saidCompletedRef.current = dswActiveRunId;
        toast.success("Data run completed", {
          id: `dsw-run-completed-${dswActiveRunId}`,
          description:
            [dswRunToastDescription, handedOnSays(done.data.handed_on)].filter(Boolean).join(" · ") || undefined,
        });
        await queryClient.invalidateQueries({ queryKey: ["stage-history", projectId] });
      } catch (error) {
        // completed from elsewhere (another tab): nothing is left to do
        if (error instanceof ApiError && error.code === "RUN_FINISHED") return;
        toast.warning("The run is still open", {
          id: `dsw-run-finish-failed-${dswActiveRunId}`,
          description: error instanceof ApiError ? error.message : "Closing the run failed.",
          duration: Number.POSITIVE_INFINITY,
          action: { label: "Finish run", onClick: () => void finish() },
        });
      }
    };
    void finish();
  }, [dswActiveRunId, dswCompletedReady, dswRunToastDescription, finishRun, projectId, queryClient]);

  const [storyPhase, setStoryPhase] = useState<WorkflowPhaseKey | null>(null);
  const [debateBusy, setDebateBusy] = useState(false);
  const authoritativePhase =
    completed || published
      ? "handoff"
      : (dswProgress.data?.phases.find((p) => p.current)?.key ??
        agent.timeline.phaseEnteredKey ??
        headerPhaseSummary.currentPhase);

  const liveWorkingPhase: WorkflowPhaseKey | null = isChecking
    ? "intake"
    : turnRunning && !openAsk && !openApproval
      ? authoritativePhase
      : null;

  const reviewingGoal = Boolean(
    canWrite &&
      goalReview &&
      dswActiveRunId &&
      !broken &&
      !allPhasesDone &&
      !agent.isReplaying &&
      !turnRunning &&
      !hasPendingApproval &&
      !openAsk &&
      !openApproval &&
      studioPhase === "ready",
  );
  const agentIdle =
    !completed &&
    !published &&
    !agent.isReplaying &&
    !agent.busyAction &&
    !turnRunning &&
    !hasPendingApproval &&
    !openAsk &&
    !openApproval &&
    agent.timeline.hasAgentActivity;
  const phaseStates = useMemo(
    () =>
      liveWorkingPhase || reviewingGoal
        ? resolvedPhaseStates.map((st) =>
            st.key === (liveWorkingPhase ?? authoritativePhase) && st.status !== "done"
              ? {
                  ...st,
                  status: reviewingGoal ? ("needs_you" as const) : ("in_progress" as const),
                  needsYou: reviewingGoal,
                }
              : st,
          )
        : agentIdle
          ? resolvedPhaseStates.map((st) => ({ ...st, paused: true }))
          : resolvedPhaseStates,
    [resolvedPhaseStates, liveWorkingPhase, reviewingGoal, authoritativePhase, agentIdle],
  );

  const followTargetSelection = useMemo<CanvasSelection>(() => {
    const targetPhase = liveWorkingPhase ?? authoritativePhase;
    if (targetPhase) {
      return latestSelection.phase === targetPhase ? latestSelection : { kind: "phase", phase: targetPhase };
    }
    return latestSelection;
  }, [authoritativePhase, latestSelection, liveWorkingPhase]);

  // Follow the recorded phase, including approved returns to an earlier step.
  const { effective: effectiveSelection } = useMemo(
    () =>
      computeFollowState({
        following,
        manualSelection,
        latestSelection: followTargetSelection,
        latestAgentArtifact: null,
        detachedAtSeq,
        agentWorking: turnRunning,
      }),
    [detachedAtSeq, followTargetSelection, following, manualSelection, turnRunning],
  );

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
    hasPendingApproval,
    hasOpenAskQuestion: openAsk !== null,
    agentModelUnavailable: agent.error?.code === "AGENT_UNAVAILABLE",
  });

  const openAddData = useCallback((tab: AddDataTab = "library") => {
    setAddDataDialog({ open: true, tab });
  }, []);

  const [view, setView] = useState<View>("grid");
  const prevAuthoritativePhaseRef = useRef<WorkflowPhaseKey | null>(authoritativePhase);
  useEffect(() => {
    const prev = prevAuthoritativePhaseRef.current;
    prevAuthoritativePhaseRef.current = authoritativePhase;
    if (!prev || !authoritativePhase || prev === authoritativePhase || prev === "choose") return;
    if (manualSelection?.phase === prev) {
      setView("grid");
      setFollowing(true);
      setManualSelection(null);
      setDetachedAtSeq(null);
    }
  }, [authoritativePhase, manualSelection?.phase]);

  const handleSelectPhase = useCallback(
    (phaseKey: WorkflowPhaseKey, sourceId?: string) => {
      if (phaseKey === "choose") return;
      setStoryPhase(null);
      setView(sourceId ? viewOf(phaseKey) : "grid");
      if (!sourceId && phaseKey === followTargetSelection.phase) {
        setFollowing(true);
        setManualSelection(null);
        setDetachedAtSeq(null);
        return;
      }
      setManualSelection({ kind: "phase", phase: phaseKey, sourceId });
      setFollowing(false);
      setDetachedAtSeq(agent.timeline.lastSeq);
    },
    [agent.timeline.lastSeq, followTargetSelection.phase],
  );

  const handleFollowAgent = useCallback(
    (targetPhase?: WorkflowPhaseKey) => {
      setStoryPhase(null);
      setView("grid");
      if (targetPhase && targetPhase !== followTargetSelection.phase) {
        setManualSelection({ kind: "phase", phase: targetPhase });
        setFollowing(false);
        setDetachedAtSeq(null);
        return;
      }
      setFollowing(true);
      setManualSelection(null);
      setDetachedAtSeq(null);
    },
    [followTargetSelection.phase],
  );

  const handleOpenSeal = useCallback(() => {
    setView("grid");
    handleSelectPhase("intake");
  }, [handleSelectPhase]);

  const handleAdvancePhase = useCallback(
    async (targetPhase: "verify" | "handoff") => {
      if (advancingPhase || !canWrite || published || !dswActiveRunId) return;
      const current = dswProgress.data?.phases.find((phase) => phase.current);
      if (current?.key !== (targetPhase === "verify" ? "explore" : "verify") || current.ready !== true) {
        toast.error("Complete the current step before continuing.");
        return;
      }
      if (!(await gate.confirm(`move on to ${PHASE_META_BY_KEY[targetPhase].title}`))) return;
      setAdvancingPhase(true);
      try {
        await dswProgressPhase.changePhase(
          projectId,
          workspace.id,
          { to: targetPhase, summary: `Continue from ${current.name} to ${PHASE_META_BY_KEY[targetPhase].title}.` },
          dswActiveRunId,
        );
        handleFollowAgent();
      } catch (error) {
        toast.error(error instanceof Error ? error.message : "Could not change the current step.");
      } finally {
        try {
          await Promise.all([
            invalidateDswWorkspace(queryClient, projectId, workspace.id),
            queryClient.invalidateQueries({ queryKey: dataProgressKey(projectId, workspace.id) }),
          ]);
        } finally {
          setAdvancingPhase(false);
        }
      }
    },
    [
      advancingPhase,
      canWrite,
      published,
      dswActiveRunId,
      dswProgress.data,
      gate.confirm,
      handleFollowAgent,
      projectId,
      queryClient,
      workspace.id,
    ],
  );
  const handleAnswerAsk = useCallback(
    (
      callId: string,
      payload: { response: "choose" | "answer" | "clarify"; answer: string } | { response: "delegate" | "defer" },
    ) => {
      void agent.answerAsk(callId, payload);
    },
    [agent],
  );

  const activeRowCount = checkingSelection?.rowCount ?? schemaQuery.data?.rows ?? datasetInfo.data?.rows ?? null;
  const activeColumnCount =
    checkingSelection?.columnCount ?? schemaQuery.data?.column_count ?? datasetInfo.data?.columns ?? null;

  const resolvedDatasetInfo = useMemo(() => {
    if (checkingSelection) {
      return {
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
    if (!datasetInfo.data) return undefined;
    return {
      ...datasetInfo.data,
      rows: activeRowCount,
      columns: activeColumnCount,
    };
  }, [activeColumnCount, activeRowCount, checkingSelection, datasetInfo.data]);

  const storySeen = useRef(new Set<string>());
  const viewingPhaseKey = following && storyPhase && !openAsk && !openApproval ? storyPhase : effectiveSelection.phase;
  const activePhaseKey: WorkflowPhaseKey =
    studioPhase === "empty"
      ? "choose"
      : studioPhase === "checking"
        ? manualSelection?.phase && manualSelection.phase !== "choose"
          ? manualSelection.phase
          : "intake"
        : viewingPhaseKey && viewingPhaseKey !== "choose"
          ? viewingPhaseKey
          : headerPhaseSummary.currentPhase !== "choose"
            ? headerPhaseSummary.currentPhase
            : "intake";

  const showChooseView = studioPhase === "empty";
  const showSheetView =
    !broken && activePhaseKey !== "choose" && (studioPhase === "checking" || studioPhase === "ready");

  // Shared controller connecting the left Data Sheet with the right-rail Decision Card
  const sheetController = useDataSheetWorkspace({
    project,
    workspace,
    canWrite: canWrite && serverRunStatus === "running",
    sheetActive: !progress.isPending && showSheetView,
    activePhase: activePhaseKey,
    following: following && activePhaseKey === followTargetSelection.phase,
    story: {
      phase: storyPhase,
      setPhase: setStoryPhase,
      seen: storySeen,
      live: following && turnRunning && activePhaseKey === authoritativePhase && !openAsk && !openApproval,
    },
    debateBusy,
    onDebateBusyChange: setDebateBusy,
    isChecking,
    agentWorking: turnRunning || agent.busyAction || agent.isReplaying,
    deferredMoves: agent.timeline.deferredMoves,
    deferredAsk,
    onAnswerDeferred: agent.answerDeferred,
    returnReason: agent.timeline.phaseEnteredKey === activePhaseKey ? agent.timeline.returnReason : null,
    stopReason:
      dswPauseExplanation && ["failed", "interrupted", "budget"].includes(dswPauseExplanation.kind)
        ? `${dswPauseExplanation.title}. ${dswPauseExplanation.reason}`
        : null,
    progress: dswProgress.data ?? EMPTY_PROGRESS_FALLBACK,
    onRequestDefinitions:
      !composerReason && canWrite && !openAsk && !turnRunning && !agent.busyAction
        ? () =>
            void agent.sendText(
              "Propose missing column meanings, units and roles in this dataset's dictionary. Use available documentation, flag uncertainty and leave confirmation to me.",
            )
        : undefined,
    onGuideAgent:
      !composerReason && canWrite && !openAsk && !openApproval && !turnRunning && !agent.busyAction
        ? (prompt, displayText) => void agent.sendText(prompt, displayText)
        : undefined,
    handoff: dswHandoff.data,
    handoffLoading: dswHandoff.isPending,
    datasetInfo: resolvedDatasetInfo,
    runDatasets,
    runPlan,
    schema: schemaQuery.data,
    publishedSchema: publishedSchema.data,
    openAsk,
    openApproval,
    openApprovals,
    submittingCallId: agent.submittingCallId,
    onAnswerAsk: handleAnswerAsk,
    onDecideApproval: agent.decideApproval,
    onSelectPhase: handleSelectPhase,
    onAdvancePhase: handleAdvancePhase,
    advancingPhase,
    onOpenAddData: openAddData,
    onOpenSeal: handleOpenSeal,
  });

  const runChecksForSelection = async (selection: LoadWorkspaceSelection) => {
    checksAbortRef.current?.abort();
    const controller = new AbortController();
    checksAbortRef.current = controller;

    setLastAttemptedSelection(selection);
    setCheckingSelection(selection);
    setCheckingJob(null);
    setChecksError(null);
    handleSelectPhase("intake");

    try {
      const opened = await ensureWorkspaceOpened({
        projectId,
        workspaceId: workspace.id,
        datasetId: selection.datasetId,
        versionId: selection.versionId,
        purpose: selection.sealConfig || selection.outcome ? "predict_or_test" : "explore",
        outcome: selection.outcome,
        signal: controller.signal,
        runId: getDataRunId(projectId, workspace.id),
      }).catch((error: unknown) => {
        if (error instanceof ApiError && error.code === "RUN_MISMATCH") throw error;
        return { opened: false, alreadyOpen: false, openedVersionId: null };
      });
      if (controller.signal.aborted) return;
      const targetVersionId = opened.openedVersionId ?? selection.versionId;

      const { data: createdJob } = await fetchDataAsk.runChecks(
        projectId,
        workspace.id,
        {
          dataset_version_id: targetVersionId,
          outcome: selection.outcome,
        },
        undefined,
        getDataRunId(projectId, workspace.id),
      );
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

      rememberSeal(projectId, workspace.id, targetVersionId, finished.result);

      if (selection.sealConfig && selection.outcome) {
        await fetchDataAsk.declareOutcome(
          projectId,
          workspace.id,
          selection.outcome,
          getDataRunId(projectId, workspace.id),
        );
        if (controller.signal.aborted) return;
        const { data: sealJob } = await fetchDataAsk.seal(
          projectId,
          workspace.id,
          {
            method: selection.sealConfig.method,
            fraction: selection.sealConfig.fraction,
            columns: selection.sealConfig.splitColumn ? [selection.sealConfig.splitColumn] : [],
          },
          getDataRunId(projectId, workspace.id),
        );
        if (controller.signal.aborted) return;
        setCheckingJob(sealJob);
        const sealedResult = await fetchDataAsk.waitForJob(
          projectId,
          workspace.id,
          sealJob.id,
          controller.signal,
          (updated) => {
            if (!controller.signal.aborted) setCheckingJob(updated);
          },
        );
        if (controller.signal.aborted) return;
        if (sealedResult.status === "failed") {
          throw new ApiError(
            409,
            jobErrorCode(sealedResult) ?? "SEAL_FAILED",
            formatJobErrorMessage(sealedResult, "Seal"),
          );
        }
        rememberSeal(projectId, workspace.id, targetVersionId, sealedResult.result);
        saveSetupNote(projectId, workspace.id, {
          purpose: selection.purpose?.trim() ?? "",
          outcome: selection.outcome,
          method: selection.sealConfig.method,
          fraction: selection.sealConfig.fraction,
          locks: [],
          splitColumn: selection.sealConfig.splitColumn ?? null,
          lockedAt: new Date().toISOString(),
        });
      } else if (selection.purpose?.trim()) {
        saveSetupNote(projectId, workspace.id, {
          purpose: selection.purpose.trim(),
          outcome: selection.outcome ?? "",
          method: "none",
          fraction: 0,
          locks: [],
          splitColumn: null,
          lockedAt: new Date().toISOString(),
        });
      }

      await Promise.all([
        invalidateDswWorkspace(queryClient, projectId, workspace.id),
        queryClient.invalidateQueries({ queryKey: dataProgressKey(projectId, workspace.id) }),
        queryClient.invalidateQueries({ queryKey: dataHandoffKey(projectId, workspace.id) }),
        queryClient.invalidateQueries({ queryKey: dataSchemaKey(projectId, workspace.id, targetVersionId) }),
        queryClient.invalidateQueries({ queryKey: workspacesKey(projectId) }),
      ]);
      if (controller.signal.aborted) return;
      setCheckingSelection(null);
      setCheckingJob(null);
      toast.success(selection.sealConfig && selection.outcome ? "Dataset checked & sealed" : "Dataset ready", {
        description:
          selection.sealConfig && selection.outcome
            ? `${selection.datasetName} sealed on ${selection.outcome}. Ready for your first run.`
            : `${selection.datasetName} loaded. Confirm when you are ready for Step 2.`,
      });
    } catch (error) {
      if (isDataRunMismatch(error)) return;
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

  const handleErrorAction = (action: StudioErrorAction, source: "checks" | "agent") => {
    if (source === "checks") setChecksError(null);
    else agent.clearError();

    if (action.kind === "choose_data") {
      openAddData("library");
    } else if (action.kind === "open_seal") {
      handleOpenSeal();
    } else if (action.kind === "retry" && source === "checks" && lastAttemptedSelection) {
      void runChecksForSelection(lastAttemptedSelection);
    }
  };

  const selectedPhaseState = phaseStates.find((st) => st.key === activePhaseKey) ?? phaseStates[0];
  const selectedPhaseItem = dswProgress.data?.phases?.find((item) => item.key === activePhaseKey) ?? null;
  const fallbackEmptyProgress = dswProgress.data ?? EMPTY_PROGRESS_FALLBACK;

  const [actionHost, setActionHost] = useState<HTMLDivElement | null>(null);
  const target = outcomeOf(dswProgress.data);
  const goalDecision = useGoalDecision({
    projectId,
    workspaceId: workspace.id,
    runId: dswActiveRunId,
    review: reviewingGoal ? goalReview : null,
    purpose: researchGoal,
    dataset: resolvedDatasetInfo?.datasetName ? resolvedDatasetInfo.datasetName : runTitle,
    target,
    historyHref,
    send: agent.sendText,
    busy: agent.busyAction,
  });
  const railDecision = !broken ? (goalDecision ?? sheetController.dockedDecision) : null;
  const pending =
    Number(Boolean(railDecision || openAsk)) + openApprovals.filter((item) => item.callId !== railDecision?.id).length;
  const criticRunning = reviewCode === "REVIEW_RUNNING";
  const independentReview = criticRunning && !turnRunning && !isChecking;
  const status = completed
    ? { kind: "done" as const, label: "Done", pulse: false }
    : deriveUnifiedStudioStatus({
        phase: studioPhase,
        broken,
        turnStatus: criticRunning && !turnRunning ? "working" : agent.timeline.turnStatus,
        hasPendingApproval: hasPendingApproval || (!turnRunning && pending > 0),
        allPhasesDone,
      });
  const runFailed = serverRunStatus === "failed";
  const runStopped = serverRunStatus === "stopped" || serverRunStatus === "abandoned";
  const runTerminalStatus = runFailed ? "failed" : runStopped ? "stopped" : null;
  const runBarStatus = runFailed ? "failed" : runStopped ? "stopped" : runStatus[status.kind];
  const exploreHref =
    checked && !broken && loadedVersionId ? exploreUrl(projectRefOf(projectId), loadedVersionId) : null;

  const meta = PHASE_META_BY_KEY[liveWorkingPhase ?? authoritativePhase ?? activePhaseKey];
  const latestActiveLiveStep =
    agent.timeline.liveSteps.findLast((step) => step.status === "running") ?? agent.timeline.liveSteps.at(-1) ?? null;
  const metaTitle = meta.key === "verify" ? "Validate" : meta.title;
  const version = datasetInfo.data?.datasetName
    ? datasetInfo.data.datasetName + " · v" + (datasetInfo.data.versionNumber ?? "—")
    : undefined;
  const [nowMode, setMode] = useNowComposerMode(openAsk?.callId);
  const loading = useStudioLoading(progress.isPending, agent);
  if (loading) {
    return <DataStudioSkeleton />;
  }

  const showUploadShortcut = Boolean(canWrite && openAsk && activePhaseKey === "choose");
  let viewLabel: string | undefined;
  if (view === "card") viewLabel = "Data card";
  else if (view === "report") viewLabel = "Run report";
  const composerContext = [
    version ?? (view === "grid" ? "Dataset" : undefined),
    viewLabel,
    PHASE_META_BY_KEY[activePhaseKey].title,
    sheetController.focusedColumn,
  ]
    .filter(Boolean)
    .join(" · ");

  /** Ask the read-only assistant about the run: a finished run is still asked about, never answered locally. */
  function askAssistant(displayText: string, attachedContext: string | null, focus: WorkspaceAskFocus | null = null) {
    if (!canAsk) return;
    const now = monotonicIso([...agent.timeline.items, ...agent.timeline.tutor.items, ...local, ...localTutor]);
    const baseSeq = agent.timeline.lastSeq;
    const waiting: string[] = [];
    if (openAsk) waiting.push(openAsk.question);
    for (const approval of openApprovals) waiting.push(approval.title);
    setLocalTutor((prev) => [
      ...prev,
      {
        id: `optimistic-tutor-${crypto.randomUUID()}`,
        kind: "user_message",
        actor: "you",
        text: displayText,
        phase: activePhaseKey,
        tag: "to the agent",
        createdAt: now,
        seq: baseSeq + 0.1 + prev.length * 0.01,
        afterSeq: baseSeq,
      },
    ]);
    void agent.askTutor(displayText, {
      stage: activePhaseKey,
      stage_label: PHASE_META_BY_KEY[activePhaseKey].title,
      ...askScreen(focus, attachedContext, waiting),
      editable: canWrite,
    });
  }

  function renderComposer(composerMode: string, options?: { chatTab?: boolean }) {
    const isChatTab = Boolean(options?.chatTab);
    const isAsk = composerMode === "ask";
    return (
      <>
        {!isAsk && !isChatTab && showUploadShortcut && (
          <div className="flex flex-wrap items-center gap-1 px-3 pt-2">
            <Button variant="outline" size="xs" onClick={() => openAddData("upload")}>
              Upload dataset
            </Button>
          </div>
        )}
        {!isAsk && !isChatTab && composerMode === "branch" && (
          <div className="px-3 pt-2">
            <Select
              value={branchPhase ?? activePhaseKey}
              onValueChange={(value) => setBranchPhase(parseWorkflowPhase(value))}
            >
              <SelectTrigger size="sm" aria-label="Branch from phase" className="min-w-0 max-w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent position="popper" align="start">
                <SelectGroup>
                  {phaseStates
                    .filter((p) => isRunPhase(p.key))
                    .map((p) => (
                      <SelectItem key={p.key} value={p.key}>
                        From · {p.title}
                      </SelectItem>
                    ))}
                </SelectGroup>
              </SelectContent>
            </Select>
          </div>
        )}
        <StudioComposer
          allowBranch={false}
          context={composerContext}
          mode={composerMode}
          setMode={isChatTab ? () => undefined : setMode}
          canWrite={canWrite}
          running={isAsk ? tutorRunning : turnRunning || agent.busyAction || branching}
          canQueueWhileRunning={!isAsk && turnRunning && !branching}
          canAnswer={!isAsk && !isChatTab && Boolean(openAsk)}
          hasOpenDecision={!isAsk && Boolean(openAsk)}
          reason={isAsk ? null : composerReason}
          error={isAsk ? null : agent.error}
          onErrorAction={isAsk ? () => undefined : (action) => handleErrorAction(action, "agent")}
          onUploadDataset={!isAsk && canWrite && activePhaseKey === "choose" ? () => openAddData("upload") : undefined}
          extraControls={
            isAsk || isChatTab ? undefined : (
              <AgentControls inline canWrite={canWrite} sealControl={sealControl} onOpenSeal={handleOpenSeal} />
            )
          }
          onSubmit={async (displayText, attachedContext) => {
            const text = attachedContext ? `${displayText}\nView: ${attachedContext}` : displayText;
            if (isAsk) {
              askAssistant(displayText, attachedContext);
              return;
            }
            if (!canWrite) return;
            if (composerMode === "branch") {
              if (branching) return;
              setBranching(true);
              let href = "";
              try {
                const fork = await create.mutateAsync({
                  kind: "data",
                  name: runName(homeWorkspace.id, text.split("\n")[0]),
                });
                recordStart(fork.id);
                href = workspaceUrl(projectRefOf(projectId), fork.id);
                const { data: session } = await dswAgentChat.openSession(projectId, fork.id);
                await dswAgentChat.sendTurn(
                  projectId,
                  fork.id,
                  session.id,
                  [
                    "Branch from " + workspace.name + " at " + (branchPhase ?? activePhaseKey),
                    loadedVersionId && "Source version " + loadedVersionId,
                    ...sheetController.constraints.filter((c) => c.binding).map((c) => c.rule),
                    text,
                  ]
                    .filter(Boolean)
                    .join("\n"),
                );
              } catch (e) {
                toast.error(e instanceof Error ? e.message : "Could not start the branch.");
              }
              setBranching(false);
              if (href) router.push(href);
              return;
            }
            if (composerMode === "change") {
              if (!openAsk) return setMode("guide");
              return agent.answerAsk(openAsk.callId, { response: "clarify", answer: text }).then((sent) => {
                if (sent) setMode("guide");
                return sent;
              });
            }
            if (composerMode === "answer") {
              if (!openAsk) return setMode("guide");
              return agent.answerAsk(openAsk.callId, { response: "answer", answer: text }).then((sent) => {
                if (sent) setMode("guide");
                return sent;
              });
            }
            if (composerMode === "guide" && !openAsk && !openApproval && !hasPendingApproval) {
              const now = monotonicIso([
                ...agent.timeline.items,
                ...agent.timeline.tutor.items,
                ...local,
                ...localTutor,
              ]);
              const baseSeq = agent.timeline.lastSeq;
              setLocal((prev) => [
                ...prev,
                {
                  id: `optimistic-${crypto.randomUUID()}`,
                  kind: "user_message",
                  actor: "you",
                  text: displayText,
                  phase: activePhaseKey,
                  tag: "to the agent",
                  queued: turnRunning,
                  createdAt: now,
                  seq: baseSeq + 0.1 + prev.length * 0.01,
                  afterSeq: baseSeq,
                },
              ]);
              void agent.sendText("Guide for the next step: " + text, displayText);
            }
          }}
          onStop={isAsk ? () => undefined : () => void agent.cancelTurn()}
        />
      </>
    );
  }

  const handleAskFocus = (focus: WorkspaceAskFocus, customText?: string) => {
    const displayText = customText?.trim() || questionForWorkspaceFocus(focus);
    setOpenChatRequest((n) => n + 1);
    askAssistant(displayText, null, focus);
  };

  return (
    <WorkspaceAskContext.Provider value={canAsk ? handleAskFocus : null}>
      <StudioLayout
        label={runTitle}
        style={affectTheme}
        pending={!runTerminalStatus && pending > 0}
        sidebar={renderSidebar(activePhaseKey, phaseStates, (key) => {
          handleSelectPhase(key);
          document.getElementById("thread-" + key)?.scrollIntoView({ block: "start" });
        })}
        header={
          <RunBar
            runLabel={runLabel}
            title={runTitle}
            status={runBarStatus}
            historyHref={historyHref}
            galleryHref={galleryHref}
            backLabel="Data preparation"
            starter={runStartedBy && <RunStarter projectId={projectId} starterId={runStartedBy} />}
            action={
              canWrite &&
              serverRunStatus === "running" && (
                <EndRunButton
                  projectId={projectId}
                  workspaceId={workspace.id}
                  run={{ id: runId, number: Number(runLabel.replace(/\D/g, "")), title: runTitle }}
                />
              )
            }
          />
        }
        aside={
          <WorkspaceTimeline
            currentStep={meta.title}
            criticRunning={criticRunning}
            doneCount={donePhaseCount}
            stepCount={phaseStates.length}
            runTerminalStatus={runTerminalStatus}
            closing={
              // prepared data answers no question yet: only a run that ended early leaves something to say
              runTerminalStatus && dswActiveRunId ? (
                <RunClosingCard
                  kind="data"
                  projectId={projectId}
                  workspaceId={workspace.id}
                  runId={dswActiveRunId}
                  early
                />
              ) : null
            }
            onCurrentStep={() => handleSelectPhase(meta.key)}
            userTextOverrides={agent.userTextOverrides}
            projectId={projectId}
            userId={userId}
            studioPhase={studioPhase}
            items={timelineItems}
            tutor={tutorTimeline}
            streaming={agent.timeline.streaming}
            liveSteps={agent.timeline.liveSteps}
            turnStartedAtMs={agent.timeline.turnStartedAtMs}
            turnStatus={agent.timeline.turnStatus}
            pauseExplanation={dswPauseExplanation}
            activeActor={agent.timeline.activeActor}
            streamStatus={agent.streamStatus}
            selection={effectiveSelection}
            exploreHref={exploreHref}
            canWrite={canWrite}
            busyAgentAction={agent.busyAction}
            submittingCallId={agent.submittingCallId}
            allPhasesDone={allPhasesDone}
            runResult={dataRunResult(
              sheetController.studioSummary,
              sheetController.recordedLinks,
              nextStage.next,
              sheetController.publishedSplit?.opened,
            )}
            hasAgentActivity={agent.timeline.hasAgentActivity}
            actionHost={actionHost}
            activeDecision={railDecision}
            focusDecision={searchParams.get("decision") === "1"}
            openChatRequest={openChatRequest}
            onHoverPreview={sheetController.setHoverPreview}
            onStartAgent={() => void agent.startAgent()}
            onSelectPhaseCard={(phaseKey, sourceId) => handleSelectPhase(phaseKey, sourceId)}
            onAnswerAsk={(callId, payload) => void agent.answerAsk(callId, payload)}
            onDecideApproval={(input) => void agent.decideApproval(input)}
            composer={openApproval && !openAsk ? null : renderComposer(nowMode)}
            askComposer={renderComposer("ask", { chatTab: true })}
            context={{
              version: version ?? null,
              sealed,
              locks: [],
              keptWasRead: sheetController.publishedSplit?.opened,
              rules: summarizeBindingConstraints(sheetController.constraints, sealed),
              pending,
            }}
          />
        }
      >
        <main
          ref={sheetController.resultCanvas}
          aria-label="Data sheet canvas"
          className="relative isolate flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-muted/20"
        >
          <RunEditor sheet={sheetController} items={agent.timeline.items} view={view} version={version}>
            {/* PHASE 01: CHOOSE (Studio2 approved state) */}
            {showChooseView && (
              <div className="flex min-h-0 flex-1 flex-col overflow-hidden bg-background">
                {checksError && (
                  <div className="mx-auto max-w-[820px] shrink-0 px-4 pt-5 sm:px-10">
                    <StudioErrorAlert error={checksError} onAction={(action) => handleErrorAction(action, "checks")} />
                  </div>
                )}
                <ChoosePhase
                  phaseStates={phaseStates}
                  project={project}
                  homeHref={
                    homeWorkspace.id !== workspace.id
                      ? workspaceUrl(projectRefOf(projectId), homeWorkspace.id)
                      : undefined
                  }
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
                  onOpenSeal={handleOpenSeal}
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
                  activeActor={agent.timeline.activeActor}
                  activeLiveStep={latestActiveLiveStep}
                  workingPhase={liveWorkingPhase}
                  onFollowAgent={handleFollowAgent}
                />
              </div>
            )}

            {/* BROKEN FILE */}
            {studioPhase === "ready" && broken && (
              <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-3.5 overflow-y-auto px-6 py-8 text-center">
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

            {/* PHASES 02–09 & CHECKING: SHARED DATA SHEET */}
            {showSheetView && (
              <>
                {checksError && (
                  <div className="mx-4 mt-3 shrink-0 sm:mx-6">
                    <StudioErrorAlert error={checksError} onAction={(action) => handleErrorAction(action, "checks")} />
                  </div>
                )}
                <DataSheetCanvas
                  phaseStates={phaseStates}
                  source={timelineItems.find((item) => item.id === effectiveSelection.sourceId)}
                  independentReview={independentReview}
                  activeActor={independentReview ? "critic" : agent.timeline.activeActor}
                  activeLiveStep={independentReview ? null : latestActiveLiveStep}
                  liveSteps={independentReview ? undefined : agent.timeline.liveSteps}
                  workingPhase={independentReview ? "verify" : liveWorkingPhase}
                  pausedBanner={
                    dswPauseExplanation && !independentReview && !railDecision ? (
                      <PausedRunBanner
                        explanation={dswPauseExplanation}
                        workingPhaseLabel={`${String(meta.number).padStart(2, "0")} · ${metaTitle}`}
                        actionLabel={
                          canWrite && !composerReason
                            ? `${agent.timeline.turnStatus === "failed" ? "Retry" : "Continue"} ${metaTitle}`
                            : undefined
                        }
                        disabled={Boolean(agent.busyAction)}
                        onContinue={
                          canWrite && !composerReason
                            ? () => {
                                handleFollowAgent(meta.key);
                                void agent.sendText(
                                  `Continue working on ${metaTitle} (${meta.key}) and proceed to the next decision or step.`,
                                );
                              }
                            : undefined
                        }
                      />
                    ) : null
                  }
                  onFollowAgent={handleFollowAgent}
                  controller={sheetController}
                />
              </>
            )}
          </RunEditor>
          <div
            ref={setActionHost}
            className="flex max-h-[65%] min-h-0 shrink-0 flex-col overflow-y-auto empty:hidden"
          />
        </main>
      </StudioLayout>
      {nextStage.dialog}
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
    </WorkspaceAskContext.Provider>
  );
}
