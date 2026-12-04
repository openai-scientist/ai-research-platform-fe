import type { AgentRole } from "@/lib/run-stream/contract";
import type { PipelineEnvelope } from "@/lib/run-stream/pipeline-adapter";

export type ExperimentDesignActivityItem = {
  seq: number;
  actor?: AgentRole | "you";
  source: string;
  title: string;
  status?: string;
  statusVariant?: "secondary" | "destructive" | "outline";
};

const PLAN_SCHEMA = "experiment_design.plan/v1";
const LOCK_SCHEMA = "experiment_design.lock/v1";

const text = (value: unknown) => (typeof value === "string" && value.trim() ? value.trim() : undefined);
const record = (value: unknown): Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
const label = (value: string) => value.replaceAll("_", " ").replace(/\b\w/g, (letter) => letter.toUpperCase());

function actorOf(value: string | null | undefined): ExperimentDesignActivityItem["actor"] {
  if (value === "user" || value === "researcher") return "you";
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
  return value && roles.includes(value as AgentRole) ? (value as AgentRole) : undefined;
}

function checkStatus(value: string) {
  switch (value.toLowerCase()) {
    case "green":
      return { label: "Passed", variant: "secondary" as const };
    case "red":
      return { label: "Needs work", variant: "destructive" as const };
    case "amber":
      return { label: "Review needed", variant: "outline" as const };
    case "needs_you":
      return { label: "Needs your input", variant: "outline" as const };
    case "not_applicable":
      return { label: "Not applicable", variant: "outline" as const };
    default:
      return { label: label(value), variant: "outline" as const };
  }
}

function isDesignStageEvent(event: PipelineEnvelope) {
  return event.stage_key === "experiment_design" || event.type.startsWith("experiment_design.");
}

function terminalStatus(event: PipelineEnvelope) {
  if (event.type === "run.cancelled") return "Run stopped";
  const raw = text(event.payload.status)?.toLowerCase();
  if (event.type === "run.status" && raw) {
    if (raw === "completed") return "Run completed";
    if (["failed", "budget_exceeded"].includes(raw)) return "Run failed";
    if (["stopped", "cancelled", "canceled"].includes(raw)) return "Run stopped";
  }
  if (event.type === "stage.status_changed" && raw) {
    if (raw === "completed") return "Experiment Design completed";
    if (raw === "failed") return "Experiment Design failed";
    if (["stopped", "cancelled", "canceled"].includes(raw)) return "Experiment Design stopped";
  }
  return undefined;
}

/** Maps only researcher-facing Experiment Design milestones from the shared raw run stream. */
export function buildExperimentDesignActivity(events: readonly PipelineEnvelope[] | undefined) {
  const ordered = [...(events ?? [])].sort((a, b) => a.seq - b.seq);
  const designEvents = ordered.filter(isDesignStageEvent);
  const stageRunId = designEvents.findLast((event) => event.stage_run_id)?.stage_run_id;
  const attempt = designEvents.filter((event) => !stageRunId || event.stage_run_id === stageRunId);
  const attemptStart = attempt[0]?.seq ?? 0;
  const entries: ExperimentDesignActivityItem[] = [];
  const latestCheckState = new Map<string, string>();
  const published = new Set<string>();
  const requestedGates = new Map<string, Map<string, string>>();
  const answeredGates = new Set<string>();
  const reviewOutcomes = new Map<string, boolean>();

  for (const event of attempt) {
    if (event.type === "experiment_design.item") {
      const key = text(event.payload.key);
      const state = text(event.payload.state);
      if (!key || !state || latestCheckState.get(key) === state) continue;
      latestCheckState.set(key, state);
      const result = checkStatus(state);
      entries.push({
        seq: event.seq,
        actor: actorOf(event.actor),
        source: "Experiment Design",
        title: label(key),
        status: result.label,
        statusVariant: result.variant,
      });
      continue;
    }

    if (event.type === "run.gate_opened") {
      const gateId = text(event.payload.gate_id);
      if (!gateId || requestedGates.has(gateId)) continue;
      const options = Array.isArray(event.payload.options)
        ? event.payload.options.flatMap((option) => {
            const row = record(option);
            const id = text(row.option_id);
            const optionLabel = text(row.label);
            return id && optionLabel ? [[id, optionLabel] as const] : [];
          })
        : [];
      requestedGates.set(gateId, new Map(options));
      entries.push({
        seq: event.seq,
        actor: actorOf(event.actor),
        source: "Researcher decision",
        title: "Decision requested",
      });
      continue;
    }

    if (event.type === "decision.recorded") {
      const action = text(event.payload.action)?.toLowerCase();
      const gateId = text(event.payload.gate_id);
      if (action === "answer_gate" && gateId) {
        if (answeredGates.has(gateId)) continue;
        answeredGates.add(gateId);
        const optionId = text(event.payload.option_id);
        const optionLabel = optionId ? (requestedGates.get(gateId)?.get(optionId) ?? label(optionId)) : undefined;
        entries.push({
          seq: event.seq,
          actor: actorOf(event.actor),
          source: "Researcher decision",
          title: "Decision answered",
          ...(optionLabel ? { status: optionLabel, statusVariant: "secondary" as const } : {}),
        });
      }
      continue;
    }

    if (event.type === "artifact.delivered") {
      const schema = text(event.payload.schema) ?? text(event.payload.schema_id);
      if (![PLAN_SCHEMA, LOCK_SCHEMA].includes(schema ?? "") || published.has(schema ?? "")) continue;
      published.add(schema ?? "");
      entries.push({
        seq: event.seq,
        actor: actorOf(event.actor),
        source: "Experiment Design",
        title: schema === LOCK_SCHEMA ? "Plan locked" : "Plan published",
        status: schema === LOCK_SCHEMA ? "Locked" : "Published",
        statusVariant: "secondary",
      });
      continue;
    }

    if (event.type === "review.completed" && typeof event.payload.passed === "boolean") {
      const round = text(event.payload.round) ?? "latest";
      if (reviewOutcomes.get(round) === event.payload.passed) continue;
      reviewOutcomes.set(round, event.payload.passed);
      entries.push({
        seq: event.seq,
        actor: actorOf(event.actor),
        source: "Independent review",
        title: event.payload.passed ? "Review passed" : "Review needs changes",
        status: event.payload.passed ? "Passed" : "Needs work",
        statusVariant: event.payload.passed ? "secondary" : "destructive",
      });
    }
  }

  const terminal = ordered
    .filter((event) => event.seq >= attemptStart && (!event.stage_run_id || event.stage_run_id === stageRunId))
    .map((event) => ({ event, title: terminalStatus(event) }))
    .filter((row): row is { event: PipelineEnvelope; title: string } => Boolean(row.title))
    .at(-1);

  if (terminal) {
    entries.push({
      seq: terminal.event.seq,
      actor: actorOf(terminal.event.actor),
      source: "Run status",
      title: terminal.title,
      status: terminal.title.replace(/^Experiment Design |^Run /, ""),
      statusVariant: terminal.title.endsWith("failed") ? "destructive" : "outline",
    });
  }

  return entries.sort((a, b) => a.seq - b.seq);
}
