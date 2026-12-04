import type { RunArtifactItem } from "@/lib/api/services/fetch-artifacts";
import type { PipelineEnvelope } from "@/lib/run-stream/pipeline-adapter";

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
  findings: { id: string; severity?: string; issue?: string; status?: string }[];
};

export type ExperimentDesignModel = {
  stageRunId: string | null;
  status: string | null;
  phase: string | null;
  stepKey: string | null;
  latestSeq: number | null;
  openGate: { id: string; header?: string; prompt?: string; options: string[] } | null;
  interactionMode: string | null;
  checks: DesignCheck[];
  decisions: DesignDecision[];
  tests: DesignTest[];
  plan: Record<string, unknown> | null;
  diagnosis: Record<string, unknown> | null;
  lock: Record<string, unknown> | null;
  isLocked: boolean;
  findings: DesignFindingSummary | null;
  documents: ExperimentDesignArtifact[];
};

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
  const options = asRecords(latest.payload.options).flatMap((option) => asText(option.label) ?? []);
  return {
    id: gateId,
    header: asText(latest.payload.header),
    prompt: asText(latest.payload.prompt),
    options,
  };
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

export function parseExperimentDesignModel(input: {
  events: PipelineEnvelope[];
  artifacts: ExperimentDesignArtifact[];
  stageRunId?: string | null;
  status?: string | null;
  interactionMode?: string | null;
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
  const artifactBody = (schema: string) =>
    [...artifacts]
      .filter((artifact) => artifact.item.schema_id === schema)
      .sort(
        (a, b) =>
          Number(Boolean(b.item.primary)) - Number(Boolean(a.item.primary)) ||
          (b.item.version ?? 0) - (a.item.version ?? 0) ||
          Date.parse(b.item.created_at) - Date.parse(a.item.created_at),
      )[0]?.body ?? null;
  const lock = artifactBody(EXPERIMENT_DESIGN_SCHEMAS.lock);
  const plan = artifactBody(EXPERIMENT_DESIGN_SCHEMAS.plan);
  const findings = summarizeFindings(artifactBody(EXPERIMENT_DESIGN_SCHEMAS.findings), events);
  const storyDecisions = decisionsFromArtifacts(artifacts);
  const decisions = storyDecisions.length ? storyDecisions : decisionsFromEvents(events);

  return {
    stageRunId,
    status,
    phase: asText(phaseEvent?.phase) ?? null,
    stepKey: asText(stepEvent?.step_key) ?? null,
    latestSeq: latestEvent?.seq ?? null,
    openGate: openGate(events),
    interactionMode: input.interactionMode ?? null,
    checks: checkEvents(events),
    decisions: decisions.slice(-10),
    tests: testsFromIndex(artifactBody(EXPERIMENT_DESIGN_SCHEMAS.index)).length
      ? testsFromIndex(artifactBody(EXPERIMENT_DESIGN_SCHEMAS.index))
      : testsFromPlan(plan),
    plan,
    diagnosis: artifactBody(EXPERIMENT_DESIGN_SCHEMAS.diagnosis),
    lock,
    isLocked:
      artifacts.some((artifact) => artifact.item.schema_id === EXPERIMENT_DESIGN_SCHEMAS.lock) ||
      events.some(
        (event) =>
          event.type === "artifact.delivered" &&
          (event.payload.schema === EXPERIMENT_DESIGN_SCHEMAS.lock ||
            event.payload.schema_id === EXPERIMENT_DESIGN_SCHEMAS.lock),
      ),
    findings,
    documents: artifacts.filter(({ item }) => item.schema_id !== EXPERIMENT_DESIGN_SCHEMAS.story),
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
    [EXPERIMENT_DESIGN_SCHEMAS.planDocument]: "Experiment plan",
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
