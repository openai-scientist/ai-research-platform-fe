import {
  type ExecutionModel,
  type ExecutionProgram,
  type ExecutionView,
  executionGateView,
  executionViewLabel,
  executionViews,
} from "./execution-model";

export type ExecutionTask = {
  id: string;
  title: string;
  detail?: string;
  status: string;
  tone: "active" | "complete" | "waiting" | "recorded" | "quiet";
};

const human = (value: string) => value.replaceAll("_", " ").replace(/\b\w/g, (letter) => letter.toUpperCase());

function programTask(program: ExecutionProgram, model: ExecutionModel, live: boolean): ExecutionTask {
  const receipt = model.receipts.find((item) => item.entryId === program.entryId);
  const progress = model.progressEvents.findLast((item) => item.entryId === program.entryId);
  const current = Boolean(progress && progress.seq === model.progress?.seq && live && !model.openGate);
  const detail = progress
    ? `${human(progress.phase)} run · starts ${progress.place} of ${progress.total}`
    : receipt?.receivedAt
      ? `Platform receipt · ${new Date(receipt.receivedAt).toLocaleString()}`
      : undefined;
  return {
    id: program.entryId,
    title: `${program.hypothesisId} · ${program.label}`,
    detail,
    status: current ? "Starting" : receipt ? "Receipt received" : progress ? "Start recorded" : "No start event",
    tone: current ? "active" : receipt ? "complete" : progress ? "recorded" : "quiet",
  };
}

function tasksForView(model: ExecutionModel, view: ExecutionView, live: boolean): ExecutionTask[] {
  if (view === "verify") {
    const tasks: ExecutionTask[] = [];
    if (model.plan) tasks.push({ id: "plan", title: "Disclosed analysis plan", status: "Available", tone: "complete" });
    if (model.lock)
      tasks.push({
        id: "lock",
        title: "Plan lock",
        detail: "Lock metadata is recorded.",
        status: "Locked",
        tone: "complete",
      });
    if (model.plan && Array.isArray(model.plan.open_gaps)) {
      for (const [index, gap] of model.plan.open_gaps.entries()) {
        const row = typeof gap === "object" && gap !== null ? (gap as Record<string, unknown>) : {};
        const detail = typeof row.text === "string" ? row.text : undefined;
        tasks.push({
          id: `gap-${index}`,
          title: "Recorded design limitation",
          detail,
          status: "Open",
          tone: "waiting",
        });
      }
    }
    return tasks;
  }

  if (view === "analyze") {
    const planned = model.programs.map((program) => programTask(program, model, live));
    const plannedIds = new Set(model.programs.map((program) => program.entryId));
    const observed = new Map<string, ExecutionTask>();
    for (const progress of model.progressEvents) {
      if (plannedIds.has(progress.entryId)) continue;
      const current = progress.seq === model.progress?.seq && live && !model.openGate;
      observed.set(progress.entryId, {
        id: `progress-${progress.entryId}`,
        title: `${progress.hypothesisId} · ${human(progress.kind)} program`,
        detail: `${human(progress.phase)} run · starts ${progress.place} of ${progress.total} · ${progress.entryId}`,
        status: current ? "Starting" : "Start recorded",
        tone: current ? "active" : "recorded",
      });
    }
    return [...planned, ...observed.values()];
  }

  if (view === "evidence") {
    // The researcher's decision to open the sealed results belongs to this step: nothing below can
    // be checked until the results are open.
    if (!model.explore && !model.releasedAt) {
      if (model.openGate && executionGateView(model.openGate.action) === "evidence")
        return [
          {
            id: model.openGate.id,
            title: model.openGate.header ?? "Open the sealed results",
            detail: model.openGate.prompt ?? undefined,
            status: "Waiting for the researcher",
            tone: "waiting",
          },
        ];
      return [];
    }
    const byHypothesis = model.hypotheses.map((hypothesis) => {
      const records = model.records.filter((record) => record.hypothesisIds.includes(hypothesis.id));
      const progress = model.progressEvents.findLast(
        (item) => item.hypothesisId === hypothesis.id && item.phase === "rerun",
      );
      const current = Boolean(progress && progress.seq === model.progress?.seq && live && !model.openGate);
      const receipt = hypothesis.programId
        ? model.receipts.find((item) => item.entryId === hypothesis.programId)
        : undefined;
      const recordIds = new Set(records.map((record) => record.recordId));
      if (!records.length && !progress && !receipt) return null;
      const checks = records.flatMap((record) => record.diagnosticChecks);
      const secondPath = records.find((record) => record.secondPath)?.secondPath;
      const reruns = model.attempts.filter(
        (attempt) => attempt.afterSeeingResults && attempt.recordIds.some((id) => recordIds.has(id)),
      );
      const details = [
        records.length ? `${records.length} evidence ${records.length === 1 ? "record" : "records"}` : null,
        checks.length ? `Checks: ${[...new Set(checks)].join(", ")}` : null,
        secondPath ? `Independent second computation: ${human(secondPath)}` : null,
        reruns.length ? `${reruns.length} recorded rerun ${reruns.length === 1 ? "attempt" : "attempts"}` : null,
      ].filter(Boolean);
      return {
        id: hypothesis.id,
        title: `${hypothesis.id} · Evidence checks`,
        ...(details.length ? { detail: details.join(" · ") } : {}),
        status: current
          ? "Rerun starting"
          : records.length
            ? "Evidence recorded"
            : receipt
              ? "Receipt received"
              : "Rerun start recorded",
        tone: current ? "active" : records.length ? "complete" : "recorded",
      } as ExecutionTask;
    });
    return byHypothesis.filter((task): task is ExecutionTask => task !== null);
  }

  if (view === "interpret") {
    if (model.explore) {
      const chosen: ExecutionTask[] = model.chosenFindings.map((finding) => ({
        id: finding.nodeId,
        title: `${finding.hypothesisId} · Recorded exploratory choice`,
        detail: finding.line,
        status: "Recorded",
        tone: "recorded" as const,
      }));
      if (model.openGate && executionGateView(model.openGate.action) === "interpret") {
        chosen.push({
          id: model.openGate.id,
          title: model.openGate.header ?? "Findings choice",
          detail: model.openGate.prompt ?? "",
          status: "Waiting for the researcher",
          tone: "waiting",
        });
      }
      return chosen;
    }
    const accepted = Array.isArray(model.bundle?.claim_acceptances) ? model.bundle.claim_acceptances : [];
    const interpretations = model.bundle?.interpretation;
    const tasks: ExecutionTask[] = [];
    for (const hypothesis of model.hypotheses) {
      const acceptance = accepted.find((item) => {
        if (typeof item !== "object" || item === null) return false;
        return (item as Record<string, unknown>).hypothesis_id === hypothesis.id;
      });
      const interpretation =
        typeof interpretations === "object" && interpretations !== null
          ? (interpretations as Record<string, unknown>)[hypothesis.id]
          : null;
      if (acceptance) {
        const row = acceptance as Record<string, unknown>;
        tasks.push({
          id: `acceptance-${hypothesis.id}`,
          title: `${hypothesis.id} · Claim decision`,
          detail: typeof row.teach_back === "string" ? row.teach_back : undefined,
          status: row.accepted === true ? "Accepted" : "Not accepted",
          tone: "recorded",
        });
      }
      if (interpretation) {
        tasks.push({
          id: `interpretation-${hypothesis.id}`,
          title: `${hypothesis.id} · Interpretation`,
          status: "Recorded",
          tone: "complete",
        });
      }
    }
    if (model.openGate && executionGateView(model.openGate.action) === "interpret") {
      tasks.push({
        id: model.openGate.id,
        title: model.openGate.header ?? "Researcher decision",
        detail: model.openGate.prompt ?? undefined,
        status: "Waiting for the researcher",
        tone: "waiting",
      });
    }
    return tasks;
  }

  if (view === "explore")
    return model.treeNodes.map((node) => ({
      id: node.id,
      title: node.hypothesisId ? `${node.hypothesisId} · Exploratory finding` : "Exploratory finding",
      detail: node.line,
      status: human(node.status),
      tone: node.status === "open" ? "active" : "recorded",
    }));

  if (view === "report") {
    const tasks: ExecutionTask[] = [];
    if (model.resultsMarkdown)
      tasks.push({ id: "results-report", title: "Results report", status: "Available", tone: "complete" });
    if (model.findingMarkdown)
      tasks.push({ id: "finding-report", title: "Findings report", status: "Available", tone: "complete" });
    return tasks;
  }

  return [];
}

export function executionTasks(model: ExecutionModel, view: ExecutionView, live: boolean) {
  return tasksForView(model, view, live);
}

export function executionStepTitle(model: ExecutionModel, view: ExecutionView) {
  if (model.explore)
    return view === "explore" ? "Try analyses" : view === "interpret" ? "Choose findings" : "Read report";
  return executionViewLabel(view);
}

export function gateTargetView(model: ExecutionModel) {
  return model.openGate ? executionGateView(model.openGate.action) : null;
}

export function executionSessionFinished(model: ExecutionModel): boolean {
  const normalizedStatus = model.status?.toUpperCase() ?? "";
  if (["COMPLETED", "ACCEPTED", "PUBLISHED", "STOPPED", "CANCELLED", "CANCELED", "FAILED"].includes(normalizedStatus)) {
    return true;
  }
  const lastTerminalSeq = model.stageEvents.reduce((maxSeq, event) => {
    if (event.type === "run.published" || event.type === "execution.agent.done") {
      return Math.max(maxSeq, event.seq);
    }
    return maxSeq;
  }, -1);
  if (lastTerminalSeq < 0) return false;
  const hasNewerWork = model.stageEvents.some(
    (event) =>
      event.seq > lastTerminalSeq &&
      (event.type === "execution.agent.tool" ||
        event.type === "execution.agent.turn" ||
        event.type === "execution.progress" ||
        event.type === "execution.span"),
  );
  return !hasNewerWork;
}

export type ExecutionStepState = {
  key: ExecutionView;
  label: string;
  waiting: boolean;
  active: boolean;
  done: boolean;
  recorded: boolean;
  gate: boolean;
  progress?: number;
};

export function resolveExecutionStepStates(
  model: ExecutionModel,
  live: boolean,
): {
  steps: ExecutionStepState[];
  workingView: ExecutionView | null;
  waitingView: ExecutionView | null;
  sessionFinished: boolean;
} {
  const views = executionViews(model.explore);
  const waitingView = gateTargetView(model);
  const sessionFinished = executionSessionFinished(model);
  const normalizedStatus = model.status?.toUpperCase() ?? "";
  const effectiveLive = live && !sessionFinished;

  // Once the results are open, the steps before Check evidence are behind the run: the recomputation
  // after the unseal belongs to checking the evidence, not to running the analyses again.
  const released = Boolean(model.releasedAt);
  const beforeRelease = (key: ExecutionView) => released && (key === "verify" || key === "analyze");
  const raw = views.map((key) => {
    const tasks = executionTasks(model, key, effectiveLive);
    const waiting = key === waitingView;
    const explicitActive =
      effectiveLive && !waiting && !beforeRelease(key) && tasks.some((task) => task.tone === "active");
    const recorded =
      tasks.some((task) => task.tone === "complete" || task.tone === "recorded") ||
      (model.explore && key === "explore" && model.treeNodes.length > 0 && !effectiveLive);
    const done =
      !waiting &&
      !explicitActive &&
      (normalizedStatus === "ACCEPTED" ||
        beforeRelease(key) ||
        (tasks.length > 0 && tasks.every((task) => task.tone === "complete" || task.tone === "recorded")));

    let progress: number | undefined;
    if (key === "analyze" && model.programs.length > 0) {
      const receiptCount = model.programs.filter((program) =>
        model.receipts.some((receipt) => receipt.entryId === program.entryId),
      ).length;
      if (receiptCount > 0 && receiptCount < model.programs.length) {
        progress = Math.round((receiptCount / model.programs.length) * 100);
      }
    }

    return {
      key,
      label: executionStepTitle(model, key),
      waiting,
      explicitActive,
      done,
      recorded,
      gate: !model.explore && key === "evidence",
      progress,
    };
  });

  // Steps run in order: a step before one that is done or working is done too.
  const furthest = raw.findLastIndex((step) => step.done || step.explicitActive);
  for (const [i, step] of raw.entries()) {
    if (i < furthest && !step.waiting && !step.explicitActive) step.done = true;
  }
  const explicitWorking = raw.find((step) => step.explicitActive)?.key ?? null;
  const fallbackWorking =
    effectiveLive && !waitingView && !explicitWorking
      ? (raw.find((step) => !step.done && !step.recorded)?.key ?? raw.find((step) => !step.done)?.key ?? null)
      : null;
  const workingView = explicitWorking ?? fallbackWorking;

  const steps: ExecutionStepState[] = raw.map((step) => {
    const active = step.key === workingView && !step.waiting;
    return {
      key: step.key,
      label: step.label,
      waiting: step.waiting,
      active,
      done: step.done && !active,
      recorded: step.recorded,
      gate: step.gate,
      progress: active ? step.progress : undefined,
    };
  });

  return { steps, workingView, waitingView, sessionFinished };
}
