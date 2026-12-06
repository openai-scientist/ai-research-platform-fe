import { useEffect, useMemo } from "react";

import { useQueries, useQueryClient } from "@tanstack/react-query";

import { useApiErrorToast, useApiQuery } from "@/hooks/use-api";
import { fetchArtifacts, type RunArtifactItem } from "@/lib/api/services/fetch-artifacts";
import type { AgentRole, HarnessActivity } from "@/lib/run-stream/contract";
import type { PipelineEnvelope } from "@/lib/run-stream/pipeline-adapter";
import { ApiError } from "@/types/api";

export const EXECUTION_SCHEMAS = {
  plan: "experiment_design.plan/v1",
  lock: "experiment_design.lock/v1",
  bundle: "execution.bundle/v1",
  records: "evidence.records/v1",
  tree: "execution.research_tree/v1",
  results: "execution.results/v1",
  finding: "execution.finding_markdown/v1",
} as const;

export type ExecutionView = "verify" | "analyze" | "evidence" | "interpret" | "report" | "explore";

const CONFIRMATORY_VIEWS: readonly ExecutionView[] = ["verify", "analyze", "evidence", "interpret", "report"];
const EXPLORATORY_VIEWS: readonly ExecutionView[] = ["explore", "interpret", "report"];

export function executionViews(explore: boolean) {
  return explore ? EXPLORATORY_VIEWS : CONFIRMATORY_VIEWS;
}

export type ExecutionModel = {
  stageRunId: string | null;
  status: string | null;
  stageEvents: PipelineEnvelope[];
  plan: Record<string, unknown> | null;
  lock: Record<string, unknown> | null;
  explore: boolean;
  /** The researcher locked every hypothesis as exploratory (no part of the rows can confirm), so a
   * planned run reports exploratory results only. */
  exploratoryLock: boolean;
  hypotheses: ExecutionHypothesis[];
  programs: ExecutionProgram[];
  progressEvents: ExecutionProgress[];
  progress: ExecutionProgress | null;
  receipts: ExecutionReceipt[];
  releasedAt: string | null;
  releaseEvent: PipelineEnvelope | null;
  openGate: ExecutionGate | null;
  treeNodes: ExecutionTreeNode[];
  records: ExecutionRecord[];
  attempts: ExecutionAttempt[];
  chosenFindings: ExecutionChosenFinding[];
  bundle: Record<string, unknown> | null;
  resultsMarkdown: string | null;
  findingMarkdown: string | null;
  availableArtifacts: Set<string>;
  liveChecks: ExecutionLiveChecks;
  loading: boolean;
};

export type ExecutionLiveChecks = {
  lockIssues: number | null;
  rehearsalCount: number;
  rehearsalPassed: number;
  dryRunTotal: number;
  dryRunReady: number;
  driftCount: number;
  attemptsCount: number;
};

export type ExecutionHypothesis = {
  id: string;
  statement: string;
  programId: string | null;
  family: string;
  exposure: string[];
  outcome: string[];
  /** The columns the main test holds fixed. */
  covariates: string[];
  /** What the outcome's coded level is compared with: the plan's `against` levels, or every other
   * level when the outcome was made by coding one level against the rest. */
  comparedWith: string | null;
};

export type ExecutionProgram = {
  entryId: string;
  hypothesisId: string;
  label: string;
  kind: string;
};

export type ExecutionProgress = {
  phase: string;
  place: number;
  total: number;
  entryId: string;
  hypothesisId: string;
  kind: string;
  seq: number;
};

export type ExecutionReceipt = {
  entryId: string;
  receivedAt: string | null;
  kind: string | null;
};

export type ExecutionGate = {
  id: string;
  action: string;
  header: string | null;
  prompt: string | null;
  options: { id: string; label: string; badge: "Recommended" | "Default" | null }[];
  seq: number;
};

export type ExecutionTreeNode = {
  id: string;
  parentId: string | null;
  hypothesisId: string | null;
  kind: string;
  status: string;
  line: string;
  /** What the try estimates, in words: the agent's own statement, or the analysis it ran. */
  title: string;
  /** Why the try produced no estimate, when it failed. */
  failure: string | null;
  /** "code" when the agent wrote the computation, "registry" when a planned family ran it. */
  computedBy: string | null;
  measure: string | null;
  /** The columns the try held fixed; `null` when the try recorded none (it failed before a model ran). */
  adjustedFor: string[] | null;
  /** The expression the agent's code returned, kept for a reader who checks it. */
  code: string | null;
  /** The plan's program the try ran ("H1-main", "H1-fork-no_adjustment"), when it ran one. */
  program: string | null;
  estimate: Record<string, unknown> | null;
  pRaw: number | null;
  pAdjusted: number | null;
  seq: number;
};

export type ExecutionRecord = {
  recordId: string;
  analysisId: string;
  hypothesisIds: string[];
  role: string;
  state: string | null;
  stateReason: string | null;
  estimate: number | null;
  low: number | null;
  high: number | null;
  metric: string | null;
  verdict: string;
  reason: string;
  grade: string;
  flags: string[];
  diagnosticChecks: string[];
  secondPath: string | null;
  secondPathReason: string | null;
  deviations: string[];
  gradeReasons: string[];
  rows: number | null;
  pAdjusted: number | null;
  sesoi: number | null;
  assessment: { value: string; reason: string | null; codes: string[] } | null;
};

export type ExecutionAttempt = {
  id: string;
  number: number | null;
  recordIds: string[];
  status: string;
  reason: string | null;
  afterSeeingResults: boolean;
};

export type ExecutionChosenFinding = {
  nodeId: string;
  hypothesisId: string;
  line: string;
};

const asRecord = (value: unknown): Record<string, unknown> | null =>
  value !== null && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
const rows = (value: unknown): Record<string, unknown>[] =>
  Array.isArray(value)
    ? value.flatMap((item) => {
        const parsed = asRecord(item);
        return parsed ? [parsed] : [];
      })
    : [];
const text = (value: unknown): string | null =>
  typeof value === "string" && value.trim() ? value.trim() : typeof value === "number" ? String(value) : null;
const number = (value: unknown) => (typeof value === "number" && Number.isFinite(value) ? value : null);
const strings = (value: unknown) => (Array.isArray(value) ? value.flatMap((item) => text(item) ?? []) : []);

function latestArtifact(items: RunArtifactItem[], schema: string, before?: number, stageRunId?: string | null) {
  return items
    .filter((item) => item.schema_id === schema && (!stageRunId || item.stage_run_id === stageRunId))
    .filter((item) => !before || Date.parse(item.created_at) <= before)
    .sort(
      (a, b) =>
        Number(Boolean(b.primary)) - Number(Boolean(a.primary)) ||
        (b.version ?? 0) - (a.version ?? 0) ||
        Date.parse(b.created_at) - Date.parse(a.created_at),
    )[0];
}

function executionStageRunId(events: PipelineEnvelope[], seed?: string | null) {
  if (seed) return seed;
  const event = events.findLast((row) => row.stage_key === "execution" && row.stage_run_id);
  return event?.stage_run_id ?? null;
}

function stageEventsFor(events: PipelineEnvelope[], stageRunId: string | null) {
  return [...events]
    .filter((event) => event.stage_key === "execution" && (!stageRunId || event.stage_run_id === stageRunId))
    .sort((a, b) => a.seq - b.seq);
}

function hypothesesFromPlan(plan: Record<string, unknown> | null): ExecutionHypothesis[] {
  return rows(plan?.hypotheses).flatMap((row) => {
    const id = text(row.id);
    const program = asRecord(row.program);
    if (!id || !program) return [];
    return [
      {
        id,
        statement: text(row.statement) ?? "",
        programId: text(program.experiment_id),
        family: text(program.family ?? program.method) ?? "",
        exposure: strings(program.exposure),
        outcome: strings(program.outcome),
        covariates: strings(program.covariates),
        comparedWith: comparedWith(program),
      },
    ];
  });
}

function comparedWith(program: Record<string, unknown>) {
  const against = strings(program.against);
  if (against.length) return against.join(" or ");
  const outcome = strings(program.outcome)[0];
  const coded = rows(program.transforms).find(
    (transform) => text(transform.kind) === "binarize" && text(transform.into) === outcome,
  );
  // a coded outcome names the levels it is compared with; only without them is it every other level
  const codedAgainst = coded ? strings(coded.against) : [];
  if (codedAgainst.length) return codedAgainst.join(" or ");
  const source = coded ? strings(coded.variables)[0] : undefined;
  return source ? `every other ${source} value` : null;
}

function programsFromPlan(plan: Record<string, unknown> | null, hypotheses: ExecutionHypothesis[]): ExecutionProgram[] {
  const programs = hypotheses.flatMap((hypothesis) =>
    hypothesis.programId
      ? [{ entryId: hypothesis.programId, hypothesisId: hypothesis.id, label: "Primary analysis", kind: "main" }]
      : [],
  );
  const robustness = asRecord(plan?.robustness) ?? {};
  for (const hypothesis of hypotheses) {
    const options = asRecord(robustness[hypothesis.id]);
    for (const fork of rows(options?.forks)) {
      const program = asRecord(fork.program);
      const entryId = text(program?.experiment_id);
      if (entryId) programs.push({ entryId, hypothesisId: hypothesis.id, label: "Robustness check", kind: "fork" });
    }
    const control = asRecord(options?.negative_control);
    if (text(control?.variable))
      programs.push({
        entryId: `${hypothesis.id}-negative-control`,
        hypothesisId: hypothesis.id,
        label: "Negative control",
        kind: "negative_control",
      });
  }
  return programs;
}

function progressEventsFromEvents(events: PipelineEnvelope[]): ExecutionProgress[] {
  return events.flatMap((event) => {
    if (event.type !== "execution.progress") return [];
    const payload = event.payload;
    const phase = text(payload.phase);
    const place = number(payload.place);
    const total = number(payload.total);
    const entryId = text(payload.entry_id);
    const hypothesisId = text(payload.hypothesis_id);
    const kind = text(payload.kind);
    if (!phase || place === null || total === null || !entryId || !hypothesisId || !kind) return [];
    return [{ phase, place, total, entryId, hypothesisId, kind, seq: event.seq }];
  });
}

function releaseFromEvents(events: PipelineEnvelope[], lock: Record<string, unknown> | null) {
  const lockId = text(lock?.id);
  const event = events.findLast((row) => {
    if (row.type !== "execution.unsealed") return false;
    const eventLock = text(row.payload.lock_id);
    return Boolean(eventLock && (!lockId || eventLock === lockId));
  });
  return event ?? null;
}

function gateFromEvents(events: PipelineEnvelope[]): ExecutionGate | null {
  const gates = events.filter((event) => event.type === "run.gate_opened" || event.type === "run.gate_closed");
  const last = gates.at(-1);
  if (!last || last.type !== "run.gate_opened") return null;
  const id = text(last.payload.gate_id);
  if (!id) return null;
  const data = asRecord(last.payload.data);
  const defaultOptionId = text(last.payload.default_option_id);
  const options = rows(last.payload.options).flatMap((option) => {
    const id = text(option.option_id) ?? text(option.id);
    const label = text(option.label);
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
    id,
    action: text(data?.action ?? last.payload.action ?? last.payload.gate_action) ?? "",
    header: text(last.payload.header),
    prompt: text(last.payload.prompt),
    options,
    seq: last.seq,
  };
}

function treeNodesFromEvents(events: PipelineEnvelope[]): ExecutionTreeNode[] {
  return events.flatMap((event) => {
    if (event.type !== "execution.exploration.node_added") return [];
    const payload = asRecord(event.payload);
    if (!payload) return [];
    const id = text(payload.node_id);
    if (!id) return [];
    return [treeNode(id, payload, event.seq)];
  });
}

function columnsOf(value: unknown) {
  return Array.isArray(value) ? value.filter((column): column is string => typeof column === "string") : null;
}

/** The part of a node's line before its numbers: "H1 · sensitivity check no_adjustment: estimate …" → "sensitivity check no adjustment". */
function lineHead(line: string) {
  const head = line.replace(/^[A-Za-z]\d+\s*·\s*/, "").split(/:\s/)[0] ?? line;
  return head.replaceAll("_", " ").trim();
}

function treeNode(id: string, row: Record<string, unknown>, seq: number): ExecutionTreeNode {
  const line = text(row.line) ?? "An exploratory analysis was recorded.";
  const quantity = asRecord(row.quantity);
  const stated = text(quantity?.stated);
  const head = lineHead(line);
  const computedBy = text(quantity?.kind);
  const failed = line.split(/:\s*failed:\s*/)[1]?.trim() || null;
  return {
    id,
    parentId: text(row.parent_id),
    hypothesisId: text(row.hypothesis_id),
    kind: text(row.kind) ?? "analysis",
    status: text(row.status) ?? "recorded",
    line,
    title: (stated ?? head).replace(/\.$/, "") || "Exploratory analysis",
    failure: text(row.error) ?? failed,
    computedBy,
    measure: computedBy === "code" ? null : text(quantity?.metric),
    adjustedFor: columnsOf(quantity?.adjusted_for) ?? columnsOf(quantity?.frame_columns),
    code: computedBy === "code" ? text(quantity?.returned_expression) : null,
    program: text(quantity?.program),
    estimate: asRecord(row.estimate),
    pRaw: number(row.p_raw),
    pAdjusted: number(row.p_bh),
    seq,
  };
}

function treeNodesFromArtifact(body: Record<string, unknown> | null): ExecutionTreeNode[] {
  return rows(body?.nodes).flatMap((row, index) => {
    const id = text(row.node_id);
    if (!id) return [];
    return [treeNode(id, row, index)];
  });
}

function mergeTreeNodes(artifactNodes: ExecutionTreeNode[], eventNodes: ExecutionTreeNode[]) {
  if (!eventNodes.length) return artifactNodes;
  const eventIds = new Set(eventNodes.map((node) => node.id));
  return [...eventNodes, ...artifactNodes.filter((node) => !eventIds.has(node.id))];
}

function receiptsFromBundle(bundle: Record<string, unknown> | null): ExecutionReceipt[] {
  return rows(bundle?.envelope_log).flatMap((row) => {
    if (row.kind !== "post") return [];
    const entryId = text(row.entry_id);
    if (!entryId) return [];
    return [{ entryId, receivedAt: text(row.received_at), kind: text(row.envelope) }];
  });
}

function recordsFromArtifact(body: Record<string, unknown> | null): ExecutionRecord[] {
  return rows(body?.records).flatMap((row) => {
    const recordId = text(row.record_id);
    const analysisId = text(row.analysis_id);
    if (!recordId || !analysisId) return [];
    const executionStatus = asRecord(row.execution_status);
    return [
      {
        recordId,
        analysisId,
        hypothesisIds: strings(row.hypothesis_ids),
        role: text(row.role) ?? "analysis",
        state: text(executionStatus?.state),
        stateReason: text(executionStatus?.reason),
        estimate: number(row.estimate),
        low: number(row.ci_low),
        high: number(row.ci_high),
        metric: text(row.metric),
        verdict: text(row.verdict) ?? "not recorded",
        reason: text(row.reason) ?? "",
        grade: text(row.grade) ?? "",
        flags: strings(row.flags),
        diagnosticChecks: rows(row.diagnostics).flatMap((diagnostic) => {
          const check = text(diagnostic.check);
          return check ? [check.replaceAll("_", " ")] : [];
        }),
        secondPath: text(row.second_path),
        secondPathReason: text(row.second_path_reason),
        deviations: strings(row.deviations),
        gradeReasons: strings(row.grade_reasons),
        rows: number(row.n),
        pAdjusted: number(row.p_adj),
        sesoi: number(row.sesoi),
        assessment: (() => {
          const assessment = asRecord(row.assessment);
          const value = text(assessment?.value);
          return value ? { value, reason: text(assessment?.reason), codes: strings(assessment?.codes) } : null;
        })(),
      },
    ];
  });
}

function attemptsFromArtifact(body: Record<string, unknown> | null): ExecutionAttempt[] {
  return rows(body?.attempts).flatMap((row) => {
    const id = text(row.attempt_id);
    if (!id) return [];
    return [
      {
        id,
        number: number(row.number),
        recordIds: strings(row.record_ids),
        status: text(row.status) ?? "recorded",
        reason: text(row.reason),
        afterSeeingResults: row.after_seeing_results === true,
      },
    ];
  });
}

function chosenFindingsFromArtifact(body: Record<string, unknown> | null): ExecutionChosenFinding[] {
  return rows(body?.chosen_findings).flatMap((row) => {
    const nodeId = text(row.node_id);
    const hypothesisId = text(row.hypothesis_id);
    if (!nodeId || !hypothesisId) return [];
    return [{ nodeId, hypothesisId, line: text(row.line) ?? "An exploratory finding was selected." }];
  });
}

interface ExecutionLiveOverlay {
  receipts: ExecutionReceipt[];
  checks: ExecutionLiveChecks;
  tree: Record<string, unknown> | null;
  records: Record<string, unknown> | null;
  bundle: Record<string, unknown> | null;
  resultsMarkdown: string | null;
  findingMarkdown: string | null;
}

function mergeLiveExecutionEvents(events: readonly PipelineEnvelope[]): ExecutionLiveOverlay {
  const receiptByEntry = new Map<string, ExecutionReceipt>();
  const checks: ExecutionLiveChecks = {
    lockIssues: null,
    rehearsalCount: 0,
    rehearsalPassed: 0,
    dryRunTotal: 0,
    dryRunReady: 0,
    driftCount: 0,
    attemptsCount: 0,
  };
  let tree: Record<string, unknown> | null = null;
  let records: Record<string, unknown> | null = null;
  let bundle: Record<string, unknown> | null = null;
  let resultsMarkdown: string | null = null;
  let findingMarkdown: string | null = null;

  for (const event of events) {
    if (event.type !== "execution.live.view") continue;
    const patch = asRecord(event.payload.patch);
    if (!patch) continue;

    if (Array.isArray(patch.receipts)) {
      for (const row of rows(patch.receipts)) {
        const entryId = text(row.entry_id);
        if (!entryId) continue;
        receiptByEntry.set(entryId, {
          entryId,
          receivedAt: text(row.received_at),
          kind: text(row.envelope),
        });
      }
    }
    const lockCheck = asRecord(patch.lock_check);
    if (lockCheck && number(lockCheck.issues) !== null) {
      checks.lockIssues = number(lockCheck.issues);
    }
    if (Array.isArray(patch.rehearsal)) {
      const rehRows = rows(patch.rehearsal);
      checks.rehearsalCount = rehRows.length;
      checks.rehearsalPassed = rehRows.filter((row) => row.answer_equal === true || row.golden_equal === true).length;
    }
    const dryRuns = asRecord(patch.dry_runs);
    if (dryRuns) {
      const entries = Object.values(dryRuns).flatMap((item) => {
        const parsed = asRecord(item);
        return parsed ? [parsed] : [];
      });
      checks.dryRunTotal = entries.length;
      checks.dryRunReady = entries.filter((entry) => entry.ready === true).length;
    }
    if (Array.isArray(patch.drift)) {
      checks.driftCount = patch.drift.length;
    }
    const runRecord = asRecord(patch.run_record);
    if (runRecord && Array.isArray(runRecord.attempts)) {
      checks.attemptsCount = runRecord.attempts.length;
    }
    const treePatch = asRecord(patch.tree);
    if (treePatch) tree = treePatch;
    const recordsPatch = asRecord(patch.records);
    if (recordsPatch) records = recordsPatch;
    const bundlePatch = asRecord(patch.bundle);
    if (bundlePatch) {
      bundle = { ...(bundle ?? {}), ...bundlePatch };
    }
    if (typeof patch.results_markdown === "string" && patch.results_markdown.trim()) {
      resultsMarkdown = patch.results_markdown;
    }
    if (typeof patch.finding_markdown === "string" && patch.finding_markdown.trim()) {
      findingMarkdown = patch.finding_markdown;
    }
  }

  return {
    receipts: [...receiptByEntry.values()],
    checks,
    tree,
    records,
    bundle,
    resultsMarkdown,
    findingMarkdown,
  };
}

function mergeReceipts(primary: ExecutionReceipt[], fallback: ExecutionReceipt[]): ExecutionReceipt[] {
  if (!fallback.length) return primary;
  if (!primary.length) return fallback;
  const byEntry = new Map(fallback.map((item) => [item.entryId, item]));
  for (const item of primary) byEntry.set(item.entryId, item);
  return [...byEntry.values()];
}

const readOptions = {
  retry: (count: number, error: Error) =>
    count < 1 && (!(error instanceof ApiError) || error.code === "RATE_LIMITED" || error.status >= 500),
  retryDelay: (_attempt: number, error: Error) =>
    error instanceof ApiError && error.retryAfter !== null ? error.retryAfter * 1000 : 1000,
  refetchOnWindowFocus: false,
};

export function useExecutionModel({
  projectId,
  runId,
  events,
  stageRunId: stageRunIdSeed,
  status,
  active,
  enabled,
}: {
  projectId: string;
  runId: string;
  events: readonly PipelineEnvelope[];
  stageRunId?: string | null;
  status?: string | null;
  active: boolean;
  enabled: boolean;
}): ExecutionModel {
  const queryClient = useQueryClient();
  const artifactKey = ["logos-execution-artifacts", projectId, runId] as const;
  const eventRows = events as PipelineEnvelope[];
  const stageRunId = useMemo(() => executionStageRunId(eventRows, stageRunIdSeed), [eventRows, stageRunIdSeed]);
  const stageEvents = useMemo(() => stageEventsFor(eventRows, stageRunId), [eventRows, stageRunId]);
  const progressEvents = useMemo(() => progressEventsFromEvents(stageEvents), [stageEvents]);
  const artifactQuery = useApiQuery(artifactKey, (signal) => fetchArtifacts.getList(projectId, runId, signal), {
    ...readOptions,
    enabled: enabled && Boolean(projectId && runId),
    refetchInterval: active ? 8000 : false,
    staleTime: 5000,
  });
  const artifacts = artifactQuery.data?.data ?? [];
  const stageStartedAt = stageEvents.length ? Date.parse(stageEvents[0].ts) : undefined;
  const lockItem = latestArtifact(artifacts, EXECUTION_SCHEMAS.lock, stageStartedAt);
  const planItem = latestArtifact(artifacts, EXECUTION_SCHEMAS.plan, stageStartedAt, lockItem?.stage_run_id);
  const disclosedItems = [planItem, lockItem].filter((item): item is RunArtifactItem => Boolean(item));
  const disclosedQueries = useQueries({
    queries: disclosedItems.map((item) => ({
      ...readOptions,
      queryKey: ["logos-execution-artifact", projectId, runId, item.id],
      queryFn: ({ signal }: { signal: AbortSignal }) => fetchArtifacts.readJson(projectId, runId, item.id, signal),
      staleTime: Number.POSITIVE_INFINITY,
    })),
  });
  const disclosedBodies = disclosedItems.map((item, index) => ({
    item,
    body: asRecord(disclosedQueries[index]?.data),
  }));
  const plan = disclosedBodies.find((artifact) => artifact.item.schema_id === EXECUTION_SCHEMAS.plan)?.body ?? null;
  const lock = disclosedBodies.find((artifact) => artifact.item.schema_id === EXECUTION_SCHEMAS.lock)?.body ?? null;
  const released = releaseFromEvents(stageEvents, lock);
  const explore =
    plan?.row_mode === "explore" || stageEvents.some((event) => event.type === "execution.exploration.node_added");
  const planned = rows(plan?.hypotheses);
  const exploratoryLock =
    !explore &&
    planned.length > 0 &&
    planned.every((row) => text(asRecord(row.split_choice)?.kind) === "exploratory_all");
  const releaseAllowed = Boolean(released || explore);
  const bundleItem = releaseAllowed
    ? latestArtifact(artifacts, EXECUTION_SCHEMAS.bundle, undefined, stageRunId)
    : undefined;
  const bundleItems = bundleItem ? [bundleItem] : [];
  const bundleQuery = useQueries({
    queries: bundleItems.map((item) => ({
      ...readOptions,
      queryKey: ["logos-execution-artifact", projectId, runId, item.id],
      queryFn: ({ signal }: { signal: AbortSignal }) => fetchArtifacts.readJson(projectId, runId, item.id, signal),
      staleTime: Number.POSITIVE_INFINITY,
    })),
  });
  const liveOverlay = useMemo(() => mergeLiveExecutionEvents(stageEvents), [stageEvents]);
  const bundle = asRecord(bundleQuery[0]?.data) ?? (releaseAllowed ? liveOverlay.bundle : null);
  const recordsItem = releaseAllowed
    ? latestArtifact(artifacts, EXECUTION_SCHEMAS.records, undefined, stageRunId)
    : undefined;
  const treeItem = releaseAllowed
    ? latestArtifact(artifacts, EXECUTION_SCHEMAS.tree, undefined, stageRunId)
    : undefined;
  const protectedItems = [recordsItem, treeItem].filter((item): item is RunArtifactItem => Boolean(item));
  const protectedQueries = useQueries({
    queries: protectedItems.map((item) => ({
      ...readOptions,
      queryKey: ["logos-execution-artifact", projectId, runId, item.id],
      queryFn: ({ signal }: { signal: AbortSignal }) => fetchArtifacts.readJson(projectId, runId, item.id, signal),
      staleTime: Number.POSITIVE_INFINITY,
    })),
  });
  const protectedBodies = protectedItems.map((item, index) => ({
    item,
    body: asRecord(protectedQueries[index]?.data),
  }));
  const resultBody =
    protectedBodies.find((artifact) => artifact.item.schema_id === EXECUTION_SCHEMAS.records)?.body ??
    (releaseAllowed ? liveOverlay.records : null);
  const treeBody =
    protectedBodies.find((artifact) => artifact.item.schema_id === EXECUTION_SCHEMAS.tree)?.body ??
    (explore ? liveOverlay.tree : null);
  const markdownItems =
    explore || released
      ? artifacts.filter(
          (item) =>
            item.stage_run_id === stageRunId &&
            [EXECUTION_SCHEMAS.results, EXECUTION_SCHEMAS.finding].includes(item.schema_id as never),
        )
      : [];
  const markdownQueries = useQueries({
    queries: markdownItems.map((item) => ({
      ...readOptions,
      queryKey: ["logos-execution-markdown", projectId, runId, item.id],
      queryFn: async ({ signal }: { signal: AbortSignal }) =>
        (await fetchArtifacts.download(projectId, runId, item.id, signal)).blob.text(),
      staleTime: Number.POSITIVE_INFINITY,
    })),
  });
  const hypotheses = useMemo(() => hypothesesFromPlan(plan), [plan]);
  const programs = useMemo(() => programsFromPlan(plan, hypotheses), [hypotheses, plan]);
  const documentsAllowed = Boolean(explore || released);
  const resultsItem = documentsAllowed ? latestArtifact(markdownItems, EXECUTION_SCHEMAS.results) : undefined;
  const findingItem = documentsAllowed ? latestArtifact(markdownItems, EXECUTION_SCHEMAS.finding) : undefined;
  const resultsMarkdown =
    (resultsItem ? markdownQueries[markdownItems.findIndex((item) => item.id === resultsItem.id)]?.data : null) ??
    (documentsAllowed ? liveOverlay.resultsMarkdown : null);
  const findingMarkdown =
    (findingItem ? markdownQueries[markdownItems.findIndex((item) => item.id === findingItem.id)]?.data : null) ??
    (documentsAllowed ? liveOverlay.findingMarkdown : null);
  const treeEventNodes = useMemo(() => treeNodesFromEvents(stageEvents), [stageEvents]);
  const treeNodes = mergeTreeNodes(treeNodesFromArtifact(treeBody), treeEventNodes);
  const records = resultBody ? recordsFromArtifact(resultBody) : [];
  const attempts = resultBody ? attemptsFromArtifact(resultBody) : [];
  const chosenFindings = resultBody ? chosenFindingsFromArtifact(resultBody) : [];
  const receipts = mergeReceipts(releaseAllowed || bundle ? receiptsFromBundle(bundle) : [], liveOverlay.receipts);
  const openGate = gateFromEvents(stageEvents);
  const deliveredSeq = stageEvents.findLast((event) => event.type === "artifact.delivered")?.seq;
  useEffect(() => {
    if (deliveredSeq !== undefined) {
      void queryClient.invalidateQueries({ queryKey: ["logos-execution-artifacts", projectId, runId] });
    }
  }, [deliveredSeq, projectId, queryClient, runId]);

  const errors = [
    artifactQuery.error,
    ...disclosedQueries.map((query) => query.error),
    ...bundleQuery.map((query) => query.error),
    ...protectedQueries.map((query) => query.error),
    ...markdownQueries.map((query) => query.error),
  ];
  useApiErrorToast(["logos-execution-artifact-content", projectId, runId], errors.find(Boolean) ?? null);
  const availableArtifacts = new Set(artifacts.map((item) => item.schema_id ?? ""));
  const loading =
    (artifactQuery.isLoading && !artifactQuery.data) ||
    disclosedQueries.some((query) => query.isLoading) ||
    bundleQuery.some((query) => query.isLoading) ||
    protectedQueries.some((query) => query.isLoading) ||
    markdownQueries.some((query) => query.isLoading);

  return {
    stageRunId,
    status: status ?? null,
    stageEvents,
    plan,
    lock,
    explore,
    exploratoryLock,
    hypotheses,
    programs,
    progressEvents,
    progress: progressEvents.at(-1) ?? null,
    receipts,
    releasedAt: released?.ts ?? null,
    releaseEvent: released,
    openGate,
    treeNodes,
    records,
    attempts,
    chosenFindings,
    bundle,
    resultsMarkdown: typeof resultsMarkdown === "string" ? resultsMarkdown : null,
    findingMarkdown: typeof findingMarkdown === "string" ? findingMarkdown : null,
    availableArtifacts,
    liveChecks: liveOverlay.checks,
    loading,
  };
}

export function executionViewLabel(view: ExecutionView) {
  const labels: Record<ExecutionView, string> = {
    verify: "Verify locked plan",
    analyze: "Run analyses",
    evidence: "Check evidence",
    interpret: "Interpret and decide",
    report: "Read report",
    explore: "Try analyses",
  };
  return labels[view];
}

export function executionGateView(action: string): ExecutionView | null {
  const normalized = action.toLowerCase();
  if (normalized === "execution.unseal") return "evidence";
  if (normalized === "execution.choose_findings" || normalized === "execution.accept_claim") return "interpret";
  return null;
}

const EXECUTION_VIEW_ROLE: Record<ExecutionView, AgentRole> = {
  verify: "methodologist",
  analyze: "methodologist",
  evidence: "interpreter",
  interpret: "interpreter",
  report: "reporter",
  explore: "methodologist",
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

function executionFeedActor(event: PipelineEnvelope, view: ExecutionView): AgentRole {
  const raw = (event.actor ?? text(event.payload.actor) ?? "").toLowerCase();
  if (KNOWN_ROLES.has(raw as AgentRole)) return raw as AgentRole;
  if (event.type === "execution.progress" || event.type === "execution.receipt") return "code";
  if (event.type === "execution.unsealed") return "pi";
  return EXECUTION_VIEW_ROLE[view];
}

function executionEventView(event: PipelineEnvelope): ExecutionView | null {
  if (event.type === "execution.live.view") {
    const view = text(event.payload.view) as ExecutionView | null;
    if (view && view in EXECUTION_VIEW_ROLE) return view;
  }
  if (event.type === "execution.progress") {
    return text(event.payload.phase) === "rerun" ? "evidence" : "analyze";
  }
  if (event.type === "execution.receipt") return "analyze";
  if (event.type === "execution.unsealed") return "evidence";
  if (event.type === "execution.exploration.node_added") return "explore";
  if (event.type === "artifact.delivered") {
    const schema = text(event.payload.schema ?? event.payload.schema_id) ?? "";
    if (schema === EXECUTION_SCHEMAS.results || schema === EXECUTION_SCHEMAS.finding) return "report";
    if (schema === EXECUTION_SCHEMAS.records) return "evidence";
    if (schema === EXECUTION_SCHEMAS.bundle) return "interpret";
    if (schema === EXECUTION_SCHEMAS.tree) return "explore";
  }
  return null;
}

function cleanExecutionText(value: string | null | undefined): string | undefined {
  const trimmed = value?.trim();
  if (!trimmed || /^\s*(?:\{|\[)/.test(trimmed)) return undefined;
  return trimmed.replace(/\b([a-z0-9]+_[a-z0-9_]+)\b/gi, (token) => token.replaceAll("_", " "));
}

/** Converts Stage 4 events for the selected view into HarnessActivity entries for the in-scene feed. */
export function executionActivitiesForFeed(
  events: readonly PipelineEnvelope[],
  view: ExecutionView,
): HarnessActivity[] {
  const items: HarnessActivity[] = [];
  for (const event of events) {
    if (event.type === "stage.status_changed" || event.type === "run.gate_opened" || event.type === "run.gate_closed") {
      continue;
    }
    const mapped = executionEventView(event);
    if (mapped !== null && mapped !== view) continue;
    if (mapped === null && !event.type.startsWith("execution.agent.") && event.type !== "execution.item") continue;

    let title: string | undefined;
    let detail: string | undefined;
    let status: HarnessActivity["status"] = "done";

    if (event.type === "execution.live.view") {
      title =
        cleanExecutionText(event.summary) ??
        `Updated ${cleanExecutionText(text(event.payload.key)) ?? "execution state"}`;
    } else if (event.type === "execution.progress") {
      const hid = text(event.payload.hypothesis_id);
      const kind = cleanExecutionText(text(event.payload.kind));
      const place = number(event.payload.place);
      const total = number(event.payload.total);
      title = `Ran ${kind ?? "analysis"} program${hid ? ` · ${hid}` : ""}`;
      detail = place !== null && total !== null ? `Program ${place} of ${total}` : undefined;
    } else if (event.type === "execution.unsealed") {
      const sealed = number(event.payload.sealed_results);
      title = "Sealed results opened";
      detail = sealed !== null ? `${sealed} sealed ${sealed === 1 ? "result" : "results"} released` : undefined;
    } else if (event.type === "execution.exploration.node_added") {
      title = cleanExecutionText(text(event.payload.line)) ?? "Exploratory branch recorded";
      detail = [text(event.payload.hypothesis_id), cleanExecutionText(text(event.payload.status))]
        .filter(Boolean)
        .join(" · ");
    } else if (event.type === "artifact.delivered") {
      const schema = text(event.payload.schema ?? event.payload.schema_id) ?? "";
      const labels: Record<string, string> = {
        [EXECUTION_SCHEMAS.bundle]: "evidence bundle",
        [EXECUTION_SCHEMAS.records]: "evidence records",
        [EXECUTION_SCHEMAS.results]: "Results report",
        [EXECUTION_SCHEMAS.finding]: "Findings report",
        [EXECUTION_SCHEMAS.tree]: "exploration tree",
      };
      title = `Published ${labels[schema] ?? "execution artifact"}`;
    } else if (event.type.startsWith("execution.agent.") || event.type === "execution.item") {
      title =
        cleanExecutionText(event.summary) ??
        cleanExecutionText(text(event.payload.tool ?? event.payload.name ?? event.payload.key)) ??
        "Execution step recorded";
      detail = cleanExecutionText(text(event.payload.reason ?? event.payload.error));
      if (event.type === "execution.agent.tool.failed" || text(event.payload.state) === "red") status = "refused";
    } else {
      continue;
    }

    items.push({
      id: `${event.seq}-${event.type}`,
      actor: executionFeedActor(event, view),
      title,
      detail,
      status,
      turn: number(event.payload.turn) ?? undefined,
      durationMs: number(event.payload.duration_ms) ?? undefined,
    });
  }
  return items;
}
