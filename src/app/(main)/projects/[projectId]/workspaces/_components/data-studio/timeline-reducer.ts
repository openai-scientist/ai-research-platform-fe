import type {
  AgentDeltaEvent,
  AgentMode,
  ApprovalResponseKind,
  AskQuestionOption,
  DataProgressResponse,
  StudyRecordItem,
} from "@/lib/api/services/dsw";
import { isAgentMode, parseAskOptions } from "@/lib/api/services/dsw";
import type { DataStep } from "@/lib/api/services/fetch-data-threads";

import type { ComposerReason, StudioPhase } from "./studio-model";
import { defaultWorkflowPhase, PHASE_META_BY_NUMBER, PHASE_NUMBER_BY_KEY } from "./workflow/phase-status";
import type { WorkflowPhaseKey, WorkflowPhaseNumber } from "./workflow/types";

export type TimelineActor = "steward" | "agent" | "critic" | "formulator" | "you";

export type AgentTurnStatus =
  | "idle"
  | "starting"
  | "working"
  | "waiting_approval"
  | "paused"
  | "cancelled"
  | "failed"
  | "done";

export type ComposerTarget = "agent" | "explore";

export type CanvasSelection =
  | { kind: "phase"; phase: WorkflowPhaseNumber; sourceId?: string }
  | { kind: "explore"; stepId: string; threadId: string };

export interface ApprovalPreviewMetric {
  label: string;
  value: string;
}

export interface ApprovalPreviewInfo {
  metrics: ApprovalPreviewMetric[];
  fromPhase?: string;
  toPhase?: string;
  direction?: "forward" | "back";
  openExits?: string[];
}

export interface TimelineItemBase {
  id: string;
  seq: number;
  createdAt: string;
  actor: TimelineActor;
  phase?: WorkflowPhaseNumber;
}

export interface UserMessageItem extends TimelineItemBase {
  kind: "user_message";
  text: string;
  tag: "to the agent" | "Explore";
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
  status: "running" | "ran" | "refused" | "withheld" | "failed";
  clickable: boolean;
  artifactPhase?: WorkflowPhaseNumber;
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
  responses: string[];
  state: "open" | "answered";
  responseKind?: ApprovalResponseKind | string | null;
  answerText?: string | null;
}

export interface ApprovalRequestItem extends TimelineItemBase {
  kind: "approval_request";
  callId: string;
  tool: string;
  title: string;
  why: string | null;
  reason: "approval" | "budget" | string;
  needsPrediction: boolean;
  predictionPrompt: string | null;
  preview: ApprovalPreviewInfo | null;
  doneList: string[];
  nextTitle: string | null;
  artifactPhase?: WorkflowPhaseNumber;
  state: "open" | "approved" | "rejected";
  predictionGiven?: string | null;
}

export interface DecisionNoteItem extends TimelineItemBase {
  kind: "decision_note";
  tone: "positive" | "warning" | "muted" | "error";
  title: string;
  detail?: string | null;
  artifactPhase?: WorkflowPhaseNumber;
}

export interface CriticCardItem extends TimelineItemBase {
  kind: "critic_card";
  title: string;
  subtitle: string;
  artifactPhase: WorkflowPhaseNumber;
}

export interface ExploreResultItem extends TimelineItemBase {
  kind: "explore_result";
  step: DataStep;
  stepNumber: string;
  parentNumber: string | null;
}

export type TimelineItem =
  | UserMessageItem
  | AgentMessageItem
  | ToolCardItem
  | AskQuestionItem
  | ApprovalRequestItem
  | DecisionNoteItem
  | CriticCardItem
  | ExploreResultItem;

export interface StreamingBuffer {
  turnId: string;
  actor: TimelineActor;
  text: string;
  createdAt: string;
}

export interface TimelineState {
  items: TimelineItem[];
  lastSeq: number;
  sessionId: string | null;
  mode: AgentMode | null;
  turnStatus: AgentTurnStatus;
  activeTurnId: string | null;
  activeActor: TimelineActor | null;
  pendingCallIds: string[];
  streaming: StreamingBuffer | null;
  hasAgentActivity: boolean;
  latestArtifact: { id: string; selection: CanvasSelection } | null;
  currentPhase: WorkflowPhaseNumber | null;
}

export const INITIAL_TIMELINE_STATE: TimelineState = {
  items: [],
  lastSeq: 0,
  sessionId: null,
  mode: null,
  turnStatus: "idle",
  activeTurnId: null,
  activeActor: null,
  pendingCallIds: [],
  streaming: null,
  hasAgentActivity: false,
  latestArtifact: null,
  currentPhase: null,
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

function phaseNumberFromKey(key: unknown): WorkflowPhaseNumber | undefined {
  if (typeof key !== "string") return undefined;
  const normalized = key.trim().toLowerCase();
  if (normalized === "choose") return 1;
  if (normalized in PHASE_NUMBER_BY_KEY) {
    return PHASE_NUMBER_BY_KEY[normalized as WorkflowPhaseKey];
  }
  return undefined;
}

/** Strips the backend `continuation()` preamble so the researcher only sees their own words. */
export function cleanUserTurnText(raw: string): string {
  const marker = "\n\nThe researcher now says: ";
  const idx = raw.lastIndexOf(marker);
  if (idx >= 0) {
    return raw.slice(idx + marker.length).trim();
  }
  return raw.trim();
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
  phase?: WorkflowPhaseNumber;
  clickable: boolean;
  actorOverride?: TimelineActor;
}

const TOOL_DESCRIPTORS: Record<string, { title: string; phase?: WorkflowPhaseNumber; clickable: boolean }> = {
  data_search: { title: "Dataset search", phase: 1, clickable: true },
  data_choose: { title: "Dataset choice", phase: 1, clickable: true },
  data_intake: { title: "Dataset received", phase: 1, clickable: true },
  data_seal: { title: "Seal decision", phase: 1, clickable: true },

  data_propose_meaning: { title: "Column dictionary", phase: 2, clickable: true },
  data_confirm_role: { title: "Column role settled", phase: 2, clickable: true },
  data_declare_no_outcome: { title: "No outcome declared", phase: 2, clickable: true },
  data_declare_one_row_per_case: { title: "Unit of observation", phase: 2, clickable: true },
  data_documents: { title: "Source documents", phase: 2, clickable: true },
  data_read_document: { title: "Source document read", phase: 2, clickable: true },
  data_search_document: { title: "Source document search", phase: 2, clickable: true },
  data_extract_from_document: { title: "Document extract", phase: 2, clickable: true },
  data_settle_context: { title: "Data context", phase: 2, clickable: true },

  critic_columns: { title: "Column profiles", phase: 3, clickable: true },

  data_findings: { title: "Findings", phase: 4, clickable: true },
  data_add_finding: { title: "Finding added", phase: 4, clickable: true },
  data_reject_finding: { title: "Finding rejected", phase: 4, clickable: true },
  data_add_range_check: { title: "Range check", phase: 4, clickable: true },
  data_coverage: { title: "Coverage card", phase: 4, clickable: true },
  data_label_issues: { title: "Label issues", phase: 4, clickable: true },
  critic_library_findings: { title: "Library findings review", phase: 4, clickable: true },

  data_propose_step: { title: "Cleaning step proposed", phase: 5, clickable: true },
  data_propose_code_step: { title: "Code cleaning step", phase: 5, clickable: true },
  data_propose_text_structure: { title: "Text structure step", phase: 5, clickable: true },
  data_preview_step: { title: "Treatment preview", phase: 5, clickable: true },
  data_approve_step: { title: "Step approved", phase: 5, clickable: true },
  data_reject_step: { title: "Step rejected", phase: 5, clickable: true },
  data_propose_params: { title: "Threshold updated", phase: 5, clickable: true },

  data_add_chart: { title: "EDA chart", phase: 6, clickable: true },
  data_outcome_chart: { title: "Outcome relation chart", phase: 6, clickable: true },
  data_propose_feature: { title: "Feature proposed", phase: 6, clickable: true },
  data_propose_outcome_feature: { title: "Outcome feature proposed", phase: 6, clickable: true },
  data_approve_feature: { title: "Feature approved", phase: 6, clickable: true },
  data_reject_feature: { title: "Feature rejected", phase: 6, clickable: true },
  data_add_pattern: { title: "Pattern recorded", phase: 6, clickable: true },
  data_correct: { title: "Multiple-testing correction", phase: 6, clickable: true },
  data_multiverse: { title: "Multiverse check", phase: 6, clickable: true },

  data_verify: { title: "Verification", phase: 7, clickable: true },
  data_compare: { title: "Version comparison", phase: 7, clickable: true },
  critic_note: { title: "Independent critic note", phase: 7, clickable: true },
  critic_assistant_work: { title: "Critic review", phase: 7, clickable: true },
  critic_disagree: { title: "Critic disagreement", phase: 7, clickable: true },

  data_settle_timing: { title: "Timing settled", phase: 8, clickable: true },
  propose_phase_change: { title: "Phase transition", phase: undefined, clickable: true },
};

const SILENT_TOOLS = new Set(["ask_researcher", "set_plan", "list_skills", "read_skill"]);

export function describeToolCall(
  tool: string,
  args: Record<string, unknown> | null,
  phaseKey: unknown,
  fallbackTitle?: string | null,
): ToolArtifactDescriptor {
  const mapped = TOOL_DESCRIPTORS[tool];
  let phase = mapped?.phase ?? phaseNumberFromKey(phaseKey);
  const trimmedFallback = fallbackTitle?.trim();
  let title = mapped?.title ?? (trimmedFallback ? trimmedFallback : tool.replaceAll("_", " "));
  let subtitle = "";

  if (tool === "propose_phase_change") {
    const targetPhase = phaseNumberFromKey(args?.to);
    if (targetPhase) {
      phase = targetPhase;
      const meta = PHASE_META_BY_NUMBER[targetPhase];
      title = `Move to ${String(meta.number).padStart(2, "0")} ${meta.title}`;
    }
    const summary = asString(args?.summary);
    if (summary) subtitle = summary;
  } else if (tool === "data_confirm_role" && asString(args?.column) && asString(args?.role)) {
    subtitle = `${asString(args?.column)} → ${asString(args?.role)}`;
  } else if (tool === "data_settle_timing" && asString(args?.column)) {
    subtitle = `${asString(args?.column)} · ${args?.known_before ? "known before outcome" : "after outcome"}`;
  } else if (tool === "data_propose_meaning" && Array.isArray(args?.items)) {
    const count = args.items.length;
    subtitle = `${count} ${count === 1 ? "column" : "columns"}`;
  } else if (tool === "data_propose_step" && asString(args?.kind)) {
    const cols = Array.isArray(args?.columns) ? args.columns.filter((c): c is string => typeof c === "string") : [];
    subtitle = cols.length > 0 ? `${asString(args?.kind)} on ${cols.join(", ")}` : (asString(args?.kind) ?? "");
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
    subtitle = asString(args?.step_id) ? `Step ${asString(args?.step_id)}` : "";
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
};

/** Normalises backend `approval.requested.preview` payloads (cleaning impact or phase transition). */
export function parseApprovalPreview(raw: unknown): ApprovalPreviewInfo | null {
  const obj = asRecord(raw);
  if (!obj) return null;

  const fromPhase = asString(obj.from) ?? undefined;
  const toPhase = asString(obj.to) ?? undefined;
  const direction = obj.direction === "back" ? "back" : obj.direction === "forward" ? "forward" : undefined;
  const openExits = Array.isArray(obj.open)
    ? obj.open.filter((item): item is string => typeof item === "string" && item.trim().length > 0)
    : undefined;

  const metrics: ApprovalPreviewMetric[] = [];
  for (const [key, value] of Object.entries(obj)) {
    if (key === "from" || key === "to" || key === "direction" || key === "open") continue;
    const cell = readMetricCell(value);
    if (cell === null) continue;
    const label = PREVIEW_LABELS[key] ?? key.replaceAll("_", " ");
    const formatted =
      key === "learns"
        ? Number(cell) > 0
          ? "Yes (in-fold only)"
          : "No (row-local)"
        : typeof cell === "number"
          ? new Intl.NumberFormat("en-US").format(cell)
          : cell;
    metrics.push({ label, value: formatted });
  }

  if (metrics.length === 0 && !fromPhase && !toPhase && (!openExits || openExits.length === 0)) {
    return null;
  }

  return { metrics, fromPhase, toPhase, direction, openExits };
}

function isAskResearcherRequest(payload: Record<string, unknown>): boolean {
  if (payload.tool === "ask_researcher") return true;
  return Array.isArray(payload.responses) && typeof payload.question === "string" && payload.reason !== "budget";
}

function phaseFromObjectKind(objectKind: string | null): WorkflowPhaseNumber | undefined {
  switch (objectKind) {
    case "data.datasetversion":
    case "data.seal":
    case "data.candidates":
    case "data.choice":
      return 1;
    case "data.columnmeaning":
    case "data.datacontext":
    case "data.documentextract":
      return 2;
    case "data.finding":
    case "data.coverage":
      return 4;
    case "data.cleanversion":
    case "data.step":
    case "data.paramschange":
    case "recipe":
      return 5;
    case "data.chart":
    case "data.feature":
    case "data.pattern":
    case "data.multiverse":
      return 6;
    case "data.verification":
    case "critic.critique":
    case "critic.blind_analysis":
      return 7;
    case "data.timinganswer":
    case "data.constraint":
      return 8;
    default:
      return undefined;
  }
}

function formatDurationMs(value: unknown): string {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) return "";
  if (value < 1000) return `${Math.round(value)} ms`;
  return `${(value / 1000).toFixed(1)} s`;
}

/**
 * Pure reducer turning each backend Study Record (`event: record`) into updated timeline state.
 * Idempotent by `seq`: records with `seq <= state.lastSeq` are ignored.
 */
export function reduceStudyRecord(state: TimelineState, record: StudyRecordItem): TimelineState {
  if (record.seq <= state.lastSeq) return state;

  const p = record.payload;
  const actor = actorFromRecord(record);
  const payloadSessionId = asString(p.session_id);
  let next: TimelineState = {
    ...state,
    lastSeq: record.seq,
    sessionId: payloadSessionId ?? state.sessionId,
  };

  const pushItem = (item: TimelineItem, artifact?: CanvasSelection) => {
    next = {
      ...next,
      items: [...next.items, item],
      ...(artifact ? { latestArtifact: { id: item.id, selection: artifact } } : {}),
    };
  };

  switch (record.kind) {
    case "workspace.created":
      return next;

    case "session.mode_changed": {
      const toMode = isAgentMode(p.to) ? p.to : next.mode;
      const fromMode = asString(p.from);
      next = { ...next, mode: toMode };
      pushItem({
        id: record.id,
        seq: record.seq,
        createdAt: record.created_at,
        actor: "steward",
        kind: "decision_note",
        tone: "muted",
        title: fromMode && toMode ? `Involvement mode changed: ${fromMode} → ${toMode}` : `Involvement mode: ${toMode}`,
        detail: asString(p.reason),
      });
      return next;
    }

    case "turn.started": {
      const turnId = asString(p.turn_id);
      const rawText = asString(p.text);
      const mode = isAgentMode(p.mode) ? p.mode : next.mode;
      next = {
        ...next,
        mode,
        turnStatus: "working",
        activeTurnId: turnId ?? next.activeTurnId,
        activeActor: actorFromRole(asString(p.role)),
        hasAgentActivity: true,
        streaming: null,
      };
      if (rawText) {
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
      if (text) {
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
      if (!text) return next;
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
      const phase = phaseNumberFromKey(p.phase);
      const toolActor = actorFromRole(asString(p.role));
      next = {
        ...next,
        hasAgentActivity: true,
        activeActor: toolActor,
        currentPhase: phase ?? next.currentPhase,
      };
      if (SILENT_TOOLS.has(tool)) return next;

      const args = asRecord(p.arguments);
      const desc = describeToolCall(tool, args, p.phase, asString(p.title));
      const why = asString(p.why);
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
      const rawStatus = asString(p.status) ?? "ran";
      const status: ToolCardItem["status"] =
        rawStatus === "refused" || rawStatus === "withheld" || rawStatus === "failed" ? rawStatus : "ran";
      const duration = formatDurationMs(p.duration_ms);
      const refPhase = record.refs.map((r) => phaseFromObjectKind(r.kind ?? null)).find((ph) => ph !== undefined);

      if (SILENT_TOOLS.has(tool)) {
        return next;
      }

      const idx = callId ? next.items.findIndex((item) => item.kind === "tool_card" && item.callId === callId) : -1;

      if (idx >= 0) {
        const existing = next.items[idx] as ToolCardItem;
        const artifactPhase = existing.artifactPhase ?? refPhase ?? next.currentPhase ?? undefined;
        const statusTail =
          status === "ran"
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
          artifactPhase,
          clickable: status === "ran" && artifactPhase !== undefined,
        };
        const updatedItems = [...next.items];
        updatedItems[idx] = updatedItem;
        next = {
          ...next,
          items: updatedItems,
          currentPhase: artifactPhase ?? next.currentPhase,
          ...(updatedItem.clickable && artifactPhase
            ? {
                latestArtifact: {
                  id: updatedItem.id,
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
        subtitle: duration || (status === "ran" ? "Completed" : status),
        status,
        clickable,
        artifactPhase,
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
      };

      if (isAskResearcherRequest(p)) {
        const args = asRecord(p.arguments);
        const ctxObj = asRecord(p.context);
        const contextSeen = ctxObj ? asString(ctxObj.seen) : asString(p.context);
        const contextRefs = Array.isArray(ctxObj?.refs)
          ? ctxObj.refs.filter((r): r is string => typeof r === "string")
          : [];
        const responses = Array.isArray(p.responses)
          ? p.responses.filter((r): r is string => typeof r === "string")
          : ["choose", "answer", "clarify", "delegate", "defer"];
        pushItem({
          id: record.id,
          seq: record.seq,
          createdAt: record.created_at,
          actor: reqActor,
          phase: next.currentPhase ?? undefined,
          kind: "ask_question",
          callId,
          question: asString(p.question) ?? "The data agent needs your input.",
          questionKind: asString(p.kind),
          contextSeen,
          contextRefs,
          explanation: asString(p.explanation),
          safeDefault: asString(p.safe_default) ?? asString(args?.safe_default),
          options: parseAskOptions(p.options),
          responses,
          state: "open",
        });
        return next;
      }

      const args = asRecord(p.arguments);
      const desc = describeToolCall(tool, args, undefined, asString(p.title));
      const preview = parseApprovalPreview(p.preview);
      const artifactPhase = desc.phase ?? phaseNumberFromKey(preview?.toPhase) ?? next.currentPhase ?? undefined;
      const doneList = Array.isArray(p.done)
        ? p.done.filter((entry): entry is string => typeof entry === "string")
        : [];
      const predictionPrompt = asString(p.question);
      const needsPrediction = p.reason !== "budget" && (next.mode === "guided" || predictionPrompt !== null);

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
          title: desc.title,
          why: asString(p.why) ?? asString(args?.reason),
          reason: asString(p.reason) ?? "approval",
          needsPrediction,
          predictionPrompt,
          preview,
          doneList,
          nextTitle: asString(p.next),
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
            state: "answered" as const,
            responseKind,
            answerText,
          };
        }
        if (item.kind === "approval_request" && item.callId === callId) {
          matched = true;
          return {
            ...item,
            state: decision === "rejected" ? ("rejected" as const) : ("approved" as const),
            predictionGiven: prediction,
          };
        }
        return item;
      });

      next = {
        ...next,
        items: updatedItems,
        pendingCallIds,
        turnStatus: pendingCallIds.length > 0 ? "waiting_approval" : "working",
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
          actor: "you",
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
          phase: 2,
          kind: "decision_note",
          tone: "positive",
          title: col && role ? `Role settled: ${col} → ${role}` : "Column role settled",
          detail: asString(p.reason),
          artifactPhase: 2,
        },
        { kind: "phase", phase: 2, sourceId: record.id },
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
          phase: 8,
          kind: "decision_note",
          tone: "positive",
          title: col
            ? `Timing settled: ${col} (${p.known_before ? "known before outcome" : "known after outcome"})`
            : "Column timing settled",
          detail: asString(p.reason),
          artifactPhase: 8,
        },
        { kind: "phase", phase: 8, sourceId: record.id },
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
          phase: 2,
          kind: "decision_note",
          tone: "positive",
          title: "Unit of observation settled: one row per case",
          detail: asString(p.reason),
          artifactPhase: 2,
        },
        { kind: "phase", phase: 2, sourceId: record.id },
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
          phase: 1,
          kind: "decision_note",
          tone: "positive",
          title: "Seal decided",
          detail: asString(p.summary),
          artifactPhase: 1,
        },
        { kind: "phase", phase: 1, sourceId: record.id },
      );
      return next;
    }

    case "rule.seal_blocked": {
      pushItem({
        id: record.id,
        seq: record.seq,
        createdAt: record.created_at,
        actor: "steward",
        phase: 1,
        kind: "decision_note",
        tone: "warning",
        title: "Outcome read blocked until seal is decided",
        artifactPhase: 1,
      });
      return next;
    }

    case "rule.look_recorded": {
      pushItem({
        id: record.id,
        seq: record.seq,
        createdAt: record.created_at,
        actor: "steward",
        phase: 6,
        kind: "decision_note",
        tone: "muted",
        title: "Outcome look recorded in the study ledger",
        artifactPhase: 6,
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
        phase: next.currentPhase ?? 7,
        kind: "critic_card",
        title: "Answer not independently checked",
        subtitle: limitation
          ? `${limitation}${summary ? ` · ${summary}` : ""}`
          : (summary ?? "No independent critic model was available to verify this answer."),
        artifactPhase: 7,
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
          phase: next.currentPhase ?? 7,
          kind: "critic_card",
          title: "Critic found a contradiction",
          subtitle: text ?? summary ?? "The answer conflicts with the data or source documents.",
          artifactPhase: 7,
        },
        { kind: "phase", phase: 7, sourceId: record.id },
      );
      return next;
    }

    case "phase.entered": {
      const targetPhase = phaseNumberFromKey(p.phase);
      const meta = targetPhase ? PHASE_META_BY_NUMBER[targetPhase] : null;
      if (targetPhase) {
        next = { ...next, currentPhase: targetPhase };
      }
      pushItem(
        {
          id: record.id,
          seq: record.seq,
          createdAt: record.created_at,
          actor: "steward",
          phase: targetPhase,
          kind: "decision_note",
          tone: "positive",
          title: meta
            ? `Entered phase ${String(meta.number).padStart(2, "0")} ${meta.title}`
            : (asString(p.summary) ?? "Phase entered"),
          detail: asString(p.reason),
          artifactPhase: targetPhase,
        },
        targetPhase ? { kind: "phase", phase: targetPhase, sourceId: record.id } : undefined,
      );
      return next;
    }

    case "phase.summary": {
      const targetPhase = phaseNumberFromKey(p.phase);
      const meta = targetPhase ? PHASE_META_BY_NUMBER[targetPhase] : null;
      const openList = Array.isArray(p.open) ? p.open.filter((o): o is string => typeof o === "string") : [];
      const text = asString(p.text) ?? asString(p.summary);
      pushItem(
        {
          id: record.id,
          seq: record.seq,
          createdAt: record.created_at,
          actor: "steward",
          phase: targetPhase,
          kind: "decision_note",
          tone: openList.length > 0 ? "warning" : "muted",
          title: meta ? `Summary of ${String(meta.number).padStart(2, "0")} ${meta.title}` : "Phase summary",
          detail: text,
          artifactPhase: targetPhase,
        },
        targetPhase ? { kind: "phase", phase: targetPhase, sourceId: record.id } : undefined,
      );
      return next;
    }

    case "critic.answered": {
      pushItem(
        {
          id: record.id,
          seq: record.seq,
          createdAt: record.created_at,
          actor: "critic",
          phase: 7,
          kind: "critic_card",
          title: "Independent critic review",
          subtitle: asString(p.summary) ?? "Independent model finished reviewing the workspace.",
          artifactPhase: 7,
        },
        { kind: "phase", phase: 7, sourceId: record.id },
      );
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
          phase: 7,
          kind: "critic_card",
          title: "Independent critic unavailable",
          subtitle:
            reason === "same_model"
              ? "Critic model matches the assistant model · recorded as a limitation."
              : "No independent critic model configured · recorded as a limitation.",
          artifactPhase: 7,
        },
        { kind: "phase", phase: 7, sourceId: record.id },
      );
      return next;
    }

    case "object.committed": {
      const data = asRecord(p.data);
      if (record.object_kind === "critic.critique") {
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
            phase: 7,
            kind: "critic_card",
            title: "Critic review",
            subtitle,
            artifactPhase: 7,
          },
          { kind: "phase", phase: 7, sourceId: record.id },
        );
      } else if (record.object_kind === "data.cleanversion") {
        const number = typeof data?.number === "number" ? `v${data.number}` : "new version";
        pushItem(
          {
            id: record.id,
            seq: record.seq,
            createdAt: record.created_at,
            actor: "steward",
            phase: 5,
            kind: "decision_note",
            tone: "positive",
            title: `Clean version ${number} built`,
            detail: "Built from source and approved recipe.",
            artifactPhase: 5,
          },
          { kind: "phase", phase: 5, sourceId: record.id },
        );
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

      next = {
        ...next,
        turnStatus,
        activeTurnId: turnStatus === "waiting_approval" ? (turnId ?? next.activeTurnId) : null,
        activeActor: turnStatus === "waiting_approval" ? next.activeActor : null,
        streaming: null,
      };

      if (status === "cancelled") {
        pushItem({
          id: record.id,
          seq: record.seq,
          createdAt: record.created_at,
          actor: "steward",
          kind: "decision_note",
          tone: "muted",
          title: "Turn stopped",
          detail: "The agent stopped; send a message whenever you want to continue.",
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

    // High-frequency or metadata-only records: consumed quietly without cluttering the rail.
    case "usage":
    case "agent.reasoning":
    case "plan.updated":
    case "skill.read":
    case "skill.upgrade_offered":
    case "skill.upgraded":
    case "ask.resolved":
    case "ask.answered":
    case "ask.clarified":
    case "ask.limitation":
    case "ask.instructor":
    case "object.stale":
    case "input.stale":
      return next;

    default: {
      // Unknown future record kinds stay resilient by rendering their summary if present.
      const summary = asString(p.summary);
      if (summary) {
        pushItem({
          id: record.id,
          seq: record.seq,
          createdAt: record.created_at,
          actor,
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
  if (!delta.text) return state;
  const actor = actorFromRole(delta.role);
  const existing = state.streaming;
  if (existing && existing.turnId === delta.turn_id && existing.actor === actor) {
    return {
      ...state,
      hasAgentActivity: true,
      turnStatus: "working",
      activeTurnId: delta.turn_id,
      activeActor: actor,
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
    streaming: {
      turnId: delta.turn_id,
      actor,
      text: delta.text,
      createdAt: new Date().toISOString(),
    },
  };
}

/** Interleaves Study Record timeline items with Data Formulator Explore steps by `created_at` timestamp. */
export function mergeTimelineWithExplore(
  recordItems: readonly TimelineItem[],
  exploreSteps: readonly DataStep[],
): TimelineItem[] {
  if (exploreSteps.length === 0) return [...recordItems];

  const sortedSteps = [...exploreSteps].sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at));
  const numberById = new Map<string, string>();
  sortedSteps.forEach((step, idx) => {
    numberById.set(step.id, `Q${idx + 1}`);
  });

  const exploreItems: TimelineItem[] = [];
  sortedSteps.forEach((step, idx) => {
    const number = numberById.get(step.id) ?? `Q${idx + 1}`;
    const parentNumber = step.parent_step_id ? (numberById.get(step.parent_step_id) ?? null) : null;
    exploreItems.push({
      id: `explore-q-${step.id}`,
      seq: -100000 + idx * 2,
      createdAt: step.created_at,
      actor: "you",
      kind: "user_message",
      text: step.question,
      tag: "Explore",
    });
    exploreItems.push({
      id: `explore-r-${step.id}`,
      seq: -100000 + idx * 2 + 1,
      createdAt: step.created_at,
      actor: "formulator",
      kind: "explore_result",
      step,
      stepNumber: number,
      parentNumber,
    });
  });

  type Tagged = { item: TimelineItem; ts: number; order: number };
  const merged: Tagged[] = [
    ...recordItems.map((item, idx) => ({
      item,
      ts: Number.isFinite(Date.parse(item.createdAt)) ? Date.parse(item.createdAt) : 0,
      order: idx,
    })),
    ...exploreItems.map((item, idx) => ({
      item,
      ts: Number.isFinite(Date.parse(item.createdAt)) ? Date.parse(item.createdAt) : 0,
      order: recordItems.length + idx,
    })),
  ];

  merged.sort((a, b) => (a.ts !== b.ts ? a.ts - b.ts : a.order - b.order));
  return merged.map((entry) => entry.item);
}

export function selectionsEqual(a: CanvasSelection | null, b: CanvasSelection | null): boolean {
  if (a === b) return true;
  if (!a || !b || a.kind !== b.kind) return false;
  if (a.kind === "explore" && b.kind === "explore") {
    return a.stepId === b.stepId;
  }
  if (a.kind === "phase" && b.kind === "phase") {
    return a.phase === b.phase && (a.sourceId ?? null) === (b.sourceId ?? null);
  }
  return false;
}

/** Finds the latest clickable artifact across the merged timeline (agent tool/critic card or Explore ok step). */
export function findLatestCanvasSelection(
  mergedItems: readonly TimelineItem[],
  progress: DataProgressResponse | undefined,
): CanvasSelection {
  for (let i = mergedItems.length - 1; i >= 0; i -= 1) {
    const item = mergedItems[i];
    if (item.kind === "explore_result" && item.step.status === "ok") {
      return { kind: "explore", stepId: item.step.id, threadId: item.step.thread_id };
    }
    if (item.kind === "tool_card" && item.clickable && item.artifactPhase) {
      return { kind: "phase", phase: item.artifactPhase, sourceId: item.id };
    }
    if (item.kind === "critic_card") {
      return { kind: "phase", phase: item.artifactPhase, sourceId: item.id };
    }
    if (item.kind === "approval_request" && item.artifactPhase) {
      return { kind: "phase", phase: item.artifactPhase, sourceId: item.id };
    }
    if (item.kind === "decision_note" && item.artifactPhase) {
      return { kind: "phase", phase: item.artifactPhase, sourceId: item.id };
    }
  }
  return { kind: "phase", phase: defaultWorkflowPhase(progress) };
}

/**
 * Resolves what the left canvas displays and whether the "Follow the agent" button should appear.
 * By default (`following === true`), the canvas follows the latest artifact; picking an older card
 * or jumping via the phase popover detaches until the user clicks "Follow the agent".
 */
export function computeFollowState(input: {
  following: boolean;
  manualSelection: CanvasSelection | null;
  latestSelection: CanvasSelection;
}): { effective: CanvasSelection; showFollowButton: boolean } {
  if (input.following || !input.manualSelection) {
    return { effective: input.latestSelection, showFollowButton: false };
  }
  const matchesLatest =
    input.manualSelection.kind === input.latestSelection.kind &&
    (input.manualSelection.kind === "explore" && input.latestSelection.kind === "explore"
      ? input.manualSelection.stepId === input.latestSelection.stepId
      : input.manualSelection.kind === "phase" &&
        input.latestSelection.kind === "phase" &&
        input.manualSelection.phase === input.latestSelection.phase &&
        (input.manualSelection.sourceId === undefined ||
          input.manualSelection.sourceId === input.latestSelection.sourceId));

  return {
    effective: input.manualSelection,
    showFollowButton: !matchesLatest,
  };
}

/** Derives the single header status badge matching the approved studio spec. */
export function deriveUnifiedStudioStatus(input: {
  phase: StudioPhase;
  broken: boolean;
  turnStatus: AgentTurnStatus;
  hasPendingApproval: boolean;
  exploreWorking: boolean;
  allPhasesDone: boolean;
}): UnifiedStudioStatus {
  if (input.broken) {
    return { kind: "needs_you", label: "Needs you", pulse: true };
  }
  if (input.phase === "empty") {
    return { kind: "no_data", label: "No data", pulse: false };
  }
  if (input.phase === "checking") {
    return { kind: "checking", label: "Checking", pulse: true };
  }
  if (input.hasPendingApproval || input.turnStatus === "waiting_approval") {
    return { kind: "needs_you", label: "Needs you", pulse: true };
  }
  if (input.turnStatus === "starting") {
    return { kind: "starting", label: "Starting", pulse: true };
  }
  if (input.turnStatus === "working" || input.exploreWorking) {
    return { kind: "working", label: "Agent working", pulse: true };
  }
  if (input.turnStatus === "paused" || input.turnStatus === "cancelled" || input.turnStatus === "failed") {
    return { kind: "paused", label: "Paused", pulse: false };
  }
  if (input.allPhasesDone) {
    return { kind: "done", label: "Done", pulse: false };
  }
  if (input.turnStatus === "done") {
    return { kind: "done", label: "Done", pulse: false };
  }
  return { kind: "ready", label: "Ready", pulse: false };
}

/** Returns at most one blocking reason for the dual-target composer. */
export function deriveUnifiedComposerReason(input: {
  phase: StudioPhase;
  broken: boolean;
  canWrite: boolean;
  target: ComposerTarget;
  hasPendingApproval: boolean;
  agentModelUnavailable: boolean;
  formulatorUnavailable: boolean;
}): ComposerReason | null {
  if (input.phase === "empty") {
    return input.canWrite
      ? { text: "Add data first.", tone: "muted" }
      : { text: "No data yet. You have read-only access.", tone: "muted" };
  }
  if (input.phase === "checking") {
    return { text: "Checks are running · opens in a moment.", tone: "working" };
  }
  if (input.broken) {
    return { text: "The dataset file is missing. Upload it again to continue.", tone: "error" };
  }
  if (!input.canWrite) {
    return { text: "You have read-only access.", tone: "muted" };
  }
  if (input.target === "agent") {
    if (input.hasPendingApproval) {
      return { text: "The data agent is waiting for your answer above.", tone: "muted" };
    }
    if (input.agentModelUnavailable) {
      return { text: "No agent model is configured on this server.", tone: "error" };
    }
  } else if (input.formulatorUnavailable) {
    return { text: "Data Formulator is not configured on this server.", tone: "error" };
  }
  return null;
}
