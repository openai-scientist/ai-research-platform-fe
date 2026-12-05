"use client";

import { type RefObject, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";

import { useQueries, useQueryClient } from "@tanstack/react-query";
import { cn } from "cn";
import {
  ArrowRight,
  ArrowUpRight,
  Braces,
  Check,
  ChevronRight,
  CircleCheck,
  Copy,
  Database,
  FileText,
  Flag,
  FlaskConical,
  LockKeyhole,
  Maximize2,
  ShieldCheck,
  Terminal,
} from "lucide-react";
import { motion, useReducedMotion } from "motion/react";

import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useApiErrorToast, useApiQuery } from "@/hooks/use-api";
import { useRunDetailQuery } from "@/hooks/use-runs-query";
import { fetchArtifacts } from "@/lib/api/services/fetch-artifacts";
import { fetchRuns } from "@/lib/api/services/fetch-runs";
import type { AgentRole } from "@/lib/run-stream/contract";
import type { PipelineEnvelope } from "@/lib/run-stream/pipeline-adapter";
import { ApiError } from "@/types/api";

import ArtifactMarkdown from "../../artifact-markdown";
import { AnimatedNumber } from "../animated-number";
import { wideColumns } from "../dataset/scene-ui";
import { parseGatePrompt } from "../gate-prompt";
import { AgentAvatar, AgentCursor, WorkOrb } from "../run-bits";
import { useReveal, useWorkspace } from "../workspace-context";
import { Meter } from "../writing/live/stage-visual";
import { buildExperimentDesignTasks } from "./experiment-design-activity";
import {
  artifactLabel,
  EXPERIMENT_DESIGN_SCHEMAS,
  type ExperimentDesignArtifact,
  type ExperimentDesignAsideState,
  type ExperimentDesignModel,
  type ExperimentDesignViewKey,
  experimentDesignActivitiesForFeed,
  formatDesignLabel,
  isExperimentDesignArtifact,
  parseExperimentDesignModel,
  parsePipelineEnvelope,
  pipelineEnvelopeStageKey,
} from "./experiment-design-model";
import { HarnessActivityFeed } from "./harness-live-panel";
import { JsonArtifactViewer } from "./json-viewer";
import { Bone, PendingLines, Placeholder, Strike, TypeText } from "./scene-ui";
import {
  FlatSection,
  FlowStepper,
  LiveWritesPill,
  RiskMeter,
  RunningBar,
  ScanSweep,
  SealStamp,
  SoftPill,
  type SoftTone,
} from "./stage-live-ui";
import { StageViewTrack } from "./stage-view-track";

const PAGE_SIZE = 500;
const ACTIVE_REFRESH_MS = 8_000;
const DESIGN_JSON_SCHEMAS = new Set<string>([
  EXPERIMENT_DESIGN_SCHEMAS.plan,
  EXPERIMENT_DESIGN_SCHEMAS.index,
  EXPERIMENT_DESIGN_SCHEMAS.diagnosis,
  EXPERIMENT_DESIGN_SCHEMAS.lock,
  EXPERIMENT_DESIGN_SCHEMAS.decisions,
  EXPERIMENT_DESIGN_SCHEMAS.findings,
  EXPERIMENT_DESIGN_SCHEMAS.story,
  EXPERIMENT_DESIGN_SCHEMAS.preregistration,
  EXPERIMENT_DESIGN_SCHEMAS.sap,
  EXPERIMENT_DESIGN_SCHEMAS.rehearsal,
  EXPERIMENT_DESIGN_SCHEMAS.releaseLog,
]);
const readOptions = {
  retry: (count: number, error: Error) =>
    count < 1 && (!(error instanceof ApiError) || error.code === "RATE_LIMITED" || error.status >= 500),
  retryDelay: (_attempt: number, error: Error) =>
    error instanceof ApiError && error.retryAfter !== null ? error.retryAfter * 1000 : 1000,
  refetchOnWindowFocus: false,
};

export type ExperimentDesignSceneProps = {
  projectId: string;
  runId: string;
  stageRunId?: string | null;
  status?: string | null;
  interactionMode?: "light" | "auto" | null;
  isActive?: boolean;
  selectedView: ExperimentDesignViewKey;
  onViewChange(view: ExperimentDesignViewKey): void;
  onAsideStateChange(state: ExperimentDesignAsideState): void;
};

type JsonRecord = Record<string, unknown>;

function asRecord(value: unknown): JsonRecord | null {
  return value !== null && typeof value === "object" && !Array.isArray(value) ? (value as JsonRecord) : null;
}

function useExperimentDesignEvents(projectId: string, runId: string, enabled: boolean, isActive: boolean) {
  const queryClient = useQueryClient();
  const queryKey = ["logos-experiment-design-events", projectId, runId] as const;
  return useApiQuery<PipelineEnvelope[]>(
    queryKey,
    async (signal) => {
      const previous = queryClient.getQueryData<PipelineEnvelope[]>(queryKey) ?? [];
      let cursor = previous.at(-1)?.seq ?? 0;
      const received = [...previous];
      let pages = 0;
      while (pages < 20) {
        const page = await fetchRuns.getEvents(projectId, runId, { after: cursor, limit: PAGE_SIZE }, signal);
        const events = (page.data ?? []).flatMap((event) => {
          const parsed = parsePipelineEnvelope(event);
          return parsed ? [parsed] : [];
        });
        if (!events.length) break;
        received.push(...events.filter((event) => event.seq > cursor));
        const nextCursor = events.at(-1)?.seq ?? cursor;
        if (nextCursor <= cursor) break;
        cursor = nextCursor;
        pages += 1;
        if (events.length < PAGE_SIZE) break;
      }
      return received.sort((a, b) => a.seq - b.seq);
    },
    {
      ...readOptions,
      enabled,
      staleTime: 0,
      refetchInterval: isActive ? ACTIVE_REFRESH_MS : false,
    },
  );
}

export function ExperimentDesignScene({
  projectId,
  runId,
  stageRunId: stageRunIdSeed,
  status: statusSeed,
  interactionMode,
  isActive = false,
  selectedView,
  onViewChange,
  onAsideStateChange,
}: ExperimentDesignSceneProps) {
  const { session } = useWorkspace();
  const queryClient = useQueryClient();
  const runQuery = useRunDetailQuery(projectId, runId);
  const currentPlatformStage = runQuery.data?.data.current_stage;
  const currentInteractionMode = runQuery.data?.data.interaction_mode;
  const eventQuery = useExperimentDesignEvents(projectId, runId, Boolean(projectId && runId), isActive);
  const artifactQuery = useApiQuery(
    ["logos-experiment-design-artifacts", projectId, runId],
    (signal) => fetchArtifacts.getList(projectId, runId, signal),
    {
      ...readOptions,
      enabled: Boolean(projectId && runId),
      refetchInterval: isActive ? 12_000 : false,
      staleTime: 10_000,
    },
  );
  const stagesQuery = useApiQuery(
    ["logos-experiment-design-stage-lineage", projectId, runId],
    (signal) => fetchRuns.getStages(projectId, runId, signal),
    { ...readOptions, enabled: Boolean(projectId && runId), staleTime: 30_000 },
  );

  // Merge live SSE pipelineEvents from the workspace store with polled history so live.view updates render immediately.
  const eventRows = useMemo(() => {
    const bySeq = new Map<number, PipelineEnvelope>();
    for (const event of eventQuery.data ?? []) bySeq.set(event.seq, event);
    for (const event of session.pipelineEvents ?? []) bySeq.set(event.seq, event);
    return [...bySeq.values()].sort((a, b) => a.seq - b.seq);
  }, [eventQuery.data, session.pipelineEvents]);

  const latestDeliveredSeq = useMemo(
    () =>
      eventRows.findLast(
        (event) =>
          event.type === "artifact.delivered" &&
          (event.stage_key === "experiment_design" ||
            String(event.payload.schema ?? event.payload.schema_id ?? "").startsWith("experiment_design.")),
      )?.seq,
    [eventRows],
  );
  useEffect(() => {
    if (latestDeliveredSeq !== undefined) {
      void queryClient.invalidateQueries({ queryKey: ["logos-experiment-design-artifacts", projectId, runId] });
    }
  }, [latestDeliveredSeq, projectId, queryClient, runId]);
  const available = useMemo(() => artifactQuery.data?.data ?? [], [artifactQuery.data?.data]);
  const stageRunId = useMemo(() => {
    if (stageRunIdSeed) return stageRunIdSeed;
    const latestDesignEvent = eventRows.findLast((event) => pipelineEnvelopeStageKey(event) === "experiment_design");
    if (latestDesignEvent?.stage_run_id) return latestDesignEvent.stage_run_id;
    const latestArtifact = available
      .filter((item) => Boolean(item.stage_run_id) && isExperimentDesignArtifact(item))
      .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at))[0];
    return latestArtifact?.stage_run_id ?? null;
  }, [available, eventRows, stageRunIdSeed]);

  const stageItems = useMemo(
    () => (stageRunId ? available.filter((item) => item.stage_run_id === stageRunId) : []),
    [available, stageRunId],
  );
  const stageRows = stagesQuery.data?.data ?? [];
  const inputItems = useMemo(() => {
    const designIndex = stageRows.findIndex((stage) => stage.stage_run_id === stageRunId);
    const priorStages = designIndex < 0 ? [] : stageRows.slice(0, designIndex);
    const acceptedHypothesisStage = priorStages.findLast(
      (stage) => stage.stage_key === "hypothesis" && stage.status.toUpperCase() === "ACCEPTED",
    );
    const acceptedDatasetStage = priorStages.findLast(
      (stage) => stage.stage_key === "dataset" && stage.status.toUpperCase() === "ACCEPTED",
    );
    return [
      { stage: acceptedHypothesisStage, schema: "hypothesis.set/v1" },
      { stage: acceptedDatasetStage, schema: "dataset.snapshot/v1" },
    ].flatMap(({ stage, schema }) => {
      if (!stage) return [];
      const artifact = available.find((item) => item.stage_run_id === stage.stage_run_id && item.schema_id === schema);
      return artifact ? [artifact] : [];
    });
  }, [available, stageRows, stageRunId]);

  const jsonItems = useMemo(
    () => stageItems.filter((item) => item.schema_id && DESIGN_JSON_SCHEMAS.has(item.schema_id)),
    [stageItems],
  );
  const textItems = useMemo(
    () =>
      stageItems.filter(
        (item) => item.schema_id === EXPERIMENT_DESIGN_SCHEMAS.planDocument || item.content_type.includes("markdown"),
      ),
    [stageItems],
  );

  const jsonQueries = useQueries({
    queries: jsonItems.map((item) => ({
      ...readOptions,
      queryKey: ["logos-experiment-design-artifact", projectId, runId, item.id],
      queryFn: ({ signal }: { signal: AbortSignal }) => fetchArtifacts.readJson(projectId, runId, item.id, signal),
      staleTime: Number.POSITIVE_INFINITY,
    })),
  });
  const textQueries = useQueries({
    queries: textItems.map((item) => ({
      ...readOptions,
      queryKey: ["logos-experiment-design-document", projectId, runId, item.id],
      queryFn: ({ signal }: { signal: AbortSignal }) => fetchArtifacts.readText(projectId, runId, item.id, signal),
      staleTime: Number.POSITIVE_INFINITY,
    })),
  });
  const inputQueries = useQueries({
    queries: inputItems.map((item) => ({
      ...readOptions,
      queryKey: ["logos-experiment-design-input", projectId, runId, item.id],
      queryFn: ({ signal }: { signal: AbortSignal }) => fetchArtifacts.readJson(projectId, runId, item.id, signal),
      staleTime: Number.POSITIVE_INFINITY,
    })),
  });

  const jsonArtifacts: ExperimentDesignArtifact[] = useMemo(
    () =>
      jsonItems.map((item, index) => ({
        item,
        body: asRecord(jsonQueries[index]?.data),
        unavailable: Boolean(jsonQueries[index]?.isError),
        pending: Boolean(jsonQueries[index]?.isLoading),
      })),
    [jsonItems, jsonQueries],
  );
  const textArtifacts: ExperimentDesignArtifact[] = useMemo(
    () =>
      textItems.map((item, index) => ({
        item,
        body: null,
        text: typeof textQueries[index]?.data === "string" ? textQueries[index].data : null,
        unavailable: Boolean(textQueries[index]?.isError),
        pending: Boolean(textQueries[index]?.isLoading),
      })),
    [textItems, textQueries],
  );
  const inputArtifacts: ExperimentDesignArtifact[] = useMemo(
    () =>
      inputItems.map((item, index) => ({
        item,
        body: asRecord(inputQueries[index]?.data),
        unavailable: Boolean(inputQueries[index]?.isError),
        pending: Boolean(inputQueries[index]?.isLoading),
      })),
    [inputItems, inputQueries],
  );
  const artifacts = useMemo(() => [...jsonArtifacts, ...textArtifacts], [jsonArtifacts, textArtifacts]);
  const model = useMemo(
    () =>
      parseExperimentDesignModel({
        events: eventRows,
        artifacts,
        inputs: inputArtifacts,
        stageRunId: stageRunIdSeed,
        status:
          statusSeed ??
          (currentPlatformStage?.stage_key === "experiment_design" ? currentPlatformStage.status : undefined),
        interactionMode:
          interactionMode ??
          (currentInteractionMode === "light" || currentInteractionMode === "auto" ? currentInteractionMode : null),
      }),
    [
      artifacts,
      currentInteractionMode,
      currentPlatformStage,
      eventRows,
      inputArtifacts,
      interactionMode,
      stageRunIdSeed,
      statusSeed,
    ],
  );
  const artifactError =
    artifactQuery.error ??
    stagesQuery.error ??
    [...jsonQueries, ...textQueries, ...inputQueries].find((query) => query.error)?.error ??
    null;
  useApiErrorToast(["logos-experiment-design-artifacts-content", projectId, runId], artifactError);
  const loading =
    (artifactQuery.isLoading && !artifactQuery.data) ||
    (stagesQuery.isLoading && !stagesQuery.data) ||
    [...jsonQueries, ...textQueries, ...inputQueries].some((query) => query.isLoading);

  const designEvents = useMemo(
    () => eventRows.filter((event) => event.stage_run_id === model.stageRunId),
    [eventRows, model.stageRunId],
  );
  const mappedGateView = experimentDesignViewForStepKey(model.openGate?.stepKey);
  const evidenceViews = useMemo(() => experimentDesignEvidenceViews(model), [model]);
  const workingView = useMemo(
    () =>
      isActive && model.status?.toUpperCase() === "RUNNING" && !model.openGate
        ? resolveExperimentDesignWorkingView(evidenceViews, model.stepKey)
        : null,
    [evidenceViews, isActive, model.openGate, model.status, model.stepKey],
  );
  useEffect(() => {
    onAsideStateChange({
      view: selectedView,
      evidenceViews,
      workingView,
      status: model.status,
      tasks: buildExperimentDesignTasks(eventRows, model, selectedView),
      openGate: model.openGate,
      gateView: mappedGateView,
    });
  }, [eventRows, evidenceViews, mappedGateView, model, onAsideStateChange, selectedView, workingView]);

  return (
    <ExperimentDesignViews
      projectId={projectId}
      runId={runId}
      model={model}
      question={runQuery.data?.data.case?.problem?.text ?? null}
      loading={loading}
      inputLineageLoading={stagesQuery.isLoading && !stagesQuery.data}
      inputLineageUnavailable={Boolean(stagesQuery.error)}
      selectedView={selectedView}
      onViewChange={onViewChange}
      isActive={isActive}
      designEvents={designEvents}
    />
  );
}

export function experimentDesignViewForStepKey(value?: string | null): ExperimentDesignViewKey | null {
  const step = value?.toLowerCase() ?? "";
  if (!step) return null;
  if (/review/.test(step)) return "review-plan";
  if (/lock|handoff/.test(step)) return "lock-handoff";
  if (/power|diagnos|valid/.test(step)) return "validate-design";
  if (/program|test|analysis/.test(step)) return "build-plan";
  if (/estimand|contrast|exposure|outcome/.test(step)) return "define-estimands";
  if (/input|snapshot|hypothes/.test(step)) return "read-inputs";
  return null;
}

const VIEWS: {
  key: ExperimentDesignViewKey;
  label: string;
  purpose: string;
  reads: string;
  writes: string;
  orbStep: string;
  cast: readonly AgentRole[];
  workingAction: string;
  workingDetail: string;
}[] = [
  {
    key: "read-inputs",
    label: "Read inputs",
    purpose: "Verify the accepted hypotheses and dataset snapshot this experiment design builds on.",
    reads: "Accepted hypotheses & dataset snapshot",
    writes: "Verified design inputs",
    orbStep: "extract",
    cast: ["steward", "methodologist"],
    workingAction: "Cross-checking accepted hypotheses against snapshot columns",
    workingDetail: "Confirming every variable referenced by the accepted claims exists in the locked dataset snapshot.",
  },
  {
    key: "define-estimands",
    label: "Define what to estimate",
    purpose: "Translate each accepted claim into an exact exposure, contrast, and outcome quantity.",
    reads: "Accepted hypotheses",
    writes: "Estimand definitions",
    orbStep: "decompose",
    cast: ["methodologist", "theorist"],
    workingAction: "Mapping exposures, contrasts, and outcomes",
    workingDetail:
      "Turning each hypothesis statement into a precise target estimand before selecting statistical tests.",
  },
  {
    key: "build-plan",
    label: "Build the test plan",
    purpose: "Specify the statistical method, row partition, adjustment set, and decision rule for each test.",
    reads: "Estimands & dataset columns",
    writes: "Test program map & analysis plan",
    orbStep: "write",
    cast: ["methodologist"],
    workingAction: "Writing test programs and decision rules",
    workingDetail:
      "Selecting estimation families, covariates, significance thresholds, and row splits for every hypothesis.",
  },
  {
    key: "validate-design",
    label: "Validate the design",
    purpose: "Run pre-execution readiness checks and synthetic twin rehearsals before touching confirmatory data.",
    reads: "Draft test programs",
    writes: "Readiness checks & twin diagnosis",
    orbStep: "check",
    cast: ["methodologist", "skeptic"],
    workingAction: "Running synthetic twin rehearsals and power checks",
    workingDetail:
      "Simulating the analysis programs on twin data to measure statistical power and detect design flaws.",
  },
  {
    key: "review-plan",
    label: "Review the plan",
    purpose: "Inspect independent review rounds and address methodological findings before locking.",
    reads: "Validated analysis plan",
    writes: "Independent review verdict",
    orbStep: "review",
    cast: ["reviewer", "skeptic"],
    workingAction: "Auditing the analysis plan independently",
    workingDetail: "Checking identification assumptions, adjustment sets, and potential failure modes.",
  },
  {
    key: "lock-handoff",
    label: "Lock & hand off",
    purpose: "Freeze the specification cryptographically and hand off the locked analysis plan to Execution.",
    reads: "Reviewed analysis plan",
    writes: "Locked plan for Execution",
    orbStep: "select",
    cast: ["pi", "methodologist"],
    workingAction: "Sealing the analysis specification for Execution",
    workingDetail: "Recording hashes and freezing test definitions so no specification changes after data is touched.",
  },
];

export function resolveExperimentDesignWorkingView(
  evidenceViews: readonly ExperimentDesignViewKey[],
  stepKey?: string | null,
): ExperimentDesignViewKey | null {
  const mapped = experimentDesignViewForStepKey(stepKey);
  if (mapped && !evidenceViews.includes(mapped)) return mapped;
  return VIEWS.find((view) => !evidenceViews.includes(view.key))?.key ?? mapped;
}

export function ExperimentDesignTrack({
  selectedView,
  onViewChange,
  evidenceViews = [],
  workingView,
  waitingView,
}: {
  selectedView: ExperimentDesignViewKey;
  onViewChange(view: ExperimentDesignViewKey): void;
  evidenceViews?: readonly ExperimentDesignViewKey[];
  workingView?: ExperimentDesignViewKey | null;
  waitingView?: ExperimentDesignViewKey | null;
}) {
  return (
    <StageViewTrack
      id="experiment-design-steps"
      label="Steps of the Experiment Design stage"
      contentId="experiment-design-step-content"
      selected={selectedView}
      steps={VIEWS.map((view) => ({
        key: view.key,
        label: view.label,
        recorded: evidenceViews.includes(view.key),
        active: view.key === workingView && !evidenceViews.includes(view.key),
        waiting: view.key === waitingView,
        gate: view.key === "lock-handoff",
      }))}
      onSelect={(key) => onViewChange(key as ExperimentDesignViewKey)}
    />
  );
}

function stepStatusInfo(
  model: ExperimentDesignModel,
  view: ExperimentDesignViewKey,
  isActive: boolean,
  hasEvidence: boolean,
): { label: string; tone: SoftTone; working: boolean; waiting: boolean } {
  const gateView = experimentDesignViewForStepKey(model.openGate?.stepKey);
  if (model.openGate && (!gateView || gateView === view)) {
    return { label: "Needs you", tone: "warn", working: false, waiting: true };
  }
  if (view === "lock-handoff" && model.isLocked) {
    return { label: "Locked", tone: "ok", working: false, waiting: false };
  }
  if (hasEvidence) {
    return { label: "Done", tone: "ok", working: false, waiting: false };
  }
  const activeView =
    isActive && model.status?.toUpperCase() === "RUNNING" && !model.openGate
      ? resolveExperimentDesignWorkingView(experimentDesignEvidenceViews(model), model.stepKey)
      : null;
  if (activeView === view) {
    return { label: "In progress", tone: "live", working: true, waiting: false };
  }
  const ended = ["COMPLETED", "ACCEPTED", "STOPPED", "CANCELLED", "CANCELED", "FAILED"].includes(
    model.status?.toUpperCase() ?? "",
  );
  if (ended) {
    return { label: "Not recorded", tone: "neutral", working: false, waiting: false };
  }
  return { label: isActive ? "Pending" : "Not started", tone: "neutral", working: false, waiting: false };
}

function stepSummaryLine(model: ExperimentDesignModel, view: ExperimentDesignViewKey): string | null {
  const hypothesisArtifact = model.inputs.find((item) => item.item.schema_id === "hypothesis.set/v1");
  const snapshotArtifact = model.inputs.find((item) => item.item.schema_id === "dataset.snapshot/v1");
  const hypotheses = asRecords(hypothesisArtifact?.body?.hypotheses);
  const sources = asRecords(snapshotArtifact?.body?.sources);
  const dictionary = asRecords(snapshotArtifact?.body?.dictionary);

  if (view === "read-inputs") {
    const parts = [
      hypotheses.length
        ? `${hypotheses.length} accepted ${hypotheses.length === 1 ? "hypothesis" : "hypotheses"}`
        : null,
      sources.length ? `${sources.length} dataset ${sources.length === 1 ? "source" : "sources"}` : null,
      dictionary.length ? `${dictionary.length} columns` : null,
    ].filter(Boolean);
    return parts.length ? parts.join(" · ") : null;
  }
  if (view === "define-estimands") {
    return model.tests.length
      ? `${model.tests.length} ${model.tests.length === 1 ? "estimand" : "estimands"} linked to planned tests`
      : null;
  }
  if (view === "build-plan") {
    return model.tests.length
      ? `${model.tests.length} statistical test ${model.tests.length === 1 ? "program" : "programs"} specified`
      : model.plan
        ? "Structured analysis plan recorded"
        : null;
  }
  if (view === "validate-design") {
    const checks = model.checks.filter((check) => ["estimands", "programs"].includes(check.key));
    const passed = checks.filter((check) => check.state.toLowerCase() === "green").length;
    if (checks.length) {
      return `${passed} of ${checks.length} readiness ${checks.length === 1 ? "check" : "checks"} passed${model.diagnosis ? " · twin diagnosis recorded" : ""}`;
    }
    return model.diagnosis ? "Pre-execution twin diagnosis recorded" : null;
  }
  if (view === "review-plan" && model.findings) {
    return model.findings.passed === true
      ? `Independent review passed${model.findings.round !== undefined ? ` · Round ${model.findings.round}` : ""}`
      : model.findings.passed === false
        ? `Review requested revisions · ${model.findings.findings.length} ${model.findings.findings.length === 1 ? "finding" : "findings"}`
        : "Independent review recorded";
  }
  if (view === "lock-handoff") {
    return model.isLocked ? "Analysis plan cryptographically locked for Execution" : null;
  }
  return null;
}

function resolveAgentRole(actor?: string | null, fallback?: AgentRole): AgentRole | null {
  const roles: AgentRole[] = [
    "steward",
    "strategist",
    "librarian",
    "theorist",
    "methodologist",
    "skeptic",
    "pi",
    "interpreter",
    "reporter",
    "reviewer",
    "code",
  ];
  if (actor && roles.includes(actor as AgentRole)) return actor as AgentRole;
  return fallback ?? null;
}

function ExperimentDesignViews({
  projectId,
  runId,
  model,
  question,
  loading,
  inputLineageLoading,
  inputLineageUnavailable,
  selectedView,
  onViewChange,
  isActive,
  designEvents,
}: {
  projectId: string;
  runId: string;
  model: ExperimentDesignModel;
  question: string | null;
  loading: boolean;
  inputLineageLoading: boolean;
  inputLineageUnavailable: boolean;
  selectedView: ExperimentDesignViewKey;
  onViewChange?: (view: ExperimentDesignViewKey) => void;
  isActive: boolean;
  designEvents: PipelineEnvelope[];
}) {
  const [focusTestId, setFocusTestId] = useState<string | null>(null);
  const reducedMotion = useReducedMotion();
  const sceneRef = useRef<HTMLDivElement | null>(null);
  const affectedRef = useRef<HTMLElement | null>(null);
  const questionText =
    question ??
    getText(record(model.inputs.find((item) => item.item.schema_id === "hypothesis.set/v1")?.body?.question)?.text) ??
    null;
  const viewIndex = Math.max(
    0,
    VIEWS.findIndex((view) => view.key === selectedView),
  );
  const meta = VIEWS[viewIndex] ?? VIEWS[0];
  const hasEvidence = viewEvidence(model, selectedView);
  const status = stepStatusInfo(model, selectedView, isActive, hasEvidence);
  const summaryLine = stepSummaryLine(model, selectedView);
  const affectedEvent = latestAffectedEvent(designEvents, selectedView);
  const affectedHypothesisId = affectedEvent ? hypothesisIdFromEvent(affectedEvent, model) : null;
  const liveActor = resolveAgentRole(affectedEvent?.actor, meta.cast[0]);
  const viewActivities = useMemo(
    () => experimentDesignActivitiesForFeed(designEvents, selectedView),
    [designEvents, selectedView],
  );
  const firstHypId =
    model.tests[0]?.hypotheses[0] ??
    model.tests[0]?.id ??
    getText(
      asRecords(model.inputs.find((item) => item.item.schema_id === "hypothesis.set/v1")?.body?.hypotheses)[0]?.id,
    ) ??
    null;
  const preferredCursor =
    status.working && affectedHypothesisId
      ? `hyp:${affectedHypothesisId}`
      : status.working && selectedView === "validate-design" && model.progress.at(-1)
        ? `prog:${model.progress.at(-1)?.hypothesisId}:${model.progress.at(-1)?.part}`
        : status.working && firstHypId
          ? `hyp:${firstHypId}`
          : null;
  const [cursorTarget, setCursorTarget] = useState<string | null>(null);
  const cursorClickKey = affectedEvent?.seq ?? viewActivities.at(-1)?.id ?? model.latestSeq ?? 0;
  const cursorVersion = `${selectedView}:${cursorClickKey}:${preferredCursor ?? ""}`;

  useLayoutEffect(() => {
    void cursorVersion;
    if (!status.working || reducedMotion) {
      setCursorTarget(null);
      return;
    }
    const host = sceneRef.current;
    if (!host) {
      setCursorTarget(null);
      return;
    }
    if (preferredCursor && host.querySelector(`[data-cursor="${CSS.escape(preferredCursor)}"]`)) {
      setCursorTarget(preferredCursor);
      return;
    }
    setCursorTarget("scene-primary");
  }, [cursorVersion, preferredCursor, reducedMotion, status.working]);

  useReveal(affectedRef, affectedEvent?.seq, isActive && !reducedMotion);

  useEffect(() => {
    if (selectedView !== "build-plan" || !focusTestId) return;
    const target = document.getElementById(focusTestId);
    if (!target) return;
    target.scrollIntoView({ block: "center", behavior: reducedMotion ? "auto" : "smooth" });
    setFocusTestId(null);
  }, [focusTestId, reducedMotion, selectedView]);

  return (
    <div className="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
      <div className="min-h-0 min-w-0 flex-1 overflow-y-auto overscroll-contain">
        <div
          ref={sceneRef}
          className="relative mx-auto flex w-full min-w-0 max-w-[1600px] flex-col gap-5 px-4 pt-5 pb-24 md:px-8"
        >
          <AgentCursor
            agent={status.working && !reducedMotion ? liveActor : null}
            container={sceneRef}
            target={cursorTarget}
            version={cursorVersion}
            clickKey={cursorClickKey}
          />

          <header className="grid min-w-0 grid-cols-[auto_minmax(0,1fr)] items-start gap-x-3.5 gap-y-2 border-border/70 border-b pb-4 sm:grid-cols-[auto_minmax(0,1fr)_auto]">
            <span className="pt-1 font-mono text-muted-foreground text-xs">
              {String(viewIndex + 1).padStart(2, "0")}/{String(VIEWS.length).padStart(2, "0")}
            </span>
            <div className="min-w-0">
              <h2 id="selected-view-heading" className="font-semibold text-lg tracking-tight">
                {meta.label}
              </h2>
              <p className="mt-1 max-w-[68ch] text-muted-foreground text-sm">{meta.purpose}</p>
              <div className="mt-2.5 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1.5 text-xs">
                <span className="text-muted-foreground">Builds on</span>
                <span className="inline-flex h-6 items-center rounded-md bg-muted px-2 text-foreground/80">
                  {meta.reads}
                </span>
                <ArrowRight className="size-3.5 text-muted-foreground" aria-hidden />
                <span className="text-muted-foreground">Writes</span>
                <LiveWritesPill label={meta.writes} done={hasEvidence} working={status.working} />
              </div>
              {hasEvidence && summaryLine && (
                <motion.p
                  initial={isActive && !reducedMotion ? { opacity: 0, y: 4 } : false}
                  animate={{ opacity: 1, y: 0 }}
                  className="mt-2 flex items-center gap-2 font-medium text-sm"
                >
                  <CircleCheck className="size-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden />
                  {summaryLine}
                </motion.p>
              )}
            </div>
            <div className="col-start-2 flex items-center gap-2.5 sm:col-start-3 sm:pt-0.5">
              <div className="flex pl-2">
                {meta.cast.map((role) => (
                  <span key={role} className="-ml-2 rounded-full bg-background p-0.5">
                    <AgentAvatar agent={role} />
                  </span>
                ))}
              </div>
              {!reducedMotion && status.waiting && <WorkOrb step={meta.orbStep} waiting size={20} />}
              <SoftPill
                tone={status.tone}
                pulse={status.working}
                icon={status.tone === "ok" ? <Check className="size-3" aria-hidden /> : undefined}
              >
                {status.label}
              </SoftPill>
            </div>
          </header>

          {status.waiting && model.openGate && (
            <div className="flex items-start gap-3 rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-sm">
              <span className="mt-0.5 grid size-7 shrink-0 place-items-center rounded-lg bg-amber-500/20 text-amber-800 dark:text-amber-300">
                <Flag className="size-3.5" aria-hidden />
              </span>
              <div className="min-w-0">
                <p className="font-semibold text-amber-900 dark:text-amber-200">
                  Waiting for your decision · {model.openGate.header ?? meta.label}
                </p>
                {model.openGate.prompt && (
                  <p className="mt-0.5 line-clamp-2 break-words text-muted-foreground text-xs leading-relaxed">
                    {parseGatePrompt(model.openGate.prompt).preview}
                  </p>
                )}
              </div>
            </div>
          )}

          <motion.section
            id="experiment-design-step-content"
            data-cursor="scene-primary"
            key={selectedView}
            aria-labelledby="selected-view-heading"
            initial={isActive && !reducedMotion ? { opacity: 0, y: 6 } : false}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: isActive && !reducedMotion ? 0.22 : 0 }}
            className="min-w-0"
          >
            {selectedView === "read-inputs" && (
              <ReadInputs
                model={model}
                questionText={questionText}
                loading={loading}
                lineageLoading={inputLineageLoading}
                lineageUnavailable={inputLineageUnavailable}
                working={status.working}
              />
            )}
            {selectedView === "define-estimands" && (
              <DefineEstimands
                model={model}
                affectedHypothesisId={affectedHypothesisId}
                affectedRef={affectedRef}
                eventSeq={affectedEvent?.seq}
                isActive={isActive}
                working={status.working}
                reducedMotion={Boolean(reducedMotion)}
                onViewTest={(id) => {
                  setFocusTestId(`experiment-design-test-${toSlug(id)}`);
                  onViewChange?.("build-plan");
                }}
              />
            )}
            {selectedView === "build-plan" && (
              <BuildPlan
                model={model}
                projectId={projectId}
                runId={runId}
                affectedHypothesisId={affectedHypothesisId}
                affectedRef={affectedRef}
                eventSeq={affectedEvent?.seq}
                isActive={isActive}
                working={status.working}
                reducedMotion={Boolean(reducedMotion)}
              />
            )}
            {selectedView === "validate-design" && (
              <ValidateDesign
                model={model}
                isActive={isActive}
                working={status.working}
                loading={loading}
                projectId={projectId}
                runId={runId}
              />
            )}
            {selectedView === "review-plan" && (
              <ReviewPlan
                model={model}
                events={designEvents}
                projectId={projectId}
                runId={runId}
                isActive={isActive}
                working={status.working}
              />
            )}
            {selectedView === "lock-handoff" && (
              <LockAndHandoff
                model={model}
                projectId={projectId}
                runId={runId}
                loading={loading}
                isActive={isActive}
                working={status.working}
              />
            )}
          </motion.section>
          {viewActivities.length > 0 && (
            <HarnessActivityFeed activities={viewActivities} live={status.working} title="Agent work" />
          )}
        </div>
      </div>
    </div>
  );
}

function experimentDesignEvidenceViews(model: ExperimentDesignModel): ExperimentDesignViewKey[] {
  return VIEWS.filter((view) => viewEvidence(model, view.key)).map((view) => view.key);
}

function ReadInputs({
  model,
  questionText,
  loading,
  lineageLoading,
  lineageUnavailable,
  working,
}: {
  model: ExperimentDesignModel;
  questionText: string | null;
  loading: boolean;
  lineageLoading: boolean;
  lineageUnavailable: boolean;
  working: boolean;
}) {
  const reducedMotion = useReducedMotion();
  const typeLive = !reducedMotion;
  const hypothesisArtifact = model.inputs.find((item) => item.item.schema_id === "hypothesis.set/v1");
  const snapshotArtifact = model.inputs.find((item) => item.item.schema_id === "dataset.snapshot/v1");
  const hypotheses = asRecords(hypothesisArtifact?.body?.hypotheses);
  const sources = asRecords(snapshotArtifact?.body?.sources);
  const dictionary = asRecords(snapshotArtifact?.body?.dictionary);

  return (
    <div className="flex min-w-0 flex-col gap-6">
      {questionText && (
        <blockquote className="rounded-r-lg border-foreground/70 border-l-2 bg-muted/35 px-4 py-3.5">
          <span className="font-medium text-[11px] text-muted-foreground uppercase tracking-wider">
            Research question
          </span>
          <p className="mt-1 max-w-[76ch] text-pretty break-words font-serif text-foreground text-lg leading-relaxed lg:text-xl">
            <TypeText text={questionText} live={typeLive} speed={110} />
          </p>
        </blockquote>
      )}

      {lineageLoading || (loading && !model.inputs.length) ? (
        <PendingStream label="Reading accepted hypotheses and dataset snapshot…" active />
      ) : lineageUnavailable ? (
        <Placeholder icon={<Database className="size-4" />}>
          Accepted input lineage could not be loaded for this attempt.
        </Placeholder>
      ) : !model.inputs.length ? (
        <Placeholder icon={<Database className="size-4" />}>
          No accepted input artifacts are recorded for this attempt yet.
        </Placeholder>
      ) : (
        <div className={wideColumns}>
          <div className="flex min-w-0 flex-col gap-6">
            {hypothesisArtifact && (
              <FlatSection
                title="Accepted hypotheses"
                subtitle="Claims handed off from Hypothesis to be specified as statistical tests."
                aside={
                  <>
                    <SoftPill tone="ok">Accepted</SoftPill>
                    <span className="font-mono">v{hypothesisArtifact.item.version ?? 1}</span>
                  </>
                }
              >
                {hypothesisArtifact.pending ? (
                  <PendingLines lines={3} />
                ) : hypothesisArtifact.unavailable ? (
                  <ArtifactUnavailable />
                ) : hypotheses.length ? (
                  <ol className="divide-y divide-border/60">
                    {hypotheses.map((hypothesis, index) => {
                      const id = getText(hypothesis.id) ?? `H${index + 1}`;
                      const exposure = listValue(hypothesis.exposure, "");
                      const outcome = listValue(hypothesis.outcome, "");
                      return (
                        <motion.li
                          key={id}
                          data-cursor={`hyp:${id}`}
                          initial={working ? { opacity: 0, y: 6 } : false}
                          animate={{ opacity: 1, y: 0 }}
                          transition={{ delay: working ? index * 0.06 : 0, duration: 0.35 }}
                          className="grid gap-3 py-3.5 first:pt-1 last:pb-0 sm:grid-cols-[auto_minmax(0,1fr)]"
                        >
                          <span className="mt-0.5 inline-flex h-5 w-fit items-center rounded-md bg-primary px-1.5 font-mono font-semibold text-[11px] text-primary-foreground">
                            {id}
                          </span>
                          <div className="min-w-0">
                            <p className="max-w-[74ch] text-pretty font-serif text-base leading-relaxed">
                              <TypeText
                                text={getText(hypothesis.statement) ?? "Accepted hypothesis statement not supplied."}
                                live={typeLive}
                                speed={120}
                              />
                            </p>
                            {(exposure || outcome) && (
                              <div className="mt-2 flex flex-wrap items-center gap-1.5 text-xs">
                                {exposure && (
                                  <span className="rounded bg-muted px-1.5 py-0.5 font-mono text-foreground/85">
                                    {exposure}
                                  </span>
                                )}
                                {exposure && outcome && (
                                  <ArrowRight className="size-3 text-muted-foreground" aria-hidden />
                                )}
                                {outcome && (
                                  <span className="rounded bg-indigo-500/10 px-1.5 py-0.5 font-mono text-indigo-800 dark:text-indigo-300">
                                    {outcome}
                                  </span>
                                )}
                              </div>
                            )}
                          </div>
                        </motion.li>
                      );
                    })}
                  </ol>
                ) : (
                  <p className="text-muted-foreground text-sm">
                    The accepted hypothesis artifact contains no readable hypothesis statements.
                  </p>
                )}
              </FlatSection>
            )}
          </div>

          <aside className="flex min-w-0 flex-col gap-5 xl:sticky xl:top-4">
            {snapshotArtifact && (
              <FlatSection
                title="Accepted dataset snapshot"
                subtitle={`${sources.length} ${sources.length === 1 ? "source" : "sources"} · ${dictionary.length} recorded column meanings`}
                aside={<span className="font-mono">v{snapshotArtifact.item.version ?? 1}</span>}
              >
                {snapshotArtifact.pending ? (
                  <PendingLines lines={3} />
                ) : snapshotArtifact.unavailable ? (
                  <ArtifactUnavailable />
                ) : (
                  <div className="flex flex-col gap-3.5">
                    {sources.length > 0 && (
                      <ul className="divide-y divide-border/60 text-sm">
                        {sources.map((source, index) => (
                          <li
                            key={getText(source.name) ?? getText(source.filename) ?? index}
                            className="py-2 first:pt-0 last:pb-0"
                          >
                            <p className="break-words font-medium font-mono text-xs">
                              {getText(source.name) ?? getText(source.filename) ?? `Source ${index + 1}`}
                            </p>
                            {getText(source.description) && (
                              <p className="mt-0.5 text-muted-foreground text-xs">
                                <TypeText text={getText(source.description) ?? ""} live={typeLive} speed={130} />
                              </p>
                            )}
                          </li>
                        ))}
                      </ul>
                    )}
                    {dictionary.length > 0 && (
                      <div>
                        <p className="mb-1.5 text-[11px] text-muted-foreground uppercase tracking-wider">Columns</p>
                        <div className="flex flex-wrap gap-1.5">
                          {dictionary.slice(0, 24).map((column, index) => {
                            const colName = getText(column.name) ?? getText(column.column) ?? `Column ${index + 1}`;
                            const meaning = getText(column.meaning) ?? getText(column.description);
                            return (
                              <span
                                key={colName}
                                title={meaning ?? undefined}
                                className="inline-flex h-6 items-center rounded-md bg-muted px-2 font-mono text-[11px] text-foreground/85"
                              >
                                {colName}
                              </span>
                            );
                          })}
                          {dictionary.length > 24 && (
                            <span className="self-center text-muted-foreground text-xs">
                              +{dictionary.length - 24} more
                            </span>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </FlatSection>
            )}
          </aside>
        </div>
      )}
    </div>
  );
}

function DefineEstimands({
  model,
  affectedHypothesisId,
  affectedRef,
  eventSeq,
  isActive,
  working,
  reducedMotion,
  onViewTest,
}: {
  model: ExperimentDesignModel;
  affectedHypothesisId: string | null;
  affectedRef: RefObject<HTMLElement | null>;
  eventSeq?: number;
  isActive: boolean;
  working: boolean;
  reducedMotion: boolean;
  onViewTest(id: string): void;
}) {
  const hypothesisArtifact = model.inputs.find((item) => item.item.schema_id === "hypothesis.set/v1");
  const hypotheses = asRecords(hypothesisArtifact?.body?.hypotheses);
  const planned = asRecords(model.plan?.hypotheses);
  const plannedById = new Map<string, JsonRecord>();
  for (const row of planned) {
    const id = getText(row.id);
    if (id) plannedById.set(id, row);
  }
  const rows = hypotheses.map((hypothesis, index) => {
    const id = getText(hypothesis.id) ?? `H${index + 1}`;
    return { id, hypothesis, plan: plannedById.get(id) };
  });
  const estimandChecks = model.checks.filter((check) => check.key === "estimands");

  return (
    <div className={wideColumns}>
      <FlatSection
        title="Target estimands"
        subtitle="Each accepted claim mapped to the exact exposure, contrast, and outcome to estimate."
        aside={rows.length ? `${rows.length} ${rows.length === 1 ? "hypothesis" : "hypotheses"}` : undefined}
      >
        {rows.length ? (
          <div className="relative divide-y divide-border/60">
            <ScanSweep active={working} accent="indigo" />
            {rows.map(({ id, hypothesis, plan }) => {
              const estimand = asRecord(plan?.estimand) ?? asRecord(hypothesis.draft_estimand);
              const test = model.tests.find((row) => testMatchesHypothesis(row, id));
              const exposure = test?.exposure.length ? test.exposure : asStrings(hypothesis.exposure);
              const outcome = test?.outcome.length ? test.outcome : asStrings(hypothesis.outcome);
              const contrast = test?.reference ?? getText(estimand?.contrast) ?? getText(estimand?.comparison);
              const affected = affectedHypothesisId === id;
              return (
                <motion.article
                  key={`${id}-${affected ? eventSeq : "settled"}`}
                  data-cursor={`hyp:${id}`}
                  ref={(node) => {
                    if (affected && node) affectedRef.current = node;
                  }}
                  initial={affected && isActive && !reducedMotion ? { opacity: 0, y: 6 } : false}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: reducedMotion ? 0 : 0.3 }}
                  className={cn(
                    "py-4 transition-colors first:pt-1 last:pb-0",
                    affected && "rounded-lg bg-indigo-500/[0.04] px-3 -mx-3",
                  )}
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="flex min-w-0 flex-1 items-start gap-2.5">
                      <span className="mt-0.5 inline-flex h-5 shrink-0 items-center rounded-md bg-primary px-1.5 font-mono font-semibold text-[11px] text-primary-foreground">
                        {id}
                      </span>
                      <p className="max-w-[74ch] text-pretty font-serif text-base leading-relaxed">
                        <TypeText
                          text={getText(hypothesis.statement) ?? "Accepted hypothesis statement not supplied."}
                          live={!reducedMotion}
                          speed={120}
                        />
                      </p>
                    </div>
                    {test && (
                      <Button type="button" variant="ghost" size="xs" onClick={() => onViewTest(test.id)}>
                        View test <ArrowUpRight aria-hidden />
                      </Button>
                    )}
                  </div>

                  {/* Flat flow strip: Exposure → Contrast → Outcome */}
                  <div className="mt-3 grid gap-x-6 gap-y-2.5 pl-0 sm:grid-cols-3 sm:pl-9">
                    <FlatField
                      label="Exposure"
                      value={listValue(exposure, "")}
                      pending={working && !exposure.length}
                      mono
                    />
                    <FlatField label="Contrast / reference" value={contrast ?? ""} pending={working && !contrast} />
                    <FlatField
                      label="Outcome"
                      value={listValue(outcome, "")}
                      pending={working && !outcome.length}
                      mono
                    />
                  </div>

                  {estimand && Object.keys(estimand).length > 0 && (
                    <div className="mt-2 sm:pl-9">
                      <JsonArtifactViewer
                        value={estimand}
                        omit={new Set(["exposure", "outcome", "contrast", "comparison"])}
                        compact
                      />
                    </div>
                  )}
                </motion.article>
              );
            })}
          </div>
        ) : working ? (
          <PendingStream label="Defining target estimands for accepted hypotheses…" active />
        ) : (
          <Placeholder icon={<FlaskConical className="size-4" />}>
            Estimand details have not been published for this attempt.
          </Placeholder>
        )}
      </FlatSection>

      <aside className="flex min-w-0 flex-col gap-5 xl:sticky xl:top-4">
        {estimandChecks.length > 0 && <CheckSection checks={estimandChecks} live={isActive} />}
      </aside>
    </div>
  );
}

function BuildPlan({
  model,
  projectId,
  runId,
  affectedHypothesisId,
  affectedRef,
  eventSeq,
  isActive,
  working,
  reducedMotion,
}: {
  model: ExperimentDesignModel;
  projectId: string;
  runId: string;
  affectedHypothesisId: string | null;
  affectedRef: RefObject<HTMLElement | null>;
  eventSeq?: number;
  isActive: boolean;
  working: boolean;
  reducedMotion: boolean;
}) {
  const hasTestIndex = model.documents.some((item) => item.item.schema_id === EXPERIMENT_DESIGN_SCHEMAS.index);
  const planDocument = model.documents.find((item) => item.item.schema_id === EXPERIMENT_DESIGN_SCHEMAS.planDocument);
  const hypotheses = asRecords(
    model.inputs.find((item) => item.item.schema_id === "hypothesis.set/v1")?.body?.hypotheses,
  );
  const programChecks = model.checks.filter((check) => check.key === "programs");
  const splitLayout = Boolean(planDocument);

  const leftColumn = (
    <div className="flex min-w-0 flex-col gap-5">
      {model.tests.length > 0 ? (
        <FlatSection
          title={hasTestIndex ? "Experiment index" : "Test plan"}
          subtitle="One shared statistical specification — each row maps a hypothesis to its method, row partition, and decision rule."
          aside={
            <>
              <span className="font-mono">
                {model.tests.length} {model.tests.length === 1 ? "test" : "tests"}
              </span>
              {model.isLocked && <SealStamp label="Locked before code runs" live={isActive} />}
            </>
          }
        >
          <div className="relative min-w-0">
            <ScanSweep active={working} accent="indigo" />
            {/* Stacked specification rows: always used in 2-column split and on narrow viewports */}
            <ul className={cn("divide-y divide-border/60", !splitLayout && "md:hidden")}>
              {model.tests.map((test, index) => {
                const affected = testMatchesHypothesis(test, affectedHypothesisId ?? "");
                return (
                  <motion.li
                    key={`${test.id}-${affected ? eventSeq : "settled"}`}
                    id={`experiment-design-test-${toSlug(test.id)}`}
                    data-cursor={`hyp:${test.hypotheses[0] ?? test.id}`}
                    ref={(node) => {
                      if (affected && node) affectedRef.current = node;
                    }}
                    initial={isActive && !reducedMotion ? { opacity: 0, y: 6 } : false}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ delay: isActive && !reducedMotion ? index * 0.05 : 0, duration: 0.3 }}
                    className={cn(
                      "py-3.5 first:pt-1 last:pb-0 transition-colors",
                      affected && "rounded-lg bg-indigo-500/[0.04] px-2.5 -mx-2.5",
                    )}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex min-w-0 flex-wrap items-center gap-2">
                        <span className="inline-flex h-5 items-center rounded-md bg-primary px-1.5 font-mono font-semibold text-[11px] text-primary-foreground">
                          {test.hypotheses.length ? test.hypotheses.join(", ") : test.id}
                        </span>
                        <span className="font-medium text-sm">{formatDesignLabel(test.method)}</span>
                        {(test.role ?? test.type) && (
                          <SoftPill tone="neutral">{formatDesignLabel(test.role ?? test.type)}</SoftPill>
                        )}
                      </div>
                      {test.alpha !== undefined && (
                        <span className="font-mono text-muted-foreground text-xs">α = {test.alpha}</span>
                      )}
                    </div>

                    <dl className="mt-2.5 grid grid-cols-1 gap-x-4 gap-y-2 text-xs sm:grid-cols-3">
                      <div className="min-w-0">
                        <dt className="text-[11px] text-muted-foreground">Exposure → outcome</dt>
                        <dd className="mt-0.5 break-words font-mono">
                          {listValue(test.exposure)} <span className="text-muted-foreground">→</span>{" "}
                          {listValue(test.outcome)}
                        </dd>
                        {test.reference && (
                          <dd className="mt-0.5 break-words text-muted-foreground">Ref: {test.reference}</dd>
                        )}
                      </div>

                      <div className="min-w-0">
                        <dt className="text-[11px] text-muted-foreground">Rows & adjustment</dt>
                        <dd className="mt-0.5 break-words">
                          {test.rows ? formatDesignLabel(test.rows) : "Not stated"}
                        </dd>
                        {test.covariates.length > 0 && (
                          <dd className="mt-0.5 break-words text-muted-foreground">
                            Adjust: {listValue(test.covariates)}
                          </dd>
                        )}
                      </div>

                      <div className="min-w-0">
                        <dt className="text-[11px] text-muted-foreground">Decision rule</dt>
                        {test.sesoi !== undefined && <dd className="mt-0.5 font-mono">SESOI {test.sesoi}</dd>}
                        {test.section && <dd className="mt-0.5 break-words text-muted-foreground">{test.section}</dd>}
                        {test.sesoi === undefined && !test.section && (
                          <dd className="mt-0.5 text-muted-foreground">Not stated</dd>
                        )}
                      </div>
                    </dl>
                  </motion.li>
                );
              })}
            </ul>

            {/* Desktop flat table matching Popper .plan when full width */}
            {!splitLayout && (
              <table className="hidden w-full border-collapse text-left text-sm md:table">
                <thead>
                  <tr className="border-border/70 border-b text-muted-foreground text-xs">
                    <th className="py-2 pr-4 font-medium">ID</th>
                    <th className="py-2 pr-4 font-medium">How it’s tested</th>
                    <th className="py-2 pr-4 font-medium">Exposure → outcome</th>
                    <th className="py-2 pr-4 font-medium">Rows & adjustment</th>
                    <th className="py-2 font-medium">Decision rule</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/50">
                  {model.tests.map((test, index) => {
                    const affected = testMatchesHypothesis(test, affectedHypothesisId ?? "");
                    return (
                      <motion.tr
                        key={`${test.id}-${affected ? eventSeq : "settled"}`}
                        id={`experiment-design-test-${toSlug(test.id)}`}
                        data-cursor={`hyp:${test.hypotheses[0] ?? test.id}`}
                        ref={(node) => {
                          if (affected && node) affectedRef.current = node;
                        }}
                        initial={isActive && !reducedMotion ? { opacity: 0, y: 6 } : false}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ delay: isActive && !reducedMotion ? index * 0.05 : 0, duration: 0.3 }}
                        className={cn("align-top transition-colors", affected && "bg-indigo-500/[0.04]")}
                      >
                        <td className="py-3 pr-4">
                          <span className="inline-flex h-5 items-center rounded-md bg-primary px-1.5 font-mono font-semibold text-[11px] text-primary-foreground">
                            {test.hypotheses.length ? test.hypotheses.join(", ") : test.id}
                          </span>
                          {(test.role ?? test.type) && (
                            <span className="mt-1 block text-muted-foreground text-xs">
                              {formatDesignLabel(test.role ?? test.type)}
                            </span>
                          )}
                        </td>
                        <td className="py-3 pr-4">
                          <p className="font-medium">{formatDesignLabel(test.method)}</p>
                          {test.alpha !== undefined && (
                            <span className="mt-0.5 block font-mono text-muted-foreground text-xs">
                              α = {test.alpha}
                            </span>
                          )}
                        </td>
                        <td className="py-3 pr-4">
                          <p className="font-mono text-xs">
                            {listValue(test.exposure)} <span className="text-muted-foreground">→</span>{" "}
                            {listValue(test.outcome)}
                          </p>
                          {test.reference && (
                            <span className="mt-0.5 block text-muted-foreground text-xs">Ref: {test.reference}</span>
                          )}
                        </td>
                        <td className="py-3 pr-4 text-xs">
                          {test.rows && <p>{formatDesignLabel(test.rows)}</p>}
                          {test.covariates.length > 0 && (
                            <p className="mt-0.5 text-muted-foreground">Adjust: {listValue(test.covariates)}</p>
                          )}
                        </td>
                        <td className="py-3 text-xs">
                          {test.sesoi !== undefined && <p className="font-mono">SESOI {test.sesoi}</p>}
                          {test.section && <p className="mt-0.5 text-muted-foreground">{test.section}</p>}
                        </td>
                      </motion.tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        </FlatSection>
      ) : hypotheses.length > 0 ? (
        <FlatSection
          title="Building test programs"
          subtitle="Each accepted hypothesis receives its test specification as this attempt publishes it."
        >
          <div className="relative divide-y divide-border/60">
            <ScanSweep active={working} accent="indigo" />
            {hypotheses.map((hypothesis, index) => {
              const id = getText(hypothesis.id) ?? `H${index + 1}`;
              const affected = affectedHypothesisId === id;
              const check = programChecks[0];
              return (
                <motion.article
                  key={`${id}-${affected ? eventSeq : "settled"}`}
                  data-cursor={`hyp:${id}`}
                  ref={(node) => {
                    if (affected && node) affectedRef.current = node;
                  }}
                  initial={affected && isActive && !reducedMotion ? { opacity: 0, y: 6 } : false}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: reducedMotion ? 0 : 0.3 }}
                  className={cn(
                    "grid gap-3 py-3.5 first:pt-1 last:pb-0 sm:grid-cols-[auto_minmax(0,1fr)_auto]",
                    affected && "rounded-lg bg-indigo-500/[0.04] px-3 -mx-3",
                  )}
                >
                  <span className="mt-0.5 inline-flex h-5 w-fit items-center rounded-md bg-primary px-1.5 font-mono font-semibold text-[11px] text-primary-foreground">
                    {id}
                  </span>
                  <div className="min-w-0">
                    <p className="max-w-[74ch] text-pretty font-serif text-base leading-relaxed">
                      <TypeText
                        text={getText(hypothesis.statement) ?? "Accepted hypothesis statement not supplied."}
                        live={!reducedMotion}
                        speed={120}
                      />
                    </p>
                    {affected && check?.reason && (
                      <p className="mt-1.5 text-muted-foreground text-xs leading-relaxed">
                        <TypeText text={check.reason.replaceAll("_", " ")} live={!reducedMotion} speed={120} />
                      </p>
                    )}
                    {working ? (
                      <RunningBar active accent="indigo" className="mt-2.5 max-w-xs" />
                    ) : (
                      <p className="mt-1.5 text-muted-foreground text-xs">
                        No test program was published for this hypothesis in this attempt.
                      </p>
                    )}
                  </div>
                  {affected && check && (
                    <SoftPill tone={checkSoftTone(check.state)}>{checkLabel(check.state)}</SoftPill>
                  )}
                </motion.article>
              );
            })}
          </div>
        </FlatSection>
      ) : working ? (
        <PendingStream label="Mapping accepted hypotheses to statistical test programs…" active />
      ) : (
        <Placeholder icon={<FlaskConical className="size-4" />}>
          No test mapping has been published for this attempt yet.
        </Placeholder>
      )}

      {programChecks.length > 0 && <CheckSection checks={programChecks} live={isActive} />}

      {model.plan && (
        <Collapsible className="border-border/60 border-t pt-3">
          <CollapsibleTrigger className="group flex w-full items-center gap-2 py-1 text-left font-medium text-muted-foreground text-xs outline-none hover:text-foreground">
            <ChevronRight className="size-3.5 transition-transform group-data-[state=open]:rotate-90" />
            Structured plan specification
            <span className="ml-auto font-mono text-[11px]">Contract fields</span>
          </CollapsibleTrigger>
          <CollapsibleContent className="pt-2">
            <JsonArtifactViewer value={model.plan} />
          </CollapsibleContent>
        </Collapsible>
      )}
    </div>
  );

  if (!planDocument) return leftColumn;

  return (
    <div className="grid min-w-0 items-start gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)]">
      {leftColumn}
      <div className="min-w-0 xl:sticky xl:top-4">
        <ArtifactSection artifact={planDocument} projectId={projectId} runId={runId} />
      </div>
    </div>
  );
}

const REHEARSAL_PHASES = [
  { key: "twin", label: "Synthetic twin", detail: "Draws null mirror dataset" },
  { key: "planted_strength", label: "Planted strength", detail: "Calibrates effect to SESOI" },
  { key: "replicates", label: "Monte Carlo replicates", detail: "Measures power & Type I" },
  { key: "golden_output", label: "Golden digest", detail: "Reproducibility reference" },
] as const;

function ValidateDesign({
  model,
  isActive,
  working,
  loading,
  projectId,
  runId,
}: {
  model: ExperimentDesignModel;
  isActive: boolean;
  working: boolean;
  loading: boolean;
  projectId: string;
  runId: string;
}) {
  const latestProgress = new Map<string, (typeof model.progress)[number]>();
  for (const item of model.progress) latestProgress.set(`${item.hypothesisId}:${item.part}`, item);
  const progressRows = [...latestProgress.values()].sort((a, b) => a.seq - b.seq);
  const checks = model.checks.filter((check) => ["estimands", "programs"].includes(check.key));
  const stopped = ["STOPPED", "CANCELLED", "CANCELED", "FAILED"].includes(model.status?.toUpperCase() ?? "");
  const diagnosisHypotheses = asRecord(model.diagnosis?.hypotheses);

  const progressByHypothesis = useMemo(() => {
    const grouped = new Map<string, Map<string, (typeof model.progress)[number]>>();
    for (const item of progressRows) {
      let bucket = grouped.get(item.hypothesisId);
      if (!bucket) {
        bucket = new Map();
        grouped.set(item.hypothesisId, bucket);
      }
      bucket.set(item.part, item);
    }
    return [...grouped.entries()];
  }, [progressRows]);

  const fallbackTargets =
    model.tests.length > 0
      ? model.tests.map((test) => ({
          id: test.hypotheses[0] ?? test.id,
          label: formatDesignLabel(test.method),
        }))
      : asRecords(model.inputs.find((item) => item.item.schema_id === "hypothesis.set/v1")?.body?.hypotheses).map(
          (hypothesis, index) => ({
            id: getText(hypothesis.id) ?? `H${index + 1}`,
            label: "Twin rehearsal & power check",
          }),
        );
  const workStarted =
    progressRows.length > 0 || checks.length > 0 || model.diagnosis !== null || (working && fallbackTargets.length > 0);

  return (
    <div className="flex min-w-0 flex-col gap-6">
      {!workStarted && (loading || working) ? (
        <PendingStream label="Running synthetic twin rehearsals and readiness checks…" active />
      ) : !workStarted ? (
        <Placeholder icon={<ShieldCheck className="size-4" />}>
          {stopped
            ? "No validation or twin rehearsal evidence was recorded before this attempt stopped."
            : "Validation evidence will appear here once recorded."}
        </Placeholder>
      ) : (
        <div className={wideColumns}>
          <div className="flex min-w-0 flex-col gap-6">
            {progressByHypothesis.length > 0 ? (
              <FlatSection
                title="Twin rehearsal pipeline"
                subtitle="Four pre-execution synthetic checks run before touching confirmatory data."
                aside={
                  model.diagnosis ? (
                    <SoftPill tone="ok" icon={<Check className="size-3" aria-hidden />}>
                      Completed
                    </SoftPill>
                  ) : working ? (
                    <SoftPill tone="live" pulse>
                      Simulating
                    </SoftPill>
                  ) : (
                    `${progressByHypothesis.length} ${progressByHypothesis.length === 1 ? "hypothesis" : "hypotheses"}`
                  )
                }
              >
                <div className="flex flex-col gap-4 divide-y divide-border/60">
                  {progressByHypothesis.map(([hypothesisId, parts]) => {
                    const diagEntry = asRecord(diagnosisHypotheses?.[hypothesisId]);
                    const diagFinished = Boolean(diagEntry);
                    const powerObj = asRecord(diagEntry?.power);
                    const plantedObj = asRecord(diagEntry?.planted);
                    const actualReps = typeof powerObj?.reps === "number" ? powerObj.reps : undefined;
                    const plantedGamma = typeof plantedObj?.gamma === "number" ? plantedObj.gamma : undefined;
                    const bigN = typeof diagEntry?.big_n === "number" ? diagEntry.big_n : undefined;

                    let latestPhaseIdx = -1;
                    let latestSeq = -1;
                    REHEARSAL_PHASES.forEach((phase, idx) => {
                      const entry = parts.get(phase.key);
                      if (entry && entry.seq >= latestSeq) {
                        latestSeq = entry.seq;
                        latestPhaseIdx = idx;
                      }
                    });

                    return (
                      <div key={hypothesisId} className="pt-3 first:pt-0">
                        <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <span className="inline-flex h-5 items-center rounded-md bg-primary px-1.5 font-mono font-semibold text-[11px] text-primary-foreground">
                              {hypothesisId}
                            </span>
                            <span className="text-muted-foreground text-xs">
                              {diagFinished
                                ? "All 4 synthetic rehearsal phases finished"
                                : working
                                  ? `Running phase ${Math.max(1, latestPhaseIdx + 1)} of ${REHEARSAL_PHASES.length}`
                                  : "Rehearsal progress recorded"}
                            </span>
                          </div>
                          {typeof diagEntry?.seconds === "number" && (
                            <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                              {formatNumber(diagEntry.seconds)}s total
                            </span>
                          )}
                        </div>

                        <ol className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
                          {REHEARSAL_PHASES.map((phase, idx) => {
                            const entry = parts.get(phase.key);
                            const rawDone = entry?.done ?? 0;
                            const rawTotal = entry?.total;
                            const hasCounts = rawTotal !== undefined && rawTotal > 0;
                            const completedBySeq = latestPhaseIdx > idx;
                            const completedByCount = hasCounts && rawDone >= rawTotal;
                            const isDone = diagFinished || completedBySeq || completedByCount;
                            const isRunning = !isDone && working && latestPhaseIdx === idx;
                            const displayDone =
                              phase.key === "replicates" && diagFinished && actualReps !== undefined
                                ? actualReps
                                : isDone && hasCounts
                                  ? rawTotal
                                  : rawDone;
                            const displayTotal =
                              phase.key === "replicates" && diagFinished && actualReps !== undefined
                                ? Math.max(rawTotal ?? actualReps, actualReps)
                                : rawTotal;

                            let readout = "Queued";
                            if (isDone) {
                              if (phase.key === "replicates" && displayTotal) {
                                readout = `${displayDone} / ${displayTotal} reps`;
                              } else if (phase.key === "planted_strength" && plantedGamma !== undefined) {
                                readout = `γ = ${formatNumber(plantedGamma)}`;
                              } else if (phase.key === "twin" && bigN !== undefined) {
                                readout = `${bigN.toLocaleString("en-US")} rows`;
                              } else {
                                readout = "Done";
                              }
                            } else if (entry && hasCounts) {
                              readout = `${rawDone} / ${rawTotal} rounds`;
                            } else if (isRunning) {
                              readout = "Running…";
                            }

                            return (
                              <li
                                key={phase.key}
                                data-cursor={`prog:${hypothesisId}:${phase.key}`}
                                className={cn(
                                  "flex min-w-0 flex-col justify-between gap-2 rounded-lg border px-3 py-2.5 transition-colors",
                                  isDone
                                    ? "border-emerald-500/25 bg-emerald-500/[0.04]"
                                    : isRunning
                                      ? "border-indigo-500/35 bg-indigo-500/[0.05]"
                                      : "border-border/60 bg-muted/25",
                                )}
                              >
                                <div className="flex items-start justify-between gap-2">
                                  <div className="min-w-0">
                                    <p className="truncate font-medium text-xs">{phase.label}</p>
                                    <p className="mt-0.5 text-[11px] text-muted-foreground leading-snug">
                                      {phase.detail}
                                    </p>
                                  </div>
                                  <span
                                    className={cn(
                                      "mt-0.5 inline-grid size-4.5 shrink-0 place-items-center rounded-full font-mono text-[10px]",
                                      isDone
                                        ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                                        : isRunning
                                          ? "bg-indigo-500/15 text-indigo-700 dark:text-indigo-300"
                                          : "bg-muted text-muted-foreground",
                                    )}
                                  >
                                    {isDone ? <Check className="size-3" aria-hidden /> : idx + 1}
                                  </span>
                                </div>

                                <div className="flex flex-col gap-1.5">
                                  <span
                                    className={cn(
                                      "font-mono text-[11px] tabular-nums",
                                      isDone
                                        ? "font-medium text-emerald-700 dark:text-emerald-300"
                                        : isRunning
                                          ? "font-medium text-indigo-700 dark:text-indigo-300"
                                          : "text-muted-foreground",
                                    )}
                                  >
                                    {isRunning && hasCounts ? (
                                      <>
                                        <AnimatedNumber value={rawDone} duration={500} /> / {rawTotal} rounds
                                      </>
                                    ) : (
                                      readout
                                    )}
                                  </span>
                                  {isRunning && <RunningBar active accent="indigo" />}
                                  {!isRunning && !isDone && hasCounts && rawDone > 0 && (
                                    <Meter
                                      value={rawDone}
                                      max={rawTotal}
                                      tone="none"
                                      label={`${hypothesisId} ${phase.label}`}
                                    />
                                  )}
                                </div>
                              </li>
                            );
                          })}
                        </ol>
                      </div>
                    );
                  })}
                </div>
              </FlatSection>
            ) : working && fallbackTargets.length > 0 ? (
              <FlatSection
                title="Twin rehearsal & readiness checks"
                subtitle="Running synthetic twin simulations and power diagnostics per planned hypothesis."
                aside={
                  <SoftPill tone="live" pulse>
                    Simulating
                  </SoftPill>
                }
              >
                <ol className="relative divide-y divide-border/60">
                  <ScanSweep active accent="indigo" />
                  {fallbackTargets.map((target) => (
                    <li key={target.id} data-cursor={`hyp:${target.id}`} className="py-3 first:pt-1 last:pb-0">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <div className="flex items-center gap-2">
                          <span className="inline-flex h-5 items-center rounded-md bg-primary px-1.5 font-mono font-semibold text-[11px] text-primary-foreground">
                            {target.id}
                          </span>
                          <span className="font-medium text-sm">{target.label}</span>
                        </div>
                        <SoftPill tone="live" pulse>
                          Rehearsing on twin
                        </SoftPill>
                      </div>
                      <RunningBar active accent="indigo" className="mt-2.5 max-w-md" />
                    </li>
                  ))}
                </ol>
              </FlatSection>
            ) : null}

            {model.diagnosis && <DiagnosisSection model={model} projectId={projectId} runId={runId} />}

            <PublishedArtifact
              model={model}
              projectId={projectId}
              runId={runId}
              schema={EXPERIMENT_DESIGN_SCHEMAS.rehearsal}
            />
          </div>

          <aside className="flex min-w-0 flex-col gap-5 xl:sticky xl:top-4">
            {checks.length > 0 && <CheckSection checks={checks} live={isActive} />}
            <p className="rounded-lg bg-muted/45 px-3.5 py-3 text-muted-foreground text-xs leading-relaxed">
              <b className="font-medium text-foreground">Pre-execution rehearsal only.</b> Twin checks verify
              statistical power, false-positive calibration, and estimator bias on synthetic data before the plan is
              locked.
            </p>
          </aside>
        </div>
      )}
    </div>
  );
}

function parseToolArgs(raw: unknown): { name?: string; key?: string; summary: string } {
  if (typeof raw !== "string" || !raw.trim()) return { summary: "" };
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const name = typeof parsed.name === "string" && parsed.name.trim() ? parsed.name.trim() : undefined;
    const key =
      (typeof parsed.key === "string" && parsed.key.trim() ? parsed.key.trim() : undefined) ??
      (typeof parsed.hypothesis_id === "string" && parsed.hypothesis_id.trim()
        ? parsed.hypothesis_id.trim()
        : undefined);
    const summary = [name, key].filter(Boolean).join(" · ");
    return { name, key, summary };
  } catch {
    return { summary: "" };
  }
}

function ReviewPlan({
  model,
  events,
  projectId,
  runId,
  isActive,
  working,
}: {
  model: ExperimentDesignModel;
  events: readonly PipelineEnvelope[];
  projectId: string;
  runId: string;
  isActive: boolean;
  working: boolean;
}) {
  const reducedMotion = useReducedMotion();
  const logScrollRef = useRef<HTMLDivElement | null>(null);
  const reviewDocs = model.documents.filter((item) => item.item.schema_id === EXPERIMENT_DESIGN_SCHEMAS.findings);
  const findings = model.findings;
  const hasDocs = reviewDocs.length > 0;

  const reviewEvents = useMemo(
    () =>
      events.filter(
        (ev) =>
          ev.step_key === "review" ||
          ev.phase === "reviewing" ||
          ev.type === "review.completed" ||
          ev.type === "experiment_design.provider_unavailable",
      ),
    [events],
  );

  const { auditedRecords, logLines, latestTurn, retryNotice } = useMemo(() => {
    const seenRecords = new Map<string, { id: string; bucket: string; label: string; ok: boolean; seq: number }>();
    const lines: { key: string; kind: "cmd" | "ok" | "warn" | "err" | "note"; text: string }[] = [];
    let turn: number | null = null;
    let activeRetry: { pauses: number | null; summary: string } | null = null;

    for (const ev of reviewEvents) {
      const payload = ev.payload ?? {};
      if (typeof payload.turn === "number" && Number.isFinite(payload.turn)) {
        turn = payload.turn;
      }

      if (ev.type === "experiment_design.agent.tool") {
        activeRetry = null;
        const tool = typeof payload.tool === "string" ? payload.tool : "tool";
        const parsed = parseToolArgs(payload.args);
        const ms = typeof payload.ms === "number" ? ` · ${Math.round(payload.ms)}ms` : "";
        const ok = payload.ok !== false;
        lines.push({
          key: `tool-${ev.seq}`,
          kind: ok ? "cmd" : "err",
          text: `${ok ? "$" : "✗"} ${tool}(${parsed.summary || "…"})${ms}`,
        });
        if (parsed.key || parsed.name) {
          const id = `${parsed.name ?? tool}:${parsed.key ?? ev.seq}`;
          const rawKey = parsed.key ?? parsed.name ?? tool;
          const [prefix] = rawKey.split(":");
          const bucket =
            parsed.name === "decision_rules"
              ? "Decision rules"
              : prefix === "estimand"
                ? "Estimands"
                : prefix === "adjustment_set"
                  ? "Adjustments"
                  : prefix === "family" || prefix === "analysis"
                    ? "Test spec"
                    : prefix === "column_time"
                      ? "Timing"
                      : formatDesignLabel(parsed.name ?? "Record");
          seenRecords.set(id, { id, bucket, label: rawKey, ok, seq: ev.seq });
        }
      } else if (ev.type === "experiment_design.agent.turn") {
        activeRetry = null;
        const t = typeof payload.turn === "number" ? payload.turn : null;
        const toolsCount = Array.isArray(payload.tools) ? payload.tools.length : 0;
        const modelMs = typeof payload.model_ms === "number" && payload.model_ms > 0 ? payload.model_ms : null;
        const meta = [
          toolsCount > 0 ? `${toolsCount} ${toolsCount === 1 ? "action" : "actions"}` : null,
          modelMs !== null ? `${(modelMs / 1000).toFixed(1)}s` : null,
        ]
          .filter(Boolean)
          .join(" · ");
        lines.push({
          key: `turn-${ev.seq}`,
          kind: "ok",
          text: `✓ turn ${t ?? "?"}${meta ? ` · ${meta}` : ""}`,
        });
      } else if (ev.type === "experiment_design.provider_unavailable") {
        const pauses = typeof payload.pauses === "number" ? payload.pauses : null;
        const summary = ev.summary ?? "Model service temporarily unavailable; retrying shortly.";
        activeRetry = { pauses, summary };
        lines.push({
          key: `retry-${ev.seq}`,
          kind: "warn",
          text: `! ${summary}`,
        });
      } else if (ev.type === "experiment_design.span") {
        const name = typeof payload.name === "string" ? payload.name : "span";
        const ms = typeof payload.ms === "number" ? ` (${Math.round(payload.ms)} ms)` : "";
        lines.push({
          key: `span-${ev.seq}`,
          kind: "note",
          text: `· ${name}${ms}`,
        });
      } else if (ev.type === "review.completed") {
        activeRetry = null;
        const passed = payload.passed === true;
        lines.push({
          key: `rev-${ev.seq}`,
          kind: passed ? "ok" : "warn",
          text: passed ? "✓ independent review passed" : "! independent review recorded findings",
        });
      }
    }

    return {
      auditedRecords: [...seenRecords.values()],
      logLines: lines.slice(-45),
      latestTurn: turn,
      retryNotice: activeRetry,
    };
  }, [reviewEvents]);

  useEffect(() => {
    void logLines.length;
    const el = logScrollRef.current;
    if (!el) return;
    el.scrollTo({ top: el.scrollHeight, behavior: reducedMotion ? "auto" : "smooth" });
  }, [logLines.length, reducedMotion]);

  const summaryColumn = (
    <div className="flex min-w-0 flex-col gap-5">
      {findings ? (
        <FlatSection
          title="Independent review"
          subtitle="Findings stay attached to the plan version examined in this review round."
          aside={
            <>
              {findings.round !== undefined && <span className="font-mono">Round {findings.round}</span>}
              <SoftPill tone={findings.passed === true ? "ok" : findings.passed === false ? "bad" : "neutral"}>
                {findings.passed === true ? "Passed" : findings.passed === false ? "Needs work" : "Recorded"}
              </SoftPill>
            </>
          }
        >
          {!findings.available && (
            <p className="text-muted-foreground text-sm">
              The review milestone is recorded, though its detailed findings artifact is unavailable.
            </p>
          )}
          {findings.available && findings.findings.length === 0 && (
            <p className="flex items-center gap-2 text-sm">
              <CircleCheck className="size-4 text-emerald-600 dark:text-emerald-400" aria-hidden />
              No issues were raised in this review round.
            </p>
          )}
          {findings.findings.length > 0 && (
            <ol className="divide-y divide-border/60">
              {findings.findings.map((finding) => {
                const isOpen = finding.status?.toLowerCase() === "open";
                const isResolved = Boolean(finding.status && !isOpen);
                const severityLower = finding.severity?.toLowerCase() ?? "";
                const riskLevel: 1 | 2 | 3 =
                  severityLower.includes("block") || severityLower.includes("critical")
                    ? 3
                    : severityLower.includes("major")
                      ? 2
                      : 1;
                const issueText = finding.issue ?? "The review finding has no issue text.";
                return (
                  <li
                    key={finding.id}
                    className={cn(
                      "flex flex-col gap-2 py-3.5 first:pt-1 last:pb-0",
                      !hasDocs && "sm:grid sm:grid-cols-[auto_minmax(0,1fr)_auto] sm:gap-3",
                    )}
                  >
                    <div className="flex items-center justify-between gap-2 pt-0.5">
                      <div className="flex items-center gap-2">
                        <AgentAvatar agent="reviewer" size="sm" />
                        <RiskMeter level={riskLevel} />
                        <span className="font-mono text-[11px] text-muted-foreground uppercase">
                          {formatDesignLabel(finding.severity ?? "Note")}
                        </span>
                      </div>
                      {hasDocs && finding.status && (
                        <SoftPill tone={isOpen ? "bad" : "ok"}>{formatDesignLabel(finding.status)}</SoftPill>
                      )}
                    </div>
                    <p className={cn("text-sm leading-relaxed", isResolved && "text-muted-foreground")}>
                      {isResolved ? (
                        <Strike live={isActive && !reducedMotion}>{issueText}</Strike>
                      ) : (
                        <TypeText text={issueText} live={!reducedMotion} speed={120} />
                      )}
                    </p>
                    {!hasDocs && finding.status && (
                      <SoftPill tone={isOpen ? "bad" : "ok"}>{formatDesignLabel(finding.status)}</SoftPill>
                    )}
                  </li>
                );
              })}
            </ol>
          )}
        </FlatSection>
      ) : working ? (
        <div className="grid min-w-0 items-stretch gap-5 xl:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]">
          <FlatSection
            title="Independent review in progress"
            subtitle="Reviewer is auditing identification assumptions, adjustment sets, and decision rules."
            className="flex h-full min-h-[300px] flex-col"
            aside={
              <SoftPill tone={retryNotice ? "warn" : "live"} pulse>
                {retryNotice
                  ? `Retrying${retryNotice.pauses ? ` · ${retryNotice.pauses}` : ""}`
                  : model.tests.length > 0
                    ? `Auditing ${model.tests.length} ${model.tests.length === 1 ? "test" : "tests"}`
                    : "Auditing plan"}
              </SoftPill>
            }
          >
            <div className="relative flex flex-col gap-4">
              <ScanSweep active={!retryNotice} accent="indigo" />

              {retryNotice && (
                <div className="flex items-start gap-2.5 rounded-lg border border-amber-500/35 bg-amber-500/[0.08] px-3 py-2.5 text-xs text-amber-900 dark:text-amber-200">
                  <span
                    aria-hidden
                    className="mt-1 size-2 shrink-0 rounded-full bg-amber-500 motion-safe:animate-ping"
                  />
                  <div className="min-w-0">
                    <p className="font-semibold">Model service temporarily busy — auto-retrying</p>
                    <p className="mt-0.5 text-amber-900/80 dark:text-amber-200/80">{retryNotice.summary}</p>
                  </div>
                </div>
              )}

              {model.tests.length > 0 && (
                <ol className="divide-y divide-border/60">
                  {model.tests.map((test) => {
                    const hypId = test.hypotheses[0] ?? test.id;
                    return (
                      <li
                        key={test.id}
                        className="grid gap-3 py-3 first:pt-1 last:pb-0 sm:grid-cols-[auto_minmax(0,1fr)_auto]"
                      >
                        <div className="flex items-center gap-2 pt-0.5">
                          <AgentAvatar agent="reviewer" size="sm" />
                          <span className="inline-flex h-5 items-center rounded-md bg-primary px-1.5 font-mono font-semibold text-[11px] text-primary-foreground">
                            {test.hypotheses.length ? test.hypotheses.join(", ") : test.id}
                          </span>
                        </div>
                        <div className="min-w-0">
                          <p className="font-medium text-sm">{formatDesignLabel(test.method)}</p>
                          <p className="mt-0.5 font-mono text-muted-foreground text-xs">
                            {listValue(test.exposure)} → {listValue(test.outcome)}
                          </p>
                          <RunningBar active accent="indigo" className="mt-2 max-w-xs" />
                        </div>
                        <div data-cursor={`hyp:${hypId}`} className="self-start">
                          <SoftPill tone={retryNotice ? "warn" : "live"} pulse>
                            {retryNotice ? "Waiting" : "Checking"}
                          </SoftPill>
                        </div>
                      </li>
                    );
                  })}
                </ol>
              )}

              {/* Live audited records checklist from real read_record tool calls */}
              <div className="flex flex-col gap-2 border-border/60 border-t pt-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="font-semibold text-foreground">
                    Records audited
                    <span className="ml-1.5 font-mono font-normal text-muted-foreground tabular-nums">
                      <AnimatedNumber value={auditedRecords.length} duration={360} />
                    </span>
                  </span>
                  {latestTurn !== null && (
                    <span className="font-mono text-[11px] text-muted-foreground">Turn {latestTurn}</span>
                  )}
                </div>

                {auditedRecords.length > 0 ? (
                  <ul className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                    {auditedRecords.slice(-12).map((rec, idx, arr) => {
                      const isLatest = idx === arr.length - 1;
                      return (
                        <motion.li
                          key={rec.id}
                          initial={reducedMotion ? false : { opacity: 0, scale: 0.96, y: 3 }}
                          animate={{ opacity: 1, scale: 1, y: 0 }}
                          transition={{ duration: reducedMotion ? 0 : 0.2 }}
                          className={cn(
                            "flex min-w-0 items-center gap-2 rounded-lg border px-2.5 py-1.5 text-xs transition-colors",
                            isLatest && !retryNotice
                              ? "border-indigo-500/35 bg-indigo-500/[0.06]"
                              : "border-emerald-500/20 bg-emerald-500/[0.04]",
                          )}
                        >
                          {isLatest && !retryNotice ? (
                            <span
                              aria-hidden
                              className="size-2 shrink-0 rounded-full bg-indigo-500 motion-safe:animate-pulse"
                            />
                          ) : (
                            <CircleCheck
                              className="size-3.5 shrink-0 text-emerald-600 dark:text-emerald-400"
                              aria-hidden
                            />
                          )}
                          <div className="min-w-0 flex-1">
                            <p className="truncate font-mono text-[11px] text-foreground/90">{rec.label}</p>
                            <p className="truncate text-[10px] text-muted-foreground">{rec.bucket}</p>
                          </div>
                        </motion.li>
                      );
                    })}
                  </ul>
                ) : (
                  <div className="flex flex-col gap-2 py-1">
                    <p className="text-muted-foreground text-xs">Reading plan specification and design decisions…</p>
                    <PendingLines lines={2} />
                  </div>
                )}
              </div>
            </div>
          </FlatSection>

          {/* Live Review Stream Panel — matched height with left card */}
          <aside className="relative flex min-w-0 flex-col">
            <div className="flex flex-1 flex-col overflow-hidden rounded-xl border border-border/60 bg-muted/35 xl:absolute xl:inset-0">
              <header className="flex shrink-0 items-center gap-2 border-border/60 border-b bg-muted/40 px-3.5 py-2.5 font-mono text-xs">
                <Terminal className="size-3.5 text-muted-foreground" aria-hidden />
                <span className="font-semibold">review.log</span>
                <span className="ml-auto inline-flex items-center gap-1.5 font-sans text-[11px] text-muted-foreground">
                  <span
                    aria-hidden
                    className={cn(
                      "size-1.5 rounded-full motion-safe:animate-pulse",
                      retryNotice ? "bg-amber-500" : "bg-indigo-500",
                    )}
                  />
                  {retryNotice
                    ? `retrying${latestTurn !== null ? ` · Turn ${latestTurn}` : ""}`
                    : latestTurn !== null
                      ? `auditing · Turn ${latestTurn}`
                      : "auditing"}
                </span>
              </header>
              <div
                ref={logScrollRef}
                className="min-h-0 max-h-88 flex-1 overflow-y-auto px-3.5 py-3 font-mono text-[11.5px] leading-relaxed xl:max-h-none"
              >
                {logLines.length > 0 ? (
                  <ol className="flex flex-col gap-1.5">
                    {logLines.map((line, index) => {
                      const isNewest = index === logLines.length - 1;
                      return (
                        <motion.li
                          key={line.key}
                          initial={reducedMotion ? false : { opacity: 0, x: -6 }}
                          animate={{ opacity: 1, x: 0 }}
                          transition={{ duration: reducedMotion ? 0 : 0.22 }}
                          className={cn(
                            "grid grid-cols-[1.5rem_minmax(0,1fr)] gap-2 rounded px-1 py-0.5 transition-colors",
                            isNewest && (retryNotice ? "bg-amber-500/[0.08]" : "bg-indigo-500/[0.08]"),
                          )}
                        >
                          <span className="select-none text-right text-muted-foreground/60">
                            {String(index + 1).padStart(2, "0")}
                          </span>
                          <span
                            className={cn(
                              "break-words",
                              line.kind === "ok" && "text-emerald-700 dark:text-emerald-300",
                              line.kind === "warn" && "text-amber-700 dark:text-amber-300",
                              line.kind === "err" && "text-rose-700 dark:text-rose-300",
                              line.kind === "note" && "italic text-muted-foreground",
                              line.kind === "cmd" && "text-foreground/90",
                            )}
                          >
                            <TypeText text={line.text} live={!reducedMotion && isNewest} speed={160} />
                          </span>
                        </motion.li>
                      );
                    })}
                    <li className="grid grid-cols-[1.5rem_minmax(0,1fr)] gap-2 px-1 pt-0.5 text-indigo-600 dark:text-indigo-400">
                      <span className="select-none text-right text-muted-foreground/40">›</span>
                      <span className="inline-flex items-center gap-1.5 text-[11px]">
                        <span
                          className={cn(
                            "inline-block h-3.5 w-1.5 motion-safe:animate-pulse",
                            retryNotice ? "bg-amber-500" : "bg-indigo-500",
                          )}
                          aria-hidden
                        />
                        <span className="text-muted-foreground">
                          {retryNotice ? "waiting for model service retry…" : "awaiting next review check…"}
                        </span>
                      </span>
                    </li>
                  </ol>
                ) : (
                  <div className="flex flex-col gap-2 text-muted-foreground">
                    <p>Connecting to independent reviewer stream…</p>
                    <RunningBar active accent="indigo" />
                  </div>
                )}
              </div>
            </div>
          </aside>
        </div>
      ) : (
        <Placeholder icon={<ShieldCheck className="size-4" />}>
          No review round has been recorded for this attempt yet.
        </Placeholder>
      )}
    </div>
  );

  if (!hasDocs) return summaryColumn;

  return (
    <div className="grid min-w-0 items-start gap-5 xl:grid-cols-2">
      {summaryColumn}
      <div className="flex min-w-0 flex-col gap-5 xl:sticky xl:top-4">
        {reviewDocs.map((artifact) => (
          <ArtifactSection key={artifact.item.id} artifact={artifact} projectId={projectId} runId={runId} />
        ))}
      </div>
    </div>
  );
}

type HandoffDocEntry = {
  id: string;
  title: string;
  subtitle: string;
  format: "markdown" | "json";
  primary: boolean;
  version: number;
  schemaId?: string | null;
  text?: string | null;
  body?: JsonRecord | null;
  unavailable?: boolean;
  pending?: boolean;
  downloadUrl?: string | null;
};

function artifactSubtitle(schemaId?: string | null): string {
  switch (schemaId) {
    case EXPERIMENT_DESIGN_SCHEMAS.planDocument:
      return "Full narrative specification and analysis methodology";
    case EXPERIMENT_DESIGN_SCHEMAS.lock:
      return "Cryptographic hashes, pinned inputs, and pre-result forecasts";
    case EXPERIMENT_DESIGN_SCHEMAS.plan:
      return "Machine-readable test programs and estimand definitions";
    case EXPERIMENT_DESIGN_SCHEMAS.index:
      return "Hypothesis-to-experiment test index";
    case EXPERIMENT_DESIGN_SCHEMAS.diagnosis:
      return "Synthetic twin power, Type I calibration, and bias metrics";
    case EXPERIMENT_DESIGN_SCHEMAS.findings:
      return "Independent methodological review findings";
    case EXPERIMENT_DESIGN_SCHEMAS.preregistration:
      return "Time-stamped pre-registration record";
    case EXPERIMENT_DESIGN_SCHEMAS.sap:
      return "Statistical analysis plan specification";
    case EXPERIMENT_DESIGN_SCHEMAS.rehearsal:
      return "Pre-execution rehearsal report";
    case EXPERIMENT_DESIGN_SCHEMAS.releaseLog:
      return "Release and blinding audit log";
    case EXPERIMENT_DESIGN_SCHEMAS.story:
      return "Stage narrative and recorded decision trail";
    default:
      return "Published stage artifact";
  }
}

function MiniMarkdownPage({ text }: { text: string }) {
  const lines = useMemo(
    () =>
      text
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter((line) => line && !/^---+$/.test(line))
        .slice(0, 16),
    [text],
  );

  return (
    <div className="flex flex-col gap-1 font-serif text-foreground/85">
      {lines.map((raw, idx) => {
        if (raw.startsWith("# ")) {
          return (
            <p key={idx} className="truncate font-bold text-[10px] leading-tight text-foreground">
              {raw.slice(2).replace(/[*_`]/g, "")}
            </p>
          );
        }
        if (raw.startsWith("## ")) {
          return (
            <p
              key={idx}
              className="mt-1 truncate border-border/50 border-b pb-0.5 font-sans font-semibold text-[7.5px] uppercase tracking-wider text-foreground/80"
            >
              {raw.slice(3).replace(/[*_`]/g, "")}
            </p>
          );
        }
        if (raw.startsWith("### ")) {
          return (
            <p key={idx} className="mt-0.5 truncate font-semibold text-[8px] text-foreground">
              {raw.slice(4).replace(/[*_`]/g, "")}
            </p>
          );
        }
        if (raw.startsWith("- ") || raw.startsWith("* ")) {
          return (
            <p key={idx} className="flex items-start gap-1 text-[7px] leading-[1.38] text-muted-foreground">
              <span aria-hidden className="mt-px text-foreground/50">
                •
              </span>
              <span className="line-clamp-1">{raw.slice(2).replace(/[*_`]/g, "")}</span>
            </p>
          );
        }
        if (raw.startsWith("|")) {
          return (
            <p
              key={idx}
              className="truncate rounded-[2px] bg-muted/60 px-1 py-0.5 font-mono text-[6.5px] text-muted-foreground"
            >
              {raw.replace(/^\|+|\|+$/g, "").replaceAll("|", " · ")}
            </p>
          );
        }
        return (
          <p key={idx} className="line-clamp-2 text-[7.5px] leading-[1.42] text-muted-foreground">
            {raw.replace(/[*_`>#]/g, "")}
          </p>
        );
      })}
    </div>
  );
}

function MiniJsonPage({ title, body }: { title: string; body: JsonRecord }) {
  const { scalars, codeLines } = useMemo(() => {
    const scalarPairs: [string, string][] = [];
    for (const [k, v] of Object.entries(body)) {
      if (scalarPairs.length >= 4) break;
      if (typeof v === "string" && v.trim()) {
        const clean = v.length > 18 ? `${v.slice(0, 15)}…` : v;
        scalarPairs.push([k.replaceAll("_", " "), clean]);
      } else if (typeof v === "number" && Number.isFinite(v)) {
        scalarPairs.push([k.replaceAll("_", " "), formatNumber(v)]);
      } else if (typeof v === "boolean") {
        scalarPairs.push([k.replaceAll("_", " "), v ? "Yes" : "No"]);
      }
    }
    const rawLines = JSON.stringify(body, null, 2).split("\n").slice(0, 14);
    return { scalars: scalarPairs, codeLines: rawLines };
  }, [body]);

  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center justify-between border-border/50 border-b pb-1">
        <span className="truncate font-semibold text-[8px] text-foreground">{title}</span>
        <span className="font-mono text-[6.5px] text-muted-foreground">JSON</span>
      </div>

      {scalars.length > 0 && (
        <div className="grid grid-cols-2 gap-1">
          {scalars.map(([label, val]) => (
            <div key={label} className="min-w-0 rounded-[3px] bg-muted/55 px-1.5 py-1">
              <p className="truncate text-[6px] text-muted-foreground capitalize">{label}</p>
              <p className="truncate font-mono font-medium text-[7px] text-foreground">{val}</p>
            </div>
          ))}
        </div>
      )}

      <div className="flex flex-col font-mono text-[6.5px] leading-[1.38]">
        {codeLines.map((line, idx) => {
          const kv = /^(\s*)"([^"]+)"(\s*:\s*)(.*)$/.exec(line);
          if (!kv) {
            return (
              <span key={idx} className="truncate whitespace-pre text-muted-foreground/80">
                {line}
              </span>
            );
          }
          const [, indent, key, sep, rest] = kv;
          const isString = rest.startsWith('"');
          const isBool = rest.startsWith("true") || rest.startsWith("false");
          const isNum = /^-?\d/.test(rest);
          const valTone = isString
            ? "text-emerald-700 dark:text-emerald-300"
            : isBool
              ? "text-violet-700 dark:text-violet-300"
              : isNum
                ? "text-amber-700 dark:text-amber-300"
                : "text-muted-foreground";
          return (
            <span key={idx} className="truncate whitespace-pre">
              {indent}
              <span className="text-sky-700 dark:text-sky-300">&quot;{key}&quot;</span>
              <span className="text-muted-foreground">{sep}</span>
              <span className={valTone}>{rest}</span>
            </span>
          );
        })}
      </div>
    </div>
  );
}

function DocumentThumbnail({ doc }: { doc: HandoffDocEntry }) {
  return (
    <div
      aria-hidden
      className="relative h-40 w-full overflow-hidden bg-muted/45 px-3 pt-3 transition-colors group-hover:bg-muted/65"
    >
      {/* Miniature paper sheet */}
      <div className="pointer-events-none h-full w-full select-none overflow-hidden rounded-t-md border border-b-0 border-border/75 bg-background p-2.5 shadow-xs transition-transform duration-200 group-hover:-translate-y-0.5">
        {doc.unavailable ? (
          <div className="flex h-full flex-col items-center justify-center gap-1 text-muted-foreground">
            <FileText className="size-4 opacity-50" />
            <span className="text-[10px]">Preview unavailable</span>
          </div>
        ) : doc.pending ? (
          <div className="flex flex-col gap-1.5 pt-1">
            <Bone active className="h-2.5 w-2/3" />
            <Bone active className="h-2 w-full" />
            <Bone active className="h-2 w-5/6" />
            <Bone active className="h-2 w-3/4" />
          </div>
        ) : doc.format === "markdown" && doc.text ? (
          <MiniMarkdownPage text={doc.text} />
        ) : doc.body ? (
          <MiniJsonPage title={doc.title} body={doc.body} />
        ) : (
          <div className="flex h-full flex-col items-center justify-center gap-1 text-muted-foreground">
            <Braces className="size-4 opacity-50" />
            <span className="text-[10px]">Recorded artifact</span>
          </div>
        )}
      </div>

      {/* Bottom fade into card footer */}
      <div className="pointer-events-none absolute inset-x-0 bottom-0 h-10 bg-gradient-to-t from-card via-card/70 to-transparent" />

      {/* Top badges & hover preview pill */}
      {doc.primary && (
        <span className="pointer-events-none absolute top-2 left-2 rounded-full bg-sky-500/15 px-2 py-0.5 font-medium text-[10px] text-sky-700 backdrop-blur-xs dark:text-sky-300">
          Primary
        </span>
      )}
      <span className="pointer-events-none absolute top-2 right-2 inline-flex items-center gap-1 rounded-full bg-background/90 px-2 py-0.5 font-medium text-[10px] text-foreground opacity-0 shadow-xs ring-1 ring-border/70 backdrop-blur-xs transition-opacity duration-150 group-hover:opacity-100">
        <Maximize2 className="size-2.5" />
        Preview
      </span>
    </div>
  );
}

function CopyHashChip({ label, value }: { label: string; value: string }) {
  const [copied, setCopied] = useState(false);
  const short = value.length > 20 ? `${value.slice(0, 10)}…${value.slice(-6)}` : value;
  return (
    <div className="min-w-0 rounded-lg bg-muted/35 px-3 py-2">
      <p className="text-[11px] text-muted-foreground">{label}</p>
      <button
        type="button"
        title={`${value} (click to copy)`}
        onClick={() => {
          void navigator.clipboard?.writeText(value);
          setCopied(true);
          window.setTimeout(() => setCopied(false), 1200);
        }}
        className="mt-1 inline-flex max-w-full items-center gap-1.5 font-mono text-xs text-foreground transition-colors hover:text-primary"
      >
        <span className="truncate">{short}</span>
        {copied ? (
          <Check className="size-3 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden />
        ) : (
          <Copy className="size-3 shrink-0 text-muted-foreground" aria-hidden />
        )}
      </button>
    </div>
  );
}

function LockAndHandoff({
  model,
  projectId,
  runId,
  loading,
  isActive,
  working,
}: {
  model: ExperimentDesignModel;
  projectId: string;
  runId: string;
  loading: boolean;
  isActive: boolean;
  working: boolean;
}) {
  const [selectedDoc, setSelectedDoc] = useState<HandoffDocEntry | null>(null);
  const decisions = model.decisions.filter((decision) => /lock|stop|reopen/i.test(decision.action));
  const planDocument = model.documents.find((item) => item.item.schema_id === EXPERIMENT_DESIGN_SCHEMAS.planDocument);
  const lockDocument = model.documents.find((item) => item.item.schema_id === EXPERIMENT_DESIGN_SCHEMAS.lock);
  const lockReady = model.checks.find((check) => check.key === "lock");
  const lockBody = lockDocument?.body ?? model.lock;

  const handoffDocs = useMemo<HandoffDocEntry[]>(() => {
    const priority = new Map<string, number>([
      [EXPERIMENT_DESIGN_SCHEMAS.planDocument, 1],
      [EXPERIMENT_DESIGN_SCHEMAS.lock, 2],
      [EXPERIMENT_DESIGN_SCHEMAS.plan, 3],
      [EXPERIMENT_DESIGN_SCHEMAS.index, 4],
      [EXPERIMENT_DESIGN_SCHEMAS.diagnosis, 5],
      [EXPERIMENT_DESIGN_SCHEMAS.findings, 6],
      [EXPERIMENT_DESIGN_SCHEMAS.preregistration, 7],
      [EXPERIMENT_DESIGN_SCHEMAS.sap, 8],
      [EXPERIMENT_DESIGN_SCHEMAS.rehearsal, 9],
      [EXPERIMENT_DESIGN_SCHEMAS.releaseLog, 10],
      [EXPERIMENT_DESIGN_SCHEMAS.story, 11],
    ]);

    const sorted = [...model.documents].sort(
      (a, b) =>
        (priority.get(a.item.schema_id ?? "") ?? 99) - (priority.get(b.item.schema_id ?? "") ?? 99) ||
        Number(Boolean(b.item.primary)) - Number(Boolean(a.item.primary)),
    );

    const entries: HandoffDocEntry[] = sorted.map((artifact) => {
      const isMd = typeof artifact.text === "string";
      return {
        id: artifact.item.id,
        title: artifactLabel(artifact.item.schema_id),
        subtitle: artifactSubtitle(artifact.item.schema_id),
        format: isMd ? "markdown" : "json",
        primary: Boolean(artifact.item.primary),
        version: artifact.item.version ?? 1,
        schemaId: artifact.item.schema_id,
        text: artifact.text,
        body: artifact.body,
        unavailable: artifact.unavailable,
        pending: artifact.pending,
        downloadUrl: fetchArtifacts.getDownloadUrl(projectId, runId, artifact.item.id),
      };
    });

    if (!lockDocument && model.lock) {
      entries.splice(Math.min(1, entries.length), 0, {
        id: "live-plan-lock",
        title: "Plan lock",
        subtitle: artifactSubtitle(EXPERIMENT_DESIGN_SCHEMAS.lock),
        format: "json",
        primary: true,
        version: 1,
        schemaId: EXPERIMENT_DESIGN_SCHEMAS.lock,
        body: model.lock,
        downloadUrl: null,
      });
    }

    return entries;
  }, [lockDocument, model.documents, model.lock, projectId, runId]);

  const lockEntry = handoffDocs.find((doc) => doc.schemaId === EXPERIMENT_DESIGN_SCHEMAS.lock) ?? null;
  const lockedBy = getText(lockBody?.locked_by);
  const lockedAt = getText(lockBody?.locked_at);
  const programHash = getText(lockBody?.program_hash) ?? getText(lockBody?.plan_sha256) ?? getText(lockBody?.spec_hash);
  const goldenHash = getText(lockBody?.golden_outputs_hash);
  const forecasts = asRecords(lockBody?.forecasts);

  const planReady = Boolean(planDocument);
  const lockChecksReady = lockReady?.state.toLowerCase() === "green" || model.isLocked;
  const lockSteps = [
    {
      key: "checks",
      label: "Readiness checks",
      sub: lockReady ? checkLabel(lockReady.state) : "Checks before locking",
      state: lockChecksReady ? ("done" as const) : isActive || lockReady ? ("active" as const) : ("pending" as const),
    },
    {
      key: "plan",
      label: "Plan published",
      sub: planReady ? "Specification recorded" : "Waiting for statistical analysis plan",
      state: planReady
        ? ("done" as const)
        : working || (isActive && lockChecksReady)
          ? ("active" as const)
          : ("pending" as const),
    },
    {
      key: "lock",
      label: "Locked for Execution",
      sub: model.isLocked ? "Cryptographic lock sealed" : "Awaiting plan lock",
      state: model.isLocked
        ? ("done" as const)
        : model.openGate
          ? ("waiting" as const)
          : working
            ? ("active" as const)
            : ("pending" as const),
    },
  ];

  return (
    <div className="flex min-w-0 flex-col gap-6">
      <FlowStepper steps={lockSteps} accent="indigo" title="Lock & handoff stages" />

      <div className={wideColumns}>
        <div className="flex min-w-0 flex-col gap-6">
          {model.isLocked ? (
            <FlatSection
              title="Cryptographic lock summary"
              subtitle="Sealed specification fingerprint handed off to Execution."
              aside={
                <>
                  <SealStamp label="Locked before code runs" tone="ok" live={isActive} />
                  {lockEntry && (
                    <Button type="button" variant="outline" size="xs" onClick={() => setSelectedDoc(lockEntry)}>
                      <Maximize2 aria-hidden />
                      Full lock
                    </Button>
                  )}
                </>
              }
            >
              <div className="flex flex-col gap-3.5">
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  {lockedBy && (
                    <div className="min-w-0 rounded-lg bg-muted/35 px-3 py-2">
                      <p className="text-[11px] text-muted-foreground">Locked by</p>
                      <p className="mt-0.5 font-medium text-xs">{formatDesignLabel(lockedBy)}</p>
                    </div>
                  )}
                  {lockedAt && (
                    <div className="min-w-0 rounded-lg bg-muted/35 px-3 py-2">
                      <p className="text-[11px] text-muted-foreground">Locked at</p>
                      <p className="mt-0.5 font-mono text-xs">{formatTimestamp(lockedAt)}</p>
                    </div>
                  )}
                  {programHash && <CopyHashChip label="Program hash" value={programHash} />}
                  {goldenHash && <CopyHashChip label="Golden outputs hash" value={goldenHash} />}
                </div>

                {forecasts.length > 0 && (
                  <div className="rounded-lg border border-border/60 bg-muted/20 p-3">
                    <p className="mb-2 font-medium text-muted-foreground text-[11px] uppercase tracking-wider">
                      Pre-result forecasts
                    </p>
                    <ul className="divide-y divide-border/50">
                      {forecasts.map((item, idx) => {
                        const hypId = getText(item.hypothesis_id) ?? getText(item.hypothesis) ?? `H${idx + 1}`;
                        const prob = typeof item.probability === "number" ? item.probability : undefined;
                        const reason = getText(item.reason);
                        return (
                          <li key={`${hypId}-${idx}`} className="flex flex-col gap-1 py-2 first:pt-0 last:pb-0">
                            <div className="flex items-center justify-between gap-2">
                              <span className="inline-flex h-5 items-center rounded-md bg-primary px-1.5 font-mono font-semibold text-[11px] text-primary-foreground">
                                {hypId}
                              </span>
                              {prob !== undefined && (
                                <SoftPill tone="live">{Math.round(prob * 100)}% prior confidence</SoftPill>
                              )}
                            </div>
                            {reason && <p className="text-muted-foreground text-xs leading-relaxed">{reason}</p>}
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                )}
              </div>
            </FlatSection>
          ) : loading || working || isActive ? (
            <FlatSection
              title={
                working || lockChecksReady
                  ? "Preparing cryptographic plan lock"
                  : "Waiting for earlier design steps before locking"
              }
              subtitle={
                working || lockChecksReady
                  ? "Freezing each test specification and computing plan hashes before Execution begins."
                  : "Locking happens automatically once estimands, test programs, validation, and independent review finish."
              }
              aside={
                <SoftPill tone="live" pulse>
                  {working || lockChecksReady ? "Sealing" : "In progress"}
                </SoftPill>
              }
            >
              <div className="relative flex flex-col gap-3">
                <ScanSweep active accent="indigo" />
                {model.tests.length > 0 ? (
                  <ol className="divide-y divide-border/60">
                    {model.tests.map((test) => {
                      const hypId = test.hypotheses[0] ?? test.id;
                      return (
                        <li
                          key={test.id}
                          data-cursor={`hyp:${hypId}`}
                          className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-xs first:pt-0 last:pb-0"
                        >
                          <div className="flex min-w-0 items-center gap-2">
                            <span className="inline-flex h-5 items-center rounded-md bg-primary px-1.5 font-mono font-semibold text-[11px] text-primary-foreground">
                              {test.hypotheses.length ? test.hypotheses.join(", ") : test.id}
                            </span>
                            <span className="truncate font-medium text-sm">{formatDesignLabel(test.method)}</span>
                          </div>
                          <span className="font-mono text-muted-foreground">
                            {working || lockChecksReady ? "Locking spec…" : "Pending review"}
                          </span>
                        </li>
                      );
                    })}
                  </ol>
                ) : (
                  <p className="text-muted-foreground text-xs leading-relaxed">
                    {lockReady?.reason
                      ? `Currently waiting on: ${lockReady.reason.replaceAll("_", " ")}.`
                      : "Agents are still building the analysis plan. Handoff documents will appear here automatically once published."}
                  </p>
                )}
                <RunningBar active accent="indigo" />
              </div>
            </FlatSection>
          ) : (
            <Placeholder icon={<LockKeyhole className="size-4" />}>
              No lock artifact or lock delivery event is recorded for this attempt.
            </Placeholder>
          )}

          {handoffDocs.length > 0 ? (
            <FlatSection
              title="Handoff documents"
              subtitle="Click any document card to inspect its full specification or download the original artifact."
              aside={`${handoffDocs.length} ${handoffDocs.length === 1 ? "document" : "documents"}`}
            >
              <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-3">
                {handoffDocs.map((doc) => {
                  const isLock = doc.schemaId === EXPERIMENT_DESIGN_SCHEMAS.lock;
                  const isMd = doc.format === "markdown";
                  const Icon = isLock ? LockKeyhole : isMd ? FileText : Braces;
                  return (
                    <button
                      key={doc.id}
                      type="button"
                      onClick={() => setSelectedDoc(doc)}
                      className="group flex min-w-0 flex-col overflow-hidden rounded-xl border border-border/75 bg-card text-left transition-all hover:border-foreground/25 hover:shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <DocumentThumbnail doc={doc} />

                      <div className="flex min-w-0 flex-1 flex-col gap-1 border-border/60 border-t bg-card px-3 py-2.5">
                        <div className="flex items-center gap-2">
                          <span
                            className={cn(
                              "inline-grid size-6 shrink-0 place-items-center rounded-md",
                              isLock
                                ? "bg-emerald-500/12 text-emerald-700 dark:text-emerald-300"
                                : isMd
                                  ? "bg-sky-500/12 text-sky-700 dark:text-sky-300"
                                  : "bg-indigo-500/12 text-indigo-700 dark:text-indigo-300",
                            )}
                          >
                            <Icon className="size-3.5" aria-hidden />
                          </span>
                          <p className="min-w-0 flex-1 truncate font-semibold text-xs text-foreground group-hover:text-primary transition-colors">
                            {doc.title}
                          </p>
                          <span className="shrink-0 rounded bg-muted px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground uppercase">
                            {isMd ? "MD" : "JSON"}
                          </span>
                        </div>
                        <div className="flex items-center justify-between gap-2 pl-8 text-[11px] text-muted-foreground">
                          <span className="truncate">{doc.subtitle}</span>
                          <span className="shrink-0 font-mono text-[10.5px]">v{doc.version}</span>
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </FlatSection>
          ) : !loading && !working && !isActive ? (
            <Placeholder icon={<FileText className="size-4" />}>
              No handoff documents were published for this attempt yet.
            </Placeholder>
          ) : null}
        </div>

        <aside className="flex min-w-0 flex-col gap-5 xl:sticky xl:top-4">
          {lockReady && <CheckSection checks={[lockReady]} live={isActive} />}
          {decisions.length > 0 && (
            <FlatSection title="Recorded decisions" aside={`${decisions.length}`}>
              <ol className="divide-y divide-border/60">
                {decisions.map((decision, index) => (
                  <li key={`${decision.seq ?? decision.action}-${index}`} className="py-2.5 first:pt-0 last:pb-0">
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="font-medium text-xs">{formatDesignLabel(decision.action)}</span>
                      {decision.outcome && (
                        <span className="text-[11px] text-muted-foreground">{formatDesignLabel(decision.outcome)}</span>
                      )}
                    </div>
                    {decision.choice && (
                      <p className="mt-1 text-sm leading-relaxed">
                        <TypeText text={decision.choice} live={isActive} speed={120} />
                      </p>
                    )}
                    {decision.at && (
                      <p className="mt-1 font-mono text-[11px] text-muted-foreground">{formatTimestamp(decision.at)}</p>
                    )}
                  </li>
                ))}
              </ol>
            </FlatSection>
          )}
        </aside>
      </div>

      <Dialog open={selectedDoc !== null} onOpenChange={(open) => !open && setSelectedDoc(null)}>
        <DialogContent className="flex max-h-[88vh] w-[min(94vw,68rem)] flex-col gap-0 overflow-hidden p-0 sm:max-w-5xl">
          <DialogHeader className="shrink-0 border-b px-5 py-4 pr-12 sm:px-6">
            <div className="flex flex-wrap items-center gap-2">
              <DialogTitle>{selectedDoc?.title ?? "Document"}</DialogTitle>
              {selectedDoc && (
                <>
                  <SoftPill tone={selectedDoc.primary ? "live" : "neutral"}>
                    {selectedDoc.primary ? "Primary" : "Published"}
                  </SoftPill>
                  <span className="rounded-md bg-muted px-1.5 py-0.5 font-mono text-[10.5px] text-muted-foreground uppercase">
                    {selectedDoc.format === "markdown" ? "MD" : "JSON"}
                  </span>
                  <span className="font-mono text-muted-foreground text-xs">v{selectedDoc.version}</span>
                </>
              )}
            </div>
            <DialogDescription className="text-xs">
              {selectedDoc?.subtitle ?? "Full document preview."}
            </DialogDescription>
          </DialogHeader>

          <div className="min-h-0 flex-1 overflow-y-auto px-5 py-5 sm:px-8 sm:py-6">
            {selectedDoc?.unavailable ? (
              <ArtifactUnavailable />
            ) : selectedDoc?.pending ? (
              <PendingLines lines={4} />
            ) : selectedDoc?.format === "markdown" && selectedDoc.text ? (
              <div className="min-w-0 font-serif text-[15.5px] leading-[1.78]">
                <ArtifactMarkdown source={selectedDoc.text} truncated={false} />
              </div>
            ) : selectedDoc?.body ? (
              <JsonArtifactViewer value={selectedDoc.body} />
            ) : (
              <p className="text-muted-foreground text-sm">
                This artifact is listed, though its content is not available.
              </p>
            )}
          </div>

          <DialogFooter className="mx-0 mb-0 shrink-0 flex-row items-center justify-between border-t bg-muted/40 px-5 py-3 sm:justify-between sm:px-6">
            {selectedDoc?.downloadUrl ? (
              <a
                className="inline-flex items-center gap-1 font-medium text-muted-foreground text-xs underline-offset-4 hover:text-foreground hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                href={selectedDoc.downloadUrl}
                download
              >
                Download original <ArrowUpRight className="size-3" aria-hidden />
              </a>
            ) : (
              <span />
            )}
            <Button type="button" variant="outline" size="sm" onClick={() => setSelectedDoc(null)}>
              Close
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function CheckSection({ checks, live }: { checks: ExperimentDesignModel["checks"]; live: boolean }) {
  const reducedMotion = useReducedMotion();
  if (!checks.length) return null;
  return (
    <FlatSection
      title="Design readiness"
      subtitle="Recorded checks supporting this step; checks alone do not lock the plan."
    >
      <ul className="divide-y divide-border/60">
        {checks.map((check) => (
          <li key={check.key} className="flex flex-col gap-1.5 py-2.5 first:pt-0 last:pb-0">
            <div className="flex items-center justify-between gap-2">
              <span className="font-medium text-sm">
                {check.key === "estimands" ? "Estimands" : check.key === "programs" ? "Programs" : "Lock readiness"}
              </span>
              <SoftPill tone={checkSoftTone(check.state)}>{checkLabel(check.state)}</SoftPill>
            </div>
            {check.reason && <ExpandableReason text={check.reason} live={!reducedMotion} />}
          </li>
        ))}
      </ul>
    </FlatSection>
  );
}

function ExpandableReason({ text, live }: { text: string; live: boolean }) {
  const [open, setOpen] = useState(false);
  const cleaned = text.replaceAll("_", " ");
  const isLong = cleaned.length > 140;
  return (
    <div className="min-w-0">
      <p className={cn("text-muted-foreground text-xs leading-relaxed", !open && isLong && "line-clamp-2")}>
        <TypeText text={cleaned} live={live} speed={140} />
      </p>
      {isLong && (
        <button
          type="button"
          onClick={() => setOpen((current) => !current)}
          className="mt-1 font-medium text-indigo-700 text-xs underline-offset-4 hover:underline dark:text-indigo-300"
        >
          {open ? "Show less" : "Show more"}
        </button>
      )}
    </div>
  );
}

function DiagnosisSection({
  model,
  projectId,
  runId,
}: {
  model: ExperimentDesignModel;
  projectId: string;
  runId: string;
}) {
  const [inspectOpen, setInspectOpen] = useState(false);
  const diagnosisArtifact = model.documents.find((item) => item.item.schema_id === EXPERIMENT_DESIGN_SCHEMAS.diagnosis);
  const hypotheses = asRecord(model.diagnosis?.hypotheses);

  const rows = Object.entries(hypotheses ?? {}).map(([id, value]) => {
    const row = asRecord(value) ?? {};
    const goldenObj = asRecord(row.golden);
    const estimateObj = asRecord(goldenObj?.estimate);
    const powerObj = asRecord(row.power);
    const nullObj = asRecord(row.null);
    const plantedObj = asRecord(row.planted);
    const closedObj = asRecord(row.closed_form);
    const sensitivityObj = asRecord(row.sesoi_sensitivity);
    const points = asRecords(sensitivityObj?.points).flatMap((pt) => {
      const factor = typeof pt.factor === "number" ? pt.factor : undefined;
      const sesoiVal = typeof pt.sesoi === "number" ? pt.sesoi : undefined;
      const stdSesoi = typeof pt.standardized_sesoi === "number" ? pt.standardized_sesoi : undefined;
      const pwr = typeof pt.power === "number" ? pt.power : undefined;
      if (factor === undefined || pwr === undefined) return [];
      return [{ factor, sesoi: sesoiVal, standardizedSesoi: stdSesoi, power: pwr }];
    });

    return {
      id,
      metric: getText(row.metric),
      direction: getText(row.direction),
      alpha: typeof row.alpha === "number" ? row.alpha : undefined,
      sesoi: typeof row.sesoi === "number" ? row.sesoi : undefined,
      power: typeof powerObj?.value === "number" ? powerObj.value : undefined,
      powerReps: typeof powerObj?.reps === "number" ? powerObj.reps : undefined,
      powerMcse: typeof powerObj?.mcse === "number" ? powerObj.mcse : undefined,
      n:
        typeof powerObj?.n === "number"
          ? powerObj.n
          : typeof estimateObj?.n_used === "number"
            ? estimateObj.n_used
            : undefined,
      fpr: typeof nullObj?.false_positive_rate === "number" ? nullObj.false_positive_rate : undefined,
      nullReps: typeof nullObj?.replicates === "number" ? nullObj.replicates : undefined,
      nullMcse: typeof nullObj?.mcse === "number" ? nullObj.mcse : undefined,
      coverage: typeof plantedObj?.coverage === "number" ? plantedObj.coverage : undefined,
      bias: typeof plantedObj?.bias === "number" ? plantedObj.bias : undefined,
      biasMcse: typeof plantedObj?.mcse_bias === "number" ? plantedObj.mcse_bias : undefined,
      meanEstimate: typeof plantedObj?.mean_estimate === "number" ? plantedObj.mean_estimate : undefined,
      theta: typeof plantedObj?.theta === "number" ? plantedObj.theta : undefined,
      goldenEstimate: typeof estimateObj?.value === "number" ? estimateObj.value : undefined,
      goldenN: typeof estimateObj?.n_used === "number" ? estimateObj.n_used : undefined,
      closedFormPower: typeof closedObj?.power === "number" ? closedObj.power : undefined,
      sensitivityPoints: points,
      bigN: typeof row.big_n === "number" ? row.big_n : undefined,
      fitSeconds: typeof row.fit_seconds === "number" ? row.fit_seconds : undefined,
      seconds: typeof row.seconds === "number" ? row.seconds : undefined,
      stoppedByTimeCap: row.stopped_by_time_cap === true,
      notes: asStrings(row.notes),
    };
  });

  const diagnosisPayload = diagnosisArtifact?.body ?? model.diagnosis;
  const downloadUrl = diagnosisArtifact
    ? fetchArtifacts.getDownloadUrl(projectId, runId, diagnosisArtifact.item.id)
    : null;

  return (
    <>
      <FlatSection
        title="Twin diagnosis"
        subtitle="Statistical power, false-positive calibration, and estimator recovery measured on synthetic twins."
        aside={
          <>
            {rows.length > 0 && (
              <span className="font-mono">
                {rows.length} {rows.length === 1 ? "hypothesis" : "hypotheses"}
              </span>
            )}
            {diagnosisArtifact && <span className="font-mono">v{diagnosisArtifact.item.version ?? 1}</span>}
            {diagnosisPayload && (
              <Button
                type="button"
                variant="outline"
                size="xs"
                onClick={() => setInspectOpen(true)}
                aria-label="Inspect diagnosis JSON"
              >
                <Maximize2 aria-hidden />
                Inspect JSON
              </Button>
            )}
          </>
        }
      >
        {rows.length ? (
          <div className="divide-y divide-border/60">
            {rows.map((row) => {
              const powerPct =
                row.power !== undefined && row.power >= 0 && row.power <= 1 ? Math.round(row.power * 100) : null;
              const fprPct = row.fpr !== undefined && row.fpr >= 0 && row.fpr <= 1 ? row.fpr * 100 : null;
              const coveragePct =
                row.coverage !== undefined && row.coverage >= 0 && row.coverage <= 1 ? row.coverage * 100 : null;
              const alphaLimit = row.alpha ?? 0.05;
              const fprCalibrated =
                row.fpr !== undefined ? row.fpr <= Math.max(alphaLimit * 1.6, alphaLimit + 0.03) : null;
              const powerTone: SoftTone =
                powerPct === null ? "neutral" : powerPct >= 80 ? "ok" : powerPct >= 60 ? "warn" : "bad";
              const powerVerdict =
                powerPct === null
                  ? null
                  : powerPct >= 80
                    ? "Well-powered"
                    : powerPct >= 60
                      ? "Borderline power"
                      : "Underpowered";

              return (
                <div key={row.id} className="flex flex-col gap-4 py-4 first:pt-1 last:pb-0">
                  {/* Hypothesis header & badges */}
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="inline-flex h-5 items-center rounded-md bg-primary px-1.5 font-mono font-semibold text-[11px] text-primary-foreground">
                        {row.id}
                      </span>
                      {row.metric && <span className="font-medium text-sm">{formatDesignLabel(row.metric)}</span>}
                      <div className="flex flex-wrap items-center gap-1.5 font-mono text-[11px] text-muted-foreground">
                        {row.alpha !== undefined && (
                          <span className="rounded bg-muted px-1.5 py-0.5">α = {row.alpha}</span>
                        )}
                        {row.sesoi !== undefined && (
                          <span className="rounded bg-muted px-1.5 py-0.5">SESOI {formatNumber(row.sesoi)}</span>
                        )}
                        {row.direction && <span className="rounded bg-muted px-1.5 py-0.5">{row.direction}</span>}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      {powerVerdict && <SoftPill tone={powerTone}>{powerVerdict}</SoftPill>}
                      {fprCalibrated !== null && (
                        <SoftPill tone={fprCalibrated ? "ok" : "warn"}>
                          {fprCalibrated ? "Null calibrated" : "Elevated Type I"}
                        </SoftPill>
                      )}
                      {row.stoppedByTimeCap && <SoftPill tone="warn">Time-capped</SoftPill>}
                    </div>
                  </div>

                  {/* 4 KPI tiles */}
                  <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
                    <div className="flex min-w-0 flex-col justify-between gap-2 rounded-lg border border-border/60 bg-muted/25 p-3">
                      <span className="text-[11px] text-muted-foreground">Statistical power</span>
                      <div>
                        <p className="font-mono font-semibold text-xl leading-none tabular-nums">
                          {powerPct !== null ? (
                            <>
                              <AnimatedNumber value={powerPct} duration={600} />%
                            </>
                          ) : row.power !== undefined ? (
                            formatNumber(row.power)
                          ) : (
                            "—"
                          )}
                        </p>
                        {powerPct !== null && (
                          <div className="mt-2">
                            <Meter
                              value={powerPct}
                              max={100}
                              tone={powerPct >= 80 ? "ok" : powerPct >= 60 ? "look" : "bad"}
                              label={`${row.id} estimated power`}
                            />
                          </div>
                        )}
                      </div>
                      <p className="font-mono text-[11px] text-muted-foreground tabular-nums">
                        {[
                          row.powerReps !== undefined ? `${row.powerReps} reps` : null,
                          row.powerMcse !== undefined && row.powerMcse > 0
                            ? `±${formatNumber(row.powerMcse * 100)}%`
                            : null,
                          row.n !== undefined ? `n = ${row.n.toLocaleString("en-US")}` : null,
                        ]
                          .filter(Boolean)
                          .join(" · ") || "Synthetic twin"}
                      </p>
                    </div>

                    <div className="flex min-w-0 flex-col justify-between gap-2 rounded-lg border border-border/60 bg-muted/25 p-3">
                      <span className="text-[11px] text-muted-foreground">False-positive rate</span>
                      <p
                        className={cn(
                          "font-mono font-semibold text-xl leading-none tabular-nums",
                          fprCalibrated === true && "text-emerald-700 dark:text-emerald-300",
                          fprCalibrated === false && "text-amber-700 dark:text-amber-300",
                        )}
                      >
                        {fprPct !== null ? `${formatNumber(fprPct)}%` : "—"}
                      </p>
                      <p className="font-mono text-[11px] text-muted-foreground tabular-nums">
                        {[
                          `Target ≤ ${formatNumber(alphaLimit * 100)}%`,
                          row.nullMcse !== undefined && row.nullMcse > 0
                            ? `±${formatNumber(row.nullMcse * 100)}%`
                            : null,
                          row.nullReps !== undefined ? `${row.nullReps} null reps` : null,
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </p>
                    </div>

                    <div className="flex min-w-0 flex-col justify-between gap-2 rounded-lg border border-border/60 bg-muted/25 p-3">
                      <span className="text-[11px] text-muted-foreground">95% CI coverage</span>
                      <p className="font-mono font-semibold text-xl leading-none tabular-nums">
                        {coveragePct !== null ? `${formatNumber(coveragePct)}%` : "—"}
                      </p>
                      <p className="font-mono text-[11px] text-muted-foreground tabular-nums">
                        {row.theta !== undefined ? `Planted θ = ${formatNumber(row.theta)}` : "Target 95%"}
                      </p>
                    </div>

                    <div className="flex min-w-0 flex-col justify-between gap-2 rounded-lg border border-border/60 bg-muted/25 p-3">
                      <span className="text-[11px] text-muted-foreground">Estimator bias</span>
                      <p className="font-mono font-semibold text-xl leading-none tabular-nums">
                        {row.bias !== undefined ? `${row.bias > 0 ? "+" : ""}${formatNumber(row.bias)}` : "—"}
                      </p>
                      <p className="font-mono text-[11px] text-muted-foreground tabular-nums">
                        {row.meanEstimate !== undefined
                          ? `Mean ${formatNumber(row.meanEstimate)}${row.biasMcse !== undefined ? ` ± ${formatNumber(row.biasMcse)}` : ""}`
                          : "Planted recovery"}
                      </p>
                    </div>
                  </div>

                  {/* SESOI power sensitivity chart */}
                  {row.sensitivityPoints.length > 0 && (
                    <div className="rounded-lg border border-border/60 bg-muted/20 p-3.5">
                      <div className="mb-2.5 flex flex-wrap items-baseline justify-between gap-2">
                        <p className="font-medium text-xs">Power sensitivity across effect sizes</p>
                        <span className="font-mono text-[11px] text-muted-foreground">80% target line</span>
                      </div>
                      <div className="flex flex-col gap-2.5">
                        {row.sensitivityPoints.map((pt) => {
                          const pct = Math.max(0, Math.min(100, Math.round(pt.power * 100)));
                          const isPlanned = Math.abs(pt.factor - 1) < 0.01;
                          const barColor = pct >= 80 ? "bg-emerald-500" : pct >= 60 ? "bg-amber-500" : "bg-rose-500";
                          return (
                            <div
                              key={pt.factor}
                              className="grid grid-cols-[minmax(0,9.5rem)_minmax(0,1fr)_3rem] items-center gap-3 text-xs"
                            >
                              <div className="min-w-0">
                                <span className={cn("font-mono", isPlanned && "font-semibold text-foreground")}>
                                  {formatNumber(pt.factor)}× SESOI
                                </span>
                                {isPlanned && (
                                  <span className="ml-1.5 rounded bg-primary/10 px-1 py-0.5 text-[10px] font-medium text-primary">
                                    plan
                                  </span>
                                )}
                                {pt.standardizedSesoi !== undefined && (
                                  <span className="block font-mono text-[10.5px] text-muted-foreground">
                                    d = {formatNumber(pt.standardizedSesoi)}
                                  </span>
                                )}
                              </div>
                              <div className="relative h-2.5 overflow-hidden rounded-full bg-muted">
                                <div
                                  className={cn("h-full rounded-full transition-all", barColor)}
                                  style={{ width: `${pct}%` }}
                                />
                                <span
                                  aria-hidden
                                  className="pointer-events-none absolute inset-y-0 left-[80%] w-px bg-foreground/35"
                                />
                              </div>
                              <span className="text-right font-mono font-medium tabular-nums">{pct}%</span>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* Reproducibility digest & simulation metadata */}
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 rounded-lg bg-muted/30 px-3 py-2 font-mono text-[11px] text-muted-foreground tabular-nums">
                    {row.goldenEstimate !== undefined && (
                      <span>
                        Null twin digest:{" "}
                        <b className="font-medium text-foreground">{formatNumber(row.goldenEstimate)}</b>
                        {row.goldenN !== undefined ? ` (n = ${row.goldenN.toLocaleString("en-US")})` : ""}
                      </span>
                    )}
                    {row.closedFormPower !== undefined && (
                      <span>Closed-form power: {formatNumber(row.closedFormPower * 100)}%</span>
                    )}
                    {row.bigN !== undefined && <span>Big twin: {row.bigN.toLocaleString("en-US")} rows</span>}
                    {row.fitSeconds !== undefined && <span>Fit: {formatNumber(row.fitSeconds)}s</span>}
                    {row.seconds !== undefined && <span>Total: {formatNumber(row.seconds)}s</span>}
                  </div>

                  {row.notes.length > 0 && (
                    <Collapsible className="border-border/50 border-t pt-2">
                      <CollapsibleTrigger className="group flex items-center gap-1.5 font-medium text-muted-foreground text-xs outline-none hover:text-foreground">
                        <ChevronRight className="size-3.5 transition-transform group-data-[state=open]:rotate-90" />
                        Simulation notes ({row.notes.length})
                      </CollapsibleTrigger>
                      <CollapsibleContent className="pt-2">
                        <ul className="list-disc space-y-1 pl-5 text-muted-foreground text-xs leading-relaxed">
                          {row.notes.map((note, idx) => (
                            <li key={idx}>{note}</li>
                          ))}
                        </ul>
                      </CollapsibleContent>
                    </Collapsible>
                  )}
                </div>
              );
            })}
          </div>
        ) : (
          <p className="text-muted-foreground text-sm">
            A diagnosis artifact is present, though it contains no per-hypothesis values.
          </p>
        )}

        {downloadUrl && (
          <div className="mt-3 border-border/50 border-t pt-3">
            <a
              className="inline-flex items-center gap-1 font-medium text-muted-foreground text-xs underline-offset-4 hover:text-foreground hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              href={downloadUrl}
              download
            >
              Download diagnosis JSON <ArrowUpRight className="size-3" aria-hidden />
            </a>
          </div>
        )}
      </FlatSection>

      {diagnosisPayload && (
        <Dialog open={inspectOpen} onOpenChange={setInspectOpen}>
          <DialogContent className="flex max-h-[88vh] w-[min(94vw,68rem)] flex-col gap-0 overflow-hidden p-0 sm:max-w-5xl">
            <DialogHeader className="shrink-0 border-b px-5 py-4 pr-12 sm:px-6">
              <div className="flex flex-wrap items-center gap-2">
                <DialogTitle>Design diagnosis</DialogTitle>
                <SoftPill tone="neutral">JSON artifact</SoftPill>
                {diagnosisArtifact && (
                  <span className="font-mono text-muted-foreground text-xs">
                    v{diagnosisArtifact.item.version ?? 1}
                  </span>
                )}
              </div>
              <DialogDescription className="sr-only">
                Structured and raw JSON view of the design diagnosis artifact.
              </DialogDescription>
            </DialogHeader>
            <div className="min-h-0 flex-1 overflow-y-auto px-5 py-5 sm:px-6">
              <JsonArtifactViewer value={diagnosisPayload} />
            </div>
            <DialogFooter className="mx-0 mb-0 shrink-0 flex-row items-center justify-between border-t bg-muted/40 px-5 py-3 sm:justify-between sm:px-6">
              {downloadUrl ? (
                <a
                  className="inline-flex items-center gap-1 font-medium text-muted-foreground text-xs underline-offset-4 hover:text-foreground hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  href={downloadUrl}
                  download
                >
                  Download original <ArrowUpRight className="size-3" aria-hidden />
                </a>
              ) : (
                <span />
              )}
              <Button type="button" variant="outline" size="sm" onClick={() => setInspectOpen(false)}>
                Close
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </>
  );
}

function PublishedArtifact({
  model,
  projectId,
  runId,
  schema,
  hideDownload = false,
}: {
  model: ExperimentDesignModel;
  projectId: string;
  runId: string;
  schema: string;
  hideDownload?: boolean;
}) {
  const artifact = model.documents.find((item) => item.item.schema_id === schema);
  if (!artifact) return null;
  return <ArtifactSection artifact={artifact} projectId={projectId} runId={runId} hideDownload={hideDownload} />;
}

function ArtifactSection({
  artifact,
  projectId,
  runId,
  hideDownload = false,
  embedded = false,
}: {
  artifact: ExperimentDesignArtifact;
  projectId: string;
  runId: string;
  hideDownload?: boolean;
  embedded?: boolean;
}) {
  const [expanded, setExpanded] = useState(false);
  const markdown = typeof artifact.text === "string";
  const title = artifactLabel(artifact.item.schema_id);
  const canExpand = !artifact.unavailable && (Boolean(markdown && artifact.text) || Boolean(artifact.body));
  const downloadUrl = fetchArtifacts.getDownloadUrl(projectId, runId, artifact.item.id);

  const expandButton = canExpand ? (
    <Button type="button" variant="outline" size="xs" onClick={() => setExpanded(true)} aria-label={`Expand ${title}`}>
      <Maximize2 aria-hidden />
      Expand
    </Button>
  ) : null;

  const content = (
    <>
      {artifact.unavailable ? (
        <ArtifactUnavailable />
      ) : markdown && artifact.text ? (
        <div className="min-w-0 max-h-[68vh] overflow-y-auto rounded-lg bg-muted/25 px-5 py-4 font-serif text-[15px] leading-[1.72]">
          <ArtifactMarkdown source={artifact.text} truncated={false} />
        </div>
      ) : artifact.pending ? (
        <PendingLines lines={3} />
      ) : artifact.body ? (
        <JsonArtifactViewer value={artifact.body} />
      ) : (
        <p className="text-muted-foreground text-sm">The artifact is listed, though its content is not available.</p>
      )}
      {(!hideDownload || (embedded && canExpand)) && (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
          {!hideDownload ? (
            <a
              className="inline-flex items-center gap-1 font-medium text-muted-foreground text-xs underline-offset-4 hover:text-foreground hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              href={downloadUrl}
              download
            >
              Download original <ArrowUpRight className="size-3" aria-hidden />
            </a>
          ) : (
            <span />
          )}
          {embedded && expandButton}
        </div>
      )}
    </>
  );

  const zoomDialog = canExpand ? (
    <Dialog open={expanded} onOpenChange={setExpanded}>
      <DialogContent className="flex max-h-[88vh] w-[min(94vw,68rem)] flex-col gap-0 overflow-hidden p-0 sm:max-w-5xl">
        <DialogHeader className="shrink-0 border-b px-5 py-4 pr-12 sm:px-6">
          <div className="flex flex-wrap items-center gap-2">
            <DialogTitle>{title}</DialogTitle>
            <SoftPill tone={artifact.item.primary ? "live" : "neutral"}>
              {artifact.item.primary ? "Primary" : "Published"}
            </SoftPill>
            <span className="font-mono text-muted-foreground text-xs">v{artifact.item.version ?? 1}</span>
          </div>
          <DialogDescription className="sr-only">Full view of {title} artifact.</DialogDescription>
        </DialogHeader>

        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-5 sm:px-8 sm:py-6">
          {markdown && artifact.text ? (
            <div className="min-w-0 font-serif text-[15.5px] leading-[1.78]">
              <ArtifactMarkdown source={artifact.text} truncated={false} />
            </div>
          ) : artifact.body ? (
            <JsonArtifactViewer value={artifact.body} />
          ) : null}
        </div>

        <DialogFooter className="mx-0 mb-0 shrink-0 flex-row items-center justify-between border-t bg-muted/40 px-5 py-3 sm:justify-between sm:px-6">
          {!hideDownload ? (
            <a
              className="inline-flex items-center gap-1 font-medium text-muted-foreground text-xs underline-offset-4 hover:text-foreground hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              href={downloadUrl}
              download
            >
              Download original <ArrowUpRight className="size-3" aria-hidden />
            </a>
          ) : (
            <span />
          )}
          <Button type="button" variant="outline" size="sm" onClick={() => setExpanded(false)}>
            Close
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  ) : null;

  if (embedded) {
    return (
      <div className="min-w-0">
        {content}
        {zoomDialog}
      </div>
    );
  }

  return (
    <>
      <FlatSection
        title={title}
        aside={
          <>
            <SoftPill tone={artifact.item.primary ? "live" : "neutral"}>
              {artifact.item.primary ? "Primary" : "Published"}
            </SoftPill>
            <span className="font-mono">v{artifact.item.version ?? 1}</span>
            {expandButton}
          </>
        }
      >
        {content}
      </FlatSection>
      {zoomDialog}
    </>
  );
}

function FlatField({
  label,
  value,
  pending = false,
  mono = false,
}: {
  label: string;
  value: string;
  pending?: boolean;
  mono?: boolean;
}) {
  return (
    <div className="min-w-0">
      <p className="text-[11px] text-muted-foreground">{label}</p>
      {value ? (
        <p className={cn("mt-0.5 break-words text-sm", mono && "font-mono text-xs")}>{value}</p>
      ) : pending ? (
        <Bone active className="mt-1.5 w-24" />
      ) : (
        <p className="mt-0.5 text-muted-foreground text-xs">Not stated yet</p>
      )}
    </div>
  );
}

function PendingStream({ label, active }: { label: string; active: boolean }) {
  return (
    <div role="status" aria-label={label} className="flex min-w-0 flex-col gap-3 rounded-xl bg-muted/35 p-4">
      <div className="flex items-center gap-2 text-muted-foreground text-xs">
        <span aria-hidden className="size-2 shrink-0 rounded-full bg-indigo-500 motion-safe:animate-pulse" />
        <span>{label}</span>
      </div>
      <RunningBar active={active} accent="indigo" />
      <PendingLines lines={3} />
    </div>
  );
}

function ArtifactUnavailable() {
  return (
    <p className="rounded-lg bg-muted/40 px-3.5 py-2.5 text-muted-foreground text-sm">
      This artifact’s content could not be loaded. Other attempt evidence remains available.
    </p>
  );
}

function viewEvidence(model: ExperimentDesignModel, view: ExperimentDesignViewKey) {
  const checkPassed = (key: string) =>
    model.checks.some((check) => check.key === key && check.state.toLowerCase() === "green");

  switch (view) {
    case "read-inputs":
      return model.inputs.length > 0 || model.liveViews.includes(view);
    case "define-estimands":
      return model.tests.length > 0 || checkPassed("estimands");
    case "build-plan":
      return (
        model.tests.length > 0 ||
        model.documents.some((item) => item.item.schema_id === EXPERIMENT_DESIGN_SCHEMAS.planDocument) ||
        checkPassed("programs")
      );
    case "validate-design":
      return model.progress.length > 0 || Boolean(model.diagnosis);
    case "review-plan":
      return Boolean(model.findings);
    case "lock-handoff":
      return model.isLocked || model.documents.some((item) => item.item.schema_id === EXPERIMENT_DESIGN_SCHEMAS.lock);
  }
}

function latestAffectedEvent(events: PipelineEnvelope[], view: ExperimentDesignViewKey) {
  const relevant = events.filter((event) => {
    if (event.type === "experiment_design.live.view") {
      return getText(event.payload.view) === view;
    }
    const key = getText(event.payload.key);
    const action = getText(event.payload.action) ?? "";
    if (view === "define-estimands") {
      return (
        (event.type === "experiment_design.item" && key === "estimands") ||
        (event.type === "experiment_design.action" && /estimand|contrast|outcome|exposure/i.test(action))
      );
    }
    if (view === "build-plan") {
      return (
        (event.type === "experiment_design.item" && key === "programs") ||
        (event.type === "experiment_design.action" && /program|design_choice|family|comparison/i.test(action))
      );
    }
    if (view === "validate-design") {
      return (
        (event.type === "experiment_design.progress" && event.payload.phase === "power") ||
        (event.type === "experiment_design.item" && ["estimands", "programs"].includes(key ?? ""))
      );
    }
    if (view === "review-plan") {
      return event.type === "review.completed";
    }
    if (view === "lock-handoff") {
      return event.type === "experiment_design.item" && key === "lock";
    }
    return false;
  });
  return relevant.at(-1) ?? null;
}

function hypothesisIdFromEvent(event: PipelineEnvelope, model: ExperimentDesignModel) {
  const explicit = getText(event.payload.hypothesis_id) ?? getText(event.payload.hid);
  if (explicit) return explicit;
  const candidates = new Set([
    ...model.tests.flatMap((test) => test.hypotheses),
    ...asRecords(model.inputs.find((item) => item.item.schema_id === "hypothesis.set/v1")?.body?.hypotheses).flatMap(
      (hypothesis) => getText(hypothesis.id) ?? [],
    ),
  ]);
  const evidence = [event.summary, event.payload.reason, event.payload.key, event.payload.value]
    .map((value) => (typeof value === "string" ? value : ""))
    .join(" ");
  return (
    [...candidates].find((id) =>
      new RegExp(`(?:^|[^A-Za-z0-9])${escapeRegExp(id)}(?:$|[^A-Za-z0-9])`).test(evidence),
    ) ?? null
  );
}

function escapeRegExp(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function testMatchesHypothesis(test: ExperimentDesignModel["tests"][number], hypothesisId: string) {
  return test.hypotheses.includes(hypothesisId) || test.id === hypothesisId;
}

function toSlug(value: string) {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

function checkSoftTone(value: string): SoftTone {
  switch (value.toLowerCase()) {
    case "green":
      return "ok";
    case "red":
      return "bad";
    case "amber":
    case "needs_you":
      return "warn";
    default:
      return "neutral";
  }
}

function checkLabel(value: string) {
  switch (value.toLowerCase()) {
    case "green":
      return "Passed";
    case "red":
      return "Needs work";
    case "amber":
      return "Review needed";
    case "needs_you":
      return "Needs you";
    case "not_applicable":
      return "Not applicable";
    default:
      return formatDesignLabel(value);
  }
}

function formatNumber(value: number) {
  return new Intl.NumberFormat("en-US", { maximumSignificantDigits: 4 }).format(value);
}

function formatTimestamp(value: string) {
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? new Date(parsed).toLocaleString() : value;
}

function asRecords(value: unknown): JsonRecord[] {
  return Array.isArray(value) ? value.map(asRecord).filter((item): item is JsonRecord => Boolean(item)) : [];
}

function asStrings(value: unknown): string[] {
  return Array.isArray(value)
    ? value.flatMap((item) => (typeof item === "string" && item.trim() ? [item.trim()] : []))
    : [];
}

function getText(value: unknown): string | null {
  if (typeof value === "string" && value.trim()) return value.trim();
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  return null;
}

function listValue(value: unknown, fallback = "Not stated in the recorded plan"): string {
  return Array.isArray(value)
    ? value.map(getText).filter(Boolean).join(", ") || fallback
    : (getText(value) ?? fallback);
}

function record(value: unknown) {
  return asRecord(value);
}
