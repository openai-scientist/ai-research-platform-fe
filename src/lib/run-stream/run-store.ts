import { toast } from "sonner";
import { create } from "zustand";

import { fetchRuns, type RunItem, runProblem, runTitle } from "@/lib/api/services/fetch-runs";
import { isActiveRun } from "@/lib/research-workspace";
import { ApiError } from "@/types/api";
import { RunStatus } from "@/types/enums";

import { ApiRun } from "./api-run";
import type { GateAnswer, ReviewMode, RunCommands, RunEvent, RunInput } from "./contract";
import { applyDatasetEvent, type DatasetMode, type DatasetState, emptyDataset } from "./dataset-model";
import type { DatasetPacingSpeed, DatasetPacingState } from "./dataset-pacer";
import type { RunPacingSpeed, RunPacingState } from "./pacer";
import type { PipelineEnvelope } from "./pipeline-adapter";
import { applyRunEvent } from "./reducer";
import { initialRunState, type RunState } from "./run-state";

/** Active work duration and review findings folded from raw pipeline events for one of the 5 pipeline stages. */
export interface PipelineStageMetrics {
  workedMs: number;
  lastActiveTs?: number;
  stageRunId?: string;
  waiting?: boolean;
  lastSeq: number;
  findingsTotal?: number;
  blocking?: number;
  major?: number;
  minor?: number;
  reviewPassed?: boolean;
}

/** A run on the backend, followed through its events. */
export interface RunSession {
  runId: string;
  projectId: string;
  /** Short label shown in the UI, such as `RUN-3F9C`. */
  label: string;
  /** A pipeline run with engine-backed stages. */
  pipeline: boolean;
  platformStatus?: RunStatus;
  platformStatusSeq?: number;
  currentStageKey?: string;
  pipelineStages?: Readonly<Record<string, string>>;
  /** Active work time and review findings per pipeline stage (`dataset`, `hypothesis`, `experiment_design`, `execution`, `writing`). */
  pipelineStageMetrics?: Readonly<Record<string, PipelineStageMetrics>>;
  /** Researcher-facing Experiment Design milestones from the same raw run stream. */
  pipelineEvents?: readonly PipelineEnvelope[];
  pipelinePaused?: boolean;
  interactionMode?: DatasetMode;
  dataset?: DatasetState;
  datasetStream?: "loading" | "ready" | "unavailable";
  datasetPacing?: DatasetPacingState;
  runPacing?: RunPacingState;
  /** When the run was created, ISO 8601. */
  createdAt: string;
  /** The member who started the run. */
  startedBy?: string;
  /** Has taken in a live event. Until then its events are history, such as a reload replaying how it ended. */
  followed?: boolean;
  state: RunState;
}

interface RunStudioState {
  sessions: Record<string, RunSession>;
  /** The run each project is working on, if any. A project works on one run at a time. */
  activeRun: Record<string, string>;
  /** Run whose workspace is open, and the element it opened from. */
  openRunId: string | null;
  openFrom: DOMRect | null;
  /** Writing run open in the writing studio (it has its own studio, not the workspace). */
  writingRunId: string | null;
  /** Starts a run and makes it the project's run. Resolves to the run to open, or null when none started. */
  startRun(projectId: string, mode: ReviewMode, input: RunInput): Promise<string | null>;
  /** Shows a run from the backend. `active` makes it the project's run; otherwise it can only be opened. */
  attachRun(projectId: string, run: RunItem, active: boolean, options?: { paceInitialDataset?: boolean }): void;
  /** Resolves to false when the answer was not recorded. */
  answerGate(runId: string, gateId: string, answer: GateAnswer): Promise<boolean>;
  pause(runId: string): void;
  resume(runId: string): void;
  /** Follows a run's live events again, after it was started again from an end (a rerun, a budget raise). */
  follow(runId: string): void;
  flushDatasetPacing(runId: string): void;
  setDatasetPacingPaused(runId: string, paused: boolean): void;
  setDatasetPacingSpeed(runId: string, speed: DatasetPacingSpeed): void;
  flushRunPacing(runId: string): void;
  setRunPacingPaused(runId: string, paused: boolean): void;
  setRunPacingSpeed(runId: string, speed: RunPacingSpeed): void;
  openWorkspace(runId: string, from?: Element | null): void;
  closeWorkspace(): void;
}

export interface Stream extends RunCommands {
  dispose(): void;
  follow?(): void;
  flushDatasetPacing?(): void;
  setDatasetPacingPaused?(paused: boolean): void;
  setDatasetPacingSpeed?(speed: DatasetPacingSpeed): void;
  flushRunPacing?(): void;
  setRunPacingPaused?(paused: boolean): void;
  setRunPacingSpeed?(speed: RunPacingSpeed): void;
}

const labelOf = (runId: string) => `RUN-${runId.slice(0, 4).toUpperCase()}`;

const DESIGN_ACTIVITY_EVENTS = new Set([
  "stage.status_changed",
  "run.status",
  "run.cancelled",
  "run.gate_opened",
  "run.gate_closed",
  "decision.recorded",
  "experiment_design.item",
  "experiment_design.progress",
  "experiment_design.live.view",
  "experiment_design.agent.call",
  "experiment_design.agent.turn",
  "experiment_design.agent.tool",
  "experiment_design.agent.tool.failed",
  "experiment_design.agent.done",
  "artifact.delivered",
  "review.completed",
]);

function isDesignActivityEvent(event: PipelineEnvelope) {
  if (event.type === "run.cancelled") return true;
  if (event.type === "run.status") {
    return ["completed", "failed", "stopped", "budget_exceeded"].includes(
      String(event.payload.status ?? "").toLowerCase(),
    );
  }
  const isDesignStage = event.stage_key === "experiment_design" || event.type.startsWith("experiment_design.");
  if (!isDesignStage || !DESIGN_ACTIVITY_EVENTS.has(event.type)) return false;
  if (event.type !== "artifact.delivered") return true;
  return [
    "experiment_design.plan/v1",
    "experiment_design.lock/v1",
    "experiment_design.experiment_index/v2",
    "experiment_design.design_diagnosis/v1",
    "experiment_design.decisions/v1",
    "review.findings/v1",
    "stage.story/v1",
  ].includes(String(event.payload.schema ?? event.payload.schema_id ?? ""));
}

function designActivityEvent(event: PipelineEnvelope): PipelineEnvelope {
  let payload: Record<string, unknown>;
  switch (event.type) {
    case "stage.status_changed":
    case "run.status":
      payload = { status: event.payload.status };
      break;
    case "run.gate_opened":
      payload = compactPayload({
        gate_id: safeString(event.payload.gate_id),
        kind: safeString(event.payload.kind),
        action: safeString(event.payload.action),
        header: safeString(event.payload.header),
        prompt: safeString(event.payload.prompt),
        options: Array.isArray(event.payload.options)
          ? event.payload.options.flatMap((option) => {
              if (!option || typeof option !== "object" || Array.isArray(option)) return [];
              const row = option as Record<string, unknown>;
              return typeof row.option_id === "string" && typeof row.label === "string"
                ? [{ option_id: row.option_id, label: row.label }]
                : [];
            })
          : [],
      });
      break;
    case "run.gate_closed":
      payload = compactPayload({
        gate_id: safeString(event.payload.gate_id),
        action: safeString(event.payload.action),
        actor: safeString(event.payload.actor),
      });
      break;
    case "decision.recorded":
      payload = {
        action: event.payload.action,
        gate_id: event.payload.gate_id,
        option_id: event.payload.option_id,
        // the researcher's own words with the answer, shown back beside the question
        text: event.payload.text,
      };
      break;
    case "experiment_design.item":
      payload = compactPayload({
        key: safeString(event.payload.key),
        state: safeString(event.payload.state),
        reason: safeString(event.payload.reason),
      });
      break;
    case "experiment_design.progress":
    case "experiment_design.live.view":
    case "experiment_design.agent.call":
    case "experiment_design.agent.turn":
    case "experiment_design.agent.tool":
    case "experiment_design.agent.tool.failed":
    case "experiment_design.agent.done":
      payload = event.payload;
      break;
    case "artifact.delivered":
      payload = { schema: event.payload.schema ?? event.payload.schema_id };
      break;
    case "review.completed":
      payload = { passed: event.payload.passed, round: event.payload.round };
      break;
    default:
      payload = {};
  }
  return {
    seq: event.seq,
    run_id: event.run_id,
    ts: event.ts,
    type: event.type,
    payload,
    ...(event.stage_key ? { stage_key: event.stage_key } : {}),
    ...(event.stage_run_id ? { stage_run_id: event.stage_run_id } : {}),
    ...(event.step_key ? { step_key: event.step_key } : {}),
    ...(event.phase ? { phase: event.phase } : {}),
    ...(event.actor ? { actor: event.actor } : {}),
    ...(event.summary ? { summary: event.summary } : {}),
  };
}

const EXECUTION_ACTIVITY_EVENTS = new Set([
  "stage.status_changed",
  "run.gate_opened",
  "run.gate_closed",
  "decision.recorded",
  "attention.required",
  "artifact.delivered",
  "execution.progress",
  "execution.unsealed",
  "execution.exploration.node_added",
  "execution.live.view",
  "execution.item",
  "execution.receipt",
  "execution.agent.call",
  "execution.agent.turn",
  "execution.agent.tool",
  "execution.agent.tool.failed",
  "execution.agent.done",
]);

function isExecutionActivityEvent(event: PipelineEnvelope) {
  const isExecutionStage = event.stage_key === "execution" || event.type.startsWith("execution.");
  if (!isExecutionStage || !EXECUTION_ACTIVITY_EVENTS.has(event.type)) return false;
  if (event.type !== "artifact.delivered") return true;
  return [
    "execution.bundle/v1",
    "evidence.records/v1",
    "execution.results/v1",
    "execution.finding_markdown/v1",
    "execution.research_tree/v1",
  ].includes(String(event.payload.schema ?? event.payload.schema_id ?? ""));
}

function safeString(value: unknown) {
  return typeof value === "string" ? value : undefined;
}

function safeNumber(value: unknown) {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

function compactPayload(values: Record<string, unknown>) {
  return Object.fromEntries(Object.entries(values).filter(([, value]) => value !== undefined));
}

function executionActivityEvent(event: PipelineEnvelope): PipelineEnvelope {
  const payload = event.payload;
  let safePayload: Record<string, unknown>;
  switch (event.type) {
    case "stage.status_changed":
      safePayload = compactPayload({ status: safeString(payload.status) });
      break;
    case "run.gate_opened":
      safePayload = compactPayload({
        gate_id: safeString(payload.gate_id),
        kind: safeString(payload.kind),
        action: safeString(payload.action),
        header: safeString(payload.header),
        prompt: safeString(payload.prompt),
        options: Array.isArray(payload.options)
          ? payload.options.flatMap((option) => {
              if (!option || typeof option !== "object" || Array.isArray(option)) return [];
              const row = option as Record<string, unknown>;
              const optionId = safeString(row.option_id);
              const label = safeString(row.label);
              return optionId && label ? [{ option_id: optionId, label }] : [];
            })
          : undefined,
      });
      break;
    case "run.gate_closed":
      safePayload = compactPayload({
        gate_id: safeString(payload.gate_id),
        action: safeString(payload.action),
        actor: safeString(payload.actor),
      });
      break;
    case "decision.recorded":
      safePayload = compactPayload({
        action: safeString(payload.action),
        gate_id: safeString(payload.gate_id),
        option_id: safeString(payload.option_id),
        text: safeString(payload.text),
      });
      break;
    case "attention.required":
      // a stage outcome that names where to send the stage back, with the sentence that says why
      safePayload = compactPayload({
        stage_run_id: safeString(payload.stage_run_id),
        kind: safeString(payload.kind),
        reason: safeString(payload.reason),
        text: safeString(payload.text),
        target_stage_key: safeString(payload.target_stage_key),
      });
      break;
    case "artifact.delivered":
      safePayload = compactPayload({
        schema: safeString(payload.schema ?? payload.schema_id),
        version: safeNumber(payload.version),
        primary: typeof payload.primary === "boolean" ? payload.primary : undefined,
      });
      break;
    case "execution.progress":
      safePayload = compactPayload({
        phase: safeString(payload.phase),
        place: safeNumber(payload.place),
        total: safeNumber(payload.total),
        entry_id: safeString(payload.entry_id),
        hypothesis_id: safeString(payload.hypothesis_id),
        kind: safeString(payload.kind),
      });
      break;
    case "execution.unsealed":
      safePayload = compactPayload({
        sealed_results: safeNumber(payload.sealed_results),
        posted_results: safeNumber(payload.posted_results),
        lock_id: safeString(payload.lock_id),
        spec_hash: safeString(payload.spec_hash),
      });
      break;
    case "execution.exploration.node_added": {
      const rawEstimate = payload.estimate;
      const estimate =
        rawEstimate && typeof rawEstimate === "object" && !Array.isArray(rawEstimate)
          ? (rawEstimate as Record<string, unknown>)
          : {};
      const safeEstimate = compactPayload({
        value: safeNumber(estimate.value),
        ci_low: safeNumber(estimate.ci_low),
        ci_high: safeNumber(estimate.ci_high),
        n_used: safeNumber(estimate.n_used),
        metric: safeString(estimate.metric),
      });
      const rawQuantity = payload.quantity;
      const quantity =
        rawQuantity && typeof rawQuantity === "object" && !Array.isArray(rawQuantity)
          ? (rawQuantity as Record<string, unknown>)
          : {};
      // What the try estimates and how: the agent's words, the computing kind, the adjusted columns and the code.
      const safeQuantity = compactPayload({
        stated: safeString(quantity.stated),
        kind: safeString(quantity.kind),
        metric: safeString(quantity.metric),
        returned_expression: safeString(quantity.returned_expression),
        program: safeString(quantity.program),
        frame_columns: Array.isArray(quantity.frame_columns)
          ? quantity.frame_columns.filter((column): column is string => typeof column === "string")
          : undefined,
        adjusted_for: Array.isArray(quantity.adjusted_for)
          ? quantity.adjusted_for.filter((column): column is string => typeof column === "string")
          : undefined,
      });
      safePayload = compactPayload({
        node_id: safeString(payload.node_id),
        parent_id: safeString(payload.parent_id),
        stage: safeString(payload.stage),
        kind: safeString(payload.kind),
        hypothesis_id: safeString(payload.hypothesis_id),
        status: safeString(payload.status),
        line: safeString(payload.line),
        estimate: Object.keys(safeEstimate).length ? safeEstimate : undefined,
        p_raw: safeNumber(payload.p_raw),
        p_bh: safeNumber(payload.p_bh),
        error: safeString(payload.error),
        quantity: Object.keys(safeQuantity).length ? safeQuantity : undefined,
      });
      break;
    }
    case "execution.live.view":
    case "execution.item":
    case "execution.receipt":
    case "execution.agent.call":
    case "execution.agent.turn":
    case "execution.agent.tool":
    case "execution.agent.tool.failed":
    case "execution.agent.done":
      safePayload = payload;
      break;
    default:
      safePayload = {};
  }
  return {
    seq: event.seq,
    run_id: event.run_id,
    ts: event.ts,
    type: event.type,
    payload: safePayload,
    stage_key: "execution",
    ...(event.stage_run_id ? { stage_run_id: event.stage_run_id } : {}),
    ...(event.step_key ? { step_key: event.step_key } : {}),
    ...(event.phase ? { phase: event.phase } : {}),
    ...(event.class ? { class: event.class } : {}),
    ...(event.iteration !== undefined ? { iteration: event.iteration } : {}),
    ...(event.actor ? { actor: event.actor } : {}),
    ...(event.summary ? { summary: event.summary } : {}),
  };
}

const PIPELINE_STAGE_KEYS = new Set(["dataset", "hypothesis", "experiment_design", "execution", "writing"]);
const WAITING_STAGE_STATUSES = new Set(["AWAITING_REVIEW", "PAUSED"]);
const TERMINAL_STAGE_STATUSES = new Set(["COMPLETED", "ACCEPTED", "FAILED", "STOPPED", "SUPERSEDED", "GAP"]);
const RUN_PAUSE_STATUSES = new Set(["paused", "awaiting_review", "stopped", "failed", "completed", "budget_exceeded"]);
/** Ignore single inter-event silences longer than 30 minutes (e.g. untracked pauses, restarts, or overnight waits). */
const MAX_ACTIVE_STEP_GAP_MS = 30 * 60_000;

function foldPipelineStageMetrics(
  existing: Readonly<Record<string, PipelineStageMetrics>> | undefined,
  events: readonly PipelineEnvelope[],
): Readonly<Record<string, PipelineStageMetrics>> | undefined {
  let next: Record<string, PipelineStageMetrics> | null = null;

  for (const event of events) {
    // Run-level pauses or stops apply to whichever stage was running, even when `stage_key` is omitted.
    if (
      event.type === "run.cancelled" ||
      (event.type === "run.status" && RUN_PAUSE_STATUSES.has(String(event.payload.status ?? "").toLowerCase()))
    ) {
      const source = next ?? existing;
      if (source) {
        const isWaiting = ["paused", "awaiting_review"].includes(String(event.payload.status ?? "").toLowerCase());
        for (const [key, entry] of Object.entries(source)) {
          if (entry.lastActiveTs !== undefined || (isWaiting && !entry.waiting)) {
            next ??= { ...existing };
            next[key] = { ...entry, waiting: isWaiting, lastActiveTs: undefined };
          }
        }
      }
      continue;
    }

    const stageKey = event.stage_key;
    if (!stageKey || !PIPELINE_STAGE_KEYS.has(stageKey)) continue;
    const prev = (next ?? existing)?.[stageKey];
    if (prev && event.seq <= prev.lastSeq) continue;

    const current: PipelineStageMetrics = prev ? { ...prev } : { workedMs: 0, lastSeq: 0 };
    current.lastSeq = event.seq;

    const ts = Date.parse(event.ts);
    const sameAttempt = !event.stage_run_id || !current.stageRunId || event.stage_run_id === current.stageRunId;
    if (event.stage_run_id) current.stageRunId = event.stage_run_id;

    if (Number.isFinite(ts)) {
      if (sameAttempt && current.lastActiveTs !== undefined && !current.waiting) {
        const delta = ts - current.lastActiveTs;
        if (delta > 0 && delta <= MAX_ACTIVE_STEP_GAP_MS) {
          current.workedMs += delta;
        }
      }

      if (
        event.type === "run.gate_opened" ||
        event.type === "pi.consultation_opened" ||
        event.type === "run.published" ||
        event.type === "stage.healing"
      ) {
        current.waiting = true;
        current.lastActiveTs = undefined;
      } else if (event.type === "run.gate_closed" || event.type === "decision.recorded") {
        current.waiting = false;
        current.lastActiveTs = ts;
      } else if (event.type === "stage.status_changed") {
        const status = safeString(event.payload.status);
        if (status && WAITING_STAGE_STATUSES.has(status)) {
          current.waiting = true;
          current.lastActiveTs = undefined;
        } else if (status && TERMINAL_STAGE_STATUSES.has(status)) {
          current.waiting = false;
          current.lastActiveTs = undefined;
        } else if (status === "RUNNING") {
          current.waiting = false;
          current.lastActiveTs = ts;
        }
      } else if (!sameAttempt) {
        current.waiting = false;
        current.lastActiveTs = ts;
      } else if (!current.waiting) {
        current.lastActiveTs = ts;
      }
    }

    if (event.type === "dataset.review") {
      const findings = safeNumber(event.payload.findings);
      const blocking = safeNumber(event.payload.blocking);
      if (findings !== undefined) current.findingsTotal = findings;
      if (blocking !== undefined) current.blocking = blocking;
    } else if (event.type === "review.completed") {
      if (typeof event.payload.passed === "boolean") current.reviewPassed = event.payload.passed;
      const findings = safeNumber(event.payload.findings);
      const blocking = safeNumber(event.payload.blocking);
      const major = safeNumber(event.payload.major);
      const minor = safeNumber(event.payload.minor);
      if (findings !== undefined) current.findingsTotal = findings;
      if (blocking !== undefined) current.blocking = blocking;
      if (major !== undefined) current.major = major;
      if (minor !== undefined) current.minor = minor;
    } else if (event.type === "review.finding" || event.type.endsWith(".review.finding")) {
      const severity = safeString(event.payload.severity)?.toLowerCase();
      if (severity === "blocking") current.blocking = (current.blocking ?? 0) + 1;
      else if (severity === "major") current.major = (current.major ?? 0) + 1;
      else current.minor = (current.minor ?? 0) + 1;
    }

    next ??= { ...existing };
    next[stageKey] = current;
  }

  return next ?? existing;
}

// Live streams sit outside React state; only the folded state goes into the store.
const streams = new Map<string, Stream>();
const queue = new Map<string, RunEvent[]>();
const followed = new Set<string>();
let frame = 0;

const workspaceKey = (projectId: string) => `run-studio:open:${projectId}`;

export function readOpenWorkspace(projectId: string): string | null {
  try {
    return sessionStorage.getItem(workspaceKey(projectId));
  } catch {
    return null;
  }
}

function rememberOpenWorkspace(projectId: string, runId: string | null) {
  try {
    if (runId) sessionStorage.setItem(workspaceKey(projectId), runId);
    else sessionStorage.removeItem(workspaceKey(projectId));
  } catch {
    // The workspace can still open when browser storage is unavailable.
  }
}

export const useRunStudio = create<RunStudioState>()((set, get) => {
  // Many events can arrive within one frame (streamed text, a replayed run); fold them in one update.
  const flush = () => {
    frame = 0;
    const pending = [...queue.entries()];
    const live = new Set(followed);
    queue.clear();
    followed.clear();
    set((store) => {
      const sessions = { ...store.sessions };
      for (const [runId, events] of pending) {
        const session = sessions[runId];
        if (!session) continue;
        sessions[runId] = {
          ...session,
          ...(live.has(runId) ? { followed: true } : {}),
          state: events.reduce(applyRunEvent, session.state),
        };
      }
      return { sessions };
    });
  };
  const receive = (event: RunEvent, live: boolean) => {
    if (live) followed.add(event.run_id);
    const list = queue.get(event.run_id) ?? [];
    list.push(event);
    queue.set(event.run_id, list);
    if (!frame)
      frame =
        typeof requestAnimationFrame === "function"
          ? requestAnimationFrame(flush)
          : (setTimeout(flush, 16) as unknown as number);
  };
  // Adds a session. As the project's run, it replaces the one before it.
  const track = (session: RunSession, stream: Stream, active: boolean) => {
    const { projectId, runId } = session;
    const previous = active ? get().activeRun[projectId] : undefined;
    const replaced = previous && previous !== runId && previous !== get().openRunId ? previous : undefined;
    if (replaced) {
      streams.get(replaced)?.dispose();
      streams.delete(replaced);
    }
    streams.set(runId, stream);
    set((store) => {
      const { [replaced ?? ""]: _gone, ...sessions } = store.sessions;
      return {
        sessions: { ...sessions, [runId]: session },
        activeRun: active ? { ...store.activeRun, [projectId]: runId } : store.activeRun,
      };
    });
  };

  return {
    sessions: {},
    activeRun: {},
    openRunId: null,
    openFrom: null,
    writingRunId: null,
    async startRun(projectId, mode, input) {
      try {
        const { data: run } = await fetchRuns.create(projectId, {
          problem: input.problem,
          intent: input.intent,
          context: input.context,
          constraints: input.constraints,
          references: input.references,
          domains: input.domains,
          dataset_version_id: input.datasetVersionId,
          validation_dataset_version_id: input.validationDatasetVersionId,
          documentation_file_ids: input.documentationFileIds,
          // The Platform stops at its gates in `light` and at none in `auto`.
          review_mode: mode === "auto" ? "auto" : "light",
        });
        get().attachRun(projectId, run, true, { paceInitialDataset: true });
        return run.id;
      } catch (error) {
        toast.error(error instanceof Error ? error.message : "Unable to start the run. Please try again.");
        if (!(error instanceof ApiError && error.code === "RUN_ACTIVE")) return null;
        // The project already has a run going: show that one instead.
        try {
          const running = (await fetchRuns.getList(projectId, { limit: 1 })).data[0];
          // A writing run (pipeline `writing_outline`) opens in the writing studio, not here.
          if (!running || !runProblem(running) || running.pipeline_key === "writing_outline") return null;
          get().attachRun(projectId, running, true);
          return running.id;
        } catch {
          return null;
        }
      }
    },
    attachRun(projectId, run, active, options) {
      if (get().sessions[run.id]) {
        if (active) set((store) => ({ activeRun: { ...store.activeRun, [projectId]: run.id } }));
        return;
      }
      const failed = [RunStatus.Failed, RunStatus.BudgetExceeded, RunStatus.Stopped].includes(run.status);
      const mode = run.review_mode ?? "light";
      const pipeline = Boolean(run.pipeline_key);
      const createdMs = Date.parse(run.created_at);
      const recentlyStartedDataset =
        isActiveRun(run.status) &&
        run.current_stage?.stage_key === "dataset" &&
        Number.isFinite(createdMs) &&
        Date.now() - createdMs < 120_000;
      const paceInitialDataset = Boolean(options?.paceInitialDataset || recentlyStartedDataset);
      const paceInitialHypothesis =
        isActiveRun(run.status) && run.current_stage?.stage_key === "hypothesis" && !run.current_stage?.open_gate;
      const stream = new ApiRun(
        projectId,
        run.id,
        (events, live) => {
          for (const event of events) receive(event, live);
        },
        pipeline ? { topic: runTitle(run) ?? "", domains: run.domains ?? [], mode } : undefined,
        pipeline
          ? {
              paceInitialDataset,
              paceInitialHypothesis,
              onDatasetPacingChange: (datasetPacing) => {
                set((store) => {
                  const current = store.sessions[run.id];
                  if (!current) return store;
                  const prev = current.datasetPacing;
                  if (
                    prev &&
                    prev.active === datasetPacing.active &&
                    prev.paused === datasetPacing.paused &&
                    prev.queued === datasetPacing.queued &&
                    prev.speed === datasetPacing.speed
                  ) {
                    return store;
                  }
                  return {
                    sessions: {
                      ...store.sessions,
                      [run.id]: { ...current, datasetPacing },
                    },
                  };
                });
              },
              onRunPacingChange: (runPacing) => {
                set((store) => {
                  const current = store.sessions[run.id];
                  if (!current) return store;
                  const prev = current.runPacing;
                  if (
                    prev &&
                    prev.active === runPacing.active &&
                    prev.paused === runPacing.paused &&
                    prev.queued === runPacing.queued &&
                    prev.speed === runPacing.speed
                  ) {
                    return store;
                  }
                  return {
                    sessions: {
                      ...store.sessions,
                      [run.id]: { ...current, runPacing },
                    },
                  };
                });
              },
              receive: (events, live) => {
                const current = get().sessions[run.id];
                if (!current) return;
                const existingEvents = current.pipelineEvents ?? [];
                const knownSeqs = new Set(existingEvents.map((event) => event.seq));
                const newPipelineEvents = events
                  .filter(
                    (event) =>
                      (isDesignActivityEvent(event) || isExecutionActivityEvent(event)) && !knownSeqs.has(event.seq),
                  )
                  .map((event) =>
                    isExecutionActivityEvent(event) ? executionActivityEvent(event) : designActivityEvent(event),
                  );
                const pipelineEvents = newPipelineEvents.length
                  ? [...existingEvents, ...newPipelineEvents].sort((a, b) => a.seq - b.seq)
                  : current.pipelineEvents;
                const dataset = current.dataset ? events.reduce(applyDatasetEvent, current.dataset) : undefined;
                const latest = live
                  ? events.findLast(
                      (event) => event.type === "stage.status_changed" && event.payload.status === "RUNNING",
                    )
                  : undefined;
                const currentStageKey = latest?.stage_key ?? current.currentStageKey;
                const statusEvent = live
                  ? events.findLast(
                      (event) => event.type === "run.status" && event.seq > (current.platformStatusSeq ?? 0),
                    )
                  : undefined;
                const platformStatus =
                  Object.values(RunStatus).find((status) => status === statusEvent?.payload.status) ??
                  current.platformStatus;
                const platformStatusSeq = statusEvent?.seq ?? current.platformStatusSeq;
                const pipelinePaused = platformStatus === RunStatus.Paused;
                let pipelineStages = current.pipelineStages;
                for (const event of events) {
                  const status = event.payload.status;
                  if (event.type === "stage.status_changed" && event.stage_key && typeof status === "string") {
                    if (pipelineStages?.[event.stage_key] !== status) {
                      pipelineStages = { ...pipelineStages, [event.stage_key]: status };
                    }
                  }
                }
                const pipelineStageMetrics = foldPipelineStageMetrics(current.pipelineStageMetrics, events);
                if (
                  dataset !== current.dataset ||
                  pipelineEvents !== current.pipelineEvents ||
                  currentStageKey !== current.currentStageKey ||
                  pipelinePaused !== current.pipelinePaused ||
                  platformStatus !== current.platformStatus ||
                  platformStatusSeq !== current.platformStatusSeq ||
                  pipelineStages !== current.pipelineStages ||
                  pipelineStageMetrics !== current.pipelineStageMetrics
                ) {
                  set((store) => ({
                    sessions: {
                      ...store.sessions,
                      [run.id]: {
                        ...current,
                        ...(live && (newPipelineEvents.length || dataset !== current.dataset)
                          ? { followed: true }
                          : {}),
                        ...(dataset ? { dataset } : {}),
                        ...(pipelineEvents ? { pipelineEvents } : {}),
                        currentStageKey,
                        platformStatus,
                        platformStatusSeq,
                        pipelinePaused,
                        pipelineStages,
                        pipelineStageMetrics,
                      },
                    },
                  }));
                }
              },
              caughtUp: () => {
                const current = get().sessions[run.id];
                if (!current || current.datasetStream === "ready") return;
                set((store) => ({ sessions: { ...store.sessions, [run.id]: { ...current, datasetStream: "ready" } } }));
              },
              failed: () => {
                const current = get().sessions[run.id];
                if (!current) return;
                set((store) => ({
                  sessions: { ...store.sessions, [run.id]: { ...current, datasetStream: "unavailable" } },
                }));
              },
            }
          : undefined,
      );
      track(
        {
          runId: run.id,
          projectId,
          label: run.label ?? labelOf(run.id),
          pipeline,
          platformStatus: pipeline ? run.status : undefined,
          platformStatusSeq: pipeline ? run.last_seq : undefined,
          currentStageKey: run.current_stage?.stage_key,
          pipelineStages: run.current_stage ? { [run.current_stage.stage_key]: run.current_stage.status } : undefined,
          pipelinePaused: pipeline ? run.status === RunStatus.Paused : undefined,
          interactionMode:
            run.interaction_mode === "light" || run.interaction_mode === "auto" ? run.interaction_mode : undefined,
          dataset: pipeline
            ? emptyDataset(run.current_stage?.stage_key === "dataset" ? run.current_stage : undefined)
            : undefined,
          pipelineEvents: pipeline ? [] : undefined,
          datasetStream: pipeline ? "loading" : undefined,
          createdAt: run.created_at,
          startedBy: run.created_by_user_id,
          // What the run already says about itself, until its events arrive.
          state: {
            ...initialRunState(run.id),
            topic: runTitle(run) ?? "",
            domains: run.domains ?? [],
            mode,
            ...(run.status === RunStatus.Completed ? { completed: true, lifecycle: "completed" as const } : {}),
            ...(failed
              ? {
                  lifecycle: "failed" as const,
                  failure: run.failure_message ?? undefined,
                  ...(run.status === RunStatus.Stopped ? { stopped: true } : {}),
                }
              : {}),
          },
        },
        stream,
        active,
      );
      stream.start(isActiveRun(run.status));
    },
    async answerGate(runId, gateId, answer) {
      const stream = streams.get(runId);
      if (!stream) return false;
      return (await stream.answerGate(gateId, answer)) !== false;
    },
    pause(runId) {
      streams.get(runId)?.pause();
    },
    resume(runId) {
      streams.get(runId)?.resume();
    },
    follow(runId) {
      streams.get(runId)?.follow?.();
    },
    flushDatasetPacing(runId) {
      streams.get(runId)?.flushDatasetPacing?.();
    },
    setDatasetPacingPaused(runId, paused) {
      streams.get(runId)?.setDatasetPacingPaused?.(paused);
    },
    setDatasetPacingSpeed(runId, speed) {
      streams.get(runId)?.setDatasetPacingSpeed?.(speed);
    },
    flushRunPacing(runId) {
      streams.get(runId)?.flushRunPacing?.();
    },
    setRunPacingPaused(runId, paused) {
      streams.get(runId)?.setRunPacingPaused?.(paused);
    },
    setRunPacingSpeed(runId, speed) {
      streams.get(runId)?.setRunPacingSpeed?.(speed);
    },
    openWorkspace(runId, from) {
      const session = get().sessions[runId];
      if (session) rememberOpenWorkspace(session.projectId, runId);
      set({ openRunId: runId, openFrom: from ? from.getBoundingClientRect() : null });
    },
    closeWorkspace() {
      const { openRunId, sessions } = get();
      const session = openRunId ? sessions[openRunId] : undefined;
      if (session) rememberOpenWorkspace(session.projectId, null);
      set({ openRunId: null });
    },
  };
});

export function useProjectRun(projectId: string) {
  return useRunStudio((store) => {
    const runId = store.activeRun[projectId];
    return runId ? store.sessions[runId] : undefined;
  });
}

export function useRunSession(runId: string | null) {
  return useRunStudio((store) => (runId ? store.sessions[runId] : undefined));
}
