"use client";

import type { ReactNode } from "react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { useQueryClient } from "@tanstack/react-query";
import { cn } from "cn";
import { ArrowDown, ArrowLeft, ArrowRight, Eye, PanelRight, Pause, Play, Square } from "lucide-react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { createPortal } from "react-dom";
import { toast } from "sonner";

import { ConfirmDialog } from "@/components/confirm-dialog";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Switch } from "@/components/ui/switch";
import { useApiMutation } from "@/hooks/use-api";
import { useProjectDetailQuery } from "@/hooks/use-projects-query";
import { useRunDetailQuery, useRunsQuery } from "@/hooks/use-runs-query";
import { projectKeys } from "@/lib/api/query-keys";
import { fetchRuns, type RunItem, runProblem } from "@/lib/api/services/fetch-runs";
import { getProjectAccess } from "@/lib/auth/project-access";
import { isActiveRun } from "@/lib/research-workspace";
import type { GateAnswer } from "@/lib/run-stream/contract";
import type { ScreenKey } from "@/lib/run-stream/dataset-model";
import { SHOW_REVIEW_MODE } from "@/lib/run-stream/features";
import {
  type RunSession,
  readOpenWorkspace,
  useProjectRun,
  useRunSession,
  useRunStudio,
} from "@/lib/run-stream/run-store";
import { displayStatus, latestPlatformStatus, liveStageKey, platformDisplayStatus } from "@/lib/run-stream/selectors";
import { RunStatus } from "@/types/enums";

import { perform } from "../workspace-ui";
import { DatasetRun } from "./dataset/dataset-run";
import { HypothesisTrack, type PipelineStageKey, type PipelineStages } from "./dataset/run-chrome";
import { SCREENS } from "./dataset/screens";
import { LivePacingControls } from "./dataset/slow-playback";
import { DropBar, GateSheet } from "./gate-sheet";
import { RecoveryBar } from "./recovery-bar";
import { NowCard, RunAside, StageDoneCard, stageIsDone } from "./run-aside";
import { FlightLayer, PulseDot, StatusPill } from "./run-bits";
import { MODES, STAGE_SHORT } from "./run-meta";
import { RunStartingState } from "./run-starting-state";
import { type ExecutionView, executionViews, useExecutionModel } from "./scenes/execution-model";
import { ExecutionScene } from "./scenes/execution-scene";
import { ExecutionTrack } from "./scenes/execution-track";
import type { ExperimentDesignAsideState, ExperimentDesignViewKey } from "./scenes/experiment-design-model";
import {
  ExperimentDesignScene,
  ExperimentDesignTrack,
  experimentDesignViewForStepKey,
} from "./scenes/experiment-design-scene";
import { StageDecisionOverlay } from "./scenes/stage-decision-overlay";
import { useStageHold } from "./stage-hold";
import { StageScreen } from "./stage-screen";
import { StageTrack } from "./stage-track";
import { BusyContext, WorkspaceContext } from "./workspace-context";
import {
  closeWritingPreview,
  HOST,
  openWritingPreview,
  PREVIEW_RUN_ID,
  startWriting,
  UI,
  useWritingPreviewOpen,
  useWritingRun,
} from "./writing/engine";
import { WritingRunHost } from "./writing/live/host";
import { isWritingRun } from "./writing/live/run";
import { WritingStage } from "./writing/live/stage-entry";
import { WritingStudio } from "./writing/shell";
import { WritingPreview } from "./writing-preview";

function stageName(session: RunSession, key: string | null) {
  if (!key) return "";
  if (key === "done") return "Paper";
  if (key === "write") return "Write";
  const planned = session.state.plan.find((s) => s.key === key);
  return planned ? `${STAGE_SHORT[planned.stage]}${planned.round ? ` · R${planned.round}` : ""}` : key;
}

const PIPELINE_STAGE_LABELS: Record<PipelineStageKey, string> = {
  dataset: "Dataset",
  hypothesis: "Hypothesis",
  experiment_design: "Experiment design",
  execution: "Execution",
  writing: "Writing",
};

function pipelineStageKey(value: string | undefined): PipelineStageKey | null {
  return value && value in PIPELINE_STAGE_LABELS ? (value as PipelineStageKey) : null;
}

function PlatformStageSteps({
  stage,
  status,
  step,
}: {
  stage: PipelineStageKey;
  status?: string;
  step?: string | null;
}) {
  return (
    <section
      id={`${stage}-steps`}
      aria-label={`${PIPELINE_STAGE_LABELS[stage]} stage status`}
      className="flex min-w-0 flex-1 items-center gap-2 text-xs"
    >
      <span className="truncate font-medium">{step ? `Platform step · ${step}` : "Limited stage view"}</span>
      {status && <span className="shrink-0 text-muted-foreground">{status.replaceAll("_", " ").toLowerCase()}</span>}
    </section>
  );
}

function LimitedPipelineStage({
  stage,
  status,
  step,
}: {
  stage: PipelineStageKey;
  status?: string;
  step?: string | null;
}) {
  return (
    <section
      className="mx-auto flex w-full max-w-4xl flex-col gap-4 px-4 pt-6 md:px-8"
      aria-label={PIPELINE_STAGE_LABELS[stage]}
    >
      <header className="flex flex-col gap-1 border-b pb-4">
        <p className="font-mono text-muted-foreground text-xs">Platform stage</p>
        <h2 className="font-semibold text-xl tracking-tight">{PIPELINE_STAGE_LABELS[stage]}</h2>
      </header>
      <div className="rounded-xl border bg-card p-4">
        <h3 className="font-semibold text-sm">Limited live view</h3>
        <dl className="mt-3 grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
          <div>
            <dt className="text-muted-foreground text-xs">Platform status</dt>
            <dd className="mt-0.5 font-medium">{status ?? "No status recorded"}</dd>
          </div>
          <div>
            <dt className="text-muted-foreground text-xs">Current step</dt>
            <dd className="mt-0.5 font-mono">{step ?? "No step reported"}</dd>
          </div>
        </dl>
        <p className="mt-4 text-muted-foreground text-sm">
          This stage does not have a detailed live scene in this frontend yet. The values above come from the Platform
          run record.
        </p>
      </div>
    </section>
  );
}

type ExperimentDesignStageMountProps = {
  projectId: string;
  runId: string;
  stageRunId?: string;
  status?: string;
  stepKey?: string | null;
  interactionMode?: RunSession["interactionMode"];
  isActive: boolean;
  selectedView: ExperimentDesignViewKey;
  onViewChange(view: ExperimentDesignViewKey): void;
  onAsideStateChange(state: ExperimentDesignAsideState): void;
};

function ExperimentDesignStageMount(props: ExperimentDesignStageMountProps) {
  return (
    <ExperimentDesignScene
      projectId={props.projectId}
      runId={props.runId}
      stageRunId={props.stageRunId}
      status={props.status}
      interactionMode={props.interactionMode}
      isActive={props.isActive}
      selectedView={props.selectedView}
      onViewChange={props.onViewChange}
      onAsideStateChange={props.onAsideStateChange}
    />
  );
}

/** Stops the run: the open stage is cancelled on its engine, and can be rerun later. */
function StopRun({ session }: { session: RunSession }) {
  const { data } = useProjectDetailQuery(session.projectId);
  const stop = useApiMutation(
    () => fetchRuns.stop(session.projectId, session.runId),
    [projectKeys.run(session.projectId, session.runId), projectKeys.runLists(session.projectId)],
  );
  const project = data?.data;
  if (!project || !getProjectAccess(project.my_role, project.status).canWrite) return null;
  return (
    <ConfirmDialog
      title={`Stop ${session.label}?`}
      description="The stage running now is cancelled. What finished stays, and you can rerun the stage later to go on."
      confirmLabel="Stop run"
      destructive
      disabled={stop.isPending}
      onConfirm={() => void perform(() => stop.mutateAsync(), `Run ${session.label} stopped.`)}
      trigger={
        <Button variant="outline" size="sm" disabled={stop.isPending} title="Stop this run">
          <Square />
          {stop.isPending ? "Stopping…" : "Stop"}
        </Button>
      }
    />
  );
}

function OpenRunWorkspace({ session }: { session: RunSession }) {
  const openFrom = useRunStudio((store) => store.openFrom);
  const [asideOpen, setAsideOpen] = useState(true);
  const detail = useRunDetailQuery(session.projectId, session.runId, { enabled: session.pipeline });
  const runDetail = detail.data?.data;
  const platformStatus = latestPlatformStatus(session.platformStatus, session.platformStatusSeq, runDetail);
  const currentPlatformStage = runDetail?.current_stage ?? undefined;
  const width = typeof window === "undefined" ? 0 : window.innerWidth;
  const height = typeof window === "undefined" ? 0 : window.innerHeight;
  const from = openFrom
    ? `inset(${openFrom.top}px ${width - openFrom.right}px ${height - openFrom.bottom}px ${openFrom.left}px round 12px)`
    : "inset(0px 0px 0px 0px round 0px)";
  return (
    <motion.section
      aria-label={`Research run ${session.label}`}
      data-run-studio=""
      className="fixed inset-0 z-50 flex min-h-0 flex-col overflow-hidden bg-background"
      initial={{ clipPath: from, opacity: openFrom ? 1 : 0 }}
      animate={{ clipPath: "inset(0px 0px 0px 0px round 0px)", opacity: 1 }}
      exit={{ clipPath: from, opacity: 0.6 }}
      transition={{ duration: 0.55, ease: [0.16, 1, 0.3, 1] }}
    >
      <RunWorkspace
        session={session}
        platformStatus={platformStatus}
        currentPlatformStage={currentPlatformStage}
        researchQuestion={detail.data?.data.case?.problem?.text ?? null}
        asideOpen={asideOpen}
        onAsideChange={setAsideOpen}
      />
    </motion.section>
  );
}

function RunWorkspace({
  session,
  platformStatus,
  currentPlatformStage,
  researchQuestion,
  asideOpen,
  onAsideChange,
}: {
  session: RunSession;
  platformStatus?: RunSession["platformStatus"];
  currentPlatformStage?: RunItem["current_stage"];
  researchQuestion: string | null;
  asideOpen: boolean;
  onAsideChange: (open: boolean) => void;
}) {
  const { state, runId } = session;
  // null follows the work (the step waiting for the researcher, else the one running, else the last with evidence)
  const [experimentDesignPick, setExperimentDesignPick] = useState<ExperimentDesignViewKey | null>(null);
  const [experimentDesignAside, setExperimentDesignAside] = useState<ExperimentDesignAsideState | null>(null);
  const [executionView, setExecutionView] = useState<ExecutionView>("verify");
  const onExperimentDesignViewChange = useCallback(
    (view: ExperimentDesignViewKey) => setExperimentDesignPick(view),
    [],
  );
  const onExperimentDesignAsideStateChange = useCallback((next: ExperimentDesignAsideState) => {
    setExperimentDesignAside((current) => (JSON.stringify(current) === JSON.stringify(next) ? current : next));
  }, []);
  const closeWorkspace = useRunStudio((s) => s.closeWorkspace);
  const answerGate = useRunStudio((s) => s.answerGate);
  const followRun = useRunStudio((s) => s.follow);
  // A stage gate is answered by a researcher or a project manager; a Reviewer only reads it.
  const { data: projectData } = useProjectDetailQuery(session.projectId);
  const canAnswer = Boolean(
    projectData && getProjectAccess(projectData.data.my_role, projectData.data.status).canWrite,
  );
  const pause = useRunStudio((s) => s.pause);
  const resume = useRunStudio((s) => s.resume);
  const flushRunPacing = useRunStudio((s) => s.flushRunPacing);
  const setRunPacingPaused = useRunStudio((s) => s.setRunPacingPaused);
  const setRunPacingSpeed = useRunStudio((s) => s.setRunPacingSpeed);
  const flushDatasetPacing = useRunStudio((s) => s.flushDatasetPacing);
  const setDatasetPacingPaused = useRunStudio((s) => s.setDatasetPacingPaused);
  const setDatasetPacingSpeed = useRunStudio((s) => s.setDatasetPacingSpeed);
  const scroller = useRef<HTMLDivElement>(null);
  const live = liveStageKey(state);
  const [viewKey, setViewKey] = useState<string | null>(null);
  const [manualPipelineStage, setManualPipelineStage] = useState<PipelineStageKey | null>(null);
  const [datasetSteps, setDatasetSteps] = useState<ReactNode | null>(null);
  const [datasetStepStatus, setDatasetStepStatus] = useState<string | null>(null);
  const [selectedDatasetScreen, setSelectedDatasetScreen] = useState<ScreenKey | null>(null);
  const datasetSelectScreenRef = useRef<((screen: ScreenKey) => void) | null>(null);
  const registerDatasetSelectScreen = useCallback((fn: ((screen: ScreenKey) => void) | null) => {
    datasetSelectScreenRef.current = fn;
  }, []);
  const handleDatasetScreenSelect = useCallback((screen: ScreenKey) => {
    datasetSelectScreenRef.current?.(screen);
  }, []);
  const [follow, setFollow] = useState(true);
  const [dropMode, setDropMode] = useState(false);
  const [dropped, setDropped] = useState<string[]>([]);
  const [kept, setKept] = useState<string[]>([]);
  const [minimized, setMinimized] = useState(false);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [stepPause, setStepPause] = useState(false);
  const [holding, setHolding] = useState(false);
  const [answering, setAnswering] = useState(false);
  const status = platformStatus === undefined ? displayStatus(state) : platformDisplayStatus(platformStatus);
  const paused =
    session.pipeline && platformStatus !== undefined
      ? platformStatus === RunStatus.Paused
      : state.lifecycle === "paused";
  // A run that failed has ended too: nothing is live and there is nothing to pause.
  const ended =
    session.pipeline && platformStatus !== undefined
      ? !isActiveRun(platformStatus)
      : state.completed || state.lifecycle === "failed";
  const currentPlatformStageKey = pipelineStageKey(session.currentStageKey ?? currentPlatformStage?.stage_key);
  const platformDatasetPaused =
    platformStatus !== undefined && (currentPlatformStage?.stage_key ?? currentPlatformStageKey) === "dataset"
      ? paused
      : undefined;
  const canTogglePipelinePause =
    session.pipeline &&
    canAnswer &&
    !ended &&
    (paused ||
      (platformStatus === RunStatus.Running &&
        !state.gate &&
        !(currentPlatformStageKey === "dataset" && session.dataset?.gate) &&
        !currentPlatformStage?.open_gate &&
        (!currentPlatformStage || currentPlatformStage.status === "RUNNING")));
  const queryClient = useQueryClient();
  const runDetailKey = projectKeys.run(session.projectId, runId);
  const pipelinePause = useApiMutation(
    async (shouldResume: boolean) => {
      const result = await (shouldResume
        ? fetchRuns.resume(session.projectId, runId)
        : fetchRuns.pause(session.projectId, runId));
      queryClient.setQueryData(runDetailKey, result);
      return result;
    },
    [runDetailKey, projectKeys.runLists(session.projectId)],
  );
  const selectedPipelineStage = session.pipeline
    ? (manualPipelineStage ??
      (session.datasetPacing?.active && !ended
        ? "dataset"
        : (currentPlatformStageKey ?? (ended ? "dataset" : "hypothesis"))))
    : null;
  const stageContent = useRef<HTMLDivElement>(null);
  const previousPipelineStage = useRef(selectedPipelineStage);
  const reducedStageMotion = useReducedMotion();
  useEffect(() => {
    const previous = previousPipelineStage.current;
    previousPipelineStage.current = selectedPipelineStage;
    if (!previous || !selectedPipelineStage || previous === selectedPipelineStage || reducedStageMotion !== false) {
      return;
    }
    const animation = stageContent.current?.animate([{ opacity: 0.72 }, { opacity: 1 }], {
      duration: 200,
      easing: "ease-out",
    });
    return () => animation?.cancel();
  }, [selectedPipelineStage, reducedStageMotion]);
  const pipelineStages: PipelineStages = {
    ...session.pipelineStages,
    ...(currentPlatformStageKey &&
    currentPlatformStage?.stage_key === currentPlatformStageKey &&
    !session.pipelineStages?.[currentPlatformStageKey]
      ? { [currentPlatformStageKey]: currentPlatformStage.status }
      : {}),
    ...(session.dataset?.status ? { dataset: session.dataset.status } : {}),
  };
  const selectedPipelineStatus = selectedPipelineStage ? pipelineStages[selectedPipelineStage] : undefined;
  const executionLive = Boolean(
    session.pipeline &&
      selectedPipelineStage === "execution" &&
      currentPlatformStageKey === "execution" &&
      !ended &&
      !paused &&
      platformStatus !== RunStatus.AwaitingReview &&
      !currentPlatformStage?.open_gate &&
      !state.gate,
  );
  const executionModel = useExecutionModel({
    projectId: session.projectId,
    runId,
    events: session.pipelineEvents ?? [],
    stageRunId: currentPlatformStage?.stage_key === "execution" ? currentPlatformStage.stage_run_id : undefined,
    status: selectedPipelineStatus,
    active: executionLive,
    enabled: Boolean(session.pipeline && selectedPipelineStage === "execution"),
  });
  const availableExecutionViews = executionViews(executionModel.explore);
  const visibleExecutionView = availableExecutionViews.includes(executionView)
    ? executionView
    : (availableExecutionViews[0] ?? "verify");
  const currentPlatformStep =
    currentPlatformStageKey === selectedPipelineStage && currentPlatformStage?.stage_key === selectedPipelineStage
      ? currentPlatformStage.step_key
      : undefined;
  const runPacing = session.runPacing;
  const experimentDesignWorkingView =
    selectedPipelineStage === "experiment_design" &&
    currentPlatformStage?.stage_key === "experiment_design" &&
    currentPlatformStage.status.toUpperCase() === "RUNNING" &&
    currentPlatformStage.phase?.toLowerCase() !== "paused" &&
    !currentPlatformStage.open_gate &&
    !ended &&
    !paused &&
    !state.gate &&
    !experimentDesignAside?.openGate
      ? (experimentDesignAside?.workingView ?? experimentDesignViewForStepKey(currentPlatformStep))
      : null;
  const experimentDesignGateId = experimentDesignAside?.openGate?.id ?? null;
  const experimentDesignView: ExperimentDesignViewKey =
    experimentDesignPick ??
    (experimentDesignAside?.openGate ? experimentDesignAside.gateView : null) ??
    experimentDesignWorkingView ??
    experimentDesignAside?.evidenceViews.at(-1) ??
    "draft";
  // a new question takes the view to its step again, even after the researcher looked at another one
  useEffect(() => {
    if (experimentDesignGateId) setExperimentDesignPick(null);
  }, [experimentDesignGateId]);
  const inspectDataset = useCallback(() => setManualPipelineStage("dataset"), []);
  const asideStageKey = session.pipeline ? (selectedPipelineStage ?? currentPlatformStageKey) : null;
  const asideDataset = asideStageKey === "dataset" ? session.dataset : undefined;
  const asidePlatformStage = asideStageKey
    ? {
        stageKey: asideStageKey,
        status:
          pipelineStages[asideStageKey] ??
          (currentPlatformStage?.stage_key === asideStageKey ? currentPlatformStage.status : undefined),
        stepKey: currentPlatformStage?.stage_key === asideStageKey ? currentPlatformStage.step_key : undefined,
      }
    : undefined;
  const experimentDesignStageRunId =
    (currentPlatformStage?.stage_key === "experiment_design" ? currentPlatformStage.stage_run_id : null) ??
    session.pipelineEvents?.findLast((ev) => ev.stage_key === "experiment_design" && ev.stage_run_id)?.stage_run_id ??
    null;
  const experimentDesignStageStatus =
    pipelineStages.experiment_design ??
    (currentPlatformStage?.stage_key === "experiment_design" ? currentPlatformStage.status : null);
  const experimentDesignAwaitingAccept = Boolean(
    currentPlatformStageKey === "experiment_design" &&
      experimentDesignStageRunId &&
      experimentDesignStageStatus?.toUpperCase() === "COMPLETED" &&
      platformStatus === RunStatus.AwaitingReview &&
      !(currentPlatformStage?.stage_key === "experiment_design" && currentPlatformStage.open_gate) &&
      !experimentDesignAside?.openGate,
  );
  const executionStageRunId =
    (currentPlatformStage?.stage_key === "execution" ? currentPlatformStage.stage_run_id : null) ??
    executionModel.stageRunId ??
    null;
  const executionStageStatus =
    pipelineStages.execution ?? (currentPlatformStage?.stage_key === "execution" ? currentPlatformStage.status : null);
  const executionAwaitingAccept = Boolean(
    currentPlatformStageKey === "execution" &&
      executionStageRunId &&
      executionStageStatus?.toUpperCase() === "COMPLETED" &&
      platformStatus === RunStatus.AwaitingReview &&
      !(currentPlatformStage?.stage_key === "execution" && currentPlatformStage.open_gate) &&
      !executionModel.openGate,
  );
  const executionRequestNotice = useMemo(() => {
    if (executionModel.receipts.length > 0) return null;
    const ev = executionModel.stageEvents.findLast((item) => item.type === "execution.request_raised");
    if (!ev) return null;
    const reasons = Array.isArray(ev.payload?.reasons) ? ev.payload.reasons : [];
    const first = typeof reasons[0] === "string" ? reasons[0] : ev.summary;
    return first?.trim() || null;
  }, [executionModel.receipts.length, executionModel.stageEvents]);
  const onStageDecisionResolved = useCallback(() => {
    void queryClient.invalidateQueries({ queryKey: runDetailKey });
    void queryClient.invalidateQueries({ queryKey: projectKeys.runLists(session.projectId) });
    followRun(runId);
  }, [followRun, queryClient, runDetailKey, runId, session.projectId]);
  const executionAside =
    asidePlatformStage?.stageKey === "execution"
      ? {
          model: executionModel,
          view: visibleExecutionView,
          live: executionLive,
          awaitingAccept: executionAwaitingAccept,
          onViewChange: setExecutionView,
        }
      : null;
  // The live view finishes showing a stage before it follows the run to the next one.
  const hold = useStageHold(live, ended, state.stages, viewKey !== null);
  const datasetGateReady = Boolean(
    session.dataset?.gate && !(session.datasetPacing?.active && session.datasetPacing.queued > 0),
  );
  const hypothesisGateReady = Boolean(state.gate && !hold.holding && !(runPacing?.active && runPacing.queued > 0));
  const stageOverlayReady = !session.datasetPacing?.active && !runPacing?.active;
  const executionOtherGate =
    asidePlatformStage?.stageKey === "execution" &&
    hypothesisGateReady &&
    state.gate &&
    currentPlatformStageKey &&
    currentPlatformStageKey !== "execution"
      ? {
          stageKey: currentPlatformStageKey,
          location: PIPELINE_STAGE_LABELS[currentPlatformStageKey],
          title: state.gate.title,
        }
      : undefined;
  const datasetGateScreen = SCREENS.find((screen) => screen.key === session.dataset?.gate?.screen);
  const asideGate =
    currentPlatformStageKey === "dataset" && datasetGateReady && session.dataset?.gate
      ? {
          stageKey: "dataset",
          location: `Dataset · ${datasetGateScreen?.label ?? "Dataset"}`,
          title: session.dataset.gate.header ?? "Dataset decision",
        }
      : hypothesisGateReady && state.gate
        ? {
            stageKey: "hypothesis",
            location: state.stages[state.currentStageKey ?? ""]?.plan.title ?? "Hypothesis",
            title: state.gate.title,
          }
        : datasetGateReady && session.dataset?.gate
          ? {
              stageKey: "dataset",
              location: `Dataset · ${datasetGateScreen?.label ?? "Dataset"}`,
              title: session.dataset.gate.header ?? "Dataset decision",
            }
          : undefined;
  const limitedPlatformSteps =
    selectedPipelineStage &&
    selectedPipelineStage !== "dataset" &&
    selectedPipelineStage !== "hypothesis" &&
    selectedPipelineStage !== "experiment_design" &&
    selectedPipelineStage !== "execution" &&
    selectedPipelineStage !== "writing" ? (
      <PlatformStageSteps stage={selectedPipelineStage} status={selectedPipelineStatus} step={currentPlatformStep} />
    ) : null;
  const platformSteps =
    selectedPipelineStage === "experiment_design" ? (
      <ExperimentDesignTrack
        selectedView={experimentDesignView}
        onViewChange={onExperimentDesignViewChange}
        evidenceViews={experimentDesignAside?.evidenceViews}
        workingView={experimentDesignWorkingView}
        waitingView={experimentDesignAside?.openGate ? experimentDesignAside.gateView : null}
      />
    ) : selectedPipelineStage === "execution" ? (
      <ExecutionTrack
        model={executionModel}
        view={visibleExecutionView}
        live={executionLive}
        onView={setExecutionView}
      />
    ) : (
      limitedPlatformSteps
    );
  const selectPipelineStage = (stage: PipelineStageKey) => {
    setManualPipelineStage(stage);
    if (stage === "hypothesis") {
      const hypothesisDone = ended || ["COMPLETED", "ACCEPTED"].includes(pipelineStages.hypothesis ?? "");
      if (hypothesisDone && !viewKey) {
        const latestHypothesis = state.stageOrder.findLast((key) => state.stages[key]?.content.stage === "hypothesize");
        if (latestHypothesis) setViewKey(latestHypothesis);
      } else if (!hypothesisDone) {
        setViewKey(null);
      }
    }
    if (stage === "dataset") setViewKey(null);
  };
  const followed = hold.shown.key;
  const shown = viewKey ?? followed ?? state.stageOrder[0] ?? null;
  const isLiveView = shown === followed;
  /* The Write stage is a preview of the writing run, with its own track, stops and aside. */
  const writing = !session.pipeline && shown === "write";
  // The writing stage of a research run is the writing studio, with its own side panel.
  const writingStage = session.pipeline && selectedPipelineStage === "writing";
  const openWriting = () => {
    startWriting(runId, session.label);
    setViewKey("write");
    onAsideChange(true);
  };
  const onStageView = (key: string) => {
    if (key === "write") return openWriting();
    if (session.pipeline) setManualPipelineStage("hypothesis");
    if (key === live) hold.release();
    setViewKey(key === live || key === followed ? null : key);
  };
  // A toast from the writing run, while the workspace was closed, opens it on the writing view.
  useWritingRun();
  useEffect(() => {
    if (!UI.wantView || HOST.runId !== runId) return;
    UI.wantView = false;
    setViewKey("write");
    onAsideChange(true);
  });

  // A review stop always brings you back to the live stage once preceding steps finish settling.
  const gateId = hypothesisGateReady ? state.gate?.id : undefined;
  useEffect(() => {
    if (!gateId) return;
    setViewKey(null);
    setMinimized(false);
    setDropMode(false);
    setDropped([]);
    setAnswering(false);
  }, [gateId]);

  // The finished paper gets the full width.
  useEffect(() => {
    if (state.completed && !session.pipeline) onAsideChange(false);
  }, [state.completed, session.pipeline, onAsideChange]);

  // Slide in the direction of travel, and start each stage at the top.
  const order = [...state.plan.map((s) => s.key), "done", "write"];
  const previous = useRef(shown);
  const direction = order.indexOf(shown ?? "") >= order.indexOf(previous.current ?? "") ? 1 : -1;
  useEffect(() => {
    previous.current = shown;
    scroller.current?.scrollTo({ top: 0 });
    if (isLiveView) setFollow(true);
  }, [shown, isLiveView]);

  // "Pause each step" pauses the run whenever a step finishes.
  const doneSteps = Object.values(state.stages).reduce((n, s) => n + s.doneStepIds.length, 0);
  const lastDone = useRef(doneSteps);
  useEffect(() => {
    if (doneSteps > lastDone.current && stepPause && !ended && !state.gate) {
      pause(runId);
      setHolding(true);
    }
    lastDone.current = doneSteps;
  }, [doneSteps, stepPause, ended, state.gate, pause, runId]);
  const togglePause = () => {
    if (session.pipeline) {
      if (canTogglePipelinePause && !pipelinePause.isPending) {
        void perform(() => pipelinePause.mutateAsync(paused));
      }
      return;
    }
    if (paused) {
      resume(runId);
      setHolding(false);
    } else pause(runId);
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== " " || (e.target as HTMLElement).closest("input, textarea, button, [role=radio], [role=switch]"))
        return;
      if (state.gate || ended || session.pipeline) return;
      e.preventDefault();
      togglePause();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  // The gate closes when the backend's `gate.resolved` arrives; until then the answer can't be sent again.
  const answer = async (a: GateAnswer) => {
    if (!state.gate || answering) return false;
    setAnswering(true);
    const recorded = await answerGate(runId, state.gate.id, a);
    if (!recorded) setAnswering(false);
    return recorded;
  };
  const droppable = state.gate?.droppable ?? [];
  const dropsPapers = state.gate?.kind === "screen";
  const ctx = useMemo(
    () => ({
      session,
      state,
      follow,
      setFollow,
      dropMode,
      dropped,
      toggleDrop: (id: string) =>
        setDropped((list) => {
          if (list.includes(id)) return list.filter((x) => x !== id);
          if (droppable.length - list.length + kept.length <= 1) {
            toast.error(dropsPapers ? "Keep at least one paper." : "Keep at least one hypothesis.");
            return list;
          }
          return [...list, id];
        }),
      kept,
      toggleKeep: (id: string) => setKept((list) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id])),
      openStage: (key: string) => setViewKey(key),
    }),
    [session, state, follow, dropMode, dropped, kept, droppable.length, dropsPapers],
  );

  const liveRound = (live && state.stages[live]?.plan.round) || 1;

  return (
    <WorkspaceContext.Provider value={ctx}>
      <div className="flex min-h-0 flex-1 flex-col">
        <header className="flex min-h-14 flex-wrap items-center gap-x-2.5 gap-y-1.5 border-b px-3 py-2 md:flex-nowrap md:pr-4">
          <Button variant="ghost" size="sm" onClick={closeWorkspace} title="Leave the workspace. The run keeps going.">
            <ArrowLeft />
            Research flow
          </Button>
          <Separator orientation="vertical" className="h-5 max-md:hidden" />
          <div className="flex min-w-0 flex-1 items-baseline gap-2.5">
            <b className="whitespace-nowrap font-mono font-semibold text-sm">{session.label}</b>
            <span className="truncate text-muted-foreground text-sm max-md:hidden">{state.topic}</span>
          </div>
          <StatusPill status={status} />
          {SHOW_REVIEW_MODE && (
            <span className="whitespace-nowrap text-muted-foreground text-xs max-lg:hidden">
              Review mode <b className="font-medium text-foreground">{MODES[state.mode].label}</b>
            </span>
          )}
          <div className="flex items-center gap-2 max-md:w-full max-md:justify-between">
            {/* A pipeline run can't be paused yet; the writing preview has its own controls. */}
            {!session.pipeline && !writing && (
              <>
                <span className="flex items-center gap-2 whitespace-nowrap text-xs">
                  <Switch
                    id="pause-each-step"
                    checked={stepPause}
                    onCheckedChange={(on) => {
                      setStepPause(on);
                      if (!on && holding) togglePause();
                    }}
                  />
                  <label htmlFor="pause-each-step" className="cursor-pointer">
                    Pause each step
                  </label>
                </span>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={togglePause}
                  disabled={Boolean(state.gate) || ended}
                  title="Pause or resume (Space)"
                >
                  {paused ? <Play /> : <Pause />}
                  {paused ? "Resume" : "Pause"}
                </Button>
              </>
            )}
            {!ended && selectedPipelineStage === "dataset" && session.datasetPacing?.active && (
              <LivePacingControls
                compact
                paused={session.datasetPacing.paused}
                queued={session.datasetPacing.queued}
                speed={session.datasetPacing.speed}
                onTogglePaused={() => setDatasetPacingPaused(runId, !session.datasetPacing?.paused)}
                onToggleSpeed={() => setDatasetPacingSpeed(runId, session.datasetPacing?.speed === 1 ? 2 : 1)}
                onJumpToLive={() => flushDatasetPacing(runId)}
              />
            )}
            {!ended && selectedPipelineStage !== "dataset" && runPacing?.active && (
              <LivePacingControls
                compact
                paused={runPacing.paused}
                queued={runPacing.queued}
                speed={runPacing.speed}
                onTogglePaused={() => setRunPacingPaused(runId, !runPacing.paused)}
                onToggleSpeed={() => setRunPacingSpeed(runId, runPacing.speed === 1 ? 2 : 1)}
                onJumpToLive={() => flushRunPacing(runId)}
              />
            )}
            {session.pipeline && (
              <div className="flex min-w-20 justify-end">{!ended && <StopRun session={session} />}</div>
            )}
            <div className="flex min-w-20 justify-end">
              {canTogglePipelinePause && (
                <Button variant="outline" size="sm" disabled={pipelinePause.isPending} onClick={togglePause}>
                  {paused ? <Play data-icon="inline-start" /> : <Pause data-icon="inline-start" />}
                  {paused ? "Resume" : "Pause"}
                </Button>
              )}
            </div>
            <Button
              variant="ghost"
              size="icon-sm"
              className="max-lg:hidden"
              onClick={() => onAsideChange(!asideOpen)}
              aria-label="Show or hide the side panel"
            >
              <PanelRight />
            </Button>
            <Button
              variant="ghost"
              size="icon-sm"
              className="lg:hidden"
              onClick={() => setDetailsOpen(true)}
              aria-label="Run details"
            >
              <PanelRight />
            </Button>
          </div>
        </header>

        {session.pipeline ? (
          <HypothesisTrack
            state={state}
            viewKey={shown}
            onView={onStageView}
            datasetAvailable={Boolean(session.dataset?.stageId || pipelineStages.dataset)}
            hypothesisAvailable={Boolean(pipelineStages.hypothesis)}
            experimentDesignNeedsYou={Boolean(
              experimentDesignAside?.openGate ||
                (currentPlatformStage?.stage_key === "experiment_design" && currentPlatformStage.open_gate) ||
                experimentDesignAwaitingAccept,
            )}
            executionNeedsYou={
              Boolean(executionModel.openGate) ||
              Boolean(currentPlatformStage?.stage_key === "execution" && currentPlatformStage.open_gate) ||
              executionAwaitingAccept
            }
            pipelineStages={pipelineStages}
            selectedStage={selectedPipelineStage ?? "hypothesis"}
            datasetSteps={datasetSteps}
            platformSteps={platformSteps}
            onStage={selectPipelineStage}
          />
        ) : (
          <StageTrack state={state} viewKey={shown} onView={onStageView} />
        )}
        <AnimatePresence initial={false}>
          <RecoveryBar session={session} />
        </AnimatePresence>

        {writing ? (
          <WritingStudio asideOpen={asideOpen} />
        ) : (
          <div
            className={cn(
              "grid min-h-0 flex-1",
              asideOpen && !writingStage ? "lg:grid-cols-[minmax(0,1fr)_352px]" : "grid-cols-1",
            )}
          >
            <div ref={stageContent} className="relative flex min-h-0 min-w-0 flex-col">
              {session.pipeline && session.dataset && (
                <div
                  className={cn("absolute inset-0 z-0 flex min-h-0", selectedPipelineStage !== "dataset" && "hidden")}
                >
                  <DatasetRun
                    session={session}
                    state={session.dataset}
                    platformDatasetPaused={platformDatasetPaused}
                    onAsideStatusChange={setDatasetStepStatus}
                    onTrackStepsChange={setDatasetSteps}
                    onStageInspected={inspectDataset}
                    onScreenChange={setSelectedDatasetScreen}
                    onRegisterSelectScreen={registerDatasetSelectScreen}
                  />
                </div>
              )}
              {session.pipeline && selectedPipelineStage === "dataset" ? (
                !session.dataset && (
                  <LimitedPipelineStage stage="dataset" status={pipelineStages.dataset} step={currentPlatformStep} />
                )
              ) : session.pipeline && selectedPipelineStage === "experiment_design" ? (
                <div className="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
                  <ExperimentDesignStageMount
                    projectId={session.projectId}
                    runId={runId}
                    stageRunId={
                      currentPlatformStage?.stage_key === "experiment_design"
                        ? currentPlatformStage.stage_run_id
                        : undefined
                    }
                    status={selectedPipelineStatus}
                    stepKey={currentPlatformStep}
                    interactionMode={session.interactionMode}
                    isActive={currentPlatformStageKey === "experiment_design" && !ended}
                    selectedView={experimentDesignView}
                    onViewChange={onExperimentDesignViewChange}
                    onAsideStateChange={onExperimentDesignAsideStateChange}
                  />
                  {currentPlatformStageKey === "experiment_design" && (
                    <StageDecisionOverlay
                      stageKey="experiment_design"
                      projectId={session.projectId}
                      runId={runId}
                      stageRunId={experimentDesignStageRunId}
                      stageStatus={experimentDesignStageStatus}
                      awaitingReview={platformStatus === RunStatus.AwaitingReview}
                      openGate={
                        currentPlatformStage?.stage_key === "experiment_design" ? currentPlatformStage.open_gate : null
                      }
                      events={session.pipelineEvents}
                      ready={stageOverlayReady}
                      canWrite={canAnswer}
                      onResolved={onStageDecisionResolved}
                    />
                  )}
                </div>
              ) : session.pipeline && selectedPipelineStage === "execution" ? (
                <div className="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
                  <ExecutionScene
                    model={executionModel}
                    view={visibleExecutionView}
                    question={researchQuestion}
                    live={executionLive}
                    interactionMode={session.interactionMode}
                    onViewChange={setExecutionView}
                  />
                  {currentPlatformStageKey === "execution" && (
                    <StageDecisionOverlay
                      stageKey="execution"
                      projectId={session.projectId}
                      runId={runId}
                      stageRunId={executionStageRunId}
                      stageStatus={executionStageStatus}
                      awaitingReview={platformStatus === RunStatus.AwaitingReview}
                      openGate={currentPlatformStage?.stage_key === "execution" ? currentPlatformStage.open_gate : null}
                      events={session.pipelineEvents}
                      ready={stageOverlayReady}
                      canWrite={canAnswer}
                      notice={executionRequestNotice}
                      onResolved={onStageDecisionResolved}
                    />
                  )}
                </div>
              ) : session.pipeline && selectedPipelineStage === "writing" ? (
                <div className="relative flex min-h-0 min-w-0 flex-1 flex-col">
                  <WritingStage
                    projectId={session.projectId}
                    runId={runId}
                    status={selectedPipelineStatus}
                    asideOpen={asideOpen}
                  />
                  {currentPlatformStageKey === "writing" && (
                    <StageDecisionOverlay
                      stageKey="writing"
                      projectId={session.projectId}
                      runId={runId}
                      stageRunId={
                        currentPlatformStage?.stage_key === "writing" ? currentPlatformStage.stage_run_id : null
                      }
                      stageStatus={pipelineStages.writing ?? currentPlatformStage?.status ?? null}
                      awaitingReview={platformStatus === RunStatus.AwaitingReview}
                      openGate={null}
                      events={session.pipelineEvents}
                      ready={stageOverlayReady}
                      canWrite={canAnswer}
                      handoffOnly
                      onResolved={onStageDecisionResolved}
                    />
                  )}
                </div>
              ) : session.pipeline && selectedPipelineStage && selectedPipelineStage !== "hypothesis" ? (
                <LimitedPipelineStage
                  stage={selectedPipelineStage}
                  status={selectedPipelineStatus}
                  step={currentPlatformStep}
                />
              ) : (
                <>
                  <div className="border-b px-4 py-2.5 lg:hidden">
                    {session.pipeline && stageIsDone(pipelineStages.hypothesis) ? (
                      <StageDoneCard stageKey="hypothesis" status={pipelineStages.hypothesis ?? ""} compact />
                    ) : (
                      <NowCard state={state} holding={holding} onContinue={togglePause} compact typing />
                    )}
                  </div>
                  <div
                    ref={scroller}
                    className="min-h-0 flex-1 overflow-y-auto"
                    onWheel={() => isLiveView && setFollow(false)}
                    onTouchMove={() => isLiveView && setFollow(false)}
                  >
                    {!shown && (
                      <RunStartingState
                        state={state}
                        runLabel={session.label}
                        topic={state.topic || researchQuestion}
                        datasetReady={["accepted", "completed"].includes((pipelineStages.dataset ?? "").toLowerCase())}
                      />
                    )}
                    <AnimatePresence mode="popLayout" initial={false} custom={direction}>
                      {shown && (
                        <motion.div
                          key={shown}
                          custom={direction}
                          initial={{ opacity: 0, x: direction * 32 }}
                          animate={{ opacity: 1, x: 0 }}
                          exit={{ opacity: 0, x: direction * -24 }}
                          transition={{ duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
                          className="px-4 pt-5 pb-56 md:px-8"
                        >
                          <BusyContext.Provider value={isLiveView ? hold.busyContext : null}>
                            <StageScreen
                              state={state}
                              stageKey={shown}
                              runLabel={session.label}
                              live={isLiveView && !hold.shown.ended}
                              scroller={scroller}
                              onOpenReport={() => setViewKey("report")}
                              onClose={closeWorkspace}
                              stageNumber={session.pipeline ? 2 : undefined}
                            />
                          </BusyContext.Provider>
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </div>

                  <AnimatePresence>
                    {/* An open decision owns the bottom of the screen; its own bar leads back to the live step. */}
                    {!isLiveView && live && !(hypothesisGateReady && state.gate) && (
                      <motion.div
                        initial={{ y: 16, opacity: 0 }}
                        animate={{ y: 0, opacity: 1 }}
                        exit={{ y: 16, opacity: 0 }}
                        className="absolute bottom-4 left-1/2 z-10 flex max-w-[calc(100%-2rem)] -translate-x-1/2 items-center gap-3 whitespace-nowrap rounded-full bg-card py-1.5 pr-1.5 pl-4 text-sm shadow-lg ring-1 ring-foreground/10"
                      >
                        <span className="truncate text-muted-foreground">
                          Viewing <b className="font-semibold text-foreground">{stageName(session, shown)}</b>
                          {state.stages[shown ?? ""]?.status === "done" ? ", finished" : ""}
                        </span>
                        <Button
                          size="sm"
                          onClick={() => {
                            hold.release();
                            setViewKey(null);
                          }}
                        >
                          {!ended && <PulseDot className="bg-sky-400" />}
                          {ended ? "Back to" : "Live:"} {stageName(session, live)}
                          <ArrowRight />
                        </Button>
                      </motion.div>
                    )}
                    {isLiveView && hold.holding && live && followed !== live && (
                      <motion.div
                        key="finishing"
                        initial={{ y: 16, opacity: 0 }}
                        animate={{ y: 0, opacity: 1 }}
                        exit={{ y: 16, opacity: 0 }}
                        className="absolute bottom-4 left-1/2 z-10 flex max-w-[calc(100%-2rem)] -translate-x-1/2 items-center gap-3 whitespace-nowrap rounded-full bg-card py-1.5 pr-1.5 pl-4 text-sm shadow-lg ring-1 ring-foreground/10"
                      >
                        <span className="truncate text-muted-foreground">
                          Finishing <b className="font-semibold text-foreground">{stageName(session, followed)}</b>
                        </span>
                        <Button size="sm" onClick={hold.release}>
                          <PulseDot className="bg-sky-400" />
                          {stageName(session, live)} started
                          <ArrowRight />
                        </Button>
                      </motion.div>
                    )}
                    {isLiveView && !hold.holding && !follow && !ended && !state.gate && (
                      <motion.div
                        initial={{ y: 16, opacity: 0 }}
                        animate={{ y: 0, opacity: 1 }}
                        exit={{ y: 16, opacity: 0 }}
                        className="absolute bottom-4 left-1/2 z-10 -translate-x-1/2"
                      >
                        <Button size="sm" variant="outline" className="shadow-md" onClick={() => setFollow(true)}>
                          <ArrowDown />
                          Follow the agents
                        </Button>
                      </motion.div>
                    )}
                  </AnimatePresence>

                  <AnimatePresence>
                    {hypothesisGateReady && state.gate && !canAnswer && (
                      <motion.div
                        key="gate-read-only"
                        initial={{ y: 16, opacity: 0 }}
                        animate={{ y: 0, opacity: 1 }}
                        exit={{ y: 16, opacity: 0 }}
                        role="status"
                        className="absolute bottom-4 left-1/2 z-10 flex w-[min(32rem,calc(100%-2rem))] -translate-x-1/2 items-start gap-3 rounded-xl bg-card p-4 shadow-lg ring-1 ring-foreground/10"
                      >
                        <Eye className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
                        <p className="text-sm">
                          <span className="font-medium">This run is waiting for a decision.</span>{" "}
                          <span className="text-muted-foreground">
                            A researcher or project manager answers it. You have read-only access.
                          </span>
                        </p>
                      </motion.div>
                    )}
                    {hypothesisGateReady && state.gate && canAnswer && !dropMode && (
                      <GateSheet
                        key={state.gate.id}
                        gate={state.gate}
                        mode={state.mode}
                        round={liveRound}
                        minimized={minimized}
                        onMinimize={setMinimized}
                        onAnswer={answer}
                        onStartDrop={() => {
                          setDropMode(true);
                          // The set is picked on its round of hypotheses, not on the map where the run stopped.
                          const round = state.stageOrder.findLast(
                            (k) => state.stages[k]?.content.stage === "hypothesize",
                          );
                          if (state.gate?.kind === "hypotheses" && round && round !== shown) setViewKey(round);
                        }}
                        pending={answering}
                      />
                    )}
                    {hypothesisGateReady && state.gate && canAnswer && dropMode && (
                      <DropBar
                        kept={droppable.length - dropped.length + kept.length}
                        total={droppable.length}
                        noun={dropsPapers ? "paper in the shortlist" : "hypothesis in the set"}
                        keepable={state.gate.keepable?.length ?? 0}
                        restored={kept.length}
                        onReset={() => {
                          setDropped([]);
                          setKept([]);
                        }}
                        onApprove={async () => {
                          // Nothing dropped or kept is a plain approval; a "drop" with no items is refused.
                          const change = dropped.length > 0 || kept.length > 0;
                          const decision: GateAnswer = change
                            ? { option_id: "drop", dropped, ...(kept.length ? { kept } : {}) }
                            : { option_id: "approve" };
                          if (await answer(decision)) {
                            setDropMode(false);
                            setKept([]);
                          }
                        }}
                        pending={answering}
                      />
                    )}
                  </AnimatePresence>
                </>
              )}
            </div>

            {asideOpen && !writingStage && (
              <aside className="min-h-0 border-l bg-sidebar max-lg:hidden">
                <RunAside
                  state={state}
                  holding={holding}
                  onContinue={togglePause}
                  typing
                  dataset={asideDataset}
                  datasetScreen={selectedDatasetScreen ?? session.dataset?.current}
                  datasetStepStatus={datasetStepStatus ?? undefined}
                  datasetMode={session.interactionMode}
                  onDatasetScreenSelect={handleDatasetScreenSelect}
                  platformStage={asidePlatformStage}
                  experimentDesignAside={
                    asidePlatformStage?.stageKey === "experiment_design" ? experimentDesignAside : null
                  }
                  onExperimentDesignViewChange={onExperimentDesignViewChange}
                  executionAside={executionAside}
                  openGate={executionAside ? executionOtherGate : asideGate}
                />
              </aside>
            )}
          </div>
        )}
        <Sheet open={detailsOpen} onOpenChange={setDetailsOpen}>
          <SheetContent side="bottom" className="h-[80vh] p-0">
            <SheetHeader className="sr-only">
              <SheetTitle>Steps and activity</SheetTitle>
            </SheetHeader>
            <RunAside
              state={state}
              holding={holding}
              onContinue={togglePause}
              typing
              dataset={asideDataset}
              datasetScreen={selectedDatasetScreen ?? session.dataset?.current}
              datasetStepStatus={datasetStepStatus ?? undefined}
              datasetMode={session.interactionMode}
              onDatasetScreenSelect={handleDatasetScreenSelect}
              platformStage={asidePlatformStage}
              experimentDesignAside={
                asidePlatformStage?.stageKey === "experiment_design" ? experimentDesignAside : null
              }
              onExperimentDesignViewChange={onExperimentDesignViewChange}
              executionAside={executionAside}
              openGate={executionAside ? executionOtherGate : asideGate}
            />
          </SheetContent>
        </Sheet>
      </div>
    </WorkspaceContext.Provider>
  );
}

/**
 * With runs on the backend, brings back the project's latest run after a reload or on another device. While the run
 * shown has ended, it keeps asking, so a run started elsewhere (another tab, another member) shows up here too.
 */
function useLatestRun(projectId: string, session: RunSession | undefined) {
  const attachRun = useRunStudio((s) => s.attachRun);
  const openRunId = useRunStudio((s) => s.openRunId);
  const ended = session?.platformStatus
    ? !isActiveRun(session.platformStatus)
    : Boolean(session && (session.state.completed || session.state.lifecycle === "failed"));
  const latest = useRunsQuery(
    projectId,
    { limit: 10 },
    {
      enabled: !session || ended,
      refetchInterval: (query) => (session && !query.state.error ? 15_000 : false),
    },
  );
  // A writing run opens in the writing studio; the research card shows the latest research run.
  const run = latest.data?.data.find((r) => !isWritingRun(r));
  const shown = session?.runId;
  const shownAt = session?.createdAt;
  useEffect(() => {
    // A run that explores a dataset has no problem of its own and keeps its own page.
    if (!run || !runProblem(run) || run.id === shown) return;
    // Only a newer run: a cached answer from before may still name an older one.
    if (shownAt && Date.parse(run.created_at) <= Date.parse(shownAt)) return;
    // Not while the ended run is open: switching would close the workspace under you.
    if (shown && openRunId === shown) return;
    attachRun(projectId, run, true);
  }, [run, shown, shownAt, openRunId, projectId, attachRun]);
}

function compactToastLine(text: string, max = 120) {
  const clean = text.replace(/\s+/g, " ").trim();
  if (clean.length <= max) return clean;
  const firstSentence = clean.match(/^.+?[.?!](?=\s|$)/)?.[0]?.trim();
  if (firstSentence && firstSentence.length <= max) return firstSentence;
  return `${clean.slice(0, max - 1).replace(/\s+\S*$/, "")}…`;
}

/** Renders the open workspace over the whole app and tells you when a run you left needs you. */
export function RunWorkspaceHost({ projectId }: { projectId: string }) {
  const openRunId = useRunStudio((s) => s.openRunId);
  const openWorkspace = useRunStudio((s) => s.openWorkspace);
  const session = useProjectRun(projectId);
  const open = useRunSession(openRunId);
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  const [restoreRunId, setRestoreRunId] = useState<string | null>(null);
  useEffect(() => setRestoreRunId(readOpenWorkspace(projectId)), [projectId]);
  const restoreRun = useRunDetailQuery(projectId, restoreRunId ?? "", { enabled: !openRunId && Boolean(restoreRunId) });
  const restored = restoreRun.data?.data;
  useEffect(() => {
    if (!restored || restored.id !== restoreRunId || readOpenWorkspace(projectId) !== restored.id) return;
    const store = useRunStudio.getState();
    if (store.openRunId) return;
    store.attachRun(projectId, restored, isActiveRun(restored.status));
    store.openWorkspace(restored.id);
    setRestoreRunId(null);
  }, [projectId, restoreRunId, restored]);
  useLatestRun(projectId, session);

  const previewOpen = useWritingPreviewOpen();
  // A writing run that needs you, while its workspace is closed, opens it on the writing view.
  useEffect(() => {
    HOST.open = () => {
      const id = HOST.runId;
      if (!id) return;
      if (id === PREVIEW_RUN_ID) return openWritingPreview();
      UI.wantView = true;
      openWorkspace(id);
    };
  }, [openWorkspace]);
  // Opening a research run's workspace leaves the preview.
  useEffect(() => {
    if (openRunId) closeWritingPreview();
  }, [openRunId]);

  const gate = session?.state.gate;
  const away = Boolean(session) && openRunId !== session?.runId;
  const label = session?.label;
  const runId = session?.runId;
  const told = useRef<string | null>(null);
  useEffect(() => {
    if (!gate || !away || !runId || told.current === gate.id) return;
    told.current = gate.id;
    toast.warning(`${label} needs you`, {
      description: compactToastLine(gate.title || "A decision is needed to continue."),
      position: "bottom-right",
      duration: 12_000,
      action: { label: "Review now", onClick: () => openWorkspace(runId) },
    });
  }, [gate, away, label, runId, openWorkspace]);
  // Tell about a finish that happened while you were away, and about any stop, but only when it happens:
  // not when you leave a finished run, and not when a run that had already ended is loaded. A reload
  // replays the history in batches (started, then failed), so only a session following live events counts.
  const completed = Boolean(session?.state.completed);
  const withPaper = Boolean(session?.state.paperTitle);
  const failed =
    session?.state.lifecycle === "failed" && !session.state.stopped && session.platformStatus !== RunStatus.Stopped;
  const failure = session?.state.failure;
  const live = Boolean(session?.followed);
  const seen = useRef({ runId, completed, failed });
  useEffect(() => {
    const before = seen.current;
    seen.current = { runId, completed, failed };
    if (!runId || before.runId !== runId || !live) return;
    if (completed && !before.completed && away)
      toast.success(`${label} finished`, {
        description: withPaper ? "The paper is in Findings." : "The hypotheses are ready.",
        position: "bottom-right",
      });
    if (failed && !before.failed)
      toast.error(`${label} stopped`, {
        description: compactToastLine(failure ?? "The agents could not finish this run.", 160),
        position: "bottom-right",
      });
  }, [runId, completed, failed, away, label, withPaper, failure, live]);

  if (!mounted) return null;
  return createPortal(
    <>
      <FlightLayer />
      <WritingRunHost projectId={projectId} />
      <AnimatePresence>
        {open?.projectId === projectId && <OpenRunWorkspace key={open.runId} session={open} />}
        {previewOpen && !open && <WritingPreview key="writing-preview" />}
      </AnimatePresence>
    </>,
    document.body,
  );
}
