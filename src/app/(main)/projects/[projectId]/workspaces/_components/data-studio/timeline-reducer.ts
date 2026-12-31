import type {
  AgentDeltaEvent,
  ApprovalResponseKind,
  AskQuestionOption,
  DataProgressResponse,
  StudyRecordItem,
} from "@/lib/api/services/dsw";
import { parseAskOptions } from "@/lib/api/services/dsw";

import { type ProposedPaper, parseProposedPapers } from "./proposed-papers";
import type { ComposerReason, StudioPhase } from "./studio-model";
import { stepKindLabel } from "./workflow/phase-5-treat/treat-model";
import { plainVerdict } from "./workflow/phase-7-verify/verify-model";
import {
  defaultWorkflowPhase,
  deriveAllPhaseStatuses,
  isWorkflowPhaseKey,
  PHASE_META_BY_KEY,
} from "./workflow/phase-status";
import type { CatalogueCandidate, ChooseArtifactsState, DerivedPhaseState, WorkflowPhaseKey } from "./workflow/types";

export type TimelineActor = "steward" | "agent" | "critic" | "you";

export type AgentTurnStatus =
  | "idle"
  | "starting"
  | "working"
  | "waiting_approval"
  | "paused"
  | "cancelled"
  | "failed"
  | "done";

export type CanvasSelection = { kind: "phase"; phase: WorkflowPhaseKey; sourceId?: string };

export interface ApprovalPreviewMetric {
  label: string;
  value: string;
}

export interface QuestionChoiceChallengeScore {
  data: number;
  literature: number;
  testable: number;
  purpose: number;
  novelty: number;
  why: string;
}

export interface QuestionChoiceChallengePoint {
  text: string;
  change?: string;
}

export interface QuestionChoiceChallenge {
  score: QuestionChoiceChallengeScore | null;
  points: QuestionChoiceChallengePoint[];
}

export interface QuestionChoiceAlternative {
  id: string;
  text: string;
  refs: string[];
  papersCount: number;
  whyNot: string;
  challenge: QuestionChoiceChallenge | null;
}

export interface QuestionChoicePreview {
  proposed: {
    id: string;
    text: string;
    family?: string;
    ceiling?: string;
    refs: string[];
    papersCount: number;
    challenge: QuestionChoiceChallenge | null;
  };
  alternatives: QuestionChoiceAlternative[];
  untakenPapersCount: number;
  reason?: string;
}

/** One cleaning step of an approval, with its measured effect. */
export interface ApprovalStep {
  id: string;
  kind: string | null;
  columns: string | null;
  rowsChanged: number;
  rowsDropped: number;
  cellsChanged: number;
}

/** A change of what a plan answers, as the server words it: what was asked, what it becomes, and both outcomes. */
export interface ChangeCard {
  changes: { what: string; from: string; to: string }[];
  why: string | null;
  recommended: "approve" | "decline" | null;
  approve: string | null;
  decline: string | null;
}

export interface ApprovalPreviewInfo {
  change?: ChangeCard;
  steps?: ApprovalStep[];
  metrics: ApprovalPreviewMetric[];
  fromPhase?: string;
  toPhase?: string;
  direction?: "forward" | "back";
  openExits?: string[];
  papers?: ProposedPaper[];
  questionChoice?: QuestionChoicePreview;
  questionCorrection?: {
    current: string | Record<string, unknown>;
    proposed: string | Record<string, unknown>;
  };
}

export interface TimelineItemBase {
  id: string;
  seq: number;
  decidedAt?: string;
  createdAt: string;
  actor: TimelineActor;
  phase?: WorkflowPhaseKey;
}

/** The platform starts some turns itself (after a cut-off, for a request): that text is for the model, not from a person. */
function isPlatformText(text: string): boolean {
  // a resumed turn carries it after the request it takes up again
  return text.includes("[platform] ");
}

export interface UserMessageItem extends TimelineItemBase {
  kind: "user_message";
  text: string;
  tag: "to the agent";
  queued?: boolean;
}

export interface AgentMessageItem extends TimelineItemBase {
  kind: "agent_message";
  turnId: string;
  text: string;
  claim?: string | null;
  streaming?: boolean;
}

export interface ToolCardItem extends TimelineItemBase {
  kind: "tool_card";
  callId: string;
  tool: string;
  title: string;
  subtitle: string;
  why?: string | null;
  summary?: string | null;
  durationMs?: number;
  status: "running" | "ran" | "refused" | "withheld" | "failed";
  clickable: boolean;
  artifactPhase?: WorkflowPhaseKey;
}

export interface AskEvidence {
  says: string;
  /** Where it comes from, in a few words. */
  source: string | null;
}

/** Numbers a question rests on: amounts side by side, or an estimate with its range beside a mark. */
export interface AskPicture {
  form: "bars" | "range";
  title: string;
  unit: string | null;
  items: { label: string; value: number; low: number | null; high: number | null; standsOut: boolean }[];
  mark: number | null;
  markLabel: string | null;
}

export function parseAskPicture(raw: unknown): AskPicture | null {
  const picture = asRecord(raw);
  const number = (value: unknown) => (typeof value === "number" && Number.isFinite(value) ? value : null);
  const items = (Array.isArray(picture?.items) ? picture.items : []).flatMap((entry) => {
    const item = asRecord(entry);
    const value = number(item?.value);
    const label = asString(item?.label)?.trim();
    if (!label || value === null) return [];
    return [{ label, value, low: number(item?.low), high: number(item?.high), standsOut: item?.stands_out === true }];
  });
  if (!picture || !items.length) return null;
  return {
    form: picture.form === "range" ? "range" : "bars",
    title: asString(picture.title) ?? "",
    unit: asString(picture.unit)?.trim() || null,
    items,
    mark: number(picture.mark),
    markLabel: asString(picture.mark_label)?.trim() || null,
  };
}

export interface AskQuestionItem extends TimelineItemBase {
  kind: "ask_question";
  callId: string;
  question: string;
  questionKind: string | null;
  contextSeen: string | null;
  contextRefs: string[];
  explanation: string | null;
  safeDefault: string | null;
  options: AskQuestionOption[];
  /** More than one option may be taken. */
  several?: boolean;
  /** What the reading of the agent rests on, said for the person. */
  evidence?: AskEvidence[];
  /** What could make that reading wrong. */
  unsure?: string | null;
  picture?: AskPicture | null;
  responses: string[];
  state: "open" | "answered";
  responseKind?: ApprovalResponseKind | string | null;
  answerText?: string | null;
}

/** The first question left for later that still waits, as the agent asked it last. */
export function askLeftForLater(
  items: readonly TimelineItem[],
  deferredMoves: readonly string[],
): AskQuestionItem | null {
  if (deferredMoves.length === 0) return null;
  const same = (text: string) => text.trim() === deferredMoves[0].trim();
  return items.findLast((item): item is AskQuestionItem => item.kind === "ask_question" && same(item.question)) ?? null;
}

export interface ApprovalRequestItem extends TimelineItemBase {
  kind: "approval_request";
  recommended?: boolean;
  callId: string;
  tool: string;
  /** The cleaning step a `data_approve_step` request is about. */
  stepId?: string | null;
  title: string;
  why: string | null;
  reason: "approval" | "budget" | string;
  preview: ApprovalPreviewInfo | null;
  doneList: string[];
  nextTitle: string | null;
  artifactPhase?: WorkflowPhaseKey;
  state: "open" | "approved" | "rejected";
  predictionGiven?: string | null;
}

export interface DecisionNoteItem extends TimelineItemBase {
  kind: "decision_note";
  tone: "positive" | "warning" | "muted" | "error";
  title: string;
  detail?: string | null;
  artifactPhase?: WorkflowPhaseKey;
}

export interface SystemJobItem extends TimelineItemBase {
  kind: "system_job";
  jobId: string;
  jobKind: string;
  status: "queued" | "finished" | "failed";
  label: string;
  detail?: string | null;
  artifactPhase?: WorkflowPhaseKey;
}

export interface CriticCardItem extends TimelineItemBase {
  kind: "critic_card";
  title: string;
  subtitle: string;
  artifactPhase: WorkflowPhaseKey;
}

export type TimelineItem =
  | UserMessageItem
  | AgentMessageItem
  | ToolCardItem
  | AskQuestionItem
  | ApprovalRequestItem
  | DecisionNoteItem
  | SystemJobItem
  | CriticCardItem;

export interface StreamingBuffer {
  turnId: string;
  actor: TimelineActor;
  text: string;
  createdAt: string;
}

export interface LiveThinkingStep {
  id: string;
  kind: "reasoning" | "plan" | "skill" | "tool" | "job" | "phase" | "artifact";
  label: string;
  detail?: string | null;
  summary?: string | null;
  status: "running" | "done" | "error";
  durationMs?: number;
  at: string;
  callId?: string;
  jobId?: string;
  phase?: WorkflowPhaseKey;
  sourceId?: string;
  clickable?: boolean;
}

export interface AgentArtifactPointer {
  id: string;
  seq: number;
  selection: CanvasSelection;
}

export interface TutorTimelineState {
  sessionId: string | null;
  items: TimelineItem[];
  turnStatus: "idle" | "starting" | "working";
  activeTurnId: string | null;
  streaming: StreamingBuffer | null;
  turnStartedAtMs: number | null;
  liveSteps: LiveThinkingStep[];
}

export const INITIAL_TUTOR_STATE: TutorTimelineState = {
  sessionId: null,
  items: [],
  turnStatus: "idle",
  activeTurnId: null,
  streaming: null,
  turnStartedAtMs: null,
  liveSteps: [],
};

export interface TurnOutcomeRecord {
  status: AgentTurnStatus;
  rawStatus: string;
  error?: string | null;
  summary?: string | null;
  at: string;
}

export interface TimelineState {
  items: TimelineItem[];
  lastSeq: number;
  sessionId: string | null;
  turnStatus: AgentTurnStatus;
  lastTurnOutcome?: TurnOutcomeRecord | null;
  activeTurnId: string | null;
  activeActor: TimelineActor | null;
  /** A concurrent answer check has its own turn, separate from the Data agent. */
  backgroundCriticId?: string | null;
  pendingCallIds: string[];
  streaming: StreamingBuffer | null;
  turnStartedAtMs: number | null;
  liveSteps: LiveThinkingStep[];
  hasAgentActivity: boolean;
  /** Most recent artifact produced by the data agent / critic / phase transition. */
  latestAgentArtifact: AgentArtifactPointer | null;
  /** Phase key from the most recent `phase.entered` Study Record, if any. */
  phaseEnteredKey: WorkflowPhaseKey | null;
  returnReason: string | null;
  deferredMoves: string[];
  /** Where in the record the last independent review ended. */
  reviewSeq?: number | null;
  /** Most recent non-baseline phase observed in Study Records (tool / phase / critic). */
  currentPhase: WorkflowPhaseKey | null;
  /** Catalogue searches & dataset choice records surfaced on Phase 01 (Choose). */
  chooseArtifacts: ChooseArtifactsState;
  /** Independent side-channel Tutor Q&A state (`POST /workspaces/{id}/ask`, `role="tutor"`). */
  tutor: TutorTimelineState;
}

export const INITIAL_TIMELINE_STATE: TimelineState = {
  items: [],
  lastSeq: 0,
  sessionId: null,
  turnStatus: "idle",
  lastTurnOutcome: null,
  activeTurnId: null,
  activeActor: null,
  pendingCallIds: [],
  streaming: null,
  turnStartedAtMs: null,
  liveSteps: [],
  hasAgentActivity: false,
  latestAgentArtifact: null,
  phaseEnteredKey: null,
  returnReason: null,
  deferredMoves: [],
  currentPhase: null,
  chooseArtifacts: {
    searches: [],
    choices: [],
    hasPendingChoiceQuestion: false,
  },
  tutor: INITIAL_TUTOR_STATE,
};

export interface UnifiedStudioStatus {
  kind: "no_data" | "checking" | "starting" | "working" | "needs_you" | "paused" | "done" | "ready";
  label: string;
  pulse: boolean;
}

function asString(value: unknown): string | null {
  return typeof value === "string" && value.trim().length > 0 ? value.trim() : null;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function asNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function phaseKeyFromRaw(key: unknown): WorkflowPhaseKey | undefined {
  if (typeof key !== "string") return undefined;
  const normalized = key.trim().toLowerCase();
  return isWorkflowPhaseKey(normalized) ? normalized : undefined;
}

/** Strips the backend `continuation()` preamble and `<screen>` context block so the researcher only sees their own words. */
export function cleanUserTurnText(raw: string): string {
  let text = raw;
  const screenIdx = text.indexOf("\n\n<screen>");
  if (screenIdx >= 0) {
    text = text.slice(0, screenIdx);
  }
  const marker = "\n\nThe researcher now says: ";
  const idx = text.lastIndexOf(marker);
  if (idx >= 0) {
    return text.slice(idx + marker.length).trim();
  }
  return text.trim();
}

export function actorFromRecord(record: StudyRecordItem): TimelineActor {
  if (record.actor.kind === "user") return "you";
  const role =
    asString(record.payload.role)?.toLowerCase() ?? record.actor.label?.split(":")[0]?.trim().toLowerCase() ?? "";
  if (role === "critic") return "critic";
  if (role === "assistant" || role === "guide" || role === "demo" || role === "tutor") return "agent";
  if (record.actor.kind === "agent" && role !== "skill-registry") return "agent";
  return "steward";
}

export function actorFromRole(role: string | null | undefined): TimelineActor {
  const normalized = (role ?? "").trim().toLowerCase();
  if (normalized === "critic") return "critic";
  if (normalized === "steward" || normalized === "system") return "steward";
  return "agent";
}

interface ToolArtifactDescriptor {
  title: string;
  subtitle: string;
  phase?: WorkflowPhaseKey;
  clickable: boolean;
}

const TOOL_DESCRIPTORS: Record<string, { title: string; phase?: WorkflowPhaseKey; clickable: boolean }> = {
  // Phase 01: Choose
  data_search: { title: "Catalogue search", phase: "choose", clickable: true },
  data_choose: { title: "Dataset choice", phase: "choose", clickable: true },
  data_intake: { title: "Dataset intake", phase: "intake", clickable: true },

  // Phase 02: Intake
  data_seal: { title: "Seal decision", phase: "intake", clickable: true },

  // Phase 03: Understand
  data_propose_meaning: { title: "Column dictionary", phase: "understand", clickable: true },
  data_confirm_role: { title: "Column role settled", phase: "understand", clickable: true },
  data_declare_no_outcome: { title: "No outcome declared", phase: "understand", clickable: true },
  data_declare_one_row_per_case: { title: "Unit of observation", phase: "understand", clickable: true },
  data_documents: { title: "Source documents", phase: "understand", clickable: true },
  data_read_document: { title: "Source document read", phase: "understand", clickable: true },
  data_search_document: { title: "Source document search", phase: "understand", clickable: true },
  data_extract_from_document: { title: "Document extract", phase: "understand", clickable: true },
  data_settle_context: { title: "Data context", phase: "understand", clickable: true },

  // Phase 04: Survey
  critic_columns: { title: "Column profiles", phase: "survey", clickable: true },

  // Phase 05: Diagnose
  data_findings: { title: "Findings", phase: "diagnose", clickable: true },
  data_add_finding: { title: "Finding added", phase: "diagnose", clickable: true },
  data_reject_finding: { title: "Finding rejected", phase: "diagnose", clickable: true },
  data_add_range_check: { title: "Range check", phase: "diagnose", clickable: true },
  data_coverage: { title: "Coverage card", phase: "diagnose", clickable: true },
  data_label_issues: { title: "Label issues", phase: "diagnose", clickable: true },
  critic_library_findings: { title: "Library findings review", phase: "diagnose", clickable: true },

  // Phase 06: Treat
  data_propose_step: { title: "Cleaning step proposed", phase: "treat", clickable: true },
  data_propose_code_step: { title: "Code cleaning step", phase: "treat", clickable: true },
  data_propose_text_structure: { title: "Text structure step", phase: "treat", clickable: true },
  data_preview_step: { title: "Treatment preview", phase: "treat", clickable: true },
  data_approve_step: { title: "Step approved", phase: "treat", clickable: true },
  data_reject_step: { title: "Step rejected", phase: "treat", clickable: true },
  data_propose_params: { title: "Threshold updated", phase: "treat", clickable: true },

  // Phase 07: Explore
  data_add_chart: { title: "EDA chart", phase: "explore", clickable: true },
  data_outcome_chart: { title: "Outcome relation chart", phase: "explore", clickable: true },
  data_propose_feature: { title: "Feature proposed", phase: "explore", clickable: true },
  data_propose_outcome_feature: { title: "Outcome feature proposed", phase: "explore", clickable: true },
  data_approve_feature: { title: "Feature approved", phase: "explore", clickable: true },
  data_reject_feature: { title: "Feature rejected", phase: "explore", clickable: true },
  data_add_pattern: { title: "Pattern recorded", phase: "explore", clickable: true },
  data_correct: { title: "Multiple-testing correction", phase: "explore", clickable: true },
  data_multiverse: { title: "Multiverse check", phase: "explore", clickable: true },

  // Phase 08: Verify
  data_verify: { title: "Verification", phase: "verify", clickable: true },
  data_compare: { title: "Version comparison", phase: "verify", clickable: true },
  critic_note: { title: "Independent critic note", phase: "verify", clickable: true },
  critic_assistant_work: { title: "Critic review", phase: "verify", clickable: true },
  critic_disagree: { title: "Critic disagreement", phase: "verify", clickable: true },

  // Phase 09: Handoff
  data_settle_timing: { title: "Timing settled", phase: "handoff", clickable: true },
  propose_phase_change: { title: "Phase transition", phase: undefined, clickable: true },
};

const SILENT_TOOLS = new Set(["ask_researcher", "set_plan", "list_skills", "read_skill"]);

const JOB_LABELS: Record<string, { name: string; phase: WorkflowPhaseKey }> = {
  checks: { name: "Checks", phase: "survey" },
  seal: { name: "Seal", phase: "intake" },
  preview: { name: "Treatment preview", phase: "treat" },
  compare: { name: "Version comparison", phase: "verify" },
  verify: { name: "Verification", phase: "verify" },
  eda: { name: "EDA", phase: "explore" },
};

/** Checks that measure the outcome: what they record is no problem of the data. */
const OUTCOME_CHECKS = ["outcome_relation", "outcome_profile", "leakage"];

function formatChecksDetail(result: Record<string, unknown>): string | null {
  const recorded = asNumber(result.findings);
  if (recorded === null) return null;
  const allChecks = asRecord(result.by_check);
  const measured = OUTCOME_CHECKS.reduce((sum, name) => sum + (asNumber(allChecks?.[name]) ?? 0), 0);
  const findings = Math.max(0, recorded - measured);
  // The recorded columns cover the outcome checks too, so they only fit when there were none.
  const affected = measured > 0 ? null : asNumber(result.affected_columns);
  const byCheck = allChecks
    ? Object.fromEntries(Object.entries(allChecks).filter(([name]) => !OUTCOME_CHECKS.includes(name)))
    : null;
  const skipped = asNumber(result.skipped);

  if (findings === 0) {
    return skipped && skipped > 0 ? `All clear · ${skipped} skipped` : "All clear";
  }

  const base = `${findings} ${findings === 1 ? "finding" : "findings"}`;
  const scope = affected !== null && affected > 0 ? ` across ${affected} ${affected === 1 ? "column" : "columns"}` : "";

  const breakdown: string[] = [];
  if (byCheck) {
    for (const [checkName, count] of Object.entries(byCheck).slice(0, 3)) {
      if (typeof count === "number" && Number.isFinite(count) && count > 0) {
        breakdown.push(`${checkName.replaceAll("_", " ")} (${count})`);
      }
    }
  }

  const parts = [`${base}${scope}`];
  if (breakdown.length > 0) parts.push(breakdown.join(", "));
  if (skipped !== null && skipped > 0 && (affected !== null || breakdown.length > 0)) {
    parts.push(`${skipped} skipped`);
  }
  return parts.join(" · ");
}

function describePlatformJob(
  kind: "job.queued" | "job.finished" | "job.failed",
  payload: Record<string, unknown>,
): {
  jobId: string | null;
  jobKind: string;
  status: SystemJobItem["status"];
  label: string;
  detail: string | null;
  artifactPhase?: WorkflowPhaseKey;
} {
  const jobId = asString(payload.job_id);
  const jobKind = asString(payload.job)?.toLowerCase() ?? "";
  const status: SystemJobItem["status"] =
    kind === "job.queued" ? "queued" : kind === "job.finished" ? "finished" : "failed";
  const mapped = JOB_LABELS[jobKind];
  const baseName =
    mapped?.name ?? (jobKind ? `${jobKind.charAt(0).toUpperCase()}${jobKind.slice(1).replaceAll("_", " ")}` : "");

  const statusWord = status === "queued" ? "queued" : status === "finished" ? "finished" : "failed";
  let label = baseName ? `${baseName} ${statusWord}` : (asString(payload.summary) ?? `Job ${statusWord}`);

  let detail: string | null = null;
  if (status === "failed") {
    detail = asString(payload.error);
  } else if (status === "finished") {
    const result = asRecord(payload.result);
    if (jobKind === "checks" && result) {
      const datasetName = asString(result.dataset_name);
      const outcome = asString(result.outcome);
      const rerun = result.rerun === true;
      if (rerun || datasetName || outcome) {
        const prefix = rerun ? "Checks re-ran" : "Checks finished";
        const suffix = [datasetName, outcome ? `outcome: ${outcome}` : null].filter(Boolean).join(" · ");
        label = suffix ? `${prefix} · ${suffix}` : prefix;
      }
      detail = formatChecksDetail(result);
    } else if (jobKind === "seal" && result) {
      const sealObj = asRecord(result.seal);
      const method = asString(sealObj?.method);
      const fraction = asNumber(sealObj?.fraction);
      if (method === "none") {
        label = "No holdout sealed";
      } else if (method) {
        const pct = fraction !== null && fraction > 0 ? ` ${Math.round(fraction * 100)}%` : "";
        label = `Holdout sealed · ${method.replaceAll("_", " ")}${pct}`;
      }
      detail = formatChecksDetail(result);
    } else if (jobKind === "verify" && result) {
      const verdict = asString(result.label);
      detail = verdict ? plainVerdict(verdict) : null;
    } else if (jobKind === "eda" && result) {
      const items = Array.isArray(result.items) ? result.items.length : null;
      if (items !== null) detail = `${items} ${items === 1 ? "chart" : "charts"} generated`;
    }
  }

  return {
    jobId,
    jobKind: jobKind || "job",
    status,
    label,
    detail,
    artifactPhase: status === "finished" ? mapped?.phase : undefined,
  };
}

function parseCatalogueCandidates(raw: unknown): CatalogueCandidate[] {
  if (!Array.isArray(raw)) return [];
  const out: CatalogueCandidate[] = [];
  for (const entry of raw) {
    const obj = asRecord(entry);
    if (!obj) continue;
    const key = asString(obj.key);
    const name = asString(obj.name) ?? key;
    if (!key || !name) continue;
    const version = typeof obj.version === "number" || typeof obj.version === "string" ? obj.version : null;
    out.push({
      key,
      name,
      version,
      source: asString(obj.source),
      rows: asNumber(obj.rows),
      columns: asNumber(obj.columns),
      licence: asString(obj.licence) ?? asString(obj.license),
      url: asString(obj.url),
    });
  }
  return out;
}

function parseChoiceScores(raw: unknown): Record<string, Record<string, number | string>> {
  const obj = asRecord(raw);
  if (!obj) return {};
  const result: Record<string, Record<string, number | string>> = {};
  for (const [candidateKey, row] of Object.entries(obj)) {
    const rowObj = asRecord(row);
    if (!rowObj) continue;
    const parsedRow: Record<string, number | string> = {};
    for (const [criterion, val] of Object.entries(rowObj)) {
      if (typeof val === "number" && Number.isFinite(val)) parsedRow[criterion] = val;
      else if (typeof val === "string" && val.trim()) parsedRow[criterion] = val.trim();
    }
    result[candidateKey] = parsedRow;
  }
  return result;
}

function formatSealSummaryDetail(rawSummary: string | null): string | null {
  if (!rawSummary) return null;
  const viMatch = /^Đã niêm phong:\s*(\S+)\s+(\S+?)\.?$/i.exec(rawSummary);
  if (viMatch) {
    const method = viMatch[1];
    const frac = Number(viMatch[2]);
    if (method === "none") return "No rows sealed (exploratory study).";
    if (Number.isFinite(frac) && frac > 0) {
      return `Method: ${method} · ${Math.round(frac * 100)}% confirmation rows sealed.`;
    }
    return `Method: ${method}`;
  }
  return rawSummary;
}

function formatRunStepLabel(meta: { number: number; key: WorkflowPhaseKey; title: string }): string {
  const title = meta.key === "verify" ? "Validate" : meta.title;
  return `${String(meta.number).padStart(2, "0")} ${title}`;
}

export function describeToolCall(
  tool: string,
  args: Record<string, unknown> | null,
  phaseKey: unknown,
  fallbackTitle?: string | null,
): ToolArtifactDescriptor {
  const mapped = TOOL_DESCRIPTORS[tool];
  let phase = mapped?.phase ?? phaseKeyFromRaw(phaseKey);
  const trimmedFallback = fallbackTitle?.trim();
  let title = mapped?.title ?? (trimmedFallback ? trimmedFallback : tool.replaceAll("_", " "));
  let subtitle = "";

  if (tool === "propose_phase_change") {
    const targetPhase = phaseKeyFromRaw(args?.to);
    if (targetPhase) {
      phase = targetPhase;
      const meta = PHASE_META_BY_KEY[targetPhase];
      title = `Move to ${formatRunStepLabel(meta)}`;
    }
    const summary = asString(args?.summary);
    if (summary) subtitle = summary;
  } else if (tool === "data_search" && asString(args?.name)) {
    subtitle = `OpenML & UCI query: "${asString(args?.name)}"`;
  } else if (tool === "data_choose" && asString(args?.chosen)) {
    subtitle = `Proposed candidate: ${asString(args?.chosen)}`;
  } else if (tool === "data_intake" && asString(args?.key)) {
    const tbl = asString(args?.table);
    subtitle = tbl ? `${asString(args?.key)} · ${tbl}` : (asString(args?.key) ?? "");
  } else if (tool === "data_confirm_role" && asString(args?.column) && asString(args?.role)) {
    subtitle = `${asString(args?.column)} → ${asString(args?.role)}`;
  } else if (tool === "data_settle_timing" && asString(args?.column)) {
    subtitle = `${asString(args?.column)} · ${args?.known_before ? "known before outcome" : "after outcome"}`;
  } else if (tool === "data_propose_meaning" && Array.isArray(args?.items)) {
    const count = args.items.length;
    subtitle = `${count} ${count === 1 ? "column" : "columns"}`;
  } else if (tool === "data_propose_step" && asString(args?.kind)) {
    const cols = Array.isArray(args?.columns) ? args.columns.filter((c): c is string => typeof c === "string") : [];
    const shown = cols.length > 3 ? `${cols.slice(0, 2).join(", ")} and ${cols.length - 2} more` : cols.join(", ");
    subtitle = [stepKindLabel(asString(args?.kind) ?? ""), shown].filter(Boolean).join(" · ");
  } else if (tool === "data_seal" && asString(args?.method)) {
    const pct = typeof args?.fraction === "number" ? ` · ${Math.round(args.fraction * 100)}%` : "";
    subtitle = `method: ${asString(args?.method)}${pct}`;
  } else if (tool === "data_settle_context" && asString(args?.domain)) {
    subtitle = asString(args?.domain) ?? "";
  } else if (tool === "data_add_finding" && asString(args?.name)) {
    subtitle = asString(args?.name) ?? "";
  } else if (tool === "data_propose_params" && asString(args?.field)) {
    subtitle = `${asString(args?.field)} = ${String(args?.value ?? "")}`;
  } else if (tool === "data_approve_step" || tool === "data_preview_step" || tool === "data_reject_step") {
    const rawStep = asString(args?.step_id);
    const reason = asString(args?.reason);
    subtitle =
      rawStep && !isOpaqueIdValue(rawStep) ? `Step ${rawStep}` : reason ? stripInternalIdsFromCopy(reason) : "";
  } else if (tool.includes("shell") || fallbackTitle === "Chạy code trong sandbox") {
    title = "Sandbox analysis";
  }

  return {
    title,
    subtitle,
    phase,
    clickable: mapped ? mapped.clickable : phase !== undefined,
  };
}

function readMetricCell(value: unknown): number | string | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim()) return value.trim();
  const obj = asRecord(value);
  if (obj && typeof obj.n === "number" && Number.isFinite(obj.n)) return obj.n;
  return null;
}

const PREVIEW_LABELS: Record<string, string> = {
  rows_changed: "Rows changed",
  rows_dropped: "Rows dropped",
  cells_changed: "Cells changed",
  findings_gone: "Findings resolved",
  findings_new: "New findings",
  learns: "Learns from data",
  columns: "Columns",
  findings: "Findings",
  problems: "Problems",
  unclassified: "Unclassified",
  steps: "Steps",
  pending: "Pending steps",
  clean_versions: "Clean versions",
  reason: "Reason",
  summary: "Summary",
  readiness: "The data can support",
  package_kind: "What is handed off",
  stopped: "Stopped because",
};

/** Values the platform names by a code, in words. */
const PREVIEW_VALUES: Record<string, Record<string, string>> = {
  package_kind: {
    hypothesis_package: "The question with its hypotheses",
    research_brief: "The question only, without hypotheses",
  },
  readiness: {
    exploration: "Exploration",
    analysis: "An analysis",
    confirmation: "A confirmed test",
    handoff: "Planning the test",
  },
};

const HIDDEN_PREVIEW_KEYS = new Set([
  "from",
  "to",
  "direction",
  "open",
  "basis",
  "hash",
  "digest",
  "checksum",
  "id",
  "hand_on_needs",
]);

function isHiddenPreviewKey(key: string): boolean {
  const lower = key.toLowerCase();
  if (HIDDEN_PREVIEW_KEYS.has(lower)) return true;
  return (
    lower.endsWith("_id") ||
    lower.endsWith("_ids") ||
    lower.endsWith("_sha256") ||
    lower.endsWith("_hash") ||
    lower.endsWith("_digest")
  );
}

function isOpaqueIdValue(value: string): boolean {
  const trimmed = value.trim();
  if (/^[a-f0-9]{16,}$/i.test(trimmed)) return true;
  if (/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}(?:@\d+)?$/i.test(trimmed)) return true;
  if (/^[a-z_]+[-:][a-f0-9]{8,}(?:-[a-f0-9]{4,}){0,4}(?:@\d+)?$/i.test(trimmed)) return true;
  return false;
}

const OPAQUE_ID_TOKEN =
  "(?:[a-z_]+[-:](?:[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}|(?=[a-f0-9]*\\d)[a-f0-9]{8,})(?:@\\d+)?|[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}(?:@\\d+)?|(?=[a-f0-9]*\\d)[a-f0-9]{24,})";
const PAREN_OPAQUE_IDS_RE = new RegExp(
  `\\s*\\(\\s*(?:(?:see|ref|refs|id|ids|from)\\s*:?\\s*)?${OPAQUE_ID_TOKEN}(?:\\s*(?:,|;|and)\\s*${OPAQUE_ID_TOKEN})*\\s*\\)`,
  "gi",
);
const BARE_UUID_RE = /\b[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}(?:@\d+)?\b/gi;
const PREFIXED_HEX_ID_RE = /\b[a-z_]+[-:](?=[a-f0-9]*\d)[a-f0-9]{8,}(?:@\d+)?\b/gi;
const LONG_HEX_HASH_RE = /\b(?=[a-f0-9]*\d)[a-f0-9]{24,}\b/gi;

/** Strips opaque backend object IDs / UUIDs / hashes like `(decision-b98dc8d4403d3ee4)` from user-facing copy. */
export function stripInternalIdsFromCopy(text: string): string {
  return text
    .replace(PAREN_OPAQUE_IDS_RE, "")
    .replace(BARE_UUID_RE, "")
    .replace(PREFIXED_HEX_ID_RE, "")
    .replace(LONG_HEX_HASH_RE, "")
    .replace(/\(\s*[,;:\s]*\)/g, "")
    .replace(/\s+([.,;:?!])/g, "$1")
    .replace(/[ \t]{2,}/g, " ")
    .trim();
}

/** Groups opaque backend refs (`sourcecard-...`, `pattern-...`, `column:x`) into clean human labels. */
export function summarizeQuestionRefs(refs: readonly string[] | null | undefined): string[] {
  if (!refs || refs.length === 0) return [];
  const direct: string[] = [];
  const counts = new Map<string, { singular: string; plural: string; count: number }>();

  const bump = (key: string, singular: string, plural: string) => {
    const existing = counts.get(key);
    if (existing) existing.count += 1;
    else counts.set(key, { singular, plural, count: 1 });
  };

  for (const raw of refs) {
    const item = raw.trim();
    if (!item) continue;
    const lower = item.toLowerCase();

    if (lower.startsWith("column:")) {
      const col = item.slice("column:".length).trim();
      if (col) direct.push(`column: ${col}`);
      continue;
    }
    if (lower.startsWith("doc:") || lower.startsWith("document:")) {
      const name = item.slice(item.indexOf(":") + 1).trim();
      if (name && !isOpaqueIdValue(name)) direct.push(`doc: ${name}`);
      else bump("doc", "Project document", "Project documents");
      continue;
    }
    if (lower.startsWith("sourcecard") || lower.startsWith("card-") || lower.startsWith("card:")) {
      bump("paper", "Study card", "Study cards");
      continue;
    }
    if (lower.startsWith("evidencefinding") || lower.startsWith("ef-") || lower.startsWith("litfinding")) {
      bump("lit_finding", "Literature finding", "Literature findings");
      continue;
    }
    if (lower.startsWith("pattern")) {
      bump("pattern", "Data pattern", "Data patterns");
      continue;
    }
    if (lower.startsWith("finding")) {
      bump("finding", "Data finding", "Data findings");
      continue;
    }
    if (
      lower.startsWith("run-") ||
      lower.startsWith("run:") ||
      lower.startsWith("analysis") ||
      lower.startsWith("pilot")
    ) {
      bump("analysis", "Exploration analysis", "Exploration analyses");
      continue;
    }
    if (lower.startsWith("input:") || lower.startsWith("handoff") || lower.startsWith("data_handoff")) {
      bump("handoff", "Data handoff", "Data handoffs");
      continue;
    }
    if (
      lower.startsWith("lead") ||
      lower.startsWith("subgroup") ||
      lower.startsWith("rule") ||
      lower.startsWith("candidate")
    ) {
      bump("lead", "Data lead", "Data leads");
      continue;
    }
    if (lower.startsWith("gap-") || lower.startsWith("gap:")) {
      bump("gap", "Research gap", "Research gaps");
      continue;
    }
    if (isOpaqueIdValue(item)) {
      bump("record", "Workspace record", "Workspace records");
      continue;
    }
    direct.push(item);
  }

  const summarized: string[] = [];
  for (const entry of counts.values()) {
    summarized.push(entry.count === 1 ? entry.singular : `${entry.count} ${entry.plural.toLowerCase()}`);
  }
  return Array.from(new Set([...direct, ...summarized]));
}

function readStringArray(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter((item): item is string => typeof item === "string" && item.trim().length > 0);
}

function parseQuestionChoiceChallenge(raw: unknown): QuestionChoiceChallenge | null {
  const obj = asRecord(raw);
  if (!obj) return null;

  const scoreObj = asRecord(obj.score);
  let score: QuestionChoiceChallengeScore | null = null;
  if (scoreObj) {
    const data = typeof scoreObj.data === "number" ? scoreObj.data : null;
    const literature = typeof scoreObj.literature === "number" ? scoreObj.literature : null;
    const testable = typeof scoreObj.testable === "number" ? scoreObj.testable : null;
    const purpose = typeof scoreObj.purpose === "number" ? scoreObj.purpose : null;
    const novelty = typeof scoreObj.novelty === "number" ? scoreObj.novelty : null;
    if (data !== null && literature !== null && testable !== null && purpose !== null && novelty !== null) {
      score = {
        data,
        literature,
        testable,
        purpose,
        novelty,
        why: stripInternalIdsFromCopy(asString(scoreObj.why) ?? ""),
      };
    }
  }

  const points: QuestionChoiceChallengePoint[] = [];
  if (Array.isArray(obj.points)) {
    for (const entry of obj.points) {
      const pointObj = asRecord(entry);
      if (!pointObj) continue;
      const text = stripInternalIdsFromCopy(asString(pointObj.text) ?? "");
      if (!text) continue;
      const change = stripInternalIdsFromCopy(asString(pointObj.change) ?? "");
      points.push(change ? { text, change } : { text });
    }
  }

  if (!score && points.length === 0) return null;
  return { score, points };
}

function parseQuestionChoicePreview(obj: Record<string, unknown>): QuestionChoicePreview | null {
  const proposedObj = asRecord(obj.proposed);
  if (!proposedObj) return null;
  const proposedText = stripInternalIdsFromCopy(asString(proposedObj.text) ?? "");
  if (!proposedText) return null;
  if (!Array.isArray(obj.alternatives)) return null;

  const alternatives: QuestionChoiceAlternative[] = [];
  for (const entry of obj.alternatives) {
    const alt = asRecord(entry);
    if (!alt) continue;
    const text = stripInternalIdsFromCopy(asString(alt.text) ?? "");
    if (!text) continue;
    alternatives.push({
      id: asString(alt.id) ?? text,
      text,
      refs: readStringArray(alt.refs),
      papersCount: Array.isArray(alt.papers) ? alt.papers.length : 0,
      whyNot: stripInternalIdsFromCopy(asString(alt.why_not) ?? ""),
      challenge: parseQuestionChoiceChallenge(alt.challenge),
    });
  }

  const untakenPapersCount = Array.isArray(obj.papers_no_question_takes_in)
    ? obj.papers_no_question_takes_in.length
    : 0;
  const reason = stripInternalIdsFromCopy(asString(obj.reason) ?? "") || undefined;

  return {
    proposed: {
      id: asString(proposedObj.id) ?? proposedText,
      text: proposedText,
      family: asString(proposedObj.family) ?? undefined,
      ceiling: asString(proposedObj.ceiling) ?? undefined,
      refs: readStringArray(proposedObj.refs),
      papersCount: Array.isArray(proposedObj.papers) ? proposedObj.papers.length : 0,
      challenge: parseQuestionChoiceChallenge(proposedObj.challenge),
    },
    alternatives,
    untakenPapersCount,
    reason,
  };
}

/** Normalises backend `approval.requested.preview` payloads (cleaning impact, phase transition, or question choice). */
function parseApprovalSteps(raw: unknown): ApprovalStep[] {
  return Object.entries(asRecord(raw) ?? {}).flatMap(([id, value]) => {
    const step = asRecord(value);
    if (!step) return [];
    const cell = asRecord(step.rows_changed);
    const count = (key: string) => Number(readMetricCell(step[key]) ?? 0) || 0;
    return [
      {
        id,
        kind: asString(cell?.label) ?? asString(step.label) ?? null,
        columns: asString(cell?.column) ?? asString(step.column) ?? null,
        rowsChanged: count("rows_changed"),
        rowsDropped: count("rows_dropped"),
        cellsChanged: count("cells_changed"),
      },
    ];
  });
}

export function parseApprovalPreview(raw: unknown): ApprovalPreviewInfo | null {
  const obj = asRecord(raw);
  if (!obj) return null;

  const fromPhase = asString(obj.from) ?? undefined;
  const toPhase = asString(obj.to) ?? undefined;
  const direction = obj.direction === "back" ? "back" : obj.direction === "forward" ? "forward" : undefined;
  const openExits = Array.isArray(obj.open)
    ? obj.open
        .filter((item): item is string => typeof item === "string" && item.trim().length > 0)
        .map((item) => stripInternalIdsFromCopy(item))
        .filter((item) => item.length > 0)
    : undefined;
  const questionChoice = parseQuestionChoicePreview(obj) ?? undefined;
  const papers = parseProposedPapers(obj.papers);
  const steps = parseApprovalSteps(obj.steps);
  const current = asRecord(obj.current) ?? asString(obj.current);
  const proposed = asRecord(obj.proposed) ?? asString(obj.proposed);
  const questionCorrection = current && proposed ? { current, proposed } : undefined;

  const change = parseChangeCard(obj.card) ?? undefined;

  const metrics: ApprovalPreviewMetric[] = [];
  for (const [key, value] of Object.entries(obj)) {
    if (isHiddenPreviewKey(key) || key === "card") continue;
    if (questionChoice && key === "reason") continue;
    if (papers.length > 0 && key === "papers") continue;
    if (key === "steps") continue;
    const cell = readMetricCell(value);
    if (cell === null) continue;
    if (typeof cell === "string" && isOpaqueIdValue(cell)) continue;
    const rawLabel = PREVIEW_LABELS[key] ?? key.replaceAll("_", " ");
    const label = rawLabel.charAt(0).toUpperCase() + rawLabel.slice(1);
    const formatted =
      key === "learns"
        ? Number(cell) > 0
          ? "Yes (in-fold only)"
          : "No (row-local)"
        : typeof cell === "number"
          ? new Intl.NumberFormat("en-US").format(cell)
          : (PREVIEW_VALUES[key]?.[cell] ?? stripInternalIdsFromCopy(cell));
    if (!formatted) continue;
    metrics.push({ label, value: formatted });
  }

  if (
    metrics.length === 0 &&
    !change &&
    !fromPhase &&
    !toPhase &&
    (!openExits || openExits.length === 0) &&
    !questionChoice &&
    !questionCorrection &&
    papers.length === 0 &&
    steps.length === 0
  ) {
    return null;
  }

  return {
    metrics,
    fromPhase,
    toPhase,
    direction,
    openExits,
    questionChoice,
    questionCorrection,
    ...(change ? { change } : {}),
    ...(papers.length > 0 ? { papers } : {}),
    ...(steps.length > 0 ? { steps } : {}),
  };
}

function parseChangeCard(raw: unknown): ChangeCard | null {
  const card = asRecord(raw);
  if (!card || !Array.isArray(card.changes)) return null;
  const changes = card.changes.flatMap((value) => {
    const row = asRecord(value);
    const what = asString(row?.what);
    return what ? [{ what, from: asString(row?.from) ?? "not set", to: asString(row?.to) ?? "none" }] : [];
  });
  if (changes.length === 0) return null;
  const { recommended } = card;
  return {
    changes,
    why: asString(card.why),
    recommended: recommended === "approve" || recommended === "decline" ? recommended : null,
    approve: asString(card.approve),
    decline: asString(card.decline),
  };
}

function isAskResearcherRequest(payload: Record<string, unknown>): boolean {
  if (payload.tool === "ask_researcher") return true;
  return Array.isArray(payload.responses) && typeof payload.question === "string" && payload.reason !== "budget";
}

function phaseFromObjectKind(objectKind: string | null): WorkflowPhaseKey | undefined {
  switch (objectKind) {
    case "data.candidates":
    case "data.choice":
      return "choose";
    case "data.datasetversion":
    case "data.seal":
      return "intake";
    case "data.columnmeaning":
    case "data.datacontext":
    case "data.documentextract":
      return "understand";
    case "data.finding":
    case "data.coverage":
      return "diagnose";
    case "data.cleanversion":
    case "data.step":
    case "data.paramschange":
    case "recipe":
      return "treat";
    case "data.chart":
    case "data.feature":
    case "data.pattern":
    case "data.multiverse":
      return "explore";
    case "data.verification":
    case "critic.critique":
    case "critic.blind_analysis":
      return "verify";
    case "data.timinganswer":
    case "data.constraint":
      return "handoff";
    default:
      return undefined;
  }
}

function formatDurationMs(value: unknown): string {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) return "";
  if (value < 1000) return `${Math.round(value)} ms`;
  return `${(value / 1000).toFixed(1)} s`;
}

const MAX_LIVE_STEPS = 40;

const TURN_STOPPED = "Turn stopped";

function parseTimestampMs(iso: string | null | undefined): number {
  if (iso) {
    const parsed = Date.parse(iso);
    if (Number.isFinite(parsed) && parsed > 0) return parsed;
  }
  return Date.now();
}

function summarizeStepText(raw: string, maxLen = 120): string {
  const clean = raw.replace(/\s+/g, " ").trim();
  if (clean.length <= maxLen) return clean;
  return `${clean.slice(0, maxLen - 1).trimEnd()}…`;
}

function settleRunningReasoning(steps: readonly LiveThinkingStep[]): LiveThinkingStep[] {
  let changed = false;
  const out = steps.map((step) => {
    if (step.kind === "reasoning" && step.status === "running") {
      changed = true;
      return { ...step, status: "done" as const };
    }
    return step;
  });
  return changed ? out : [...steps];
}

function upsertLiveStep(steps: readonly LiveThinkingStep[], incoming: LiveThinkingStep): LiveThinkingStep[] {
  const base = incoming.kind === "reasoning" || incoming.kind === "tool" ? settleRunningReasoning(steps) : [...steps];
  const idx = incoming.callId
    ? base.findIndex((s) => s.callId === incoming.callId)
    : incoming.jobId
      ? base.findIndex((s) => s.jobId === incoming.jobId)
      : base.findIndex((s) => s.id === incoming.id);
  if (idx >= 0) {
    const prev = base[idx];
    base[idx] = {
      ...prev,
      ...incoming,
      label: incoming.label || prev.label,
      detail: incoming.detail ?? prev.detail,
      durationMs: incoming.durationMs ?? prev.durationMs,
      phase: incoming.phase ?? prev.phase,
      sourceId: incoming.sourceId ?? prev.sourceId,
    };
    return base;
  }
  const appended = [...base, incoming];
  return appended.length > MAX_LIVE_STEPS ? appended.slice(-MAX_LIVE_STEPS) : appended;
}

function settleAllLiveSteps(steps: readonly LiveThinkingStep[]): LiveThinkingStep[] {
  if (!steps.some((s) => s.status === "running")) return [...steps];
  return steps.map((s) => (s.status === "running" ? { ...s, status: "done" as const } : s));
}

function silentToolLiveLabel(tool: string, args: Record<string, unknown> | null): string | null {
  if (tool === "set_plan") return "Updating plan";
  if (tool === "list_skills") return "Checking available skills";
  if (tool === "read_skill") {
    const name = asString(args?.name) ?? asString(args?.skill);
    return name ? `Reading skill: ${name}` : "Reading skill";
  }
  return null;
}

function computeHasPendingChoice(items: readonly TimelineItem[]): boolean {
  return items.some((item) => {
    if (item.kind === "approval_request" && item.state === "open") {
      return item.tool === "data_choose" || item.tool === "data_intake" || item.artifactPhase === "choose";
    }
    if (item.kind === "ask_question" && item.state === "open") {
      if (item.phase === "choose") return true;
      return item.options.some((opt) => /^(openml|uci):/i.test(opt.label));
    }
    return false;
  });
}

/**
 * Pure reducer turning each backend Study Record (`event: record`) into updated timeline state.
 * Idempotent by `seq`: records with `seq <= state.lastSeq` are ignored.
 *
 * Strict invariant: ONLY `turn.started`, `user.message.queued`, `user.message.delivered` (and Explore
 * questions merged later) render as `'You'` (`user_message`) bubbles. Platform jobs (`job.*`) render
 * as compact English Steward lines collapsed by `job_id`.
 */
export function reduceStudyRecord(state: TimelineState, record: StudyRecordItem): TimelineState {
  if (record.seq <= state.lastSeq) return state;

  const role = asString(record.payload.role)?.trim().toLowerCase();
  const turnId = asString(record.payload.turn_id);
  const backgroundCheck =
    role === "critic" &&
    turnId &&
    (turnId === state.backgroundCriticId ||
      (state.activeActor !== "critic" &&
        (state.turnStatus === "working" ||
          state.turnStatus === "starting" ||
          state.turnStatus === "waiting_approval") &&
        state.activeTurnId !== turnId));

  const next = applyStudyRecord(state, record);
  if (!backgroundCheck) return next;

  // Keep the critic's activity cards, but only the foreground turn owns the
  // composer, progress indicator, streamed response and pending decisions.
  return {
    ...next,
    backgroundCriticId: record.kind === "turn.finished" ? null : turnId,
    sessionId: state.sessionId,
    activeActor: state.activeActor,
    activeTurnId: state.activeTurnId,
    turnStatus: state.turnStatus,
    turnStartedAtMs: state.turnStartedAtMs,
    liveSteps: state.liveSteps,
    streaming: state.streaming,
    pendingCallIds: state.pendingCallIds,
    currentPhase: state.currentPhase,
  };
}

function applyStudyRecord(state: TimelineState, record: StudyRecordItem): TimelineState {
  const p = record.payload;
  const actor = actorFromRecord(record);
  const payloadSessionId = asString(p.session_id);
  const payloadRole = asString(p.role)?.trim().toLowerCase() ?? "";
  const actorRole = record.actor.label?.split(":")[0]?.trim().toLowerCase() ?? "";
  const isTutor =
    payloadRole === "tutor" ||
    actorRole === "tutor" ||
    Boolean(state.tutor.sessionId && payloadSessionId && payloadSessionId === state.tutor.sessionId);

  if (isTutor) {
    let nextTutor: TutorTimelineState = {
      ...state.tutor,
      sessionId: payloadSessionId ?? state.tutor.sessionId,
    };
    const pushTutor = (item: TimelineItem) => {
      nextTutor = { ...nextTutor, items: [...nextTutor.items, item] };
    };

    switch (record.kind) {
      case "turn.started": {
        const turnId = asString(p.turn_id);
        const rawText = asString(p.text);
        nextTutor = {
          ...nextTutor,
          turnStatus: "working",
          activeTurnId: turnId ?? nextTutor.activeTurnId,
          streaming: null,
          turnStartedAtMs: parseTimestampMs(record.created_at),
          liveSteps: [],
        };
        if (rawText && !isPlatformText(rawText)) {
          pushTutor({
            id: record.id,
            seq: record.seq,
            createdAt: record.created_at,
            actor: "you",
            kind: "user_message",
            text: cleanUserTurnText(rawText),
            tag: "to the agent",
          });
        }
        break;
      }
      case "reasoning.summary": {
        const summary = asString(p.summary) ?? asString(p.text);
        if (summary) {
          nextTutor = {
            ...nextTutor,
            liveSteps: upsertLiveStep(nextTutor.liveSteps, {
              id: record.id,
              kind: "reasoning",
              label: summarizeStepText(summary),
              status: "running",
              at: record.created_at,
            }),
          };
        }
        break;
      }
      case "tool.started": {
        const toolName = asString(p.tool) ?? "tool";
        const callId = asString(p.call_id) ?? record.id;
        const label = TOOL_DESCRIPTORS[toolName]?.title ?? toolName.replace(/_/g, " ");
        nextTutor = {
          ...nextTutor,
          liveSteps: upsertLiveStep(nextTutor.liveSteps, {
            id: record.id,
            callId,
            kind: "tool",
            label,
            status: "running",
            at: record.created_at,
          }),
        };
        break;
      }
      case "tool.finished": {
        const toolName = asString(p.tool) ?? "tool";
        const callId = asString(p.call_id) ?? record.id;
        const label = TOOL_DESCRIPTORS[toolName]?.title ?? toolName.replace(/_/g, " ");
        const status = asString(p.status);
        nextTutor = {
          ...nextTutor,
          liveSteps: upsertLiveStep(nextTutor.liveSteps, {
            id: record.id,
            callId,
            kind: "tool",
            label,
            status: status === "refused" || status === "withheld" ? "error" : "done",
            durationMs: typeof p.duration_ms === "number" ? p.duration_ms : undefined,
            at: record.created_at,
          }),
        };
        break;
      }
      case "message.done": {
        const text = asString(p.text);
        const turnId = asString(p.turn_id) ?? nextTutor.activeTurnId ?? "";
        nextTutor = {
          ...nextTutor,
          streaming: nextTutor.streaming?.turnId === turnId ? null : nextTutor.streaming,
        };
        if (text) {
          pushTutor({
            id: record.id,
            seq: record.seq,
            createdAt: record.created_at,
            actor: "agent",
            kind: "agent_message",
            text,
            turnId,
          });
        }
        break;
      }
      case "turn.finished":
      case "turn.cancelled": {
        const finishSummary = asString(p.summary);
        const finishStatus = asString(p.status);
        const finishTurnId = asString(p.turn_id);
        const isFailure =
          finishStatus === "failed" ||
          finishStatus === "interrupted" ||
          (finishSummary !== null &&
            /did not answer|provider|failed|error|503|502|504|timeout|timed out/i.test(finishSummary));
        const hasTurnReply =
          finishTurnId !== null &&
          nextTutor.items.some((it) => it.kind === "agent_message" && it.turnId === finishTurnId);
        nextTutor = {
          ...nextTutor,
          turnStatus: "idle",
          activeTurnId: null,
          streaming: null,
          liveSteps: settleAllLiveSteps(nextTutor.liveSteps),
        };
        if (isFailure && finishSummary && !hasTurnReply) {
          pushTutor({
            id: `tutor-err-${record.seq}`,
            seq: record.seq,
            createdAt: record.created_at,
            actor: "agent",
            kind: "agent_message",
            text: finishSummary,
            turnId: finishTurnId ?? record.id,
          });
        }
        break;
      }
      case "turn.error": {
        const message = asString(p.message) ?? asString(p.error) ?? "Tutor could not answer right now.";
        nextTutor = {
          ...nextTutor,
          turnStatus: "idle",
          activeTurnId: null,
          streaming: null,
          liveSteps: settleAllLiveSteps(nextTutor.liveSteps),
        };
        pushTutor({
          id: record.id,
          seq: record.seq,
          createdAt: record.created_at,
          actor: "steward",
          kind: "decision_note",
          tone: "error",
          title: message,
        });
        break;
      }
      default:
        break;
    }

    return {
      ...state,
      lastSeq: record.seq,
      tutor: nextTutor,
    };
  }

  let next: TimelineState = {
    ...state,
    lastSeq: record.seq,
    sessionId: payloadSessionId ?? state.sessionId,
  };

  const pushItem = (item: TimelineItem, agentArtifact?: CanvasSelection) => {
    const items = [...next.items, item];
    next = {
      ...next,
      items,
      ...(agentArtifact ? { latestAgentArtifact: { id: item.id, seq: record.seq, selection: agentArtifact } } : {}),
      chooseArtifacts: {
        ...next.chooseArtifacts,
        hasPendingChoiceQuestion: computeHasPendingChoice(items),
      },
    };
  };

  switch (record.kind) {
    case "workspace.created":
      return next;

    case "job.queued":
    case "job.finished":
    case "job.failed": {
      const desc = describePlatformJob(record.kind, p);
      const jobId = desc.jobId ?? record.id;
      const existingIdx = desc.jobId
        ? next.items.findIndex((item) => item.kind === "system_job" && item.jobId === desc.jobId)
        : -1;

      if (existingIdx >= 0) {
        const existing = next.items[existingIdx] as SystemJobItem;
        const updatedItem: SystemJobItem = {
          ...existing,
          seq: record.seq,
          createdAt: record.created_at,
          status: desc.status,
          label: desc.label,
          detail: desc.detail ?? existing.detail,
          artifactPhase: desc.artifactPhase ?? existing.artifactPhase,
          phase: desc.artifactPhase ?? existing.phase,
        };
        const updatedItems = [...next.items];
        updatedItems[existingIdx] = updatedItem;
        const jobStepStatus = desc.status === "queued" ? "running" : desc.status === "failed" ? "error" : "done";
        next = {
          ...next,
          items: updatedItems,
          liveSteps:
            next.turnStatus === "working" || next.turnStatus === "starting"
              ? upsertLiveStep(next.liveSteps, {
                  id: updatedItem.id,
                  jobId,
                  kind: "job",
                  label: desc.label,
                  detail: desc.detail ?? existing.detail,
                  status: jobStepStatus,
                  at: record.created_at,
                  phase: desc.artifactPhase ?? existing.phase,
                  sourceId: updatedItem.id,
                  clickable: Boolean(desc.artifactPhase ?? existing.artifactPhase),
                })
              : next.liveSteps,
        };
        return next;
      }

      if (next.turnStatus === "working" || next.turnStatus === "starting") {
        const jobStepStatus = desc.status === "queued" ? "running" : desc.status === "failed" ? "error" : "done";
        next = {
          ...next,
          liveSteps: upsertLiveStep(next.liveSteps, {
            id: record.id,
            jobId,
            kind: "job",
            label: desc.label,
            detail: desc.detail,
            status: jobStepStatus,
            at: record.created_at,
            phase: desc.artifactPhase,
            sourceId: record.id,
            clickable: Boolean(desc.artifactPhase),
          }),
        };
      }
      pushItem({
        id: record.id,
        seq: record.seq,
        createdAt: record.created_at,
        actor: "steward",
        phase: desc.artifactPhase,
        kind: "system_job",
        jobId,
        jobKind: desc.jobKind,
        status: desc.status,
        label: desc.label,
        detail: desc.detail,
        artifactPhase: desc.artifactPhase,
      });
      return next;
    }

    case "session.mode_changed": {
      // kept for runs made while the agent still had modes
      const toMode = asString(p.to);
      const fromMode = asString(p.from);
      pushItem({
        id: record.id,
        seq: record.seq,
        createdAt: record.created_at,
        actor: "steward",
        kind: "decision_note",
        tone: "muted",
        title:
          fromMode && toMode
            ? `Involvement mode changed: ${fromMode} → ${toMode}`
            : `Involvement mode: ${toMode ?? "changed"}`,
        detail: asString(p.reason),
      });
      return next;
    }

    case "turn.started": {
      const turnId = asString(p.turn_id);
      const rawText = asString(p.text);
      const turnActor = actorFromRole(asString(p.role));
      // a new turn of the same agent does the work its paused one asked tokens for
      const settled = next.items.filter(
        (item): item is ApprovalRequestItem =>
          item.kind === "approval_request" &&
          item.reason === "budget" &&
          item.state === "open" &&
          item.actor === turnActor,
      );
      if (settled.length > 0) {
        next = {
          ...next,
          items: next.items.filter((item) => !settled.some((old) => old.id === item.id)),
          pendingCallIds: next.pendingCallIds.filter((id) => !settled.some((old) => old.callId === id)),
        };
      }
      next = {
        ...next,
        turnStatus: "working",
        activeTurnId: turnId ?? next.activeTurnId,
        activeActor: turnActor,
        hasAgentActivity: true,
        streaming: null,
        turnStartedAtMs: parseTimestampMs(record.created_at),
        liveSteps: [],
      };
      // Critic turns are platform-triggered blind audits / answer checks with raw JSON payloads,
      // never user-authored chat messages.
      if (rawText && turnActor !== "critic" && !isPlatformText(rawText)) {
        pushItem({
          id: record.id,
          seq: record.seq,
          createdAt: record.created_at,
          actor: "you",
          kind: "user_message",
          text: cleanUserTurnText(rawText),
          tag: "to the agent",
        });
      }
      return next;
    }

    case "user.message.queued": {
      const text = asString(p.text);
      if (text && !isPlatformText(text)) {
        pushItem({
          id: record.id,
          seq: record.seq,
          createdAt: record.created_at,
          actor: "you",
          kind: "user_message",
          text,
          tag: "to the agent",
          queued: true,
        });
      }
      return next;
    }

    case "user.message.delivered": {
      const text = asString(p.text);
      if (!text || isPlatformText(text)) return next;
      const existingIdx = [...next.items]
        .reverse()
        .findIndex((item) => item.kind === "user_message" && item.queued && item.text === text);
      if (existingIdx >= 0) {
        const realIdx = next.items.length - 1 - existingIdx;
        const updated = [...next.items];
        const prev = updated[realIdx] as UserMessageItem;
        updated[realIdx] = { ...prev, queued: false };
        next = { ...next, items: updated };
      } else {
        pushItem({
          id: record.id,
          seq: record.seq,
          createdAt: record.created_at,
          actor: "you",
          kind: "user_message",
          text,
          tag: "to the agent",
        });
      }
      return next;
    }

    case "message.done": {
      const text = asString(p.text);
      const turnId = asString(p.turn_id) ?? next.activeTurnId ?? "";
      const msgActor = actorFromRole(asString(p.role));
      next = {
        ...next,
        hasAgentActivity: true,
        activeActor: msgActor,
        streaming: next.streaming?.turnId === turnId ? null : next.streaming,
      };
      if (text) {
        pushItem({
          id: record.id,
          seq: record.seq,
          createdAt: record.created_at,
          actor: msgActor,
          phase: next.currentPhase ?? undefined,
          kind: "agent_message",
          turnId,
          text,
          claim: asString(p.claim),
        });
      }
      return next;
    }

    case "tool.started": {
      const tool = asString(p.tool) ?? "";
      const callId = asString(p.call_id) ?? record.id;
      const phase = phaseKeyFromRaw(p.phase);
      const toolActor = actorFromRole(asString(p.role));
      const args = asRecord(p.arguments);
      next = {
        ...next,
        hasAgentActivity: true,
        activeActor: toolActor,
        currentPhase: phase ?? next.currentPhase,
        turnStartedAtMs: next.turnStartedAtMs ?? parseTimestampMs(record.created_at),
      };
      if (SILENT_TOOLS.has(tool)) {
        const silentLabel = silentToolLiveLabel(tool, args);
        if (silentLabel) {
          next = {
            ...next,
            liveSteps: upsertLiveStep(next.liveSteps, {
              id: record.id,
              callId,
              kind: tool === "set_plan" ? "plan" : "skill",
              label: silentLabel,
              status: "running",
              at: record.created_at,
            }),
          };
        }
        return next;
      }

      const desc = describeToolCall(tool, args, p.phase, asString(p.title));
      const why = asString(p.why);
      next = {
        ...next,
        liveSteps: upsertLiveStep(next.liveSteps, {
          id: record.id,
          callId,
          kind: "tool",
          label: desc.title,
          detail: desc.subtitle.length > 0 ? desc.subtitle : why,
          status: "running",
          at: record.created_at,
          phase: desc.phase ?? phase ?? next.currentPhase ?? undefined,
          sourceId: record.id,
          clickable: desc.clickable,
        }),
      };
      pushItem({
        id: record.id,
        seq: record.seq,
        createdAt: record.created_at,
        actor: toolActor,
        phase: desc.phase ?? phase ?? next.currentPhase ?? undefined,
        kind: "tool_card",
        callId,
        tool,
        title: desc.title,
        subtitle: desc.subtitle.length > 0 ? desc.subtitle : (why ?? "Running…"),
        why,
        status: "running",
        clickable: desc.clickable,
        artifactPhase: desc.phase ?? phase,
      });
      return next;
    }

    case "tool.finished": {
      const tool = asString(p.tool) ?? "";
      const callId = asString(p.call_id);
      const summaryText = asString(p.summary) ?? "";
      const noSandbox = /\(no sandbox\)|sandbox_unavailable/i.test(summaryText);
      const rawStatus = asString(p.status) ?? "ran";
      const status: ToolCardItem["status"] = noSandbox
        ? "failed"
        : rawStatus === "refused" || rawStatus === "withheld" || rawStatus === "failed"
          ? rawStatus
          : "ran";
      const durationMs = asNumber(p.duration_ms) ?? undefined;
      const duration = formatDurationMs(p.duration_ms);
      const refPhase = record.refs.map((r) => phaseFromObjectKind(r.kind ?? null)).find((ph) => ph !== undefined);

      if (SILENT_TOOLS.has(tool)) {
        if (callId && next.liveSteps.some((s) => s.callId === callId)) {
          next = {
            ...next,
            liveSteps: upsertLiveStep(next.liveSteps, {
              id: record.id,
              callId,
              kind: tool === "set_plan" ? "plan" : "skill",
              label: "",
              status: status === "refused" || status === "withheld" ? "error" : "done",
              durationMs,
              at: record.created_at,
            }),
          };
        }
        return next;
      }

      const idx = callId ? next.items.findIndex((item) => item.kind === "tool_card" && item.callId === callId) : -1;

      if (idx >= 0) {
        const existing = next.items[idx] as ToolCardItem;
        const artifactPhase = existing.artifactPhase ?? refPhase ?? next.currentPhase ?? undefined;
        const statusTail = noSandbox
          ? "Sandbox unavailable"
          : status === "ran"
            ? duration
            : status === "refused"
              ? "Refused"
              : status === "withheld"
                ? "Output withheld"
                : "Failed";
        const baseSub = existing.subtitle === "Running…" ? "" : existing.subtitle;
        const subtitle =
          [baseSub, statusTail].filter(Boolean).join(" · ") || (status === "ran" ? "Completed" : statusTail);
        const updatedItem: ToolCardItem = {
          ...existing,
          status,
          subtitle,
          summary: (summaryText || existing.summary) ?? null,
          durationMs: durationMs ?? existing.durationMs,
          artifactPhase,
          clickable: status === "ran" && artifactPhase !== undefined,
        };
        const updatedItems = [...next.items];
        updatedItems[idx] = updatedItem;
        next = {
          ...next,
          items: updatedItems,
          hasAgentActivity: true,
          currentPhase: artifactPhase ?? next.currentPhase,
          liveSteps: upsertLiveStep(next.liveSteps, {
            id: updatedItem.id,
            callId: updatedItem.callId,
            kind: "tool",
            label: updatedItem.title,
            detail: noSandbox ? "Sandbox unavailable — code did not run" : baseSub || null,
            summary: summaryText || null,
            status: status === "refused" || status === "withheld" || status === "failed" ? "error" : "done",
            durationMs: durationMs ?? existing.durationMs,
            at: record.created_at,
            phase: artifactPhase,
            sourceId: updatedItem.id,
            clickable: updatedItem.clickable,
          }),
          ...(updatedItem.clickable && artifactPhase
            ? {
                latestAgentArtifact: {
                  id: updatedItem.id,
                  seq: record.seq,
                  selection: { kind: "phase", phase: artifactPhase, sourceId: updatedItem.id },
                },
              }
            : {}),
        };
        return next;
      }

      const desc = describeToolCall(tool, null, undefined, asString(p.summary));
      const artifactPhase = desc.phase ?? refPhase ?? next.currentPhase ?? undefined;
      const clickable = status === "ran" && artifactPhase !== undefined;
      const item: ToolCardItem = {
        id: record.id,
        seq: record.seq,
        createdAt: record.created_at,
        actor: actorFromRole(asString(p.role)),
        phase: artifactPhase,
        kind: "tool_card",
        callId: callId ?? record.id,
        tool,
        title: desc.title,
        subtitle: noSandbox
          ? "Sandbox unavailable — code did not run"
          : duration || (status === "ran" ? "Completed" : status),
        summary: summaryText || null,
        durationMs,
        status,
        clickable,
        artifactPhase,
      };
      next = {
        ...next,
        hasAgentActivity: true,
        currentPhase: artifactPhase ?? next.currentPhase,
        liveSteps: upsertLiveStep(next.liveSteps, {
          id: item.id,
          callId: item.callId,
          kind: "tool",
          label: item.title,
          detail: noSandbox ? "Sandbox unavailable — code did not run" : desc.subtitle || null,
          summary: summaryText || null,
          status: status === "refused" || status === "withheld" || status === "failed" ? "error" : "done",
          durationMs,
          at: record.created_at,
          phase: artifactPhase,
          sourceId: item.id,
          clickable,
        }),
      };
      pushItem(
        item,
        clickable && artifactPhase ? { kind: "phase", phase: artifactPhase, sourceId: item.id } : undefined,
      );
      return next;
    }

    case "approval.requested": {
      const callId = asString(p.call_id) ?? record.id;
      const tool = asString(p.tool) ?? "";
      const reqActor = actorFromRole(asString(p.role));
      const pendingCallIds = next.pendingCallIds.includes(callId)
        ? next.pendingCallIds
        : [...next.pendingCallIds, callId];

      next = {
        ...next,
        hasAgentActivity: true,
        turnStatus: p.reason === "budget" ? "paused" : "waiting_approval",
        activeActor: reqActor,
        pendingCallIds,
        streaming: null,
        turnStartedAtMs: null,
        liveSteps: settleAllLiveSteps(next.liveSteps),
      };

      if (isAskResearcherRequest(p)) {
        const args = asRecord(p.arguments);
        const ctxObj = asRecord(p.context);
        const contextSeen = ctxObj ? asString(ctxObj.seen) : asString(p.context);
        const contextRefs = Array.isArray(ctxObj?.refs)
          ? ctxObj.refs.filter((r): r is string => typeof r === "string")
          : [];
        const responses = Array.isArray(p.responses)
          ? p.responses.filter((r): r is string => typeof r === "string" && r !== "delegate")
          : ["choose", "answer", "clarify", "defer"];
        const questionKind = asString(p.kind) ?? asString(args?.kind);
        // what is true of the data cannot be recommended: only the researcher knows it
        const options = parseAskOptions(p.options).map((o) =>
          questionKind === "fact" ? { ...o, recommended: false } : o,
        );
        const askPhase = options.some((o) => /^(openml|uci):/i.test(o.label))
          ? "choose"
          : (next.currentPhase ?? undefined);
        pushItem({
          id: record.id,
          seq: record.seq,
          createdAt: record.created_at,
          actor: reqActor,
          phase: askPhase,
          kind: "ask_question",
          callId,
          question: asString(p.question) ?? "The data agent needs your input.",
          questionKind,
          contextSeen,
          contextRefs,
          explanation: asString(p.explanation),
          safeDefault: asString(p.safe_default) ?? asString(args?.safe_default),
          options,
          several: (asString(p.pick) ?? asString(args?.pick)) === "several" && options.length > 1,
          evidence: (Array.isArray(ctxObj?.evidence) ? ctxObj.evidence : []).flatMap((entry) => {
            const said = asRecord(entry);
            const says = asString(said?.says)?.trim();
            return says ? [{ says, source: asString(said?.source)?.trim() || null }] : [];
          }),
          unsure: asString(ctxObj?.unsure)?.trim() || null,
          picture: parseAskPicture(p.picture ?? args?.picture),
          responses,
          state: "open",
        });
        return next;
      }

      const args = asRecord(p.arguments);
      const desc = describeToolCall(tool, args, undefined, asString(p.title));
      const preview = parseApprovalPreview(p.preview);
      const approvalPhase = phaseKeyFromRaw(p.phase);
      const artifactPhase =
        approvalPhase === "verify"
          ? approvalPhase
          : (desc.phase ?? phaseKeyFromRaw(preview?.toPhase) ?? next.currentPhase ?? undefined);
      let approvalTitle = desc.title;
      if (tool === "data_confirm_role" && asString(args?.column) && asString(args?.role)) {
        approvalTitle = "Mark " + args?.column + " as " + args?.role + "?";
      } else if (tool === "data_settle_timing" && Array.isArray(args?.items)) {
        const timing = args.items.flatMap((value) => {
          const item = asRecord(value);
          const name = asString(item?.column);
          return name ? [name + (item?.known_before ? " (available)" : " (unavailable)")] : [];
        });
        if (timing.length) approvalTitle = "Confirm availability at prediction time for " + timing.join(", ") + "?";
      } else if (tool === "data_approve_step") {
        const count = 1 + (Array.isArray(args?.also) ? args.also.length : 0);
        approvalTitle = count > 1 ? `Apply these ${count} cleaning steps?` : "Apply this cleaning step?";
      }
      const doneList = Array.isArray(p.done)
        ? p.done.filter((entry): entry is string => typeof entry === "string")
        : [];

      pushItem(
        {
          id: record.id,
          seq: record.seq,
          createdAt: record.created_at,
          actor: reqActor,
          phase: artifactPhase,
          kind: "approval_request",
          callId,
          tool,
          stepId: tool === "data_approve_step" ? asString(args?.step_id) : null,
          title: approvalTitle,
          // for a cleaning step the agent's own words name what changes; its reason only defends it
          why:
            tool === "data_approve_step"
              ? (asString(p.why) ?? asString(args?.reason))
              : (asString(args?.reason) ?? asString(p.why)),
          reason: asString(p.reason) ?? "approval",
          preview,
          doneList,
          nextTitle: asString(p.next),
          recommended: typeof p.recommended === "boolean" ? p.recommended : undefined,
          artifactPhase,
          state: "open",
        },
        artifactPhase ? { kind: "phase", phase: artifactPhase, sourceId: record.id } : undefined,
      );
      return next;
    }

    case "approval.decided": {
      const callId = asString(p.call_id);
      const decision = asString(p.decision) ?? "approved";
      const responseKind = asString(p.response);
      const answerText = asString(p.answer);
      const prediction = asString(p.prediction);
      const pendingCallIds = callId ? next.pendingCallIds.filter((id) => id !== callId) : next.pendingCallIds;

      let matched = false;
      const updatedItems = next.items.map((item) => {
        if (!callId) return item;
        if (item.kind === "ask_question" && item.callId === callId) {
          matched = true;
          return {
            ...item,
            decidedAt: record.created_at,
            state: "answered" as const,
            responseKind,
            answerText,
          };
        }
        if (item.kind === "approval_request" && item.callId === callId) {
          matched = true;
          return {
            ...item,
            decidedAt: record.created_at,
            state: decision === "rejected" ? ("rejected" as const) : ("approved" as const),
            predictionGiven: prediction,
          };
        }
        return item;
      });

      const resumedWorking = pendingCallIds.length === 0;
      next = {
        ...next,
        items: updatedItems,
        pendingCallIds,
        turnStatus: resumedWorking ? "working" : "waiting_approval",
        ...(resumedWorking ? { turnStartedAtMs: parseTimestampMs(record.created_at), liveSteps: [] } : {}),
        chooseArtifacts: {
          ...next.chooseArtifacts,
          hasPendingChoiceQuestion: computeHasPendingChoice(updatedItems),
        },
      };

      if (!matched) {
        const label =
          responseKind === "delegate"
            ? "Delegated to system safe default"
            : responseKind === "defer"
              ? "Deferred for later"
              : answerText
                ? `You chose: ${answerText}`
                : decision === "rejected"
                  ? "Change rejected"
                  : "Change approved";
        pushItem({
          id: record.id,
          seq: record.seq,
          createdAt: record.created_at,
          actor: "steward",
          kind: "decision_note",
          tone: decision === "rejected" ? "warning" : "positive",
          title: label,
          detail: prediction ? `Prediction: ${prediction}` : null,
        });
      }
      return next;
    }

    case "ask.method_chosen": {
      const chosen = asString(p.chosen);
      pushItem({
        id: record.id,
        seq: record.seq,
        createdAt: record.created_at,
        actor: "agent",
        phase: next.currentPhase ?? undefined,
        kind: "decision_note",
        tone: "muted",
        title: chosen ? `Method chosen: ${chosen}` : "Method chosen by the data agent",
        detail: asString(p.consequence) ?? asString(p.question),
      });
      return next;
    }

    case "ask.safe_default": {
      pushItem({
        id: record.id,
        seq: record.seq,
        createdAt: record.created_at,
        actor: "steward",
        phase: next.currentPhase ?? undefined,
        kind: "decision_note",
        tone: "warning",
        title: "Safe default applied",
        detail: asString(p.safe_default),
      });
      return next;
    }

    case "ask.deferred": {
      const question = asString(p.question);
      // whatever it blocks, the run cannot end without it: asked again once the agent has nothing else to do
      if (question && Array.isArray(p.blocks) && p.blocks.length > 0) {
        next.deferredMoves = Array.from(new Set([...next.deferredMoves, question]));
      }
      pushItem({
        id: record.id,
        seq: record.seq,
        createdAt: record.created_at,
        actor: "steward",
        phase: next.currentPhase ?? undefined,
        kind: "decision_note",
        tone: "muted",
        title: "Question deferred for later",
        detail: asString(p.question),
      });
      return next;
    }

    case "ask.resolved":
      next.deferredMoves = next.deferredMoves.filter((question) => question !== p.question);
      return next;

    case "claim.lowered": {
      const scope = Array.isArray(p.scope) ? p.scope.filter((s): s is string => typeof s === "string") : [];
      pushItem({
        id: record.id,
        seq: record.seq,
        createdAt: record.created_at,
        actor: "steward",
        phase: next.currentPhase ?? undefined,
        kind: "decision_note",
        tone: "warning",
        title: "Claim level lowered to exploratory",
        detail: scope.length > 0 ? `Scope: ${scope.join(", ")}` : "Applies to the workspace.",
      });
      return next;
    }

    case "role.settled": {
      const col = asString(p.column);
      const role = asString(p.role);
      pushItem(
        {
          id: record.id,
          seq: record.seq,
          createdAt: record.created_at,
          actor: "agent",
          phase: "understand",
          kind: "decision_note",
          tone: "positive",
          title: col && role ? `Role settled: ${col} → ${role}` : "Column role settled",
          detail: asString(p.reason),
          artifactPhase: "understand",
        },
        { kind: "phase", phase: "understand", sourceId: record.id },
      );
      return next;
    }

    case "timing.settled": {
      const col = asString(p.column);
      pushItem(
        {
          id: record.id,
          seq: record.seq,
          createdAt: record.created_at,
          actor: "agent",
          phase: "handoff",
          kind: "decision_note",
          tone: "positive",
          title: col
            ? `Timing settled: ${col} (${p.known_before ? "known before outcome" : "known after outcome"})`
            : "Column timing settled",
          detail: asString(p.reason),
          artifactPhase: "handoff",
        },
        { kind: "phase", phase: "handoff", sourceId: record.id },
      );
      return next;
    }

    case "unit.settled": {
      pushItem(
        {
          id: record.id,
          seq: record.seq,
          createdAt: record.created_at,
          actor: "agent",
          phase: "understand",
          kind: "decision_note",
          tone: "positive",
          title: "Unit of observation settled: one row per case",
          detail: asString(p.reason),
          artifactPhase: "understand",
        },
        { kind: "phase", phase: "understand", sourceId: record.id },
      );
      return next;
    }

    case "seal.decided": {
      pushItem(
        {
          id: record.id,
          seq: record.seq,
          createdAt: record.created_at,
          actor: "steward",
          phase: "intake",
          kind: "decision_note",
          tone: "positive",
          title: "Seal decided",
          detail: formatSealSummaryDetail(asString(p.summary)),
          artifactPhase: "intake",
        },
        next.hasAgentActivity ? { kind: "phase", phase: "intake", sourceId: record.id } : undefined,
      );
      return next;
    }

    // The outcome's distribution was already shown in the dataset's upload profile, before this seal.
    case "data.pre_seal_view": {
      const column = asString(p.column);
      const people = typeof p.people === "number" ? p.people : null;
      const first = asString(p.first_viewed_at);
      const when = first ? new Date(first) : null;
      const whenText =
        when && !Number.isNaN(when.getTime())
          ? ` first on ${when.toLocaleDateString("en-US", { month: "short", day: "numeric" })}`
          : "";
      let who = "someone";
      if (people !== null) who = people === 1 ? "1 person" : `${people} people`;
      pushItem({
        id: record.id,
        seq: record.seq,
        createdAt: record.created_at,
        actor: "steward",
        phase: "intake",
        kind: "decision_note",
        tone: "warning",
        title: "Outcome seen before the seal",
        detail: column
          ? `The distribution of ${column} was shown to ${who} in the upload profile${whenText}, over every row. Expectations about it stated since are not blind to it.`
          : (asString(p.summary) ?? null),
        artifactPhase: "intake",
      });
      return next;
    }

    case "rule.seal_blocked": {
      pushItem({
        id: record.id,
        seq: record.seq,
        createdAt: record.created_at,
        actor: "steward",
        phase: "intake",
        kind: "decision_note",
        tone: "warning",
        title: "Outcome read blocked until seal is decided",
        artifactPhase: "intake",
      });
      return next;
    }

    case "rule.look_recorded": {
      pushItem({
        id: record.id,
        seq: record.seq,
        createdAt: record.created_at,
        actor: "steward",
        phase: "explore",
        kind: "decision_note",
        tone: "muted",
        title: "Outcome look recorded in the study ledger",
        artifactPhase: "explore",
      });
      return next;
    }

    case "rule.withheld": {
      pushItem({
        id: record.id,
        seq: record.seq,
        createdAt: record.created_at,
        actor: "steward",
        phase: next.currentPhase ?? undefined,
        kind: "decision_note",
        tone: "warning",
        title: "Raw row output withheld from agent",
        detail: "Row-level data never leaves the sandbox.",
      });
      return next;
    }

    case "nudge.fast_approval": {
      pushItem({
        id: record.id,
        seq: record.seq,
        createdAt: record.created_at,
        actor: "steward",
        phase: next.currentPhase ?? undefined,
        kind: "decision_note",
        tone: "warning",
        title: "Quick approval reminder",
        detail: "Review the impact preview carefully before approving data changes.",
      });
      return next;
    }

    case "critic.answer_unchecked": {
      const limitation = asString(p.limitation);
      const summary = asString(p.summary);
      pushItem({
        id: record.id,
        seq: record.seq,
        createdAt: record.created_at,
        actor: "critic",
        phase: next.currentPhase ?? "verify",
        kind: "critic_card",
        title: "Answer not independently checked",
        subtitle: limitation
          ? `${limitation}${summary ? ` · ${summary}` : ""}`
          : (summary ?? "No independent critic model was available to verify this answer."),
        artifactPhase: "verify",
      });
      return next;
    }

    case "critic.answer_contradiction": {
      const text = asString(p.text);
      const summary = asString(p.summary);
      pushItem(
        {
          id: record.id,
          seq: record.seq,
          createdAt: record.created_at,
          actor: "critic",
          phase: next.currentPhase ?? "verify",
          kind: "critic_card",
          title: "Critic found a contradiction",
          subtitle: text ?? summary ?? "The answer conflicts with the data or source documents.",
          artifactPhase: "verify",
        },
        { kind: "phase", phase: "verify", sourceId: record.id },
      );
      return next;
    }

    case "phase.entered": {
      const targetPhase = phaseKeyFromRaw(p.phase);
      const meta = targetPhase ? PHASE_META_BY_KEY[targetPhase] : null;
      const from = phaseKeyFromRaw(p.from_phase);
      if (targetPhase) {
        next = {
          ...next,
          phaseEnteredKey: targetPhase,
          returnReason:
            from && PHASE_META_BY_KEY[from].number > PHASE_META_BY_KEY[targetPhase].number
              ? (asString(p.reason) ?? `Returned from ${PHASE_META_BY_KEY[from].title}.`)
              : null,
          currentPhase: targetPhase,
        };
      }
      const enteredTitle = meta ? `Entered step ${formatRunStepLabel(meta)}` : (asString(p.summary) ?? "Phase entered");
      const enteredDetail = asString(p.reason);
      pushItem(
        {
          id: record.id,
          seq: record.seq,
          createdAt: record.created_at,
          actor: "steward",
          phase: targetPhase,
          kind: "decision_note",
          tone: "positive",
          title: enteredTitle,
          detail: enteredDetail,
          artifactPhase: targetPhase,
        },
        targetPhase ? { kind: "phase", phase: targetPhase, sourceId: record.id } : undefined,
      );
      if (next.turnStatus === "working" || next.turnStatus === "starting") {
        next = {
          ...next,
          liveSteps: upsertLiveStep(next.liveSteps, {
            id: record.id,
            kind: "plan",
            label: enteredTitle,
            detail: enteredDetail ? summarizeStepText(enteredDetail, 120) : undefined,
            status: "done",
            phase: targetPhase,
            sourceId: record.id,
            clickable: Boolean(targetPhase),
            at: record.created_at,
          }),
        };
      }
      return next;
    }

    case "phase.summary": {
      const targetPhase = phaseKeyFromRaw(p.phase);
      const meta = targetPhase ? PHASE_META_BY_KEY[targetPhase] : null;
      const openList = Array.isArray(p.open) ? p.open.filter((o): o is string => typeof o === "string") : [];
      const text = asString(p.text) ?? asString(p.summary);
      const summaryTitle = meta ? `Summary of ${formatRunStepLabel(meta)}` : "Phase summary";
      pushItem(
        {
          id: record.id,
          seq: record.seq,
          createdAt: record.created_at,
          actor: "steward",
          phase: targetPhase,
          kind: "decision_note",
          tone: openList.length > 0 ? "warning" : "muted",
          title: summaryTitle,
          detail: text,
          artifactPhase: targetPhase,
        },
        targetPhase && next.hasAgentActivity ? { kind: "phase", phase: targetPhase, sourceId: record.id } : undefined,
      );
      if (next.turnStatus === "working" || next.turnStatus === "starting") {
        next = {
          ...next,
          liveSteps: upsertLiveStep(next.liveSteps, {
            id: record.id,
            kind: "plan",
            label: summaryTitle,
            detail: text ? summarizeStepText(text, 140) : undefined,
            status: "done",
            phase: targetPhase,
            sourceId: record.id,
            clickable: Boolean(targetPhase),
            at: record.created_at,
          }),
        };
      }
      return next;
    }

    case "critic.answered": {
      const criticSummary = asString(p.summary) ?? "Independent model finished reviewing the workspace.";
      pushItem(
        {
          id: record.id,
          seq: record.seq,
          createdAt: record.created_at,
          actor: "critic",
          phase: "verify",
          kind: "critic_card",
          title: "Independent critic review",
          subtitle: criticSummary,
          artifactPhase: "verify",
        },
        { kind: "phase", phase: "verify", sourceId: record.id },
      );
      if (next.turnStatus === "working" || next.turnStatus === "starting") {
        next = {
          ...next,
          liveSteps: upsertLiveStep(next.liveSteps, {
            id: record.id,
            kind: "plan",
            label: "Independent critic review",
            detail: summarizeStepText(criticSummary, 140),
            status: "done",
            phase: "verify",
            sourceId: record.id,
            clickable: true,
            at: record.created_at,
          }),
        };
      }
      return next;
    }

    case "rule.critic_unavailable": {
      const reason = asString(p.reason);
      pushItem(
        {
          id: record.id,
          seq: record.seq,
          createdAt: record.created_at,
          actor: "critic",
          phase: "verify",
          kind: "critic_card",
          title: "Independent critic unavailable",
          subtitle:
            reason === "same_model"
              ? "Critic model matches the assistant model · recorded as a limitation."
              : "No independent critic model configured · recorded as a limitation.",
          artifactPhase: "verify",
        },
        { kind: "phase", phase: "verify", sourceId: record.id },
      );
      return next;
    }

    case "object.committed": {
      const data = asRecord(p.data);
      if (record.object_kind === "data.candidates") {
        const query = asString(data?.name) ?? "public catalogues";
        const candidates = parseCatalogueCandidates(data?.candidates);
        next = {
          ...next,
          hasAgentActivity: true,
          chooseArtifacts: {
            ...next.chooseArtifacts,
            searches: [
              ...next.chooseArtifacts.searches,
              {
                id: record.id,
                seq: record.seq,
                query,
                candidates,
                createdAt: record.created_at,
              },
            ],
          },
        };
        pushItem(
          {
            id: record.id,
            seq: record.seq,
            createdAt: record.created_at,
            actor: "agent",
            phase: "choose",
            kind: "decision_note",
            tone: "muted",
            title: `Catalogue search: "${query}"`,
            detail: `${candidates.length} ${candidates.length === 1 ? "candidate" : "candidates"} found on OpenML & UCI`,
            artifactPhase: "choose",
          },
          { kind: "phase", phase: "choose", sourceId: record.id },
        );
      } else if (record.object_kind === "data.choice") {
        const chosen = asString(data?.chosen) ?? "selected dataset";
        const criteria = Array.isArray(data?.criteria)
          ? data.criteria.filter((c): c is string => typeof c === "string")
          : [];
        const scores = parseChoiceScores(data?.scores);
        const candidates = parseCatalogueCandidates(data?.candidates);
        const reason = asString(data?.reason);
        next = {
          ...next,
          hasAgentActivity: true,
          chooseArtifacts: {
            ...next.chooseArtifacts,
            choices: [
              ...next.chooseArtifacts.choices,
              {
                id: record.id,
                seq: record.seq,
                chosen,
                criteria,
                scores,
                candidates,
                reason,
                createdAt: record.created_at,
              },
            ],
          },
        };
        pushItem(
          {
            id: record.id,
            seq: record.seq,
            createdAt: record.created_at,
            actor: "agent",
            phase: "choose",
            kind: "decision_note",
            tone: "positive",
            title: `Dataset chosen: ${chosen}`,
            detail: reason,
            artifactPhase: "choose",
          },
          { kind: "phase", phase: "choose", sourceId: record.id },
        );
      } else if (record.object_kind === "critic.critique") {
        const stateLabel = asString(data?.state);
        const disagreements = Array.isArray(data?.disagreements) ? data.disagreements.length : 0;
        const subtitle =
          stateLabel === "not_independent"
            ? "No independent critic model · limitation recorded"
            : disagreements > 0
              ? `${disagreements} ${disagreements === 1 ? "disagreement" : "disagreements"} recorded`
              : "Independent comparison complete · no open disagreements";
        pushItem(
          {
            id: record.id,
            seq: record.seq,
            createdAt: record.created_at,
            actor: "critic",
            phase: "verify",
            kind: "critic_card",
            title: "Critic review",
            subtitle,
            artifactPhase: "verify",
          },
          { kind: "phase", phase: "verify", sourceId: record.id },
        );
      } else if (record.object_kind === "data.cleanversion") {
        const recipe = Array.isArray(data?.recipe) ? data.recipe : [];
        const versionNum = asNumber(data?.number);
        const rows = asNumber(data?.rows);
        const cols = asNumber(data?.columns);
        const isBaselineIntake = recipe.length === 0 && (versionNum === null || versionNum <= 1);
        if (isBaselineIntake) {
          pushItem({
            id: record.id,
            seq: record.seq,
            createdAt: record.created_at,
            actor: "steward",
            phase: "intake",
            kind: "decision_note",
            tone: "muted",
            title: versionNum !== null ? `Baseline version v${versionNum} ready` : "Baseline version ready",
            detail:
              rows !== null && cols !== null
                ? `${new Intl.NumberFormat("en-US").format(rows)} rows × ${cols} columns · no cleaning steps yet`
                : "Initial table from intake checks.",
            artifactPhase: "intake",
          });
        } else {
          const numberLabel = versionNum !== null ? `v${versionNum}` : "new version";
          pushItem(
            {
              id: record.id,
              seq: record.seq,
              createdAt: record.created_at,
              actor: "steward",
              phase: "treat",
              kind: "decision_note",
              tone: "positive",
              title: `Clean version ${numberLabel} built`,
              detail:
                recipe.length > 0
                  ? `Built from source with ${recipe.length} approved ${recipe.length === 1 ? "step" : "steps"}.`
                  : "Built from source and approved recipe.",
              artifactPhase: "treat",
            },
            next.hasAgentActivity ? { kind: "phase", phase: "treat", sourceId: record.id } : undefined,
          );
        }
      }
      return next;
    }

    case "turn.finished": {
      const status = asString(p.status) ?? "done";
      const turnId = asString(p.turn_id);
      let turnStatus: AgentTurnStatus = "done";
      if (status === "waiting_approval") turnStatus = "waiting_approval";
      else if (status === "paused" || status === "incomplete" || status === "interrupted") turnStatus = "paused";
      else if (status === "cancelled") turnStatus = "cancelled";
      else if (status === "failed") turnStatus = "failed";

      // The Critic checks beside the run: its failure stops nothing, and what the agent waits for stays.
      const criticFailed = status === "failed" && actorFromRole(asString(p.role)) === "critic";
      if (criticFailed) turnStatus = next.pendingCallIds.length > 0 ? "waiting_approval" : "done";

      const errorText = asString(p.error) ?? asString(p.message) ?? asString(p.reason);
      const summaryText = asString(p.summary) ?? asString(p.detail);
      next = {
        ...next,
        turnStatus,
        lastTurnOutcome: {
          status: turnStatus,
          rawStatus: status,
          error: errorText,
          summary: summaryText,
          at: record.created_at,
        },
        activeTurnId: turnStatus === "waiting_approval" ? (turnId ?? next.activeTurnId) : null,
        activeActor: turnStatus === "waiting_approval" ? next.activeActor : null,
        streaming: null,
        turnStartedAtMs: null,
        liveSteps: settleAllLiveSteps(next.liveSteps),
      };

      if (status === "cancelled") {
        pushItem({
          id: record.id,
          seq: record.seq,
          createdAt: record.created_at,
          actor: "steward",
          kind: "decision_note",
          tone: "muted",
          title: TURN_STOPPED,
          detail: "The agent stopped; send a message whenever you want to continue.",
        });
      } else if (criticFailed) {
        pushItem({
          id: record.id,
          seq: record.seq,
          createdAt: record.created_at,
          actor: "critic",
          kind: "decision_note",
          tone: "warning",
          title: "Critic check did not finish",
          detail: "Your answers are saved and the run goes on. This check is recorded as not done.",
        });
      } else if (status === "failed") {
        const errorType = asString(p.error);
        pushItem({
          id: record.id,
          seq: record.seq,
          createdAt: record.created_at,
          actor: "steward",
          kind: "decision_note",
          tone: "error",
          title: "Turn failed",
          detail: errorType ? `Stopped due to ${errorType}. Send "continue" to resume.` : "Send a message to retry.",
        });
      } else if (status === "incomplete" || status === "interrupted" || status === "paused") {
        pushItem({
          id: record.id,
          seq: record.seq,
          createdAt: record.created_at,
          actor: "steward",
          kind: "decision_note",
          tone: "warning",
          title: status === "paused" ? "Turn paused for budget" : "Turn paused before finishing",
          detail: asString(p.summary) ?? 'Send "continue" to resume from where the agent stopped.',
        });
      }
      return next;
    }

    case "agent.reasoning": {
      const thought =
        asString(p.summary) ?? asString(p.text) ?? asString(p.thought) ?? asString(p.reasoning) ?? asString(p.content);
      const trimmed = thought?.trim() ?? "";
      // Skip empty / 0-token placeholder thoughts that add no meaning for the user.
      if (trimmed && !/^the agent thought\s*\(\s*0\s*tokens?\s*\)\.?$/i.test(trimmed)) {
        next = {
          ...next,
          hasAgentActivity: true,
          turnStartedAtMs: next.turnStartedAtMs ?? parseTimestampMs(record.created_at),
          liveSteps: upsertLiveStep(next.liveSteps, {
            id: record.id,
            kind: "reasoning",
            label: summarizeStepText(trimmed, 140),
            status: "running",
            at: record.created_at,
          }),
        };
      }
      return next;
    }

    case "plan.updated": {
      const summary = asString(p.summary) ?? asString(p.title);
      const stepCount = Array.isArray(p.steps) ? p.steps.length : null;
      const label = summary
        ? summarizeStepText(summary, 120)
        : stepCount !== null
          ? `Updated plan (${stepCount} ${stepCount === 1 ? "step" : "steps"})`
          : "Updated plan";
      next = {
        ...next,
        hasAgentActivity: true,
        turnStartedAtMs: next.turnStartedAtMs ?? parseTimestampMs(record.created_at),
        liveSteps: upsertLiveStep(next.liveSteps, {
          id: record.id,
          kind: "plan",
          label,
          status: "done",
          at: record.created_at,
        }),
      };
      return next;
    }

    case "skill.read": {
      // a guide is named as a file is: said in words
      const skillName = (asString(p.name) ?? asString(p.skill) ?? asString(p.summary))?.replaceAll("-", " ");
      const lastStep = next.liveSteps.at(-1);
      if (lastStep && lastStep.kind === "skill") {
        const existingNames = (lastStep.detail ?? lastStep.label.replace(/^Loaded guide:\s*/i, ""))
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean);
        if (skillName && !existingNames.includes(skillName)) existingNames.push(skillName);
        next = {
          ...next,
          hasAgentActivity: true,
          liveSteps: [
            ...next.liveSteps.slice(0, -1),
            {
              ...lastStep,
              label:
                existingNames.length > 1
                  ? `Loaded ${existingNames.length} domain guides`
                  : skillName
                    ? `Loaded guide: ${skillName}`
                    : "Loaded domain guides",
              detail: existingNames.join(", "),
              at: record.created_at,
            },
          ],
        };
        return next;
      }
      next = {
        ...next,
        hasAgentActivity: true,
        turnStartedAtMs: next.turnStartedAtMs ?? parseTimestampMs(record.created_at),
        liveSteps: upsertLiveStep(next.liveSteps, {
          id: record.id,
          kind: "skill",
          label: skillName ? `Loaded guide: ${skillName}` : "Loaded domain guide",
          detail: skillName ?? undefined,
          status: "done",
          at: record.created_at,
        }),
      };
      return next;
    }

    case "final_review.ended":
      return p.state === "done" ? { ...next, reviewSeq: record.seq } : next;

    // High-frequency or object-lifecycle metadata records: consumed quietly without cluttering the rail.
    case "usage":
    case "skill.upgrade_offered":
    case "skill.upgraded":
    case "ask.answered":
    case "ask.clarified":
    case "ask.limitation":
    case "ask.instructor":
    case "object.proposed":
    case "object.approved":
    case "object.rejected":
    case "object.superseded":
    case "object.withdrawn":
    case "object.stale":
    case "input.stale":
      return next;

    case "run.finished": {
      // nobody can answer a question of a run that ended: it stays in the record as left open
      const items = next.items
        .filter(
          (item, at, all) => !(at === all.length - 1 && item.kind === "decision_note" && item.title === TURN_STOPPED),
        )
        .map((item): TimelineItem => {
          if ((item.kind !== "ask_question" && item.kind !== "approval_request") || item.state !== "open") return item;
          return {
            id: item.id,
            seq: item.seq,
            createdAt: item.createdAt,
            actor: item.actor,
            phase: item.phase,
            kind: "decision_note",
            tone: "muted",
            title: "Closed without an answer when the run ended",
            detail: item.kind === "ask_question" ? item.question : item.title,
          };
        });
      next = {
        ...next,
        items,
        pendingCallIds: [],
        turnStatus: next.turnStatus === "waiting_approval" ? "idle" : next.turnStatus,
      };
      pushItem({
        id: record.id,
        seq: record.seq,
        createdAt: record.created_at,
        actor: "steward",
        phase: next.currentPhase ?? undefined,
        kind: "decision_note",
        tone: "muted",
        title: asString(p.summary) ?? "The run ended.",
        detail: asString(asRecord(p.data)?.reason),
      });
      return next;
    }

    default: {
      // Unknown future record kinds stay resilient, and NEVER masquerade as a `'You'` chat bubble.
      const summary = asString(p.summary);
      if (summary) {
        pushItem({
          id: record.id,
          seq: record.seq,
          createdAt: record.created_at,
          actor: actor === "you" ? "steward" : actor,
          phase: next.currentPhase ?? undefined,
          kind: "decision_note",
          tone: "muted",
          title: summary,
        });
      }
      return next;
    }
  }
}

/** Appends live streamed tokens (`event: delta`) into the active streaming buffer. */
export function reduceAgentDelta(state: TimelineState, delta: AgentDeltaEvent): TimelineState {
  if (!delta.text || delta.turn_id === state.backgroundCriticId) return state;
  if (
    delta.role === "critic" &&
    state.activeActor !== "critic" &&
    state.activeTurnId &&
    state.activeTurnId !== delta.turn_id
  )
    return state;
  const isTutorDelta =
    delta.role?.trim().toLowerCase() === "tutor" ||
    Boolean(state.tutor.activeTurnId && delta.turn_id === state.tutor.activeTurnId);
  if (isTutorDelta) {
    const existing = state.tutor.streaming;
    const settledLive = settleRunningReasoning(state.tutor.liveSteps);
    const turnStartedAtMs = state.tutor.turnStartedAtMs ?? Date.now();
    return {
      ...state,
      tutor: {
        ...state.tutor,
        turnStatus: "working",
        activeTurnId: delta.turn_id,
        turnStartedAtMs,
        liveSteps: settledLive,
        streaming:
          existing && existing.turnId === delta.turn_id
            ? { ...existing, text: existing.text + delta.text }
            : {
                turnId: delta.turn_id,
                actor: "agent",
                text: delta.text,
                createdAt: new Date().toISOString(),
              },
      },
    };
  }
  const actor = actorFromRole(delta.role);
  const existing = state.streaming;
  const settledLive = settleRunningReasoning(state.liveSteps);
  const turnStartedAtMs = state.turnStartedAtMs ?? Date.now();
  if (existing && existing.turnId === delta.turn_id && existing.actor === actor) {
    return {
      ...state,
      hasAgentActivity: true,
      turnStatus: "working",
      activeTurnId: delta.turn_id,
      activeActor: actor,
      turnStartedAtMs,
      liveSteps: settledLive,
      streaming: {
        ...existing,
        text: existing.text + delta.text,
      },
    };
  }
  return {
    ...state,
    hasAgentActivity: true,
    turnStatus: "working",
    activeTurnId: delta.turn_id,
    activeActor: actor,
    turnStartedAtMs,
    liveSteps: settledLive,
    streaming: {
      turnId: delta.turn_id,
      actor,
      text: delta.text,
      createdAt: new Date().toISOString(),
    },
  };
}

export function selectionsEqual(a: CanvasSelection | null, b: CanvasSelection | null): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return a.phase === b.phase && (a.sourceId ?? null) === (b.sourceId ?? null);
}

function selectionMatchesTarget(manual: CanvasSelection, target: CanvasSelection): boolean {
  return manual.phase === target.phase && (manual.sourceId === undefined || manual.sourceId === target.sourceId);
}

export interface HeaderPhaseSummary {
  currentPhase: WorkflowPhaseKey;
  doneCount: number;
  totalCount: number;
  states: DerivedPhaseState[];
}

/**
 * Single source of truth for the header phase chip (`02 Intake ●●●●●●●●● n/9 ▾`) and its popover.
 * Derives the current phase, all 9 phase states, exit conditions, and done count from `GET /data/progress`.
 */
export function deriveHeaderPhaseSummary(progress: DataProgressResponse | null | undefined): HeaderPhaseSummary {
  const currentPhase = defaultWorkflowPhase(progress);
  const states = deriveAllPhaseStatuses(progress).map((st) => {
    const isCurrent = st.key === currentPhase;
    if (isCurrent && st.status === "not_started") {
      return {
        ...st,
        isCurrent: true,
        status: "in_progress" as const,
        summary: "In progress",
      };
    }
    return { ...st, isCurrent };
  });

  const doneCount = states.filter((st) => st.status === "done").length;
  return {
    currentPhase,
    doneCount,
    totalCount: states.length,
    states,
  };
}

/** Finds the latest clickable artifact across the workspace timeline. */
export function findLatestCanvasSelection(
  items: readonly TimelineItem[],
  progress: DataProgressResponse | undefined,
): CanvasSelection {
  for (let i = items.length - 1; i >= 0; i -= 1) {
    const item = items[i];
    if (item.kind === "tool_card" && item.clickable && item.artifactPhase) {
      return { kind: "phase", phase: item.artifactPhase, sourceId: item.id };
    }
    if (item.kind === "critic_card") {
      return { kind: "phase", phase: item.artifactPhase, sourceId: item.id };
    }
    if (item.kind === "approval_request" && item.artifactPhase) {
      return { kind: "phase", phase: item.artifactPhase, sourceId: item.id };
    }
    if (item.kind === "decision_note" && item.artifactPhase && item.actor !== "steward") {
      return { kind: "phase", phase: item.artifactPhase, sourceId: item.id };
    }
  }
  return { kind: "phase", phase: defaultWorkflowPhase(progress) };
}

/**
 * Resolves what the left canvas displays and whether the bottom "Follow the agent" bar should appear.
 * Shows "Follow the agent" ONLY when there is a newer agent artifact than the one being viewed AND
 * the agent is currently working or produced that artifact after the user detached.
 */
export function computeFollowState(input: {
  following: boolean;
  manualSelection: CanvasSelection | null;
  latestSelection: CanvasSelection;
  latestAgentArtifact: AgentArtifactPointer | null;
  detachedAtSeq: number | null;
  agentWorking: boolean;
}): { effective: CanvasSelection; showFollowButton: boolean } {
  if (input.following || !input.manualSelection) {
    return { effective: input.latestSelection, showFollowButton: false };
  }

  const target = input.latestAgentArtifact;
  if (!target) {
    return { effective: input.manualSelection, showFollowButton: false };
  }

  const alreadyViewingLatestAgent = selectionMatchesTarget(input.manualSelection, target.selection);
  const producedAfterSelection = input.detachedAtSeq !== null && target.seq > input.detachedAtSeq;
  const showFollowButton = !alreadyViewingLatestAgent && (input.agentWorking || producedAfterSelection);

  return {
    effective: input.manualSelection,
    showFollowButton,
  };
}

/** Derives the single header status badge matching the approved studio spec. */
export function deriveUnifiedStudioStatus(input: {
  phase: StudioPhase;
  broken: boolean;
  turnStatus: AgentTurnStatus;
  hasPendingApproval: boolean;
  allPhasesDone: boolean;
}): UnifiedStudioStatus {
  if (input.broken) {
    return { kind: "needs_you", label: "Needs you", pulse: true };
  }
  if (input.hasPendingApproval || input.turnStatus === "waiting_approval") {
    return { kind: "needs_you", label: "Needs you", pulse: true };
  }
  if (input.turnStatus === "starting") {
    return { kind: "starting", label: "Starting", pulse: true };
  }
  if (input.turnStatus === "working") {
    return { kind: "working", label: "Agent working", pulse: true };
  }
  if (input.phase === "checking") {
    return { kind: "checking", label: "Checking", pulse: true };
  }
  if (input.phase === "empty") {
    return { kind: "no_data", label: "No data", pulse: false };
  }
  if (input.turnStatus === "paused" || input.turnStatus === "cancelled" || input.turnStatus === "failed") {
    return { kind: "paused", label: "Paused", pulse: false };
  }
  if (input.allPhasesDone) {
    return { kind: "done", label: "Done", pulse: false };
  }
  // A completed agent turn can leave workflow steps waiting for evidence or a decision.
  return { kind: "ready", label: "Ready", pulse: false };
}

/** Returns at most one blocking reason for the workspace data agent composer. */
export function deriveUnifiedComposerReason(input: {
  phase: StudioPhase;
  broken: boolean;
  canWrite: boolean;
  hasPendingApproval: boolean;
  /** True when the open approval is an `ask_researcher` question (free-text answer allowed in composer). */
  hasOpenAskQuestion?: boolean;
  agentModelUnavailable: boolean;
}): ComposerReason | null {
  if (input.phase === "checking") {
    return { text: "Checks are running · opens in a moment.", tone: "working" };
  }
  if (input.broken) {
    return { text: "The dataset file is missing. Upload it again to continue.", tone: "error" };
  }
  if (!input.canWrite) {
    return { text: "Only the person who started this run or a Project Manager can continue it.", tone: "muted" };
  }
  if (input.hasPendingApproval && !input.hasOpenAskQuestion) {
    return { text: "The data agent is waiting for your answer above.", tone: "muted" };
  }
  if (input.agentModelUnavailable) {
    return { text: "No agent model is configured on this server.", tone: "error" };
  }
  return null;
}

export interface PauseExplanation {
  kind: "ended" | "failed" | "cancelled" | "budget" | "interrupted" | "data_need" | "blocker" | "turn_done" | "idle";
  tone: "error" | "warning" | "neutral";
  title: string;
  reason: string;
  fullDetail?: string | null;
}

function cleanPauseText(raw: string): string {
  return stripInternalIdsFromCopy(raw)
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/\*\*(.*?)\*\*/g, "$1")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/^\s*[-*•]\s+/gm, "")
    .replace(/\s+/g, " ")
    .trim();
}

function shortenPauseText(clean: string, maxLen = 220): { short: string; truncated: boolean } {
  if (clean.length <= maxLen) return { short: clean, truncated: false };
  const slice = clean.slice(0, maxLen);
  const sentenceEnd = Math.max(slice.lastIndexOf(". "), slice.lastIndexOf("! "), slice.lastIndexOf("? "));
  if (sentenceEnd >= Math.floor(maxLen * 0.45)) {
    return { short: slice.slice(0, sentenceEnd + 1).trim(), truncated: true };
  }
  const wordEnd = slice.lastIndexOf(" ");
  const cut = wordEnd >= Math.floor(maxLen * 0.6) ? slice.slice(0, wordEnd) : slice;
  return { short: `${cut.replace(/[,;:\-–]+$/, "").trim()}…`, truncated: true };
}

function isDataNeedStep(item: TimelineItem): boolean {
  if (item.kind !== "tool_card") return false;
  const hay = `${item.tool} ${item.title} ${item.summary ?? ""}`.toLowerCase();
  return /data_need|need_from_data|information needed from data workspace|request_data|data[- ]stage request/.test(hay);
}

/**
 * Derives a clear, specific explanation for why a run is currently paused/idle
 * (failed turn, manual stop, budget limit, Data Workspace request, blocker, or agent's final summary).
 */
export function derivePauseExplanation(
  input: {
    turnStatus: AgentTurnStatus;
    lastTurnOutcome?: TurnOutcomeRecord | null;
    items: readonly TimelineItem[];
    deferredMoves?: readonly string[];
  },
  opts?: {
    blockers?: readonly string[];
  },
): PauseExplanation {
  const { turnStatus, lastTurnOutcome, items, deferredMoves = [] } = input;
  const blockers = (opts?.blockers ?? []).map((b) => b.trim()).filter(Boolean);

  // Gather items from the latest turn (after the most recent user message or last 12 items).
  let latestTurnStart = Math.max(0, items.length - 12);
  for (let i = items.length - 1; i >= 0; i -= 1) {
    if (items[i]?.kind === "user_message") {
      latestTurnStart = i + 1;
      break;
    }
  }
  const recentItems = items.slice(latestTurnStart);

  // Latest non-empty agent message (prefer current turn, fallback to most recent overall).
  let latestAgentMsg: AgentMessageItem | null = null;
  for (let i = recentItems.length - 1; i >= 0; i -= 1) {
    const it = recentItems[i];
    if (it?.kind === "agent_message" && it.actor !== "critic" && it.text.trim()) {
      latestAgentMsg = it;
      break;
    }
  }
  if (!latestAgentMsg) {
    for (let i = items.length - 1; i >= 0; i -= 1) {
      const it = items[i];
      if (it?.kind === "agent_message" && it.actor !== "critic" && it.text.trim()) {
        latestAgentMsg = it;
        break;
      }
    }
  }

  const latestAgentClean = latestAgentMsg ? cleanPauseText(latestAgentMsg.text) : "";
  const latestAgentShort = latestAgentClean ? shortenPauseText(latestAgentClean) : null;

  // 1. Failed turn
  if (turnStatus === "failed") {
    const errorNote = [...recentItems].reverse().find((it) => it.kind === "decision_note" && it.tone === "error");
    const failedTool = [...recentItems].reverse().find((it) => it.kind === "tool_card" && it.status === "failed");
    const rawReason =
      lastTurnOutcome?.error?.trim() ||
      lastTurnOutcome?.summary?.trim() ||
      (errorNote?.kind === "decision_note" ? errorNote.detail?.trim() : null) ||
      (failedTool?.kind === "tool_card" ? [failedTool.title, failedTool.summary].filter(Boolean).join(": ") : null) ||
      "The last agent turn failed before completing this step.";
    const clean = cleanPauseText(rawReason);
    const { short, truncated } = shortenPauseText(clean);
    return {
      kind: "failed",
      tone: "error",
      title: "Turn failed",
      reason: short,
      fullDetail: truncated ? clean : null,
    };
  }

  // 2. Cancelled by user
  if (turnStatus === "cancelled") {
    return {
      kind: "cancelled",
      tone: "neutral",
      title: "Stopped by you",
      reason: "You stopped the agent mid-turn. Click Continue whenever you want to resume.",
    };
  }

  // 3. Budget pause or interrupted turn
  if (turnStatus === "paused") {
    const isBudget = lastTurnOutcome?.rawStatus === "paused";
    const pauseNote = [...recentItems]
      .reverse()
      .find((it) => it.kind === "decision_note" && it.tone === "warning" && it.title.startsWith("Turn paused"));
    const rawDetail =
      lastTurnOutcome?.summary?.trim() ||
      (pauseNote?.kind === "decision_note" ? pauseNote.detail?.trim() : null) ||
      latestAgentClean ||
      (isBudget
        ? "The agent reached the turn step or token budget. Continue to grant another turn."
        : "The agent turn was interrupted before finishing this step.");
    const clean = cleanPauseText(rawDetail);
    const { short, truncated } = shortenPauseText(clean);
    return {
      kind: isBudget ? "budget" : "interrupted",
      tone: "warning",
      title: isBudget ? "Paused · budget limit reached" : "Paused before finishing",
      reason: short,
      fullDetail: truncated ? clean : null,
    };
  }

  // 4. Data Workspace request recorded in the latest turn (e.g., revised Data Card needed)
  const dataNeedTool = [...recentItems].reverse().find(isDataNeedStep);
  if (dataNeedTool && dataNeedTool.kind === "tool_card") {
    const toolNote = [dataNeedTool.title, dataNeedTool.summary].filter(Boolean).join(" — ");
    const baseText = latestAgentClean || toolNote;
    const clean = cleanPauseText(baseText);
    const { short, truncated } = shortenPauseText(clean);
    return {
      kind: "data_need",
      tone: "warning",
      title: "Waiting on Data Workspace",
      reason: short || "The agent recorded a request for an updated Data Card and paused.",
      fullDetail: truncated ? clean : latestAgentClean && latestAgentClean !== short ? latestAgentClean : null,
    };
  }

  // 5. Deferred question blocking phase change, or explicit blockers
  if (deferredMoves.length > 0) {
    const clean = cleanPauseText(deferredMoves[0]);
    const { short, truncated } = shortenPauseText(clean);
    return {
      kind: "blocker",
      tone: "warning",
      title: "Paused · deferred question open",
      reason: short,
      fullDetail: truncated ? clean : null,
    };
  }

  if (blockers.length > 0) {
    const clean = cleanPauseText(blockers[0]);
    const { short, truncated } = shortenPauseText(clean);
    return {
      kind: "blocker",
      tone: "warning",
      title: "Paused · blocker needs attention",
      reason: short,
      fullDetail: truncated ? clean : null,
    };
  }

  // 6. Agent ended its turn normally with a closing explanation
  if (latestAgentShort) {
    return {
      kind: "turn_done",
      tone: "neutral",
      title: "Paused · continue when you are ready",
      reason: latestAgentShort.short,
      fullDetail: latestAgentShort.truncated ? latestAgentClean : null,
    };
  }

  // 7. Fallback to latest completed tool action in the timeline
  const lastTool = [...items].reverse().find((it) => it.kind === "tool_card");
  if (lastTool && lastTool.kind === "tool_card") {
    const text = cleanPauseText(
      `Last completed: ${lastTool.title}${lastTool.summary ? ` — ${lastTool.summary}` : ""}. Continue to keep advancing.`,
    );
    const { short, truncated } = shortenPauseText(text);
    return {
      kind: "turn_done",
      tone: "neutral",
      title: "Paused · continue when you are ready",
      reason: short,
      fullDetail: truncated ? text : null,
    };
  }

  return {
    kind: "idle",
    tone: "neutral",
    title: "Paused",
    reason: "The agent is not currently running. Continue when you are ready.",
  };
}
