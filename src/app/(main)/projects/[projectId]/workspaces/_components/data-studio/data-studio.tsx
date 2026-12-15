"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";

import { useQueryClient } from "@tanstack/react-query";
import { AlertCircle, ArrowDown } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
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
import { useCreateWorkspaceMutation } from "@/hooks/use-workspaces-query";
import { dswAgentChat } from "@/lib/api/services/dsw";
import { type DataJob, fetchDataAsk, formatJobErrorMessage, jobErrorCode } from "@/lib/api/services/fetch-data-ask";
import type { ProjectItem } from "@/lib/api/services/fetch-project";
import type { ProjectWorkspace } from "@/lib/api/services/fetch-workspaces";
import { ApiError } from "@/types/api";

import { exploreUrl } from "../../../explore/_components/explore-url";
import { workspaceUrl } from "../workspace-links";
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
import { readOnlyAnswer, recordStart, reviews } from "./run-adapter";
import { RunBar } from "./run-bar";
import { RunEditor, type View, viewOf } from "./run-editor";
import { DataSheetCanvas } from "./sheet/data-sheet-canvas";
import { useDataSheetWorkspace } from "./sheet/use-data-sheet-workspace";
import { StudioComposer } from "./studio-composer";
import { StudioErrorAlert } from "./studio-error-alert";
import { AgentControls } from "./studio-header";
import { deriveSealControl, deriveStudioPhase, isStudioBroken } from "./studio-model";
import {
  type ApprovalRequestItem,
  type AskQuestionItem,
  type CanvasSelection,
  computeFollowState,
  deriveHeaderPhaseSummary,
  deriveUnifiedComposerReason,
  deriveUnifiedStudioStatus,
  findLatestCanvasSelection,
  type TimelineItem,
} from "./timeline-reducer";
import { ChoosePhase } from "./workflow/phase-0-choose";
import { PHASE_META_BY_KEY, parseWorkflowPhase } from "./workflow/phase-status";
import type { WorkflowPhaseKey } from "./workflow/types";
import { rememberSeal } from "./workspace-adapter";
import { isRunPhase } from "./workspace-model";
import { WorkspaceTimeline } from "./workspace-timeline";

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
  homeWorkspace,
  runLabel,
  runTitle,
  historyHref,
  galleryHref,
  canWrite,
  phaseRequest,
  onActivePhase,
}: {
  project: ProjectItem;
  userId: string;
  /** The run's own record. */
  workspace: ProjectWorkspace;
  homeWorkspace: ProjectWorkspace;
  runLabel: string;
  runTitle: string;
  /** The workspace's run history, where the run bar's back link goes. */
  historyHref: string;
  /** The Data workspaces gallery, where the run bar's exit goes. */
  galleryHref: string;
  canWrite: boolean;
  /** A phase picked in the explorer's stepper; `nonce` makes the same phase selectable twice. */
  phaseRequest?: { key: WorkflowPhaseKey; nonce: number } | null;
  onActivePhase?: (key: WorkflowPhaseKey) => void;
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

  useEffect(() => {
    return () => {
      checksAbortRef.current?.abort();
    };
  }, []);

  // Selection & auto-follow state
  const urlPhase = parseWorkflowPhase(searchParams.get("phase"));
  const [following, setFollowing] = useState<boolean>(() => urlPhase === null);
  const [manualSelection, setManualSelection] = useState<CanvasSelection | null>(() =>
    urlPhase ? { kind: "phase", phase: urlPhase } : null,
  );
  const [detachedAtSeq, setDetachedAtSeq] = useState<number | null>(null);

  const router = useRouter();
  const create = useCreateWorkspaceMutation(projectId);
  const [branchPhase, setBranchPhase] = useState<WorkflowPhaseKey | null>(null);
  const [branching, setBranching] = useState(false);
  const [mode, setMode] = useState("ask");
  const [local, setLocal] = useState<TimelineItem[]>([]);
  const [localTutor, setLocalTutor] = useState<TimelineItem[]>([]);
  const timelineItems = useMemo(() => {
    const serverUserTexts = new Set(
      agent.timeline.items.filter((i) => i.kind === "user_message").map((i) => i.text.trim()),
    );
    const pendingLocal = local.filter(
      (item) =>
        !(
          item.kind === "user_message" &&
          item.id.startsWith("optimistic-") &&
          (serverUserTexts.has(item.text.trim()) ||
            Array.from(serverUserTexts).some((st) => st.startsWith(item.text.trim())))
        ),
    );
    return [...agent.timeline.items, ...pendingLocal].sort((a, b) => a.seq - b.seq);
  }, [agent.timeline.items, local]);

  const tutorTimeline = useMemo(() => {
    const serverTutorTexts = new Set(
      agent.timeline.tutor.items.filter((i) => i.kind === "user_message").map((i) => i.text.trim()),
    );
    const pendingTutor = localTutor.filter(
      (item) =>
        !(
          item.kind === "user_message" &&
          item.id.startsWith("optimistic-tutor-") &&
          (serverTutorTexts.has(item.text.trim()) ||
            Array.from(serverTutorTexts).some((st) => st.startsWith(item.text.trim())))
        ),
    );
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
  const studioPhase = deriveStudioPhase({ checked, checking: isChecking, broken });

  const headerPhaseSummary = useMemo(() => deriveHeaderPhaseSummary(dswProgress.data), [dswProgress.data]);
  const phaseStates = headerPhaseSummary.states;
  const allPhasesDone =
    headerPhaseSummary.totalCount > 0 && headerPhaseSummary.doneCount === headerPhaseSummary.totalCount;
  const hasPendingApproval = agent.timeline.pendingCallIds.length > 0;
  const turnRunning = agent.timeline.turnStatus === "working" || agent.timeline.turnStatus === "starting";
  const tutorRunning =
    agent.timeline.tutor.turnStatus === "working" || agent.timeline.tutor.turnStatus === "starting" || agent.tutorBusy;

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

  // Keep the viewport steady on the workspace's monotonic frontier phase (1 → 9) while following
  // the agent; background read/critic tool calls stay in the live status strip & Activity tab
  // instead of bouncing the user's screen up and down between phases.
  const { effective: effectiveSelection, showFollowButton } = useMemo(
    () =>
      computeFollowState({
        following,
        manualSelection,
        latestSelection,
        latestAgentArtifact: null,
        detachedAtSeq,
        agentWorking: turnRunning,
      }),
    [detachedAtSeq, following, latestSelection, manualSelection, turnRunning],
  );

  const status = deriveUnifiedStudioStatus({
    phase: studioPhase,
    broken,
    turnStatus: agent.timeline.turnStatus,
    hasPendingApproval: hasPendingApproval || (!turnRunning && phaseStates.some((p) => p.status === "needs_you")),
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
    hasPendingApproval,
    hasOpenAskQuestion: openAsk !== null,
    agentModelUnavailable: agent.error?.code === "AGENT_UNAVAILABLE",
  });

  const openAddData = useCallback((tab: AddDataTab = "library") => {
    setAddDataDialog({ open: true, tab });
  }, []);

  const [view, setView] = useState<View>("grid");
  const handleSelectPhase = useCallback(
    (phaseKey: WorkflowPhaseKey, sourceId?: string) => {
      setView(sourceId ? viewOf(phaseKey) : "grid");
      setManualSelection({ kind: "phase", phase: phaseKey, sourceId });
      setFollowing(false);
      setDetachedAtSeq(agent.timeline.lastSeq);
    },
    [agent.timeline.lastSeq],
  );

  const lastRequest = useRef(0);
  useEffect(() => {
    if (!phaseRequest || phaseRequest.nonce === lastRequest.current) return;
    lastRequest.current = phaseRequest.nonce;
    handleSelectPhase(phaseRequest.key);
    document.getElementById("thread-" + phaseRequest.key)?.scrollIntoView({ block: "start" });
  }, [phaseRequest, handleSelectPhase]);

  const handleFollowAgent = useCallback(() => {
    setFollowing(true);
    setManualSelection(null);
    setDetachedAtSeq(null);
  }, []);

  const handleOpenSeal = useCallback(() => {
    setView("grid");
    handleSelectPhase("intake");
  }, [handleSelectPhase]);
  const handleAnswerAsk = useCallback(
    (
      callId: string,
      payload: { response: "choose" | "answer" | "clarify"; answer: string } | { response: "delegate" | "defer" },
    ) => {
      void agent.answerAsk(callId, payload);
    },
    [agent],
  );
  const handleDecideApproval = useCallback(
    (input: { callId: string; approve: boolean; prediction?: string; rejectReason?: string }) => {
      void agent.decideApproval(input);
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

  const viewingPhaseKey: WorkflowPhaseKey = effectiveSelection.phase;
  const activePhaseKey: WorkflowPhaseKey =
    studioPhase === "empty"
      ? "choose"
      : studioPhase === "checking"
        ? "intake"
        : (viewingPhaseKey ?? headerPhaseSummary.currentPhase);

  useEffect(() => {
    onActivePhase?.(activePhaseKey);
  }, [activePhaseKey, onActivePhase]);

  const showChooseView = studioPhase === "empty" || (studioPhase === "ready" && !broken && activePhaseKey === "choose");
  const showSheetView =
    !broken && (studioPhase === "checking" || (studioPhase === "ready" && activePhaseKey !== "choose"));

  // Shared controller connecting the left Data Sheet with the right-rail Decision Card
  const sheetController = useDataSheetWorkspace({
    project,
    workspace,
    canWrite,
    sheetActive: !progress.isPending && showSheetView,
    activePhase: activePhaseKey,
    isChecking,
    agentWorking: turnRunning,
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
    schema: schemaQuery.data,
    openAsk,
    openApproval,
    submittingCallId: agent.submittingCallId,
    onAnswerAsk: handleAnswerAsk,
    onDecideApproval: handleDecideApproval,
    onSelectPhase: handleSelectPhase,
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

      rememberSeal(projectId, workspace.id, selection.versionId, finished.result);
      await Promise.all([
        invalidateDswWorkspace(queryClient, projectId, workspace.id),
        queryClient.invalidateQueries({ queryKey: dataProgressKey(projectId, workspace.id) }),
        queryClient.invalidateQueries({ queryKey: dataHandoffKey(projectId, workspace.id) }),
        queryClient.invalidateQueries({ queryKey: dataSchemaKey(projectId, workspace.id, selection.versionId) }),
      ]);
      if (controller.signal.aborted) return;
      handleSelectPhase("intake");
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
  const latestAgentPhaseMeta = agent.timeline.latestAgentArtifact
    ? PHASE_META_BY_KEY[agent.timeline.latestAgentArtifact.selection.phase]
    : null;

  const [decisionRequest, setDecisionRequest] = useState(0);
  const railDecision = !broken ? sheetController.dockedDecision : null;
  const exploreHref = checked && !broken && loadedVersionId ? exploreUrl(projectId, loadedVersionId) : null;

  const meta = PHASE_META_BY_KEY[headerPhaseSummary.currentPhase ?? activePhaseKey];
  const phaseLabel = `${meta.key === "verify" ? "Validate" : meta.title} · ${meta.number} / 9`;
  const version = datasetInfo.data?.datasetName
    ? datasetInfo.data.datasetName + " · v" + (datasetInfo.data.versionNumber ?? "—")
    : undefined;
  const lastOpenAskIdRef = useRef<string | null>(null);
  useEffect(() => {
    const nextAskId = openAsk?.callId ?? null;
    if (nextAskId && nextAskId !== lastOpenAskIdRef.current && canWrite && !showSheetView) {
      setMode("answer");
    } else if (
      (!openAsk && mode === "answer") ||
      (!openAsk && !openApproval && mode === "change") ||
      (openAsk && mode === "guide")
    ) {
      setMode("ask");
    }
    lastOpenAskIdRef.current = nextAskId;
  }, [openAsk, openApproval, mode, canWrite, showSheetView]);
  if (progress.isPending) {
    return <DataStudioSkeleton />;
  }

  const showUploadShortcut = Boolean(canWrite && openAsk && activePhaseKey === "choose");

  const composer = (
    <>
      {showUploadShortcut && (
        <div className="flex flex-wrap items-center gap-1 px-3 pt-2">
          <Button variant="outline" size="xs" onClick={() => openAddData("upload")}>
            Upload dataset
          </Button>
        </div>
      )}
      {mode === "branch" && (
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
        context={[
          version ?? (view === "grid" ? "Dataset" : undefined),
          view === "grid" ? undefined : view === "card" ? "Data card" : "Run report",
          PHASE_META_BY_KEY[activePhaseKey].title,
          sheetController.focusedColumn,
        ]
          .filter(Boolean)
          .join(" · ")}
        mode={mode}
        setMode={setMode}
        canWrite={canWrite}
        running={mode === "ask" ? tutorRunning : turnRunning || agent.busyAction || branching}
        canQueueWhileRunning={mode !== "ask" && turnRunning && !branching}
        canAnswer={Boolean(openAsk)}
        hasOpenDecision={Boolean(openAsk ?? openApproval)}
        reason={mode === "ask" && hasPendingApproval && canWrite ? null : composerReason}
        error={agent.error}
        onErrorAction={(action) => handleErrorAction(action, "agent")}
        onUploadDataset={canWrite && activePhaseKey === "choose" ? () => openAddData("upload") : undefined}
        extraControls={
          mode === "ask" ? undefined : (
            <AgentControls
              inline
              canWrite={canWrite}
              agentMode={agent.mode}
              onAgentModeChange={(nextMode) => void agent.changeMode(nextMode)}
              sealControl={sealControl}
              onOpenSeal={handleOpenSeal}
            />
          )
        }
        onSubmit={async (displayText, attachedContext) => {
          const text = attachedContext ? `${displayText}\nView: ${attachedContext}` : displayText;
          if (mode === "ask") {
            if (canWrite) {
              const now = new Date().toISOString();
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
                  seq: agent.timeline.lastSeq + 0.1 + prev.length * 0.01,
                },
              ]);
              void agent.askTutor(displayText, {
                stage: activePhaseKey,
                stage_label: PHASE_META_BY_KEY[activePhaseKey].title,
                tab: attachedContext || undefined,
                waiting: openAsk ? [openAsk.question] : openApproval ? [openApproval.title] : [],
                editable: canWrite,
              });
              return;
            }
            const now = new Date().toISOString(),
              id = crypto.randomUUID(),
              seq = agent.timeline.lastSeq + 0.1;
            const facts = agent.timeline.items.flatMap((i) =>
              i.kind === "agent_message" ? [i.text] : i.kind === "tool_card" ? [i.subtitle] : [],
            );
            setLocalTutor((prev) => [
              ...prev,
              {
                id,
                kind: "user_message",
                actor: "you",
                text: displayText,
                phase: activePhaseKey,
                tag: "to the agent",
                createdAt: now,
                seq,
              },
              {
                id: id + "-answer",
                kind: "agent_message",
                turnId: id,
                actor: "agent",
                phase: activePhaseKey,
                text:
                  "Local summary · " +
                  readOnlyAnswer(text, phaseLabel, status.label, [
                    ...facts,
                    ...sheetController.constraints.map((c) => c.rule),
                  ]),
                createdAt: now,
                seq,
              },
            ]);
            return;
          }
          if (!canWrite) return;
          if (mode === "branch") {
            if (branching) return;
            setBranching(true);
            let href = "";
            try {
              const fork = await create.mutateAsync({
                kind: "data",
                name: runName(homeWorkspace.id, text.split("\n")[0]),
              });
              recordStart(fork.id);
              href = workspaceUrl(projectId, fork.id);
              const { data: session } = await dswAgentChat.openSession(projectId, fork.id, { mode: agent.mode });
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
          if (mode === "change") {
            if (openAsk) void agent.answerAsk(openAsk.callId, { response: "clarify", answer: text });
            else if (openApproval)
              void agent.decideApproval({ callId: openApproval.callId, approve: false, rejectReason: text });
            setMode("ask");
            return;
          }
          if (mode === "answer") {
            if (openAsk) void agent.answerAsk(openAsk.callId, { response: "answer", answer: text });
            setMode("ask");
            return;
          }
          if (!openAsk) {
            const now = new Date().toISOString();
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
                seq: agent.timeline.lastSeq + 0.1 + prev.length * 0.01,
              },
            ]);
            void agent.sendText("Guide for the next step: " + text, displayText);
          }
        }}
        onStop={() => void agent.cancelTurn()}
      />
    </>
  );

  return (
    <div className="flex min-h-0 flex-1 flex-col bg-background" style={affectTheme}>
      <RunBar
        runLabel={runLabel}
        title={runTitle}
        status={runStatus[status.kind]}
        historyHref={historyHref}
        galleryHref={galleryHref}
        agentMode={agent.mode}
        onAgentModeChange={(nextMode) => void agent.changeMode(nextMode)}
        canWrite={canWrite}
        running={turnRunning}
        stopping={agent.busyAction}
        onStop={() => void agent.cancelTurn()}
      />

      {/* Responsive split: side-by-side on desktop (lg+), stacked with horizontally-scrolling sheet on top + chat below at ~500px */}
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto lg:flex-row lg:overflow-hidden">
        {/* LEFT / TOP CANVAS: Choose (Studio2) | Data Sheet (Studio4) | Explore Result */}
        <main
          aria-label="Data sheet canvas"
          className="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-muted/20"
        >
          <RunEditor
            sheet={sheetController}
            items={agent.timeline.items}
            view={view}
            select={setView}
            onSelectPhase={handleSelectPhase}
            version={version}
            waiting={Boolean(railDecision ?? openAsk ?? openApproval)}
            working={turnRunning}
          >
            {/* PHASE 01: CHOOSE (Studio2 approved state) */}
            {showChooseView && (
              <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain bg-muted/20 p-3 sm:p-6">
                {checksError && (
                  <div className="mx-auto max-w-[820px] px-4 pt-5 sm:px-10">
                    <StudioErrorAlert error={checksError} onAction={(action) => handleErrorAction(action, "checks")} />
                  </div>
                )}
                <ChoosePhase
                  project={project}
                  homeHref={homeWorkspace.id !== workspace.id ? workspaceUrl(projectId, homeWorkspace.id) : undefined}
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

            {/* PHASES 02–09 & CHECKING: SHARED DATA SHEET */}
            {showSheetView && (
              <>
                {checksError && (
                  <div className="mx-4 mt-3 shrink-0 sm:mx-6">
                    <StudioErrorAlert error={checksError} onAction={(action) => handleErrorAction(action, "checks")} />
                  </div>
                )}
                <DataSheetCanvas
                  onReviewDecision={() => setDecisionRequest((n) => n + 1)}
                  source={timelineItems.find((item) => item.id === effectiveSelection.sourceId)}
                  activeLiveStep={
                    agent.timeline.liveSteps.findLast((step) => step.status === "running") ??
                    agent.timeline.liveSteps.at(-1) ??
                    null
                  }
                  controller={sheetController}
                />
              </>
            )}
          </RunEditor>
          {/* Docked bottom "Follow the agent" bar */}
          {studioPhase === "ready" && !broken && showFollowButton && (
            <div className="flex shrink-0 items-center justify-between gap-3 border-t bg-background/95 px-4 py-2 backdrop-blur">
              <span className="min-w-0 truncate text-muted-foreground text-xs">
                {latestAgentPhaseMeta
                  ? `Data agent is on ${String(latestAgentPhaseMeta.number).padStart(2, "0")} ${
                      latestAgentPhaseMeta.key === "verify" ? "Validate" : latestAgentPhaseMeta.title
                    }`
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
        <div className="contents">
          <WorkspaceTimeline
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
            activeActor={agent.timeline.activeActor}
            streamStatus={agent.streamStatus}
            selection={effectiveSelection}
            exploreHref={exploreHref}
            canWrite={canWrite}
            busyAgentAction={agent.busyAction}
            submittingCallId={agent.submittingCallId}
            allPhasesDone={allPhasesDone}
            hasAgentActivity={agent.timeline.hasAgentActivity}
            openRequest={decisionRequest}
            activeDecision={railDecision}
            focusDecision={searchParams.get("decision") === "1"}
            onHoverPreview={sheetController.setHoverPreview}
            onStartAgent={() => void agent.startAgent()}
            onSelectPhaseCard={(phaseKey, sourceId) => handleSelectPhase(phaseKey, sourceId)}
            onAnswerAsk={(callId, payload) => void agent.answerAsk(callId, payload)}
            onDecideApproval={(input) => void agent.decideApproval(input)}
            composer={composer}
            context={{
              version: version ?? null,
              sealed,
              locks: sheetController.constraints.filter((c) => c.binding).map((c) => c.rule),
              review: reviews[agent.mode],
              pending: (railDecision ? 1 : 0) + (!railDecision && (openAsk ?? openApproval) ? 1 : 0),
            }}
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
    </div>
  );
}
