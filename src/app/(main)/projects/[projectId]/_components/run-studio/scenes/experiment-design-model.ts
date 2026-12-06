import type { RunArtifactItem } from "@/lib/api/services/fetch-artifacts";
import type { AgentRole, HarnessActivity } from "@/lib/run-stream/contract";
import type { PipelineEnvelope } from "@/lib/run-stream/pipeline-adapter";

import { buildDesignFlow, type DesignFlow } from "./experiment-design-flow";

export const EXPERIMENT_DESIGN_SCHEMAS = {
  plan: "experiment_design.plan/v1",
  index: "experiment_design.experiment_index/v2",
  diagnosis: "experiment_design.design_diagnosis/v1",
  lock: "experiment_design.lock/v1",
  decisions: "experiment_design.decisions/v1",
  findings: "review.findings/v1",
  story: "stage.story/v1",
  planDocument: "experiment_design.exp_plan/v1",
  preregistration: "experiment_design.preregistration/v1",
  sap: "experiment_design.sap/v1",
  rehearsal: "experiment_design.rehearsal/v1",
  releaseLog: "experiment_design.release_log/v1",
} as const;

export function isExperimentDesignArtifact(item: Pick<RunArtifactItem, "schema_id">) {
  return Boolean(
    item.schema_id &&
      (item.schema_id.startsWith("experiment_design.") ||
        item.schema_id === EXPERIMENT_DESIGN_SCHEMAS.findings ||
        item.schema_id === EXPERIMENT_DESIGN_SCHEMAS.story),
  );
}

export type ExperimentDesignArtifact = {
  item: RunArtifactItem;
  body: Record<string, unknown> | null;
  text?: string | null;
  unavailable?: boolean;
  pending?: boolean;
};

/** The four phases the stage really runs in: code drafts, the agent improves, a reviewer reads, the lock hands off. */
export type ExperimentDesignViewKey = "draft" | "improve" | "review-plan" | "lock-handoff";

export type ExperimentDesignProgress = {
  hypothesisId: string;
  part: string;
  done?: number;
  total?: number;
  seq: number;
  actor?: string;
};

export type ExperimentDesignTask = {
  seq?: number;
  actor?: string;
  source: string;
  title: string;
  detail?: string;
  status?: string;
  statusVariant?: "secondary" | "destructive" | "outline";
};

export type ExperimentDesignAsideState = {
  view: ExperimentDesignViewKey;
  evidenceViews: ExperimentDesignViewKey[];
  workingView?: ExperimentDesignViewKey | null;
  status: string | null;
  tasks: ExperimentDesignTask[];
  openGate: ExperimentDesignModel["openGate"];
  gateView: ExperimentDesignViewKey | null;
};

export type DesignCheck = {
  key: string;
  state: string;
  reason?: string;
  seq: number;
};

export type DesignDecision = {
  action: string;
  actor: string;
  level?: string;
  outcome?: string;
  choice?: string;
  at?: string;
  confirmed?: boolean;
  seq?: number;
};

export type DesignTest = {
  id: string;
  hypotheses: string[];
  type?: string;
  exposure: string[];
  outcome: string[];
  method?: string;
  role?: string;
  rows?: string;
  covariates: string[];
  reference?: string;
  alpha?: number;
  sesoi?: number;
  section?: string;
};

export type DesignFindingSummary = {
  available: boolean;
  passed?: boolean;
  round?: number;
  /** Who of the reviewers gave no answer, when the review did not finish; the verdict then rests on the others. */
  incomplete?: string;
  findings: { id: string; severity?: string; issue?: string; status?: string }[];
};

export type ExperimentDesignModel = {
  stageRunId: string | null;
  status: string | null;
  phase: string | null;
  stepKey: string | null;
  latestSeq: number | null;
  openGate: {
    id: string;
    header?: string;
    prompt?: string;
    options: { id: string; label: string; badge: "Recommended" | "Default" | null }[];
    stepKey?: string | null;
    /** What the question decides, when the engine names it (for example `experiment_design.lock_plan`). */
    action?: string | null;
  } | null;
  interactionMode: string | null;
  checks: DesignCheck[];
  progress: ExperimentDesignProgress[];
  decisions: DesignDecision[];
  tests: DesignTest[];
  plan: Record<string, unknown> | null;
  diagnosis: Record<string, unknown> | null;
  lock: Record<string, unknown> | null;
  isLocked: boolean;
  findings: DesignFindingSummary | null;
  documents: ExperimentDesignArtifact[];
  inputs: ExperimentDesignArtifact[];
  liveViews: ExperimentDesignViewKey[];
  latestLiveView: ExperimentDesignViewKey | null;
  /** How the stage ran, phase by phase, from its events. */
  flow: DesignFlow;
  /** Which round this design is: the first explores a direction, the second confirms findings. */
  round: DesignRound | null;
  /** How the rows are split, as the stage streamed it or as its plan records it; counts only. */
  rows: DesignRows | null;
};

/** One part of the split: its planned share and the rows drawn into it, when known. */
export type DesignRowPart = { name: string; share: number | null; rows: number | null };
export type DesignRows = { kind: string | null; parts: DesignRowPart[]; confirmation: string | null };

/** A finding the researcher chose in Execution, which this round turns into a confirmatory test. */
export type ChosenFinding = { nodeId: string; hypothesisId: string; line: string };
export type DesignRound = { mode: "explore" | "confirm"; chosen: ChosenFinding[] };

/** The split as the stage streamed it, else the confirmation count its plan records; null when neither is known. */
function designRows(inputs: Record<string, unknown> | null, plan: Record<string, unknown> | null): DesignRows | null {
  const rows = splitOf(inputs, plan);
  // the researcher's choice at the lock outranks the split the stage streamed before it
  return rows && lockedExploratory(plan) ? { ...rows, kind: "exploratory_all" } : rows;
}

/** Whether the plan locks every hypothesis as exploratory: no part of the rows can confirm. */
function lockedExploratory(plan: Record<string, unknown> | null) {
  const hypotheses = asRecords(plan?.hypotheses);
  return hypotheses.length > 0 && hypotheses.every((h) => asText(asRecord(h.split_choice).kind) === "exploratory_all");
}

function splitOf(inputs: Record<string, unknown> | null, plan: Record<string, unknown> | null): DesignRows | null {
  const streamed = asRecord(inputs?.rows);
  const parts = asRecords(streamed.parts).flatMap((part) => {
    const name = asText(part.name);
    return name ? [{ name, share: asNumber(part.share) ?? null, rows: asNumber(part.rows) ?? null }] : [];
  });
  if (parts.length)
    return { kind: asText(streamed.kind) ?? null, parts, confirmation: asText(streamed.confirmation) ?? null };
  const split = asRecord(asRecord(plan?.design_diagnosis).split);
  const confirmation = asNumber(split.n_confirmation);
  return confirmation === undefined
    ? null
    : {
        kind: asText(split.kind) ?? null,
        parts: [{ name: "confirmation", share: null, rows: confirmation }],
        confirmation: null,
      };
}

/** The round the stage fixed at its start, as its engine streamed it; null when it streamed none. */
function designRound(inputs: Record<string, unknown> | null): DesignRound | null {
  const round = asRecord(inputs?.round);
  const mode = asText(round.row_mode);
  if (mode === "explore" || mode === "confirm") {
    const chosen = asRecords(round.chosen).flatMap((row) => {
      const hypothesisId = asText(row.hypothesis_id);
      return hypothesisId ? [{ nodeId: asText(row.node_id) ?? "", hypothesisId, line: asText(row.line) ?? "" }] : [];
    });
    return { mode, chosen };
  }
  return null;
}

const asRecord = (value: unknown): Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};

const asRecords = (value: unknown) => (Array.isArray(value) ? value.map(asRecord) : []);
const asText = (value: unknown): string | undefined => {
  if (typeof value === "string" && value.trim()) return value.trim();
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  return undefined;
};
const asStrings = (value: unknown) => (Array.isArray(value) ? value.flatMap((entry) => asText(entry) ?? []) : []);
const asNumber = (value: unknown) => (typeof value === "number" && Number.isFinite(value) ? value : undefined);
const compact = (value: unknown) => asText(value)?.replaceAll("_", " ");

export function parsePipelineEnvelope(value: unknown): PipelineEnvelope | null {
  const row = asRecord(value);
  const payload = asRecord(row.payload);
  if (
    typeof row.seq !== "number" ||
    typeof row.run_id !== "string" ||
    typeof row.ts !== "string" ||
    typeof row.type !== "string" ||
    !row.payload ||
    typeof row.payload !== "object" ||
    Array.isArray(row.payload)
  )
    return null;

  const textOrNull = (entry: unknown) => (typeof entry === "string" ? entry : null);
  return {
    seq: row.seq,
    run_id: row.run_id,
    ts: row.ts,
    type: row.type,
    payload,
    ...(textOrNull(row.stage_key) ? { stage_key: textOrNull(row.stage_key) } : {}),
    ...(textOrNull(row.stage_run_id) ? { stage_run_id: textOrNull(row.stage_run_id) } : {}),
    ...(textOrNull(row.step_key) ? { step_key: textOrNull(row.step_key) } : {}),
    ...(textOrNull(row.phase) ? { phase: textOrNull(row.phase) } : {}),
    ...(textOrNull(row.actor) ? { actor: textOrNull(row.actor) } : {}),
    ...(textOrNull(row.summary) ? { summary: textOrNull(row.summary) } : {}),
  };
}

export function pipelineEnvelopeStageKey(event: PipelineEnvelope) {
  return event.stage_key ?? event.type.split(".")[0];
}

function testsFromIndex(index: Record<string, unknown> | null): DesignTest[] {
  return asRecords(index?.experiments).flatMap((row) => {
    const id = asText(row.experiment_id);
    if (!id) return [];
    return [
      {
        id,
        hypotheses: asStrings(row.hypothesis_ids),
        type: compact(row.type),
        exposure: asStrings(row.exposure),
        outcome: asStrings(row.outcome),
        method: compact(row.family ?? row.method),
        role: compact(row.role),
        rows: compact(row.rows),
        covariates: asStrings(row.covariates),
        reference: asText(row.reference_level),
        alpha: asNumber(row.alpha),
        sesoi: asNumber(row.sesoi),
        section: asText(row.plan_section),
      },
    ];
  });
}

function testsFromPlan(plan: Record<string, unknown> | null): DesignTest[] {
  return asRecords(plan?.hypotheses).flatMap((row) => {
    const hypothesisId = asText(row.id);
    const program = asRecord(row.program);
    if (!program) return [];
    const id = asText(program.experiment_id) ?? hypothesisId;
    if (!id) return [];
    return [
      {
        id,
        hypotheses: asStrings(program.hypothesis_ids).length
          ? asStrings(program.hypothesis_ids)
          : hypothesisId
            ? [hypothesisId]
            : [],
        type: compact(program.type),
        exposure: asStrings(program.exposure),
        outcome: asStrings(program.outcome),
        method: compact(program.family ?? program.method),
        role: compact(program.role ?? row.role),
        rows: compact(program.rows),
        covariates: asStrings(program.covariates),
        reference: asText(program.reference_level),
        alpha: asNumber(program.alpha),
        sesoi: asNumber(program.sesoi),
        section: asText(program.plan_section),
      },
    ];
  });
}

function checkEvents(events: PipelineEnvelope[]): DesignCheck[] {
  const latest = new Map<string, DesignCheck>();
  for (const event of events) {
    if (event.type !== "experiment_design.item") continue;
    const key = asText(event.payload.key);
    const state = asText(event.payload.state);
    if (!key || !state) continue;
    latest.set(key, { key, state, reason: asText(event.payload.reason), seq: event.seq });
  }
  return [...latest.values()].sort((a, b) => a.seq - b.seq);
}

function decisionsFromArtifacts(artifacts: ExperimentDesignArtifact[]): DesignDecision[] {
  const latest = (schema: string) =>
    [...artifacts]
      .filter((artifact) => artifact.item.schema_id === schema)
      .sort(
        (a, b) =>
          Number(Boolean(b.item.primary)) - Number(Boolean(a.item.primary)) ||
          (b.item.version ?? 0) - (a.item.version ?? 0) ||
          Date.parse(b.item.created_at) - Date.parse(a.item.created_at),
      )[0]?.body;
  const story = latest(EXPERIMENT_DESIGN_SCHEMAS.story);
  const rows = asRecords(story?.decisions);
  const storyDecisions = rows.flatMap((row) => {
    const action = asText(row.action);
    if (!action) return [];
    return [
      {
        action,
        actor: asText(row.actor) ?? "unknown",
        level: asText(row.level),
        outcome: asText(row.outcome),
        choice: asText(row.chosen) ?? asText(row.typed),
        at: asText(row.at),
        confirmed: typeof row.confirmed === "boolean" ? row.confirmed : undefined,
      },
    ];
  });
  if (storyDecisions.length) return storyDecisions;

  const decisions = latest(EXPERIMENT_DESIGN_SCHEMAS.decisions);
  return asRecords(decisions?.decisions).flatMap((row) => {
    const kind = asText(row.kind);
    if (!kind) return [];
    return [
      {
        action: kind,
        actor: asText(row.by) ?? "recorded decision",
        outcome: asText(row.status),
        choice: [asText(row.subject), asText(row.value), asText(row.reason)].filter(Boolean).join(" · "),
        at: asText(row.at),
      },
    ];
  });
}

function decisionsFromEvents(events: PipelineEnvelope[]): DesignDecision[] {
  const rows: DesignDecision[] = [];
  for (const event of events) {
    const payload = event.payload;
    if (event.type === "experiment_design.action") {
      rows.push({
        action: asText(payload.action)?.replace("experiment_design.", "") ?? "Design action",
        actor: asText(payload.actor) ?? event.actor ?? "unknown",
        level: asText(payload.level),
        outcome: asText(payload.outcome),
        choice: asText(payload.chosen) ?? asText(payload.typed),
        at: asText(payload.at) ?? event.ts,
        seq: event.seq,
      });
    } else if (event.type === "experiment_design.ask_user_answered") {
      rows.push({
        action: "researcher answer",
        actor: "researcher",
        level: "must_ask",
        outcome: "recorded",
        choice: asText(event.summary)?.replace(/^Answered by the researcher:\s*/i, ""),
        at: event.ts,
        confirmed: true,
        seq: event.seq,
      });
    } else if (event.type === "decision.recorded") {
      const action = asText(payload.action);
      if (!action || action === "answer_gate") continue;
      rows.push({
        action: action.replaceAll("_", " "),
        actor: asText(event.actor) ?? "unknown",
        outcome: "recorded",
        choice: asText(payload.option_id) ?? asText(payload.reason),
        at: event.ts,
        confirmed: true,
        seq: event.seq,
      });
    }
  }
  return rows;
}

function openGate(events: PipelineEnvelope[]) {
  const gateEvents = events.filter((event) => event.type === "run.gate_opened" || event.type === "run.gate_closed");
  const latest = gateEvents.at(-1);
  if (!latest || latest.type !== "run.gate_opened") return null;
  const gateId = asText(latest.payload.gate_id);
  if (!gateId) return null;
  const defaultOptionId = asText(latest.payload.default_option_id);
  const options = asRecords(latest.payload.options).flatMap((option) => {
    const id = asText(option.option_id) ?? asText(option.id);
    const label = asText(option.label);
    if (!id || !label) return [];
    const explicit = typeof option.recommended === "boolean" ? option.recommended : null;
    const isDefault = id === defaultOptionId;
    const neutralDefault = ["other", "unknown", "one_by_one"].includes(id);
    const badge: "Recommended" | "Default" | null =
      explicit === true
        ? "Recommended"
        : explicit === false || !isDefault
          ? null
          : neutralDefault
            ? "Default"
            : "Recommended";
    return [{ id, label, badge }];
  });
  return {
    id: gateId,
    header: asText(latest.payload.header),
    prompt: asText(latest.payload.prompt),
    options,
    stepKey: latest.step_key ?? null,
    action: asText(latest.payload.action) ?? null,
  };
}

function progressEvents(events: PipelineEnvelope[]): ExperimentDesignProgress[] {
  return events.flatMap((event) => {
    if (event.type !== "experiment_design.progress" || asText(event.payload.phase) !== "power") return [];
    const hypothesisId = asText(event.payload.hypothesis_id);
    const part = asText(event.payload.part);
    if (!hypothesisId || !part) return [];
    return [
      {
        hypothesisId,
        part,
        done: asNumber(event.payload.done),
        total: asNumber(event.payload.total),
        seq: event.seq,
        actor: event.actor ?? undefined,
      },
    ];
  });
}

function summarizeFindings(
  artifact: Record<string, unknown> | null,
  events: PipelineEnvelope[],
): DesignFindingSummary | null {
  if (!artifact) {
    const reviewed = events.findLast((event) => event.type === "review.completed");
    if (!reviewed || typeof reviewed.payload.passed !== "boolean") return null;
    return {
      available: false,
      passed: reviewed.payload.passed,
      round: asNumber(reviewed.payload.round),
      findings: [],
    };
  }
  return {
    available: true,
    passed: typeof artifact.passed === "boolean" ? artifact.passed : undefined,
    round: asNumber(artifact.round),
    incomplete: asText(artifact.incomplete),
    findings: asRecords(artifact.findings).map((row, index) => ({
      id: asText(row.finding_id) ?? asText(row.id) ?? `Finding ${index + 1}`,
      severity: compact(row.severity),
      issue: asText(row.issue),
      status: compact(row.status),
    })),
  };
}

function inferStageRunId(events: PipelineEnvelope[], artifacts: ExperimentDesignArtifact[]): string | null {
  const latestEvent = events.filter((event) => pipelineEnvelopeStageKey(event) === "experiment_design").at(-1);
  if (latestEvent?.stage_run_id) return latestEvent.stage_run_id;

  const candidates = artifacts.filter(({ item }) => item.stage_run_id && isExperimentDesignArtifact(item));
  const latestArtifact = candidates.sort((a, b) => Date.parse(b.item.created_at) - Date.parse(a.item.created_at))[0];
  return latestArtifact?.item.stage_run_id ?? null;
}

/** The views the engine names in its live snapshots, as the phase each belongs to. */
const LIVE_VIEW_PHASE: Record<string, ExperimentDesignViewKey> = {
  "read-inputs": "draft",
  "define-estimands": "improve",
  "build-plan": "improve",
  "validate-design": "improve",
  "review-plan": "review-plan",
  "lock-handoff": "lock-handoff",
  draft: "draft",
  improve: "improve",
};

function asDesignViewKey(value: unknown): ExperimentDesignViewKey | null {
  return typeof value === "string" ? (LIVE_VIEW_PHASE[value] ?? null) : null;
}

interface ExperimentDesignLiveOverlay {
  views: ExperimentDesignViewKey[];
  latestView: ExperimentDesignViewKey | null;
  inputs: Record<string, unknown> | null;
  plan: Record<string, unknown> | null;
  index: Record<string, unknown> | null;
  diagnosis: Record<string, unknown> | null;
  lock: Record<string, unknown> | null;
  lockExplicitNull: boolean;
  decisions: Record<string, unknown> | null;
  story: Record<string, unknown> | null;
  review: Record<string, unknown> | null;
}

function mergeLiveDesignEvents(events: PipelineEnvelope[]): ExperimentDesignLiveOverlay {
  const seenViews = new Set<ExperimentDesignViewKey>();
  let latestView: ExperimentDesignViewKey | null = null;
  let inputs: Record<string, unknown> | null = null;
  let plan: Record<string, unknown> | null = null;
  let index: Record<string, unknown> | null = null;
  let diagnosis: Record<string, unknown> | null = null;
  let lock: Record<string, unknown> | null = null;
  let lockExplicitNull = false;
  let decisions: Record<string, unknown> | null = null;
  let story: Record<string, unknown> | null = null;
  let review: Record<string, unknown> | null = null;

  for (const event of events) {
    if (event.type !== "experiment_design.live.view") continue;
    const view = asDesignViewKey(event.payload.view);
    if (view) {
      seenViews.add(view);
      latestView = view;
    }
    const patch = asRecord(event.payload.patch);
    if (Object.keys(asRecord(patch.inputs)).length) inputs = asRecord(patch.inputs);
    if (Object.keys(asRecord(patch.plan)).length) plan = asRecord(patch.plan);
    if (Object.keys(asRecord(patch.index)).length) index = asRecord(patch.index);
    if (Object.keys(asRecord(patch.diagnosis)).length) diagnosis = asRecord(patch.diagnosis);
    if ("lock" in patch) {
      if (patch.lock === null) {
        lock = null;
        lockExplicitNull = true;
      } else if (Object.keys(asRecord(patch.lock)).length) {
        lock = asRecord(patch.lock);
        lockExplicitNull = false;
      }
    }
    if (Object.keys(asRecord(patch.decisions)).length) decisions = asRecord(patch.decisions);
    if (Object.keys(asRecord(patch.story)).length) story = asRecord(patch.story);
    if (Object.keys(asRecord(patch.review)).length) review = asRecord(patch.review);
  }

  return {
    views: [...seenViews],
    latestView,
    inputs,
    plan,
    index,
    diagnosis,
    lock,
    lockExplicitNull,
    decisions,
    story,
    review,
  };
}

function syntheticInputArtifacts(
  existing: ExperimentDesignArtifact[],
  liveInputs: Record<string, unknown> | null,
): ExperimentDesignArtifact[] {
  if (!liveInputs) return existing;
  const result = [...existing];
  const hasHyp = result.some((item) => item.item.schema_id === "hypothesis.set/v1" && item.body);
  const hasSnap = result.some((item) => item.item.schema_id === "dataset.snapshot/v1" && item.body);
  const liveHyps = asRecords(liveInputs.hypotheses);
  const liveSources = asRecords(liveInputs.sources);
  const liveDict = asRecords(liveInputs.dictionary);

  if (!hasHyp && liveHyps.length) {
    result.push({
      item: {
        id: "live-hypothesis-set",
        schema_id: "hypothesis.set/v1",
        filename: "hypothesis_set.json",
        content_type: "application/json",
        size_bytes: 0,
        created_at: new Date().toISOString(),
      } as RunArtifactItem,
      body: { hypotheses: liveHyps },
    });
  }
  if (!hasSnap && (liveSources.length || liveDict.length)) {
    result.push({
      item: {
        id: "live-dataset-snapshot",
        schema_id: "dataset.snapshot/v1",
        filename: "dataset_snapshot.json",
        content_type: "application/json",
        size_bytes: 0,
        created_at: new Date().toISOString(),
      } as RunArtifactItem,
      body: { sources: liveSources, dictionary: liveDict },
    });
  }
  return result;
}

function decisionsFromLive(live: ExperimentDesignLiveOverlay): DesignDecision[] {
  const storyRows = asRecords(live.story?.decisions).flatMap((row) => {
    const action = asText(row.action);
    if (!action) return [];
    return [
      {
        action,
        actor: asText(row.actor) ?? "methodologist",
        level: asText(row.level),
        outcome: asText(row.outcome),
        choice: asText(row.chosen) ?? asText(row.typed),
        at: asText(row.at),
        confirmed: typeof row.confirmed === "boolean" ? row.confirmed : undefined,
      },
    ];
  });
  if (storyRows.length) return storyRows;
  return asRecords(live.decisions?.decisions).flatMap((row) => {
    const kind = asText(row.kind);
    if (!kind) return [];
    return [
      {
        action: kind,
        actor: asText(row.by) ?? "methodologist",
        outcome: asText(row.status),
        choice: [asText(row.subject), asText(row.value), asText(row.reason)].filter(Boolean).join(" · "),
        at: asText(row.at),
      },
    ];
  });
}

export function parseExperimentDesignModel(input: {
  events: PipelineEnvelope[];
  artifacts: ExperimentDesignArtifact[];
  stageRunId?: string | null;
  status?: string | null;
  interactionMode?: string | null;
  inputs?: ExperimentDesignArtifact[];
}): ExperimentDesignModel {
  const allEvents = [...input.events].sort((a, b) => a.seq - b.seq);
  const stageRunId = input.stageRunId ?? inferStageRunId(allEvents, input.artifacts);
  const events = allEvents.filter(
    (event) =>
      (Boolean(stageRunId) && event.stage_run_id === stageRunId) ||
      (!stageRunId && pipelineEnvelopeStageKey(event) === "experiment_design"),
  );
  const artifacts = input.artifacts.filter((artifact) => !stageRunId || artifact.item.stage_run_id === stageRunId);
  const latestEvent = events.at(-1);
  const statusEvent = events.findLast((event) => event.type === "stage.status_changed");
  const status = input.status ?? asText(statusEvent?.payload.status) ?? null;
  const phaseEvent = events.findLast((event) => Boolean(event.phase));
  const stepEvent = events.findLast((event) => Boolean(event.step_key));
  const live = mergeLiveDesignEvents(events);

  const artifactBody = (schema: string) =>
    [...artifacts]
      .filter((artifact) => artifact.item.schema_id === schema)
      .sort(
        (a, b) =>
          Number(Boolean(b.item.primary)) - Number(Boolean(a.item.primary)) ||
          (b.item.version ?? 0) - (a.item.version ?? 0) ||
          Date.parse(b.item.created_at) - Date.parse(a.item.created_at),
      )[0]?.body ?? null;

  const publishedLock = artifactBody(EXPERIMENT_DESIGN_SCHEMAS.lock);
  const lock = publishedLock ?? (live.lockExplicitNull ? null : live.lock);
  const publishedPlan = artifactBody(EXPERIMENT_DESIGN_SCHEMAS.plan);
  const plan = publishedPlan ?? live.plan;
  const publishedIndex = artifactBody(EXPERIMENT_DESIGN_SCHEMAS.index);
  const indexBody = publishedIndex ?? live.index;
  const publishedDiagnosis = artifactBody(EXPERIMENT_DESIGN_SCHEMAS.diagnosis);
  const diagnosis = publishedDiagnosis ?? live.diagnosis;
  const findings = summarizeFindings(artifactBody(EXPERIMENT_DESIGN_SCHEMAS.findings), events);
  const storyDecisions = decisionsFromArtifacts(artifacts);
  const liveDecisions = decisionsFromLive(live);
  const decisions = storyDecisions.length
    ? storyDecisions
    : liveDecisions.length
      ? liveDecisions
      : decisionsFromEvents(events);
  const indexTests = testsFromIndex(indexBody);

  return {
    stageRunId,
    status,
    phase: asText(phaseEvent?.phase) ?? null,
    stepKey: asText(stepEvent?.step_key) ?? live.latestView ?? null,
    latestSeq: latestEvent?.seq ?? null,
    openGate: openGate(events),
    interactionMode: input.interactionMode ?? null,
    checks: checkEvents(events),
    progress: progressEvents(events),
    decisions: decisions.slice(-10),
    tests: indexTests.length ? indexTests : testsFromPlan(plan),
    plan,
    diagnosis,
    lock,
    isLocked:
      Boolean(lock) ||
      artifacts.some((artifact) => artifact.item.schema_id === EXPERIMENT_DESIGN_SCHEMAS.lock) ||
      events.some(
        (event) =>
          event.type === "artifact.delivered" &&
          (event.payload.schema === EXPERIMENT_DESIGN_SCHEMAS.lock ||
            event.payload.schema_id === EXPERIMENT_DESIGN_SCHEMAS.lock),
      ),
    findings,
    documents: artifacts.filter(({ item }) => item.schema_id !== EXPERIMENT_DESIGN_SCHEMAS.story),
    inputs: syntheticInputArtifacts(input.inputs ?? [], live.inputs),
    liveViews: live.views,
    latestLiveView: live.latestView,
    flow: buildDesignFlow(events),
    round: designRound(live.inputs),
    rows: designRows(live.inputs, plan),
  };
}

export function artifactLabel(schema: string | null | undefined) {
  const labels: Record<string, string> = {
    [EXPERIMENT_DESIGN_SCHEMAS.plan]: "Structured analysis plan",
    [EXPERIMENT_DESIGN_SCHEMAS.index]: "Hypothesis to test map",
    [EXPERIMENT_DESIGN_SCHEMAS.diagnosis]: "Design diagnosis",
    [EXPERIMENT_DESIGN_SCHEMAS.lock]: "Plan lock",
    [EXPERIMENT_DESIGN_SCHEMAS.decisions]: "Researcher decisions",
    [EXPERIMENT_DESIGN_SCHEMAS.findings]: "Independent review",
    [EXPERIMENT_DESIGN_SCHEMAS.story]: "Stage story",
    [EXPERIMENT_DESIGN_SCHEMAS.planDocument]: "Statistical analysis plan",
    [EXPERIMENT_DESIGN_SCHEMAS.preregistration]: "Pre-registration",
    [EXPERIMENT_DESIGN_SCHEMAS.sap]: "Statistical analysis plan",
    [EXPERIMENT_DESIGN_SCHEMAS.rehearsal]: "Analysis rehearsal",
    [EXPERIMENT_DESIGN_SCHEMAS.releaseLog]: "Release log",
  };
  return schema ? (labels[schema] ?? schema) : "Artifact";
}

export function formatDesignLabel(value: string | undefined) {
  if (!value) return "—";
  return value.replaceAll("_", " ").replace(/\b\w/g, (letter) => letter.toUpperCase());
}

const DESIGN_VIEW_ROLE: Record<ExperimentDesignViewKey, AgentRole> = {
  draft: "code",
  improve: "methodologist",
  "review-plan": "reviewer",
  "lock-handoff": "pi",
};

const KNOWN_ROLES = new Set<AgentRole>([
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
]);

function designFeedActor(event: PipelineEnvelope, view: ExperimentDesignViewKey): AgentRole {
  const raw = (event.actor ?? asText(event.payload.actor) ?? "").toLowerCase();
  if (KNOWN_ROLES.has(raw as AgentRole)) return raw as AgentRole;
  if (event.type === "review.completed") return "reviewer";
  if (event.type === "experiment_design.progress") return "code";
  return DESIGN_VIEW_ROLE[view];
}

function designEventView(event: PipelineEnvelope): ExperimentDesignViewKey | null {
  if (event.type === "experiment_design.live.view") return asDesignViewKey(event.payload.view);
  if (event.type === "experiment_design.progress") return "improve";
  if (event.type === "review.completed" || event.type === "experiment_design.review") return "review-plan";
  if (event.type === "experiment_design.locked") return "lock-handoff";
  if (event.type === "experiment_design.span") return "draft";
  if (event.type === "experiment_design.item") {
    const key = asText(event.payload.key)?.toLowerCase() ?? "";
    return key.includes("lock") ? "lock-handoff" : "draft";
  }
  if (event.type === "artifact.delivered") {
    const schema = asText(event.payload.schema ?? event.payload.schema_id) ?? "";
    if (schema === EXPERIMENT_DESIGN_SCHEMAS.lock) return "lock-handoff";
    if (schema === EXPERIMENT_DESIGN_SCHEMAS.findings) return "review-plan";
    return "lock-handoff";
  }
  if (event.type.startsWith("experiment_design.agent")) {
    return asText(event.payload.agent)?.startsWith("review") ? "review-plan" : "improve";
  }
  const step = event.step_key?.toLowerCase() ?? "";
  if (step.includes("review")) return "lock-handoff";
  if (step === "work") return "improve";
  return null;
}

function cleanProse(value: string | undefined): string | undefined {
  const text = value?.trim();
  if (!text || /^\s*(?:\{|\[)/.test(text)) return undefined;
  return text.replace(/\b([a-z0-9]+_[a-z0-9_]+)\b/gi, (token) => token.replaceAll("_", " "));
}

/** Converts Stage 3 events for the selected view into HarnessActivity entries for the in-scene feed. */
export function experimentDesignActivitiesForFeed(
  events: readonly PipelineEnvelope[],
  view: ExperimentDesignViewKey,
): HarnessActivity[] {
  const items: HarnessActivity[] = [];
  for (const event of events) {
    if (
      event.type === "stage.status_changed" ||
      event.type === "run.status" ||
      event.type === "run.gate_opened" ||
      event.type === "run.gate_closed"
    ) {
      continue;
    }
    const mappedView = designEventView(event);
    if (mappedView !== null && mappedView !== view) continue;
    if (mappedView === null && !event.type.startsWith("experiment_design.agent.")) continue;

    let title: string | undefined;
    let detail: string | undefined;
    let status: HarnessActivity["status"] = "done";

    if (event.type === "experiment_design.live.view") {
      title = cleanProse(event.summary ?? undefined) ?? `Updated ${formatDesignLabel(asText(event.payload.key))}`;
    } else if (event.type === "experiment_design.progress") {
      const hid = asText(event.payload.hypothesis_id);
      const part = cleanProse(asText(event.payload.part));
      const done = asNumber(event.payload.done);
      const total = asNumber(event.payload.total);
      title = `Power check${part ? ` · ${part}` : ""}`;
      detail = [hid, done !== undefined && total !== undefined ? `${done} of ${total} simulations` : undefined]
        .filter(Boolean)
        .join(" · ");
    } else if (event.type === "experiment_design.item") {
      const key = formatDesignLabel(asText(event.payload.key));
      const state = asText(event.payload.state)?.toLowerCase();
      title = `${key} check · ${state === "green" ? "Passed" : state === "red" ? "Open" : formatDesignLabel(state)}`;
      detail = cleanProse(asText(event.payload.reason));
      if (state === "red") status = "refused";
    } else if (event.type === "review.completed") {
      const passed = event.payload.passed === true;
      const round = asNumber(event.payload.round);
      title = passed ? "Independent review passed" : "Independent review requested revisions";
      detail = round !== undefined ? `Round ${round}` : undefined;
      if (!passed) status = "refused";
    } else if (event.type === "artifact.delivered") {
      title = `Published ${artifactLabel(asText(event.payload.schema ?? event.payload.schema_id))}`;
    } else if (event.type === "experiment_design.provider_unavailable") {
      const pauses = asNumber(event.payload.pauses);
      title =
        pauses !== undefined ? `Model service busy · retry pause ${pauses}` : "Model service temporarily unavailable";
      detail = cleanProse(event.summary ?? undefined);
      status = "refused";
    } else if (event.type.startsWith("experiment_design.agent.")) {
      const toolName = asText(event.payload.tool ?? event.payload.name);
      if (event.type === "experiment_design.agent.tool" && toolName) {
        let argDetail: string | undefined;
        const rawArgs = asText(event.payload.args);
        if (rawArgs) {
          try {
            const parsed = JSON.parse(rawArgs) as Record<string, unknown>;
            const nameVal = asText(parsed.name);
            const keyVal = asText(parsed.key) ?? asText(parsed.hypothesis_id) ?? asText(parsed.field);
            argDetail = [nameVal, keyVal].filter(Boolean).join(" · ") || undefined;
          } catch {
            argDetail = undefined;
          }
        }
        title = argDetail ? `${formatDesignLabel(toolName)} · ${argDetail}` : formatDesignLabel(toolName);
        detail = cleanProse(asText(event.payload.reason ?? event.payload.error));
        if (event.payload.ok === false) status = "refused";
      } else if (event.type === "experiment_design.agent.turn") {
        const turnNum = asNumber(event.payload.turn);
        const tools = Array.isArray(event.payload.tools) ? event.payload.tools.length : 0;
        const modelMs = asNumber(event.payload.model_ms);
        title =
          turnNum !== undefined
            ? `Completed turn ${turnNum}`
            : (cleanProse(event.summary ?? undefined) ?? "Turn completed");
        const parts = [
          tools > 0 ? `${tools} ${tools === 1 ? "tool call" : "tool calls"}` : null,
          modelMs !== undefined && modelMs > 0 ? `${(modelMs / 1000).toFixed(1)}s` : null,
        ].filter(Boolean);
        detail = parts.length ? parts.join(" · ") : cleanProse(asText(event.payload.note));
      } else {
        title =
          cleanProse(event.summary ?? undefined) ?? (toolName ? formatDesignLabel(toolName) : "Agent step recorded");
        detail = cleanProse(asText(event.payload.reason ?? event.payload.error));
      }
      if (event.type === "experiment_design.agent.tool.failed") status = "refused";
    } else {
      continue;
    }

    items.push({
      id: `${event.seq}-${event.type}`,
      actor: designFeedActor(event, view),
      title,
      detail,
      status,
      turn: asNumber(event.payload.turn),
      durationMs: asNumber(event.payload.ms ?? event.payload.duration_ms),
    });
  }
  return items;
}
