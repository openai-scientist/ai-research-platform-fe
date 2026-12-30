"use client";

import { useCallback, useEffect, useReducer, useRef, useState } from "react";

import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

import {
  describeStudioError,
  type StudioInlineError,
} from "@/app/(main)/projects/[projectId]/workspaces/_components/data-studio/data-studio-errors";
import {
  INITIAL_TIMELINE_STATE,
  reduceAgentDelta,
  reduceStudyRecord,
  type TimelineState,
} from "@/app/(main)/projects/[projectId]/workspaces/_components/data-studio/timeline-reducer";
import { useRunAnswerGate } from "@/components/run-answer-gate";
import { invalidateDswWorkspace } from "@/hooks/use-dsw-workflow";
import { projectKeys } from "@/lib/api/query-keys";
import {
  type AgentDeltaEvent,
  type AgentSessionItem,
  buildApprovalDecision,
  dswAgentChat,
  type StudyRecordItem,
  subscribeWorkspaceEvents,
  type TutorScreenPayload,
  type WorkspaceStreamStatus,
} from "@/lib/api/services/dsw";
import { useAddressRunId, useAddressScope } from "@/lib/projects/address-scope";
import { ApiError } from "@/types/api";

import { submitWorkspaceTurn } from "./workspace-turn";

const SESSION_STORAGE_PREFIX = "openai-scientist.dsw.session:";

interface StoredSession {
  id: string;
}

function readStoredSession(scopeKey: string): StoredSession | null {
  if (typeof window === "undefined" || !scopeKey) return null;
  try {
    const raw = window.localStorage.getItem(`${SESSION_STORAGE_PREFIX}${scopeKey}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredSession>;
    if (typeof parsed.id === "string" && parsed.id) {
      return { id: parsed.id };
    }
  } catch {
    // Ignore storage access errors.
  }
  return null;
}

function writeStoredSession(scopeKey: string, session: StoredSession | null): void {
  if (typeof window === "undefined" || !scopeKey) return;
  try {
    const key = `${SESSION_STORAGE_PREFIX}${scopeKey}`;
    if (!session) window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, JSON.stringify(session));
  } catch {
    // Ignore storage quota / privacy mode errors.
  }
}

const MUTATING_RECORD_KINDS = new Set([
  "job.finished",
  "tool.finished",
  "object.committed",
  "seal.decided",
  "role.settled",
  "timing.settled",
  "unit.settled",
  "claim.lowered",
  "phase.entered",
  "phase.summary",
  "critic.answer_unchecked",
  "critic.answer_contradiction",
  "turn.finished",
]);

type Action =
  | { type: "record"; record: StudyRecordItem }
  | { type: "records"; records: StudyRecordItem[] }
  | { type: "delta"; delta: AgentDeltaEvent }
  | { type: "session_sync"; sessionId: string; status?: string }
  | { type: "tutor_sync"; sessionId: string; status?: string }
  | { type: "tutor_starting" }
  | { type: "tutor_started"; sessionId: string; turnId: string }
  | { type: "tutor_failed" }
  | { type: "turn_sync"; sessionId: string; status: string; turnId: string | null }
  | { type: "reset" };

function reducer(state: TimelineState, action: Action): TimelineState {
  switch (action.type) {
    case "record":
      return reduceStudyRecord(state, action.record);
    case "records": {
      let next = state;
      for (const record of action.records) {
        next = reduceStudyRecord(next, record);
      }
      return next;
    }
    case "delta":
      return reduceAgentDelta(state, action.delta);
    case "session_sync": {
      let turnStatus = state.turnStatus;
      if (action.status === "running") turnStatus = "working";
      else if (action.status === "waiting_approval") turnStatus = "waiting_approval";
      return {
        ...state,
        sessionId: action.sessionId,
        turnStatus,
      };
    }
    case "tutor_sync": {
      const turnStatus = action.status === "running" ? "working" : state.tutor.turnStatus;
      return {
        ...state,
        tutor: {
          ...state.tutor,
          sessionId: action.sessionId,
          turnStatus,
        },
      };
    }
    case "tutor_starting":
      return {
        ...state,
        tutor: {
          ...state.tutor,
          turnStatus: "starting",
          turnStartedAtMs: Date.now(),
          liveSteps: [],
        },
      };
    case "tutor_started":
      return {
        ...state,
        tutor: {
          ...state.tutor,
          sessionId: action.sessionId,
          activeTurnId: action.turnId,
          turnStatus: "working",
        },
      };
    case "tutor_failed":
      return {
        ...state,
        tutor: {
          ...state.tutor,
          turnStatus: "idle",
        },
      };
    case "turn_sync": {
      if (action.status === "running") {
        const sameTurn = state.activeTurnId === action.turnId && state.turnStatus === "working";
        return {
          ...state,
          sessionId: action.sessionId,
          turnStatus: "working",
          activeTurnId: action.turnId,
          activeActor: "agent",
          turnStartedAtMs: sameTurn ? state.turnStartedAtMs : Date.now(),
          liveSteps: sameTurn ? state.liveSteps : [],
        };
      }
      if (action.status === "waiting_approval") {
        return { ...state, turnStatus: "waiting_approval", activeTurnId: action.turnId };
      }
      if (action.status === "idle" && (state.turnStatus === "working" || state.turnStatus === "starting")) {
        return { ...state, turnStatus: "idle", activeTurnId: null, activeActor: null };
      }
      return state;
    }
    case "reset":
      return INITIAL_TIMELINE_STATE;
  }
}

export interface WorkspaceAgentController {
  timeline: TimelineState;
  streamStatus: WorkspaceStreamStatus;
  /** True while the initial historical SSE backlog is still buffering into one atomic state pass. */
  isReplaying: boolean;
  sessionId: string | null;
  busyAction: boolean;
  submittingCallId: string | null;
  error: StudioInlineError | null;
  clearError: () => void;
  startAgent: (prompt?: string) => Promise<void>;
  sendText: (text: string, displayText?: string) => Promise<void>;
  askTutor: (text: string, screen?: TutorScreenPayload | null) => Promise<void>;
  tutorBusy: boolean;
  userTextOverrides: ReadonlyMap<string, string>;
  answerAsk: (
    callId: string,
    payload: { response: "choose" | "answer" | "clarify"; answer: string } | { response: "delegate" | "defer" },
  ) => Promise<boolean>;
  /** Answers a question left for later, then lets the agent go on with that answer. */
  answerDeferred: (
    question: string,
    payload: { response: "choose" | "answer"; answer: string },
    lockId: string,
  ) => Promise<void>;
  /** Resolves false when the person cancelled answering another member's run: keep what they typed. */
  decideApproval: (input: { callId: string; approve: boolean; rejectReason?: string }) => Promise<boolean>;
  cancelTurn: () => Promise<void>;
}

const DEFAULT_START_PROMPT = "Work through the data stage";

/** How long an accepted answer keeps its card locked when the timeline does not catch up. */
const ANSWER_LOCK_MS = 60_000;

export function useWorkspaceAgent({
  projectId,
  workspaceId,
  enabled,
  canWrite,
  canAsk = canWrite,
}: {
  projectId: string;
  workspaceId: string;
  enabled: boolean;
  canWrite: boolean;
  /** May ask the read-only tutor: a finished run can still be asked about. Defaults to `canWrite`. */
  canAsk?: boolean;
}): WorkspaceAgentController {
  const queryClient = useQueryClient();
  const gate = useRunAnswerGate();
  const address = useAddressScope();
  const addressRunId = useAddressRunId();
  const runId = address?.projectId === projectId && address.workspaceId === workspaceId ? addressRunId : null;
  const sessionScopeKey = runId ? `${workspaceId}:${runId}` : workspaceId;
  const [timeline, dispatch] = useReducer(reducer, INITIAL_TIMELINE_STATE);
  const overrideReservations = useRef(new Map<string, number>());
  const [userTextOverrides, setUserTextOverrides] = useState<ReadonlyMap<string, string>>(() => new Map());
  const [streamStatus, setStreamStatus] = useState<WorkspaceStreamStatus>("connecting");
  const [isReplaying, setIsReplaying] = useState(true);
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState(false);
  const [tutorBusy, setTutorBusy] = useState(false);
  const [submittingCallId, setSubmittingCallId] = useState<string | null>(null);
  const [error, setError] = useState<StudioInlineError | null>(null);

  const sessionIdRef = useRef<string | null>(null);
  const turnStatusRef = useRef(timeline.turnStatus);
  const turnEvents = useRef(0);
  const pendingTurns = useRef(new Set<string>());
  const lastSubmission = useRef<Promise<void> | null>(null);
  const scope = useRef(new AbortController());
  const invalidateTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  sessionIdRef.current = sessionId ?? timeline.sessionId;
  turnStatusRef.current = timeline.turnStatus;

  // An accepted answer keeps its card locked until the timeline shows it was taken: unlocked in between,
  // the card reads as if nothing had been sent. The timeout frees it when the stream is behind.
  const answerPending =
    submittingCallId !== null &&
    timeline.items.some(
      (item) =>
        (item.kind === "ask_question" || item.kind === "approval_request") &&
        item.callId === submittingCallId &&
        item.state === "open",
    );
  useEffect(() => {
    if (submittingCallId === null) return;
    if (!answerPending) {
      setSubmittingCallId(null);
      return;
    }
    const id = setTimeout(() => setSubmittingCallId(null), ANSWER_LOCK_MS);
    return () => clearTimeout(id);
  }, [answerPending, submittingCallId]);

  const scheduleInvalidate = useCallback(() => {
    clearTimeout(invalidateTimerRef.current);
    invalidateTimerRef.current = setTimeout(() => {
      void invalidateDswWorkspace(queryClient, projectId, workspaceId);
    }, 350);
  }, [projectId, queryClient, workspaceId]);

  useEffect(() => {
    return () => {
      clearTimeout(invalidateTimerRef.current);
    };
  }, []);

  // Reset & discover session when workspace or selected run changes.
  useEffect(() => {
    const controller = new AbortController();
    scope.current = controller;
    pendingTurns.current = new Set();
    lastSubmission.current = null;
    setBusyAction(false);
    dispatch({ type: "reset" });
    setError(null);
    const stored = readStoredSession(sessionScopeKey);
    if (stored) {
      setSessionId(stored.id);
      dispatch({ type: "session_sync", sessionId: stored.id });
    } else {
      setSessionId(null);
    }

    if (!enabled || !projectId || !workspaceId) return () => controller.abort();
    const discoveryVersion = turnEvents.current;
    void dswAgentChat
      .listSessions(projectId, workspaceId, controller.signal, runId)
      .then((sessions) => {
        if (controller.signal.aborted || !sessions || sessions.length === 0) return;
        const tutorSession = sessions.find((s) => s.role === "tutor");
        if (tutorSession) {
          dispatch({ type: "tutor_sync", sessionId: tutorSession.id, status: tutorSession.status });
        }
        if (discoveryVersion !== turnEvents.current) return;
        const workingSessions = sessions.filter((s) => s.role !== "tutor" && s.role !== "critic");
        if (workingSessions.length === 0) return;
        const preferred: AgentSessionItem =
          workingSessions.find((s) => s.status === "waiting_approval") ??
          workingSessions.find((s) => s.status === "running") ??
          (stored ? workingSessions.find((s) => s.id === stored.id) : undefined) ??
          workingSessions.find((s) => s.role === "assistant") ??
          workingSessions[workingSessions.length - 1];
        setSessionId(preferred.id);
        writeStoredSession(sessionScopeKey, { id: preferred.id });
        dispatch({
          type: "session_sync",
          sessionId: preferred.id,
          status: preferred.status,
        });
      })
      .catch(() => {
        // Optional endpoint: stay silent on network/404 and fall back to local session creation.
      });

    return () => controller.abort();
  }, [enabled, projectId, runId, sessionScopeKey, workspaceId]);

  // Sync the discovered sessionId from Study Records if backend emitted them.
  useEffect(() => {
    if (timeline.sessionId && timeline.sessionId !== sessionId) {
      setSessionId(timeline.sessionId);
      writeStoredSession(sessionScopeKey, { id: timeline.sessionId });
    }
  }, [sessionId, sessionScopeKey, timeline.sessionId]);

  // Subscribe to SSE Study Record stream.
  // Buffer ALL historical replay frames (`live === false`) until the stream signals `onCaughtUp`
  // (server `event: caught-up` or fallback quiet window), then commit them in ONE atomic reducer pass
  // so F5 / reopening a workspace with hundreds of records lands directly on the final state without
  // replaying Steps 1..N or flashing intermediate "working" banners.
  useEffect(() => {
    if (!enabled || !projectId || !workspaceId) {
      setIsReplaying(false);
      return;
    }

    setIsReplaying(true);
    let replayQueue: StudyRecordItem[] = [];

    const flushReplay = () => {
      if (replayQueue.length === 0) return;
      const batch = replayQueue;
      replayQueue = [];
      dispatch({ type: "records", records: batch });
    };

    const stop = subscribeWorkspaceEvents(
      projectId,
      workspaceId,
      { after: 0, runId },
      {
        onRecord: (record, live) => {
          if (!live) {
            replayQueue.push(record);
            return;
          }
          flushReplay();
          setIsReplaying(false);
          if ((record.kind === "turn.started" || record.kind === "turn.finished") && record.payload?.role !== "tutor") {
            turnEvents.current += 1;
          }
          dispatch({ type: "record", record });
          if (
            runId &&
            (record.kind === "run.goal_updated" ||
              record.kind === "run.finished" ||
              (record.kind === "turn.finished" && record.payload?.role === "assistant"))
          ) {
            void queryClient.invalidateQueries({ queryKey: ["stage-run-detail", projectId, workspaceId, runId] });
            if (record.kind !== "turn.finished") {
              void queryClient.invalidateQueries({ queryKey: ["stage-history", projectId] });
            }
          }
          if (MUTATING_RECORD_KINDS.has(record.kind)) {
            scheduleInvalidate();
            const toolName = typeof record.payload?.tool === "string" ? record.payload.tool : "";
            if (record.kind === "tool.finished" && (toolName === "data_intake" || toolName === "data_publish")) {
              void queryClient.invalidateQueries({ queryKey: projectKeys.datasetLists(projectId) });
            }
          }
        },
        onCaughtUp: () => {
          flushReplay();
          setIsReplaying(false);
        },
        onDelta: (delta) => {
          flushReplay();
          setIsReplaying(false);
          dispatch({ type: "delta", delta });
        },
        onStatusChange: (status) => {
          setStreamStatus(status);
        },
        onSessionEnded: () => {
          if (typeof window !== "undefined") {
            window.dispatchEvent(new Event("auth:expired"));
          }
        },
      },
    );

    return () => {
      replayQueue = [];
      stop();
    };
  }, [enabled, projectId, queryClient, runId, scheduleInvalidate, workspaceId]);

  const ensureSession = useCallback(async (): Promise<string> => {
    if (sessionIdRef.current) return sessionIdRef.current;
    const { signal } = scope.current;
    const { data: created } = await dswAgentChat.openSession(projectId, workspaceId, { role: "assistant" }, runId);
    signal.throwIfAborted();
    sessionIdRef.current = created.id;
    setSessionId(created.id);
    writeStoredSession(sessionScopeKey, { id: created.id });
    dispatch({ type: "session_sync", sessionId: created.id, status: created.status });
    return created.id;
  }, [projectId, runId, sessionScopeKey, workspaceId]);

  const reportError = useCallback(
    (err: unknown) => {
      if (err instanceof ApiError && (err.code === "RUN_MISMATCH" || err.code === "RUN_ID_REQUIRED")) {
        toast.error(err.message || "Select an active run to continue.", {
          id: err.code === "RUN_MISMATCH" ? "workspace-run-mismatch" : "workspace-run-required",
          description:
            err.code === "RUN_ID_REQUIRED"
              ? "Multiple runs are active in this workspace. Choose one run explicitly."
              : "Select an active run from the stage before trying again.",
        });
        void invalidateDswWorkspace(queryClient, projectId, workspaceId);
        void queryClient.invalidateQueries({ queryKey: projectKeys.detail(projectId) });
        return;
      }
      setError(describeStudioError(err, { phase: "agent", projectId }));
    },
    [projectId, queryClient, workspaceId],
  );

  const submit = useCallback(
    async (text: string, startOnly: boolean, displayText?: string) => {
      const pending = pendingTurns.current;
      if (!canWrite || !text || pending.has(text) || (startOnly && pending.size)) return;
      const { signal } = scope.current;
      const previous = lastSubmission.current;
      pending.add(text);
      setBusyAction(true);
      setError(null);

      const send = async () => {
        // Serialize distinct instructions too, including the first session creation.
        if (previous !== null) await previous;
        if (signal.aborted) return;
        turnEvents.current += 1;
        if (displayText !== undefined) {
          const observed = timeline.items.filter((item) => item.kind === "user_message" && item.text === text).length;
          const ordinal = Math.max(observed, overrideReservations.current.get(text) ?? 0);
          overrideReservations.current.set(text, ordinal + 1);
          setUserTextOverrides((current) => new Map(current).set(JSON.stringify([text, ordinal]), displayText));
        }

        const deliver = async () => {
          const sid = await ensureSession();
          const version = turnEvents.current;
          await submitWorkspaceTurn({
            projectId,
            workspaceId,
            sessionId: sid,
            runId,
            text,
            startOnly,
            signal,
            running: turnStatusRef.current === "working" || turnStatusRef.current === "starting",
            sync(status, turnId) {
              // A live turn boundary supersedes an older HTTP response.
              if (signal.aborted || sid !== sessionIdRef.current || version !== turnEvents.current) return;
              if (status === "running") turnStatusRef.current = "working";
              else if (status === "idle" || status === "waiting_approval") turnStatusRef.current = status;
              dispatch({ type: "turn_sync", sessionId: sid, status, turnId });
            },
          });
        };
        try {
          await deliver();
        } catch (err) {
          if (
            signal.aborted ||
            !startOnly ||
            !sessionIdRef.current ||
            !(err instanceof ApiError && err.code === "NOT_FOUND")
          ) {
            throw err;
          }
          // Retry a stale stored session once, only for an explicit Start.
          sessionIdRef.current = null;
          setSessionId(null);
          writeStoredSession(sessionScopeKey, null);
          await deliver();
        }
      };

      const submission = send().catch((err) => {
        if (!signal.aborted) reportError(err);
      });
      lastSubmission.current = submission;
      try {
        await submission;
      } finally {
        pending.delete(text);
        if (!signal.aborted && lastSubmission.current === submission) {
          lastSubmission.current = null;
          setBusyAction(false);
        }
      }
    },
    [canWrite, ensureSession, projectId, reportError, runId, sessionScopeKey, timeline.items, workspaceId],
  );

  const startAgent = useCallback((prompt = DEFAULT_START_PROMPT) => submit(prompt, true), [submit]);
  const sendText = useCallback(
    (rawText: string, displayText?: string) => submit(rawText.trim(), false, displayText),
    [submit],
  );

  const resolveWaitingSession = useCallback(async (): Promise<string | null> => {
    try {
      const sessions = await dswAgentChat.listSessions(projectId, workspaceId, undefined, runId);
      const waiting = sessions?.find((s) => s.status === "waiting_approval");
      if (waiting) {
        sessionIdRef.current = waiting.id;
        setSessionId(waiting.id);
        writeStoredSession(sessionScopeKey, { id: waiting.id });
        dispatch({ type: "session_sync", sessionId: waiting.id, status: waiting.status });
        return waiting.id;
      }
    } catch {
      // Fall through to current sessionIdRef.
    }
    return sessionIdRef.current;
  }, [projectId, runId, sessionScopeKey, workspaceId]);

  /** Someone else answered first: say what the backend says and let the stream close the card. */
  const reportAnswerError = useCallback(
    (err: unknown) => {
      if (err instanceof ApiError && err.code === "NOTHING_WAITING") {
        toast.error(err.message);
        void invalidateDswWorkspace(queryClient, projectId, workspaceId);
        return;
      }
      reportError(err);
      setSubmittingCallId(null);
    },
    [projectId, queryClient, reportError, workspaceId],
  );

  const answerAsk = useCallback(
    async (
      callId: string,
      payload: { response: "choose" | "answer" | "clarify"; answer: string } | { response: "delegate" | "defer" },
    ) => {
      if (!canWrite) return true;
      let what = payload.response === "delegate" ? '"I don\'t know"' : '"Later"';
      if ("answer" in payload) what = `the answer "${payload.answer}"`;
      if (!(await gate.confirm(what))) return false;
      const sid = sessionIdRef.current ?? (await resolveWaitingSession());
      if (!sid) {
        setError({
          code: "NO_ACTIVE_SESSION",
          title: "Session not found",
          message: "Reload or start a new turn to reconnect to this workspace session.",
          actions: [{ kind: "retry", label: "Dismiss" }],
        });
        return true;
      }
      setSubmittingCallId(callId);
      setError(null);
      try {
        const decision =
          payload.response === "delegate" || payload.response === "defer"
            ? buildApprovalDecision({ kind: "ask", callId, response: payload.response })
            : buildApprovalDecision({
                kind: "ask",
                callId,
                response: payload.response,
                answer: "answer" in payload ? payload.answer : "",
              });
        await dswAgentChat.decideApprovals(projectId, workspaceId, sid, [decision], runId);
      } catch (err) {
        reportAnswerError(err);
      }
      return true;
    },
    [canWrite, gate.confirm, projectId, reportAnswerError, resolveWaitingSession, runId, workspaceId],
  );

  const answerDeferred = useCallback(
    async (question: string, payload: { response: "choose" | "answer"; answer: string }, lockId: string) => {
      if (!canWrite) return;
      if (!(await gate.confirm(`the answer "${payload.answer}"`))) return;
      setSubmittingCallId(lockId);
      setError(null);
      try {
        await dswAgentChat.answerDeferred(projectId, workspaceId, { question, ...payload }, runId);
      } catch (err) {
        // answered in another tab, or no longer offered: the record shows what holds now
        if (err instanceof ApiError && err.code === "NO_DEFERRED_QUESTION") {
          toast.error(err.message);
          void invalidateDswWorkspace(queryClient, projectId, workspaceId);
        } else reportError(err);
        setSubmittingCallId(null);
        return;
      }
      await sendText(
        `You asked: "${question}" My answer: "${payload.answer}". It is recorded. Go on from the current study record.`,
        payload.answer,
      );
      setSubmittingCallId(null);
    },
    [canWrite, gate.confirm, projectId, queryClient, reportError, runId, sendText, workspaceId],
  );

  const decideApproval = useCallback(
    async (input: { callId: string; approve: boolean; rejectReason?: string }) => {
      if (!canWrite) return true;
      if (!(await gate.confirm(input.approve ? "an approval of what the agent asked for" : "a rejection")))
        return false;
      const sid = sessionIdRef.current ?? (await resolveWaitingSession());
      if (!sid) {
        setError({
          code: "NO_ACTIVE_SESSION",
          title: "Session not found",
          message: "Reload or start a new turn to reconnect to this workspace session.",
          actions: [{ kind: "retry", label: "Dismiss" }],
        });
        return true;
      }
      setSubmittingCallId(input.callId);
      setError(null);
      try {
        const decision = buildApprovalDecision({
          kind: "tool",
          callId: input.callId,
          approve: input.approve,
          reason: input.rejectReason,
        });
        await dswAgentChat.decideApprovals(projectId, workspaceId, sid, [decision], runId);
      } catch (err) {
        reportAnswerError(err);
      }
      return true;
    },
    [canWrite, gate.confirm, projectId, reportAnswerError, resolveWaitingSession, runId, workspaceId],
  );

  const cancelTurn = useCallback(async () => {
    if (!canWrite) return;
    const sid = sessionIdRef.current;
    if (!sid) return;
    setBusyAction(true);
    setError(null);
    try {
      await dswAgentChat.cancelTurn(projectId, workspaceId, sid, runId);
    } catch (err) {
      if (!(err instanceof ApiError && err.code === "NOT_RUNNING")) {
        reportError(err);
      }
    } finally {
      setBusyAction(false);
    }
  }, [canWrite, projectId, reportError, runId, workspaceId]);

  const askTutor = useCallback(
    async (rawText: string, screen?: TutorScreenPayload | null) => {
      const text = rawText.trim();
      if (!text || !canAsk) return;
      setTutorBusy(true);
      setError(null);
      dispatch({ type: "tutor_starting" });
      try {
        const res = await dswAgentChat.askTutor(projectId, workspaceId, { text, ...(screen ? { screen } : {}) }, runId);
        dispatch({
          type: "tutor_started",
          sessionId: res.data.session_id,
          turnId: res.data.turn_id,
        });
      } catch (err) {
        dispatch({ type: "tutor_failed" });
        if (err instanceof ApiError && (err.status === 404 || err.code === "NOT_FOUND")) {
          setError({
            code: "TUTOR_UNAVAILABLE",
            title: "Workspace tutor is not enabled on this backend",
            message:
              "The running backend does not expose /workspaces/{id}/ask yet. Rebuild the backend service to enable the independent Tutor chat.",
            actions: [],
          });
        } else {
          reportError(err);
        }
      } finally {
        setTutorBusy(false);
      }
    },
    [canAsk, projectId, reportError, runId, workspaceId],
  );

  return {
    timeline,
    streamStatus,
    isReplaying,
    sessionId: sessionId ?? timeline.sessionId,
    busyAction,
    submittingCallId,
    error,
    clearError: () => setError(null),
    startAgent,
    sendText,
    askTutor,
    tutorBusy,
    userTextOverrides,
    answerAsk,
    answerDeferred,
    decideApproval,
    cancelTurn,
  };
}
