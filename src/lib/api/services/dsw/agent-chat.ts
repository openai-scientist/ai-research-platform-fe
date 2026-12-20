import { getApiBaseUrl } from "@/lib/api/config";
import type { ApiResult } from "@/types/api";
import { ApiError } from "@/types/api";

import apiService from "../../core";
import { workspacePath } from "../fetch-workspaces";

/** Backend `logos_agent.Mode` values controlling when data changes wait for approval. */
export const AGENT_MODES = ["guided", "together", "auto"] as const;
export type AgentMode = (typeof AGENT_MODES)[number];

export const AGENT_MODE_META: Record<AgentMode, { label: string; description: string }> = {
  guided: {
    label: "Guided",
    description: "Asks before every data change and asks for your prediction first.",
  },
  together: {
    label: "Together",
    description: "Applies format fixes on its own; asks before changing values, rows, or decisions.",
  },
  auto: {
    label: "Auto",
    description: "Applies evidenced value fixes automatically; still asks on row changes and decisions.",
  },
};

/** Backend `logos_agent.Role` values. */
export const AGENT_ROLES = ["guide", "demo", "tutor", "assistant", "critic"] as const;
export type AgentRole = (typeof AGENT_ROLES)[number];

/** Backend `logos_agent.RESPONSES` values for `ask_researcher`. */
export const APPROVAL_RESPONSES = ["choose", "answer", "clarify", "delegate", "defer"] as const;
export type ApprovalResponseKind = (typeof APPROVAL_RESPONSES)[number];

export type AgentSessionStatus = "idle" | "running" | "waiting_approval";

export interface AgentSessionItem {
  id: string;
  workspace_id: string;
  mode: AgentMode;
  role: AgentRole | string;
  status: AgentSessionStatus | string;
  turn_id: string | null;
}

export interface TurnStartedItem {
  turn_id: string;
}

export interface TutorScreenPayload {
  stage: string;
  stage_label?: string;
  step?: string | null;
  tab?: string | null;
  in_view?: string[];
  shown?: string[];
  /** What the researcher asked about from the page (label up to 200 characters, text up to 2000). */
  focus?: { kind: string; label: string; text?: string } | null;
  waiting?: string[];
  editable?: boolean;
}

export interface TutorAskResponse {
  turn_id: string;
  session_id: string;
}

export interface MessageQueuedItem {
  turn_id: string;
  queued: boolean;
}

export interface ApprovalDecisionInput {
  call_id: string;
  approve: boolean;
  prediction?: string;
  response?: ApprovalResponseKind;
  answer?: string;
}

export interface StudyRecordRef {
  kind?: string | null;
  id?: string;
  version?: number | null;
}

export interface StudyRecordActor {
  kind: string;
  user_id: string | null;
  label: string | null;
}

export interface StudyRecordItem {
  id: string;
  seq: number;
  study_id: string;
  workspace_id: string;
  kind: string;
  object_id: string | null;
  object_kind: string | null;
  version: number | null;
  status: string | null;
  refs: StudyRecordRef[];
  based_on: Record<string, unknown>[];
  labels: string[];
  payload: Record<string, unknown>;
  actor: StudyRecordActor;
  created_at: string;
}

export interface AgentDeltaEvent {
  v?: number;
  type: "message.delta";
  summary?: string;
  turn_id: string;
  role: string;
  model?: string;
  text: string;
}

export interface AskQuestionOption {
  label: string;
  consequence: string;
  recommended: boolean;
}

export function isAgentMode(value: unknown): value is AgentMode {
  return typeof value === "string" && (AGENT_MODES as readonly string[]).includes(value);
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function asString(value: unknown): string | null {
  return typeof value === "string" ? value : null;
}

function asNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

/** Defensively parses one Study Record item from SSE `event: record`. Returns null if malformed. */
export function parseStudyRecord(raw: unknown): StudyRecordItem | null {
  const obj = asRecord(raw);
  if (!obj) return null;
  const id = asString(obj.id);
  const seq = asNumber(obj.seq);
  const kind = asString(obj.kind);
  const workspaceId = asString(obj.workspace_id);
  if (!id || seq === null || !kind || !workspaceId) return null;

  const actorObj = asRecord(obj.actor);
  const refsRaw = Array.isArray(obj.refs) ? obj.refs : [];
  const refs: StudyRecordRef[] = refsRaw.flatMap((entry) => {
    const item = asRecord(entry);
    if (!item) return [];
    return [
      {
        kind: asString(item.kind),
        id: asString(item.id) ?? undefined,
        version: asNumber(item.version),
      },
    ];
  });
  const basedOn = Array.isArray(obj.based_on)
    ? obj.based_on.filter((item): item is Record<string, unknown> => asRecord(item) !== null)
    : [];
  const labels = Array.isArray(obj.labels) ? obj.labels.filter((item): item is string => typeof item === "string") : [];

  return {
    id,
    seq,
    study_id: asString(obj.study_id) ?? "",
    workspace_id: workspaceId,
    kind,
    object_id: asString(obj.object_id),
    object_kind: asString(obj.object_kind),
    version: asNumber(obj.version),
    status: asString(obj.status),
    refs,
    based_on: basedOn,
    labels,
    payload: asRecord(obj.payload) ?? {},
    actor: {
      kind: asString(actorObj?.kind) ?? "system",
      user_id: asString(actorObj?.user_id),
      label: asString(actorObj?.label),
    },
    created_at: asString(obj.created_at) ?? new Date().toISOString(),
  };
}

/** Defensively parses one streaming delta from SSE `event: delta`. Returns null if malformed. */
export function parseAgentDelta(raw: unknown): AgentDeltaEvent | null {
  const obj = asRecord(raw);
  if (!obj) return null;
  const turnId = asString(obj.turn_id);
  const text = asString(obj.text);
  if (!turnId || text === null) return null;
  return {
    v: asNumber(obj.v) ?? undefined,
    type: "message.delta",
    summary: asString(obj.summary) ?? undefined,
    turn_id: turnId,
    role: asString(obj.role) ?? "assistant",
    model: asString(obj.model) ?? undefined,
    text,
  };
}

/** Extracts `AskQuestionOption[]` from an `approval.requested` payload for `ask_researcher`. */
export function parseAskOptions(raw: unknown): AskQuestionOption[] {
  if (!Array.isArray(raw)) return [];
  const options: AskQuestionOption[] = [];
  for (const item of raw) {
    if (typeof item === "string" && item.trim()) {
      options.push({ label: item.trim(), consequence: "", recommended: false });
      continue;
    }
    const obj = asRecord(item);
    if (!obj) continue;
    const label = asString(obj.label)?.trim();
    if (!label) continue;
    options.push({
      label,
      consequence: asString(obj.consequence)?.trim() ?? "",
      recommended: obj.recommended === true,
    });
  }
  return options;
}

/**
 * Builds the exact `Decision` payload for `POST .../sessions/{sid}/approvals`.
 *
 * - For `ask_researcher` questions, `approve` is always `true` and `response` is one of
 *   `choose | answer | clarify | delegate | defer`. `answer` is omitted for `delegate` and `defer`
 *   (the backend validates `answer` has min_length=1 when present).
 * - For non-question tool approvals (data changes, decisions, budget resume), `response` and `answer`
 *   are strictly omitted because the backend rejects them with 422 `NOT_A_QUESTION`.
 */
export type ApprovalDecisionSpec =
  | { kind: "ask"; callId: string; response: "choose" | "answer" | "clarify"; answer: string }
  | { kind: "ask"; callId: string; response: "delegate" | "defer"; answer?: undefined }
  | { kind: "tool"; callId: string; approve: boolean; prediction?: string };

export function buildApprovalDecision(input: ApprovalDecisionSpec): ApprovalDecisionInput {
  if (input.kind === "ask") {
    if (input.response === "delegate" || input.response === "defer") {
      return {
        call_id: input.callId,
        approve: true,
        response: input.response,
      };
    }
    const trimmed = (input.answer ?? "").trim();
    return {
      call_id: input.callId,
      approve: true,
      response: input.response,
      answer: trimmed,
    };
  }
  const prediction = input.prediction?.trim();
  return {
    call_id: input.callId,
    approve: input.approve,
    ...(input.approve && prediction ? { prediction } : {}),
  };
}

const sessionsPath = (projectId: string, workspaceId: string) => `${workspacePath(projectId, workspaceId)}/sessions`;
const sessionPath = (projectId: string, workspaceId: string, sessionId: string) =>
  `${sessionsPath(projectId, workspaceId)}/${encodeURIComponent(sessionId)}`;
const scoped = (path: string, runId?: string | null) =>
  runId ? `${path}?${new URLSearchParams({ run_id: runId })}` : path;

export const dswAgentChat = {
  openSession: async (
    projectId: string,
    workspaceId: string,
    body: { mode?: AgentMode | null; role?: AgentRole } = {},
    runId?: string | null,
  ): Promise<ApiResult<AgentSessionItem>> => {
    const response = await apiService.post<ApiResult<AgentSessionItem>>(
      scoped(sessionsPath(projectId, workspaceId), runId),
      { mode: body.mode === null ? null : (body.mode ?? "together"), role: body.role ?? "assistant" },
    );
    return response.data;
  },

  /**
   * Optional read-only list endpoint (`GET .../workspaces/{wid}/sessions`) that may land from
   * the backend. Returns `null` cleanly on 404/405 so callers can fall back to local session state.
   */
  listSessions: async (
    projectId: string,
    workspaceId: string,
    signal?: AbortSignal,
    runId?: string | null,
  ): Promise<AgentSessionItem[] | null> => {
    try {
      const response = await apiService.get<ApiResult<AgentSessionItem[]>>(
        scoped(sessionsPath(projectId, workspaceId), runId),
        undefined,
        { signal },
      );
      return Array.isArray(response.data?.data) ? response.data.data : [];
    } catch (error) {
      if (error instanceof ApiError && (error.status === 404 || error.status === 405)) {
        return null;
      }
      throw error;
    }
  },

  sendTurn: async (
    projectId: string,
    workspaceId: string,
    sessionId: string,
    text: string,
    runId?: string | null,
  ): Promise<ApiResult<TurnStartedItem>> => {
    const response = await apiService.post<ApiResult<TurnStartedItem>>(
      scoped(`${sessionPath(projectId, workspaceId, sessionId)}/turns`, runId),
      { text },
    );
    return response.data;
  },

  sendMessage: async (
    projectId: string,
    workspaceId: string,
    sessionId: string,
    text: string,
    runId?: string | null,
  ): Promise<ApiResult<MessageQueuedItem>> => {
    const response = await apiService.post<ApiResult<MessageQueuedItem>>(
      scoped(`${sessionPath(projectId, workspaceId, sessionId)}/messages`, runId),
      { text },
    );
    return response.data;
  },

  decideApprovals: async (
    projectId: string,
    workspaceId: string,
    sessionId: string,
    decisions: readonly ApprovalDecisionInput[],
    runId?: string | null,
  ): Promise<ApiResult<TurnStartedItem>> => {
    const response = await apiService.post<ApiResult<TurnStartedItem>>(
      scoped(`${sessionPath(projectId, workspaceId, sessionId)}/approvals`, runId),
      { decisions },
    );
    return response.data;
  },

  changeMode: async (
    projectId: string,
    workspaceId: string,
    sessionId: string,
    mode: AgentMode,
    reason?: string,
    runId?: string | null,
  ): Promise<ApiResult<AgentSessionItem>> => {
    const response = await apiService.post<ApiResult<AgentSessionItem>>(
      scoped(`${sessionPath(projectId, workspaceId, sessionId)}/mode`, runId),
      { mode, ...(reason?.trim() ? { reason: reason.trim() } : {}) },
    );
    return response.data;
  },

  cancelTurn: async (
    projectId: string,
    workspaceId: string,
    sessionId: string,
    runId?: string | null,
  ): Promise<ApiResult<AgentSessionItem>> => {
    const response = await apiService.post<ApiResult<AgentSessionItem>>(
      scoped(`${sessionPath(projectId, workspaceId, sessionId)}/cancel`, runId),
      {},
    );
    return response.data;
  },

  /**
   * Ask the workspace's independent read-only Tutor (`POST .../workspaces/{wid}/ask`).
   * Runs in its own `role="tutor"` session beside the working Data agent — never steers or blocks the Run.
   */
  askTutor: async (
    projectId: string,
    workspaceId: string,
    body: { text: string; screen?: TutorScreenPayload | null },
    runId?: string | null,
  ): Promise<ApiResult<TutorAskResponse>> => {
    const response = await apiService.post<ApiResult<TutorAskResponse>>(
      scoped(`${workspacePath(projectId, workspaceId)}/ask`, runId),
      body,
    );
    return response.data;
  },
};

export type WorkspaceStreamStatus = "connecting" | "live" | "reconnecting" | "closed";

export interface WorkspaceEventHandlers {
  onRecord: (record: StudyRecordItem, live: boolean) => void;
  onDelta: (delta: AgentDeltaEvent) => void;
  onCaughtUp?: () => void;
  onStatusChange?: (status: WorkspaceStreamStatus) => void;
  onSessionEnded?: (code: string) => void;
}

const RECONNECT_DELAYS_SECONDS = [1, 2, 5, 10, 30] as const;
/** Fallback quiet windows when talking to a server that has not emitted `event: caught-up`. */
const EMPTY_REPLAY_TIMEOUT_MS = 1800;
const REPLAY_QUIET_MS = 600;
const HISTORICAL_AGE_MS = 15_000;

/**
 * Subscribes to `GET /api/v1/projects/{projectId}/workspaces/{workspaceId}/events` using
 * `EventSource` through the Next.js `/api/v1` rewrite (matching `src/lib/realtime/run-events.ts`).
 * Replays stored Study Records from `after`, then streams live `record` and `delta` frames.
 * Reconnects with `?after=<lastSeq>` and exponential backoff if the stream drops.
 */
export function subscribeWorkspaceEvents(
  projectId: string,
  workspaceId: string,
  options: { after?: number; runId?: string | null } = {},
  handlers: WorkspaceEventHandlers,
): () => void {
  if (typeof window === "undefined" || typeof EventSource === "undefined") {
    return () => undefined;
  }

  let source: EventSource | null = null;
  let disposed = false;
  let lastSeq = options.after ?? 0;
  let attempt = 0;
  let openedOnce = false;
  let liveReady = false;
  let hasCaughtUp = false;
  let receivedAnyLive = false;
  let liveTimer: ReturnType<typeof setTimeout> | undefined;
  let reconnectTimer: ReturnType<typeof setTimeout> | undefined;

  const markCaughtUp = () => {
    clearTimeout(liveTimer);
    liveTimer = undefined;
    const wasReady = liveReady;
    liveReady = true;
    hasCaughtUp = true;
    if (!wasReady) {
      handlers.onCaughtUp?.();
    }
  };

  const scheduleCaughtUpFallback = (delayMs: number) => {
    clearTimeout(liveTimer);
    liveTimer = setTimeout(() => {
      if (!disposed) markCaughtUp();
    }, delayMs);
  };

  const closeCurrent = () => {
    clearTimeout(liveTimer);
    clearTimeout(reconnectTimer);
    source?.close();
    source = null;
  };

  const handleVisibility = () => {
    if (disposed) return;
    if (typeof document !== "undefined" && document.visibilityState === "hidden") {
      closeCurrent();
    } else if (!source) {
      connect();
    }
  };

  const handlePageHide = () => {
    closeCurrent();
  };

  const stop = () => {
    disposed = true;
    closeCurrent();
    if (typeof document !== "undefined") {
      document.removeEventListener("visibilitychange", handleVisibility);
    }
    if (typeof window !== "undefined") {
      window.removeEventListener("pagehide", handlePageHide);
    }
    handlers.onStatusChange?.("closed");
  };

  const scheduleReconnect = () => {
    if (disposed) return;
    source?.close();
    source = null;
    clearTimeout(liveTimer);
    handlers.onStatusChange?.("reconnecting");
    const delay = RECONNECT_DELAYS_SECONDS[Math.min(attempt++, RECONNECT_DELAYS_SECONDS.length - 1)];
    reconnectTimer = setTimeout(() => {
      if (!disposed) connect();
    }, delay * 1000);
  };

  const connect = () => {
    if (disposed) return;
    handlers.onStatusChange?.(openedOnce ? "reconnecting" : "connecting");
    const url = new URL(`${getApiBaseUrl()}${workspacePath(projectId, workspaceId)}/events`, window.location.origin);
    if (options.runId) url.searchParams.set("run_id", options.runId);
    if (lastSeq > 0) {
      url.searchParams.set("after", String(lastSeq));
    }

    const current = new EventSource(url.href, { withCredentials: true });
    source = current;

    current.onopen = () => {
      if (disposed || source !== current) return;
      attempt = 0;
      openedOnce = true;
      handlers.onStatusChange?.("live");
      // Only treat reconnects as immediately live when we have already caught up past seq > 0.
      // Otherwise wait for the server's `caught-up` boundary (or fallback quiet timer) so large
      // multi-page historical replays never bleed into live mode.
      if (hasCaughtUp && lastSeq > 0) {
        markCaughtUp();
      } else {
        liveReady = false;
        scheduleCaughtUpFallback(EMPTY_REPLAY_TIMEOUT_MS);
      }
    };

    current.addEventListener("caught-up", () => {
      if (disposed || source !== current) return;
      markCaughtUp();
    });

    current.addEventListener("record", (event) => {
      if (disposed || source !== current) return;
      let parsed: StudyRecordItem | null = null;
      try {
        parsed = parseStudyRecord(JSON.parse((event as MessageEvent<string>).data));
      } catch {
        parsed = null;
      }
      if (!parsed || parsed.seq <= lastSeq) return;
      lastSeq = parsed.seq;

      // Guard against slow initial DB queries on older backends without `caught-up`:
      // if a clearly historical record arrives before any real live event, keep it in replay mode.
      const recordTs = Date.parse(parsed.created_at);
      const isHistoricalTimestamp = Number.isFinite(recordTs) && Date.now() - recordTs > HISTORICAL_AGE_MS;
      if (liveReady && !receivedAnyLive && isHistoricalTimestamp) {
        liveReady = false;
      }

      if (!liveReady) {
        scheduleCaughtUpFallback(REPLAY_QUIET_MS);
      } else {
        receivedAnyLive = true;
      }
      handlers.onRecord(parsed, liveReady);
    });

    current.addEventListener("delta", (event) => {
      if (disposed || source !== current) return;
      let parsed: AgentDeltaEvent | null = null;
      try {
        parsed = parseAgentDelta(JSON.parse((event as MessageEvent<string>).data));
      } catch {
        parsed = null;
      }
      if (!parsed) return;
      receivedAnyLive = true;
      markCaughtUp();
      handlers.onDelta(parsed);
    });

    current.addEventListener("session-ended", (event) => {
      if (disposed || source !== current) return;
      let code = "UNAUTHENTICATED";
      try {
        const data = asRecord(JSON.parse((event as MessageEvent<string>).data));
        const parsedCode = asString(data?.code);
        if (parsedCode) code = parsedCode;
      } catch {
        // Keep default UNAUTHENTICATED code if payload cannot be parsed.
      }
      stop();
      handlers.onSessionEnded?.(code);
    });

    current.onerror = () => {
      if (disposed || source !== current) return;
      scheduleReconnect();
    };
  };

  if (typeof document !== "undefined") {
    document.addEventListener("visibilitychange", handleVisibility);
  }
  if (typeof window !== "undefined") {
    window.addEventListener("pagehide", handlePageHide);
  }

  if (typeof document === "undefined" || document.visibilityState !== "hidden") {
    connect();
  }
  return stop;
}
