import type { AgentRole } from "@/lib/run-stream/contract";
import type { PipelineEnvelope } from "@/lib/run-stream/pipeline-adapter";

import type { ExperimentDesignModel, ExperimentDesignTask, ExperimentDesignViewKey } from "./experiment-design-model";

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

function itemTask(event: PipelineEnvelope): ExperimentDesignTask | null {
  const key = text(event.payload.key);
  const state = text(event.payload.state);
  if (!key || !state) return null;
  const stateResult = checkStatus(state);
  const title =
    key === "estimands" ? "Define the estimands" : key === "programs" ? "Build the test programs" : "Lock readiness";
  return {
    seq: event.seq,
    actor: actorOf(event.actor),
    source: "Experiment Design",
    title,
    detail: text(event.payload.reason),
    status: stateResult.label,
    statusVariant: stateResult.variant,
  };
}

/** Tasks shown in Now are derived from the selected view and this attempt's ordered evidence. */
export function buildExperimentDesignTasks(
  events: readonly PipelineEnvelope[] | undefined,
  model: ExperimentDesignModel,
  view: ExperimentDesignViewKey,
): ExperimentDesignTask[] {
  const ordered = [...(events ?? [])]
    .filter((event) => event.stage_run_id === model.stageRunId)
    .sort((a, b) => a.seq - b.seq);
  const tasks: ExperimentDesignTask[] = [];
  const checks = ordered.filter((event) => event.type === "experiment_design.item");
  const checkFor = (key: string) => checks.filter((event) => text(event.payload.key) === key).at(-1);

  if (view === "draft") {
    for (const artifact of model.inputs) {
      tasks.push({
        source: "Accepted input",
        title: artifact.item.schema_id === "hypothesis.set/v1" ? "Accepted hypotheses" : "Accepted dataset snapshot",
        detail: artifact.unavailable
          ? "The artifact content could not be loaded."
          : `Accepted for this attempt · v${artifact.item.version ?? 1}`,
        status: artifact.unavailable ? "Unavailable" : "Available",
        statusVariant: artifact.unavailable ? "destructive" : "secondary",
      });
    }
  }

  if (view === "draft") {
    for (const step of model.flow.draft.steps) {
      tasks.push({
        seq: step.seq,
        actor: "code",
        source: "Code",
        title: step.words,
        status: "Done",
        statusVariant: "secondary",
      });
    }
  }

  if (view === "improve") {
    for (const entry of model.flow.improve.entries.slice(-12)) {
      if (entry.kind === "tool") {
        tasks.push({
          seq: entry.seq,
          actor: "methodologist",
          source: entry.hypotheses.length ? entry.hypotheses.join(", ") : "Design work",
          title: entry.ok ? entry.words : `Refused: ${entry.words}`,
          detail: entry.ok ? (entry.detail ?? undefined) : (entry.why ?? undefined),
          status: entry.ok ? "Done" : "Refused",
          statusVariant: entry.ok ? "secondary" : "destructive",
        });
      } else if (entry.kind === "ask") {
        tasks.push({
          seq: entry.seq,
          actor: "you",
          source: "Your decision",
          title: entry.question,
          detail: entry.answer ? `You chose: ${entry.answer}` : undefined,
          status: entry.answer ? "Answered" : "Waiting",
          statusVariant: entry.answer ? "secondary" : "outline",
        });
      }
    }
  }

  if (view === "improve") {
    const relevant: string[] = [];
    for (const key of relevant) {
      const event = checkFor(key);
      if (!event) continue;
      const task = itemTask(event);
      if (task) tasks.push(task);
    }
    {
      // one line per hypothesis and part, at its latest count: the first event of a part says 0 of n
      const latestProgress = new Map<string, PipelineEnvelope>();
      for (const row of ordered) {
        if (row.type !== "experiment_design.progress" || row.payload.phase !== "power") continue;
        latestProgress.set(`${text(row.payload.hypothesis_id)}:${text(row.payload.part)}`, row);
      }
      for (const event of latestProgress.values()) {
        const hypothesis = text(event.payload.hypothesis_id);
        const part = text(event.payload.part);
        if (!hypothesis || !part) continue;
        const done = typeof event.payload.done === "number" ? event.payload.done : undefined;
        const total = typeof event.payload.total === "number" ? event.payload.total : undefined;
        tasks.push({
          seq: event.seq,
          actor: actorOf(event.actor),
          source: "Rehearsal on simulated data",
          title: `${hypothesis} · ${formatActivityLabel(part)}`,
          detail:
            done !== undefined && total !== undefined ? `${done} of ${total} simulated runs` : text(event.summary),
          ...(done !== undefined && total !== undefined ? { status: `${done} / ${total}` } : {}),
          statusVariant: "outline",
        });
      }
      if (model.diagnosis) {
        const diagnosisEvent = ordered.findLast(
          (event) =>
            event.type === "artifact.delivered" &&
            (text(event.payload.schema) ?? text(event.payload.schema_id)) === "experiment_design.design_diagnosis/v1",
        );
        tasks.push({
          ...(diagnosisEvent ? { seq: diagnosisEvent.seq, actor: actorOf(diagnosisEvent.actor) } : {}),
          source: "Rehearsal on simulated data",
          title: "Rehearsal results recorded",
          detail: "How each test did on simulated data is shown in this step.",
          status: "Recorded",
          statusVariant: "secondary",
        });
      }
    }
  }

  if (view === "review-plan") {
    for (const event of ordered.filter(
      (row) => row.type === "review.completed" && typeof row.payload.passed === "boolean",
    )) {
      const round = typeof event.payload.round === "number" ? `Round ${event.payload.round}` : "Review round";
      const passed = event.payload.passed === true;
      tasks.push({
        seq: event.seq,
        actor: actorOf(event.actor),
        source: "Independent review",
        title: round,
        detail: passed ? "No issues were raised." : "The reviewer asked for changes.",
        status: passed ? "Passed" : "Needs work",
        statusVariant: passed ? "secondary" : "destructive",
      });
    }
    if (model.findings?.incomplete) {
      // the recorded verdict of the last round; a reviewer that gave no answer leaves the review unfinished
      const lastSeq = tasks.findLast((task) => task.seq !== undefined)?.seq ?? 0;
      tasks.push({
        seq: lastSeq + 0.5,
        source: "Independent review",
        title: model.findings.round !== undefined ? `Round ${model.findings.round}` : "Review",
        detail: "The review did not finish: a reviewer gave no answer in time.",
        status: "Incomplete",
        statusVariant: "destructive",
      });
    }
    if (model.findings?.available) {
      for (const finding of model.findings.findings) {
        tasks.push({
          source: "Review finding",
          title: finding.severity ? formatActivityLabel(finding.severity) : "Finding",
          detail: finding.issue,
          status: finding.status ? formatActivityLabel(finding.status) : undefined,
          statusVariant: finding.status === "open" ? "destructive" : "outline",
        });
      }
    }
  }

  if (view === "lock-handoff") {
    const lockCheck = checkFor("lock");
    if (lockCheck) {
      const task = itemTask(lockCheck);
      if (task) tasks.push(task);
    }
    for (const event of ordered) {
      const schema = text(event.payload.schema) ?? text(event.payload.schema_id);
      if (event.type === "artifact.delivered" && schema === "experiment_design.plan/v1") {
        tasks.push({
          seq: event.seq,
          actor: actorOf(event.actor),
          source: "Experiment Design",
          title: "Statistical plan published",
          status: "Published",
          statusVariant: "secondary",
        });
      }
      if (
        event.type === "experiment_design.action" &&
        /lock_plan|reopen_lock/i.test(text(event.payload.action) ?? "")
      ) {
        tasks.push({
          seq: event.seq,
          actor: actorOf(event.actor),
          source: "Researcher decision",
          title: formatActivityLabel(text(event.payload.action) ?? "Plan decision"),
          detail: text(event.summary) ?? text(event.payload.outcome) ?? text(event.payload.reason),
        });
      }
      if (event.type === "decision.recorded" && text(event.payload.action)?.toLowerCase() === "stop") {
        tasks.push({
          seq: event.seq,
          actor: actorOf(event.actor),
          source: "Researcher decision",
          title: "Stop decision",
          detail: text(event.summary) ?? text(event.payload.reason),
          status: "Stopped",
          statusVariant: "outline",
        });
      }
      if (event.type === "artifact.delivered" && schema === "experiment_design.lock/v1") {
        tasks.push({
          seq: event.seq,
          actor: actorOf(event.actor),
          source: "Experiment Design",
          title: "Plan locked",
          status: "Locked",
          statusVariant: "secondary",
        });
      }
    }
  }

  return tasks.sort((a, b) => (a.seq ?? 0) - (b.seq ?? 0));
}

function formatActivityLabel(value: string) {
  return value.replaceAll("_", " ").replace(/\b\w/g, (letter) => letter.toUpperCase());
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
        title: `Check: ${label(key)}`,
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
        title: "Plan",
        status: schema === LOCK_SCHEMA ? "Locked" : "Published",
        statusVariant: "secondary",
      });
      continue;
    }

    if (event.type === "review.completed" && typeof event.payload.passed === "boolean") {
      const roundValue = event.payload.round;
      const round = typeof roundValue === "string" || typeof roundValue === "number" ? String(roundValue) : "latest";
      if (reviewOutcomes.get(round) === event.payload.passed) continue;
      reviewOutcomes.set(round, event.payload.passed);
      entries.push({
        seq: event.seq,
        actor: actorOf(event.actor),
        source: "Independent review",
        title: `Review · ${round === "latest" ? "Latest round" : `Round ${round}`}`,
        status: event.payload.passed ? "Passed" : "Needs work",
        statusVariant: event.payload.passed ? "secondary" : "destructive",
      });
    }
  }

  const terminal = ordered
    .filter(
      (event) =>
        event.seq >= attemptStart &&
        (["run.status", "run.cancelled"].includes(event.type) ||
          !event.stage_run_id ||
          event.stage_run_id === stageRunId),
    )
    .map((event) => ({ event, title: terminalStatus(event) }))
    .filter((row): row is { event: PipelineEnvelope; title: string } => Boolean(row.title))
    .at(-1);
  const stopDecision = !terminal
    ? attempt.findLast(
        (event) => event.type === "decision.recorded" && text(event.payload.action)?.toLowerCase() === "stop",
      )
    : undefined;

  const terminalEvent = terminal?.event ?? stopDecision;
  if (terminalEvent) {
    const result = terminal?.title ?? "Run stopped";
    const stageStatus = terminalEvent.type === "stage.status_changed";
    const statusVariant = result.endsWith("failed")
      ? "destructive"
      : result.endsWith("completed")
        ? "secondary"
        : "outline";
    entries.push({
      seq: terminalEvent.seq,
      actor: actorOf(terminalEvent.actor),
      source: stageStatus ? "Experiment Design" : "Run status",
      title: stageStatus ? "Stage status" : "Run status",
      status: label(result.replace(/^Experiment Design |^Run /, "")),
      statusVariant,
    });
  }

  return entries.sort((a, b) => a.seq - b.seq);
}
