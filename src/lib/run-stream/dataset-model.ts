import type { PipelineEnvelope } from "./pipeline-adapter";

export type ScreenKey =
  | "sources"
  | "profile"
  | "split"
  | "blanks"
  | "card"
  | "labels"
  | "screening"
  | "repairs"
  | "roles"
  | "review";
type ItemState = "red" | "green" | "not_applicable" | "needs_you";
type Item = { key: string; state: ItemState; reason?: string; screen: ScreenKey };
export type DatasetMode = "light" | "auto";
export type DatasetGate = {
  id: string;
  step?: string;
  screen: ScreenKey;
  kind: "question" | "artifact_review";
  header?: string;
  openedAt?: string;
  prompt: string;
  action?: string;
  digest?: string;
  recommended?: string;
  options: { id: string; label: string; description?: string }[];
  artifacts: string[];
  selection?: { key: string; ids: string[] };
  researcherDecision?: boolean;
  blocks?: string[];
};
export type DatasetDecision = {
  id: string;
  title: string;
  screen: ScreenKey;
  status: "asked" | "answered" | "default";
  option?: string;
  optionId?: string;
  reason?: string;
  blocked?: string;
  blockedKeys?: string[];
  source?: {
    gate?: PipelineEnvelope;
    answer?: PipelineEnvelope;
    closure?: PipelineEnvelope;
    assumption?: PipelineEnvelope;
    inbox?: {
      action?: string;
      question?: string;
      reason?: string;
      blocks: string[];
      event?: PipelineEnvelope;
    };
  };
};

export type DatasetArtifact = { id: string; schema: string; primary: boolean; version?: number };
export type DatasetActivity = {
  seq: number;
  timestamp: string;
  screen: ScreenKey;
  step?: string;
  actor?: string;
  type: string;
  title: string;
  body?: string;
  ms?: number;
  queuedMs?: number;
  result?: string;
  turn?: number;
  agent?: string;
  running?: boolean;
  outputs?: string[];
  turns?: number;
  toolCalls?: number;
  toolErrors?: number;
  milestone?: DatasetActivityMilestone;
  source?: PipelineEnvelope;
};

export type DatasetActivityMilestone = {
  action?: string;
  outcome?: string;
  key?: string;
  checkState?: ItemState;
  gateId?: string;
  gateHeader?: string;
  optionId?: string;
  searchId?: string;
  candidateId?: string;
  candidateCount?: number;
  schema?: string;
  primary?: boolean;
  passed?: boolean;
  findings?: number;
  blocking?: number;
  round?: number;
  status?: string;
};

const screensByItem: Record<string, ScreenKey> = {
  sources: "sources",
  table_model: "sources",
  prelude_intent: "sources",
  prelude_sources: "sources",
  read: "sources",
  profile: "profile",
  profile_quality: "profile",
  survey: "profile",
  quality: "profile",
  anomalies: "profile",
  split: "split",
  open_split: "split",
  split_balance: "split",
  missingness: "blanks",
  missing: "blanks",
  card: "card",
  data_card: "card",
  dictionary: "card",
  documents: "card",
  description: "card",
  describing: "card",
  describe: "card",
  describe_columns: "card",
  documentation: "card",
  provenance: "card",
  labels: "labels",
  text_variants: "labels",
  label_groups: "labels",
  order_encodings: "labels",
  harmonisation: "labels",
  harmonise: "labels",
  variants: "labels",
  screening: "screening",
  apply: "screening",
  data_checks: "screening",
  checks: "screening",
  cleaning: "repairs",
  cleaning_recipe: "repairs",
  work: "repairs",
  repair: "repairs",
  investigation: "repairs",
  gap_search: "repairs",
  roles: "roles",
  question_map: "roles",
  map_question: "roles",
  draft_map: "roles",
  complete: "roles",
  question_variants: "roles",
  gap_readings: "roles",
  method_notes: "roles",
  role_map: "roles",
  refute: "roles",
  fitness: "roles",
  pair_fitness: "roles",
  review: "review",
  publish: "review",
  accept: "review",
  handoff: "review",
  disclosure: "review",
};

export const string = (value: unknown) => (typeof value === "string" && value.trim() ? value : undefined);
export const number = (value: unknown) => (typeof value === "number" && Number.isFinite(value) ? value : undefined);
export const record = (value: unknown): Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
export const records = (value: unknown) => (Array.isArray(value) ? value.map(record) : []);
export const strings = (value: unknown) => (Array.isArray(value) ? value.flatMap((item) => string(item) ?? []) : []);
export const words = (value: string) => value.replaceAll("_", " ").replaceAll(".", " · ");

function knownScreen(value: unknown) {
  const name = string(value)
    ?.replace(/^dataset\./, "")
    .split(/[ /:[\]]/, 1)[0];
  return name ? screensByItem[name] : undefined;
}

function eventScreen(event: PipelineEnvelope, fallback: ScreenKey): ScreenKey {
  const { type, payload } = event;
  if (type.startsWith("review.") || type === "dataset.review" || type === "run.published") return "review";
  if (type === "dataset.span" && payload.kind === "review") return "review";
  if (type === "artifact.delivered" && payload.primary) return "card";
  return (
    knownScreen(payload.key) ??
    knownScreen(payload.item) ??
    knownScreen(payload.task) ??
    knownScreen(payload.action) ??
    knownScreen(payload.tool) ??
    knownScreen(payload.name) ??
    knownScreen(event.step_key) ??
    fallback
  );
}

export function readDatasetGate(value: unknown, screen: ScreenKey, step?: string): DatasetGate | null {
  const row = record(value);
  const id = string(row.gate_id);
  if (!id || (row.kind !== "question" && row.kind !== "artifact_review")) return null;
  return {
    id,
    kind: row.kind,
    screen,
    step: string(row.step_key) ?? step,
    prompt: string(row.prompt) ?? "",
    header: string(row.header),
    openedAt: string(row.opened_at),
    action: string(row.action),
    digest: string(row.digest),
    recommended: string(row.default_option_id),
    researcherDecision: typeof row.researcher_decision === "boolean" ? row.researcher_decision : undefined,
    artifacts: strings(row.artifact_ids),
    options: records(row.options).flatMap((option) => {
      const id = string(option.option_id);
      return id ? [{ id, label: string(option.label) ?? id, description: string(option.description) }] : [];
    }),
    selection: readSelection(row.selection),
  };
}

function readSelection(value: unknown): DatasetGate["selection"] {
  const selection = record(value);
  const key = string(selection.key);
  return key ? { key, ids: strings(selection.valid_ids) } : undefined;
}

export function emptyDataset(stage?: {
  stage_run_id: string;
  status: string;
  phase?: string | null;
  step_key?: string | null;
  open_gate?: unknown;
}) {
  const screen = knownScreen(stage?.step_key) ?? "sources";
  return {
    stageId: stage?.stage_run_id,
    status: stage?.status,
    phase: stage?.phase ?? undefined,
    current: screen,
    lastSeq: 0,
    gate: readDatasetGate(stage?.open_gate, screen, stage?.step_key ?? undefined),
    items: {} as Record<string, Item>,
    activity: [] as DatasetActivity[],
    decisions: [] as DatasetDecision[],
    artifacts: {} as Record<string, DatasetArtifact>,
    completedScreens: {} as Partial<Record<ScreenKey, boolean>>,
    startedScreens: {} as Partial<Record<ScreenKey, boolean>>,
    progress: {} as Partial<Record<ScreenKey, DatasetActivity>>,
    inbox: [] as {
      action?: string;
      question?: string;
      reason?: string;
      blocks: string[];
      event?: PipelineEnvelope;
    }[],
    review: undefined as
      | { round?: number; passed?: boolean; error?: string; findings?: number; blocking?: number; ms?: number }
      | undefined,
    published: undefined as string | undefined,
    selection: undefined as DatasetGate["selection"],
    failure: undefined as string | undefined,
  };
}
export type DatasetState = ReturnType<typeof emptyDataset>;
const states = new Set<unknown>(["red", "green", "not_applicable", "needs_you"]);
const activityTypes = new Set([
  "dataset.progress",
  "dataset.action",
  "dataset.public_search",
  "dataset.public_import",
  "dataset.assumption",
  "dataset.span",
  "dataset.agent.turn",
  "dataset.agent.tool",
  "dataset.agent.tool.failed",
  "dataset.agent.done",
  "dataset.review",
  "run.gate_opened",
  "run.gate_closed",
  "dataset.item",
  "run.published",
  "run.failed",
  "run.step_changed",
  "review.completed",
  "decision.recorded",
  "stage.status_changed",
]);
const milestoneTypes = new Set([
  "dataset.action",
  "dataset.item",
  "dataset.public_search",
  "dataset.public_import",
  "run.gate_opened",
  "run.gate_closed",
  "decision.recorded",
  "review.completed",
  "dataset.review",
  "artifact.delivered",
  "run.published",
  "run.failed",
  "stage.status_changed",
]);
const decisiveStatuses = new Set(["COMPLETED", "ACCEPTED", "FAILED", "STOPPED", "SUPERSEDED", "GAP"]);

function trackDecision(state: DatasetState, decision: DatasetDecision) {
  const index = state.decisions.findIndex((entry) => entry.id === decision.id);
  if (index < 0) return [...state.decisions, decision];
  return state.decisions.map((entry, i) => (i === index ? decision : entry));
}

export function applyDatasetEvent(state: DatasetState, event: PipelineEnvelope): DatasetState {
  if (event.stage_key !== "dataset" || event.seq <= state.lastSeq) return state;
  const { payload, type } = event;
  const stageId = event.stage_run_id ?? string(payload.stage_run_id) ?? state.stageId;
  const active = state.stageId && stageId && state.stageId !== stageId ? emptyDataset() : state;
  const screen = eventScreen(event, active.current);
  const next = { ...active, stageId, lastSeq: event.seq, phase: event.phase ?? active.phase };
  const action = type === "dataset.action" ? string(payload.action)?.replace(/^dataset\./, "") : undefined;
  const title =
    (action ? words(action) : undefined) ??
    event.summary ??
    string(payload.name) ??
    string(payload.tool) ??
    string(payload.status) ??
    words(type);
  const eventActor = string(event.actor);
  const payloadActor = string(payload.actor);
  const actor = eventActor === "dataset" && payloadActor ? payloadActor : (eventActor ?? payloadActor);
  const seconds = type === "dataset.progress" ? number(payload.seconds) : undefined;
  const activity: DatasetActivity = {
    seq: event.seq,
    timestamp: event.ts,
    screen,
    step: event.step_key ?? undefined,
    actor,
    type,
    title,
    body:
      string(payload.note) ??
      (type === "dataset.item" ? string(payload.reason) : undefined) ??
      (type === "run.failed" ? string(payload.message) : undefined),
    ms: number(payload.ms) ?? number(payload.wall_ms) ?? (seconds === undefined ? undefined : seconds * 1000),
    queuedMs: number(payload.queued_ms),
    result:
      string(payload.result) ??
      (typeof payload.ok === "boolean" ? (payload.ok ? "Succeeded" : "Failed") : undefined) ??
      (action ? string(payload.outcome) : undefined),
    agent: string(payload.agent),
    turn: number(payload.turn),
    running: type === "dataset.progress" ? payload.state === "running" : undefined,
    outputs: action && payload.outcome === "done" ? strings(payload.affected) : undefined,
    turns: type === "dataset.agent.done" ? number(payload.turns) : undefined,
    toolCalls: type === "dataset.agent.done" ? number(payload.tool_calls) : undefined,
    toolErrors: type === "dataset.agent.done" ? number(payload.tool_errors) : undefined,
    milestone: milestoneTypes.has(type)
      ? {
          action: action ?? string(payload.action),
          outcome: string(payload.outcome) ?? string(payload.status),
          key: string(payload.key),
          checkState: states.has(payload.state) ? (payload.state as ItemState) : undefined,
          gateId: string(payload.gate_id),
          gateHeader: string(payload.header),
          optionId: string(payload.option_id),
          searchId: string(payload.search_id),
          candidateId: string(payload.candidate_id),
          candidateCount: number(payload.candidate_count),
          schema: string(payload.schema),
          primary: typeof payload.primary === "boolean" ? payload.primary : undefined,
          passed: typeof payload.passed === "boolean" ? payload.passed : undefined,
          findings: number(payload.findings),
          blocking: number(payload.blocking),
          round: number(payload.round),
          status: string(payload.status),
        }
      : undefined,
    source: ["dataset.assumption", "decision.recorded", "run.gate_opened", "run.gate_closed"].includes(type)
      ? event
      : undefined,
  };
  if (activityTypes.has(type)) next.activity = [...next.activity.slice(-599), activity];
  switch (type) {
    case "stage.status_changed": {
      const status = string(payload.status);
      return { ...next, status, gate: status && decisiveStatuses.has(status) ? null : next.gate };
    }
    case "run.step_changed": {
      const current = event.step_key === "work" ? next.current : screen;
      return { ...next, current, startedScreens: { ...next.startedScreens, [current]: true } };
    }
    case "dataset.progress": {
      const done = payload.state === "done";
      return {
        ...next,
        current: screen,
        startedScreens: { ...next.startedScreens, [screen]: true },
        progress: { ...next.progress, [screen]: activity },
        completedScreens: done ? { ...next.completedScreens, [screen]: true } : next.completedScreens,
      };
    }
    case "dataset.item": {
      const key = string(payload.key);
      if (!key || !states.has(payload.state)) return next;
      return {
        ...next,
        items: {
          ...next.items,
          [key]: { key, state: payload.state as ItemState, reason: string(payload.reason), screen },
        },
        startedScreens: { ...next.startedScreens, [screen]: true },
      };
    }
    case "dataset.span": {
      const recorded = knownScreen(payload.item) ?? knownScreen(payload.name);
      const prelude = payload.kind === "prelude" && recorded;
      return {
        ...next,
        current: prelude ? recorded : next.current,
        startedScreens: { ...next.startedScreens, [screen]: true },
        completedScreens:
          prelude && payload.result === "accepted"
            ? { ...next.completedScreens, [prelude]: true }
            : next.completedScreens,
      };
    }
    case "dataset.agent.turn":
      return { ...next, current: screen, startedScreens: { ...next.startedScreens, [screen]: true } };
    case "dataset.inbox_item":
      return {
        ...next,
        inbox: [
          ...next.inbox.slice(-49),
          {
            action: string(payload.action),
            question: string(payload.question),
            reason: string(payload.why),
            blocks: strings(payload.blocks),
            event,
          },
        ],
      };
    case "run.gate_opened": {
      const opened = readDatasetGate(payload, screen, event.step_key ?? undefined);
      if (!opened) return next;
      const inbox = next.inbox.findLast(
        (item) => item.question === opened.prompt || (item.action && item.action === opened.action),
      );
      const gate = { ...opened, blocks: inbox?.blocks };
      return {
        ...next,
        gate,
        current: gate.screen,
        decisions: trackDecision(next, {
          id: gate.id,
          title: gate.header ?? gate.prompt,
          screen,
          status: "asked",
          reason: inbox?.reason ?? gate.prompt,
          blocked: inbox?.blocks.map(words).join(", "),
          blockedKeys: inbox?.blocks,
          source: {
            gate: event,
            inbox: inbox
              ? {
                  action: inbox.action,
                  question: inbox.question,
                  reason: inbox.reason,
                  blocks: inbox.blocks,
                  event: inbox.event,
                }
              : undefined,
          },
        }),
      };
    }
    case "decision.recorded": {
      const id = string(payload.gate_id);
      const pending = next.decisions.find((entry) => entry.id === id);
      return pending
        ? {
            ...next,
            decisions: trackDecision(next, {
              ...pending,
              optionId: string(payload.option_id) ?? pending.optionId,
              source: { ...pending.source, answer: event },
            }),
          }
        : next;
    }
    case "run.gate_closed": {
      const id = string(payload.gate_id);
      if (!id) return next;
      const pending = next.decisions.find((entry) => entry.id === id);
      const optionId = pending?.optionId ?? string(payload.option_id);
      const action = string(payload.action);
      const option =
        next.gate?.options.find((entry) => entry.id === optionId)?.label ??
        (pending?.option && !["answer", "approve", "comment"].includes(pending.option.toLowerCase())
          ? pending.option
          : undefined) ??
        (optionId
          ? words(optionId)
          : action === "approve"
            ? "Approved"
            : action && action !== "answer"
              ? words(action)
              : "Response recorded");
      return {
        ...next,
        gate: next.gate?.id === id ? null : next.gate,
        decisions: trackDecision(next, {
          id,
          ...pending,
          title: pending?.title ?? id,
          screen: pending?.screen ?? screen,
          status: payload.actor === "system" ? "default" : "answered",
          option,
          optionId: pending?.optionId,
          source: { ...pending?.source, closure: event },
        }),
      };
    }
    case "dataset.assumption": {
      const title = string(payload.question);
      return title
        ? {
            ...next,
            decisions: trackDecision(next, {
              id: `assumption:${event.seq}`,
              title,
              screen,
              status: "default",
              option: string(payload.default),
              reason: string(payload.reason),
              source: { assumption: event },
            }),
          }
        : next;
    }
    case "artifact.delivered": {
      const id = string(payload.artifact_id);
      const schema = string(payload.schema);
      return id && schema
        ? {
            ...next,
            artifacts: {
              ...next.artifacts,
              [id]: { id, schema, version: number(payload.version), primary: payload.primary === true },
            },
          }
        : next;
    }
    case "review.completed":
      return {
        ...next,
        review: {
          ...next.review,
          round: number(payload.round),
          passed: typeof payload.passed === "boolean" ? payload.passed : undefined,
          error: string(payload.error),
        },
      };
    case "dataset.review":
      return {
        ...next,
        review: {
          ...next.review,
          round: number(payload.round) ?? next.review?.round,
          findings: number(payload.findings),
          blocking: number(payload.blocking),
          ms: number(payload.ms),
        },
      };
    case "run.published":
      return {
        ...next,
        published: string(payload.artifact_id),
        current: "review",
        gate: null,
        selection: readSelection(payload.selection),
        completedScreens: { ...next.completedScreens, review: true },
      };
    case "run.failed":
      return { ...next, failure: string(payload.message) ?? event.summary ?? undefined, gate: null };
    default:
      return next;
  }
}

export function canAcceptDataset(state: DatasetState) {
  return Boolean(state.stageId && state.status === "COMPLETED" && !state.gate);
}

export function decisionDependency(state: DatasetState, screen: ScreenKey) {
  return state.decisions.findLast(
    (decision) =>
      decision.screen !== screen &&
      decision.blockedKeys?.some((key) => (state.items[key]?.screen ?? knownScreen(key)) === screen),
  );
}
