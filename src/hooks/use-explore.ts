"use client";

import { useEffect, useRef } from "react";

import { useQueryClient } from "@tanstack/react-query";

import { useApiMutation, useApiQuery } from "@/hooks/use-api";
import { projectKeys } from "@/lib/api/query-keys";
import {
  type AnalyzeExploreInput,
  type CreateExploreSessionInput,
  type ExplainExploreStepInput,
  type ExploreChartInsight,
  type ExploreExplanationStatus,
  type ExploreSession,
  type ExploreSessionDataTable,
  type ExploreSessionDetail,
  type ExploreStep,
  type ExploreSuggestionItem,
  fetchExplore,
  type GenerateExploreInsightInput,
  type UpdateExploreSessionInput,
} from "@/lib/api/services/fetch-explore";
import { ApiError } from "@/types/api";

export const EXPLORE_REPORT_POLL_INTERVAL_MS = 1_500;
export const EXPLORE_TITLE_POLL_INTERVAL_MS = 1_500;
export const EXPLORE_TITLE_POLL_TIMEOUT_MS = 20_000;

export const exploreKeys = {
  all: (projectId: string) => [...projectKeys.detail(projectId), "explore"] as const,
  sources: (projectId: string) => [...projectKeys.detail(projectId), "explore", "sources"] as const,
  sessions: (projectId: string) => [...projectKeys.detail(projectId), "explore", "sessions"] as const,
  session: (projectId: string, sessionId: string) =>
    [...projectKeys.detail(projectId), "explore", "sessions", sessionId] as const,
  sessionData: (projectId: string, sessionId: string) =>
    [...projectKeys.detail(projectId), "explore", "sessions", sessionId, "data"] as const,
  sessionSuggestions: (projectId: string, sessionId: string, sourceKey: string) =>
    [...projectKeys.detail(projectId), "explore", "sessions", sessionId, "suggestions", sourceKey] as const,
  step: (projectId: string, sessionId: string, stepId: string) =>
    [...projectKeys.detail(projectId), "explore", "sessions", sessionId, "steps", stepId] as const,
};

export interface ExploreSessionDataState {
  status: "ready" | "unavailable";
  tables: ExploreSessionDataTable[];
}

const SILENT_EXPLORE_CODES = [
  "DATASET_ACCESS_DENIED",
  "FORBIDDEN",
  "NOT_FOUND",
  "DATASET_FILE_MISSING",
  "PARENT_UNREADABLE",
  "SEALED_IN_SEVERAL",
  "PARENT_NOT_ANSWERED",
  "SESSION_HAS_NO_DATA",
  "FORMULATOR_OFF",
  "ASK_CANCELLED",
  "ASK_NOT_RUNNING",
  "REPORT_RUNNING",
  "EXPLORER_BUSY",
  "STEP_NOT_RUNNING",
  "INSIGHT_UNAVAILABLE",
  "EXPLANATION_RUNNING",
  "TOO_MANY_TABLES",
  "PACKAGE_SEALED_UNSUPPORTED",
  "TITLE_IS_USER",
  "PAPERS_OFF",
  "NO_READY_PAPERS",
] as const;

/** Replaces a session item inside the cached session list without reordering. */
export function upsertExploreSessionInList(
  sessions: ExploreSession[] | undefined,
  updated: ExploreSession,
): ExploreSession[] | undefined {
  if (!sessions) return sessions;
  const idx = sessions.findIndex((item) => item.id === updated.id);
  if (idx < 0) return sessions;
  const next = sessions.slice();
  next[idx] = updated;
  return next;
}

/** Replaces an existing step in a cached session detail or appends it if new. */
export function upsertExploreStepInDetail(
  detail: ExploreSessionDetail | undefined,
  step: ExploreStep,
): ExploreSessionDetail | undefined {
  if (!detail) return detail;
  const idx = detail.steps.findIndex((item) => item.id === step.id);
  if (idx >= 0) {
    const nextSteps = detail.steps.slice();
    nextSteps[idx] = step;
    return { ...detail, steps: nextSteps };
  }
  return {
    ...detail,
    session: {
      ...detail.session,
      step_count: Math.max(detail.session.step_count, detail.steps.length + 1),
    },
    steps: [...detail.steps, step],
  };
}

/** Stores a newly generated chart insight directly on a cached answer step or report chart block. */
export function patchExploreStepInsightInDetail(
  detail: ExploreSessionDetail | undefined,
  stepId: string,
  insight: ExploreChartInsight,
  chartId?: string | null,
): ExploreSessionDetail | undefined {
  if (!detail) return detail;
  const idx = detail.steps.findIndex((item) => item.id === stepId);
  if (idx < 0) return detail;

  const target = detail.steps[idx];
  let updated: ExploreStep;
  if (chartId && target.report) {
    updated = {
      ...target,
      report: {
        ...target.report,
        blocks: target.report.blocks.map((block) =>
          block.type === "chart" && block.chart_id === chartId ? { ...block, insight } : block,
        ),
      },
    };
  } else {
    updated = { ...target, insight };
  }

  const nextSteps = detail.steps.slice();
  nextSteps[idx] = updated;
  return { ...detail, steps: nextSteps };
}

/** Updates a step's `explanation_status` in a cached session detail (used for optimistic pending / 409 EXPLANATION_RUNNING). */
export function patchExploreStepExplanationStatusInDetail(
  detail: ExploreSessionDetail | undefined,
  stepId: string,
  status: ExploreExplanationStatus | null,
): ExploreSessionDetail | undefined {
  if (!detail) return detail;
  const idx = detail.steps.findIndex((item) => item.id === stepId);
  if (idx < 0) return detail;

  const target = detail.steps[idx];
  if (target.explanation_status === status) return detail;

  const nextSteps = detail.steps.slice();
  nextSteps[idx] = { ...target, explanation_status: status };
  return { ...detail, steps: nextSteps };
}

/** Marks citation `[n]` on a `paper_answer` step as confirmed evidence in the cached session detail. */
export function patchExploreStepCitationConfirmedInDetail(
  detail: ExploreSessionDetail | undefined,
  stepId: string,
  n: number,
  evidenceId?: string | null,
): ExploreSessionDetail | undefined {
  if (!detail) return detail;
  const idx = detail.steps.findIndex((item) => item.id === stepId);
  if (idx < 0) return detail;

  const target = detail.steps[idx];
  const markList = (list: ExploreStep["citations"]) =>
    list?.map((citation) =>
      citation.n === n
        ? { ...citation, confirmed: true, evidence_id: evidenceId ?? citation.evidence_id ?? null }
        : citation,
    );

  const updated: ExploreStep = {
    ...target,
    ...(target.citations ? { citations: markList(target.citations) } : {}),
    ...(target.payload ? { payload: { ...target.payload, citations: markList(target.payload.citations) ?? [] } } : {}),
    ...(target.paper_answer
      ? { paper_answer: { ...target.paper_answer, citations: markList(target.paper_answer.citations) ?? [] } }
      : {}),
  };

  const nextSteps = detail.steps.slice();
  nextSteps[idx] = updated;
  return { ...detail, steps: nextSteps };
}

export function useExploreSourcesQuery(projectId: string, enabled = true) {
  return useApiQuery(
    exploreKeys.sources(projectId),
    async (signal) => (await fetchExplore.listSources(projectId, signal)).data,
    {
      enabled: enabled && Boolean(projectId),
      silentErrorCodes: SILENT_EXPLORE_CODES,
      refetchOnWindowFocus: false,
    },
  );
}

export function useExploreSessionsQuery(projectId: string, enabled = true) {
  return useApiQuery(
    exploreKeys.sessions(projectId),
    async (signal) => (await fetchExplore.listSessions(projectId, signal)).data,
    {
      enabled: enabled && Boolean(projectId),
      silentErrorCodes: SILENT_EXPLORE_CODES,
      refetchOnWindowFocus: false,
    },
  );
}

export function useExploreSessionQuery(projectId: string, sessionId: string | null, enabled = true) {
  return useApiQuery(
    exploreKeys.session(projectId, sessionId ?? ""),
    async (signal) => (await fetchExplore.getSession(projectId, sessionId ?? "", signal)).data,
    {
      enabled: enabled && Boolean(projectId && sessionId),
      silentErrorCodes: SILENT_EXPLORE_CODES,
      refetchOnWindowFocus: false,
    },
  );
}

/**
 * Loads the session's tables and previews from `GET /sessions/{id}/data`.
 * Treats 404 defensively as `"unavailable"` so the UI shows "not available yet"
 * while the backend route is rolling out, without popping an error toast.
 */
export function useExploreSessionDataQuery(projectId: string, sessionId: string | null, enabled = true) {
  return useApiQuery<ExploreSessionDataState>(
    exploreKeys.sessionData(projectId, sessionId ?? ""),
    async (signal) => {
      try {
        const res = await fetchExplore.getSessionData(projectId, sessionId ?? "", signal);
        return { status: "ready", tables: res.data };
      } catch (error) {
        if (error instanceof ApiError && (error.status === 404 || error.code === "NOT_FOUND")) {
          return { status: "unavailable", tables: [] };
        }
        throw error;
      }
    },
    {
      enabled: enabled && Boolean(projectId && sessionId),
      silentErrorCodes: SILENT_EXPLORE_CODES,
      refetchOnWindowFocus: false,
    },
  );
}

/**
 * Loads session starter suggestions from `GET /explore/sessions/{id}/suggestions`.
 * Silently returns an empty list on 404/503 until the backend route is live.
 */
export function useExploreSuggestionsQuery(
  projectId: string,
  sessionId: string | null,
  sourceKey: string,
  enabled = true,
) {
  return useApiQuery<ExploreSuggestionItem[]>(
    exploreKeys.sessionSuggestions(projectId, sessionId ?? "", sourceKey),
    async (signal) => {
      try {
        return (await fetchExplore.getSuggestions(projectId, sessionId ?? "", signal)).data;
      } catch (error) {
        if (
          error instanceof ApiError &&
          (error.status === 404 || error.status === 503 || error.code === "NOT_FOUND" || error.code === "PAPERS_OFF")
        ) {
          return [];
        }
        throw error;
      }
    },
    {
      enabled: enabled && Boolean(projectId && sessionId && sourceKey),
      silentErrorCodes: SILENT_EXPLORE_CODES,
      refetchOnWindowFocus: false,
      retry: false,
      staleTime: 30_000,
    },
  );
}

export function useCreateExploreSessionMutation(projectId: string) {
  return useApiMutation(
    async (input: CreateExploreSessionInput) => (await fetchExplore.createSession(projectId, input)).data,
    [exploreKeys.sessions(projectId)],
  );
}

export function useUpdateExploreSessionMutation(projectId: string) {
  return useApiMutation(
    async (input: { sessionId: string; patch: UpdateExploreSessionInput }) =>
      (await fetchExplore.updateSession(projectId, input.sessionId, input.patch)).data,
    [exploreKeys.sessions(projectId)],
  );
}

export function useDeleteExploreSessionMutation(projectId: string) {
  return useApiMutation(
    (sessionId: string) => fetchExplore.deleteSession(projectId, sessionId),
    [exploreKeys.sessions(projectId)],
  );
}

export function useAnalyzeExploreMutation(projectId: string) {
  return useApiMutation(
    async (input: { sessionId: string; body: AnalyzeExploreInput }) =>
      (await fetchExplore.analyze(projectId, input.sessionId, input.body)).data,
    [exploreKeys.sessions(projectId)],
  );
}

export function useCancelExploreStepMutation(projectId: string) {
  return useApiMutation(
    async (input: { sessionId: string; stepId: string }) =>
      (await fetchExplore.cancelStep(projectId, input.sessionId, input.stepId)).data,
    [],
  );
}

export function useExploreChartInsightMutation(projectId: string) {
  return useApiMutation(
    async (input: { sessionId: string; stepId: string; body?: GenerateExploreInsightInput }) =>
      (await fetchExplore.generateInsight(projectId, input.sessionId, input.stepId, input.body)).data,
    [],
  );
}

export function useExplainExploreStepMutation(projectId: string) {
  return useApiMutation(
    async (input: { sessionId: string; stepId: string; body?: ExplainExploreStepInput }) =>
      (await fetchExplore.explainStep(projectId, input.sessionId, input.stepId, input.body)).data,
    [],
  );
}

export interface ReportStepPollerOptions {
  fetchStep: (signal: AbortSignal) => Promise<ExploreStep>;
  onStep: (step: ExploreStep) => void;
  onSettled?: (step: ExploreStep) => void;
  onRouteUnavailable?: () => void;
  /** Return `true` while the step still needs polling; defaults to `step.status === "running"` (report steps). */
  isPending?: (step: ExploreStep) => boolean;
  intervalMs?: number;
  isHidden?: () => boolean;
}

export interface ReportStepPoller {
  start: () => void;
  pause: () => void;
  resume: () => void;
  pollNow: () => void;
  stop: () => void;
  isActive: () => boolean;
}

/**
 * Pure, timer-driven poller for a running report step (`GET /sessions/{id}/steps/{step_id}`):
 * - Polls every ~1.5 s while `status === "running"` without overlapping in-flight requests
 * - Pauses when the tab becomes hidden and resumes immediately on visibility/focus
 * - Stops cleanly on unmount, terminal step status, or 404 (defensive until backend lands)
 */
export function createReportStepPoller(options: ReportStepPollerOptions): ReportStepPoller {
  const intervalMs = options.intervalMs ?? EXPLORE_REPORT_POLL_INTERVAL_MS;
  const isHidden = options.isHidden ?? (() => false);
  const isPending = options.isPending ?? ((step: ExploreStep) => step.status === "running");

  let disposed = false;
  let paused = false;
  let inFlight = false;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let abortController: AbortController | null = null;

  const clearTimer = () => {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
  };

  const abortInFlight = () => {
    if (abortController) {
      abortController.abort();
      abortController = null;
    }
    inFlight = false;
  };

  const scheduleNext = () => {
    if (disposed || paused || isHidden()) return;
    clearTimer();
    timer = setTimeout(() => {
      timer = null;
      void runPoll();
    }, intervalMs);
  };

  const runPoll = async () => {
    if (disposed || paused || isHidden() || inFlight) return;
    clearTimer();
    const controller = new AbortController();
    abortController = controller;
    inFlight = true;

    try {
      const step = await options.fetchStep(controller.signal);
      if (disposed || controller.signal.aborted) return;
      inFlight = false;
      abortController = null;

      options.onStep(step);
      if (!isPending(step)) {
        disposed = true;
        clearTimer();
        options.onSettled?.(step);
        return;
      }
      scheduleNext();
    } catch (error) {
      if (disposed || controller.signal.aborted) return;
      inFlight = false;
      abortController = null;

      if (error instanceof ApiError && (error.status === 404 || error.code === "NOT_FOUND")) {
        disposed = true;
        clearTimer();
        options.onRouteUnavailable?.();
        return;
      }
      scheduleNext();
    }
  };

  return {
    start: () => {
      if (disposed) return;
      paused = isHidden();
      if (!paused) scheduleNext();
    },
    pause: () => {
      if (disposed) return;
      paused = true;
      clearTimer();
      abortInFlight();
    },
    resume: () => {
      if (disposed || isHidden()) return;
      const wasPaused = paused;
      paused = false;
      if (wasPaused || !inFlight) {
        void runPoll();
      }
    },
    pollNow: () => {
      if (disposed || paused || isHidden()) return;
      void runPoll();
    },
    stop: () => {
      disposed = true;
      clearTimer();
      abortInFlight();
    },
    isActive: () => !disposed && !paused,
  };
}

/**
 * Polls a step in the active session every ~1.5 s (`GET /sessions/{id}/steps/{step_id}`), updating
 * the cached `ExploreSessionDetail` in place, pausing when the tab is hidden, and resuming on focus.
 * Defaults to polling while `step.status === "running"` (reports), and accepts `isPending` to reuse
 * the same polling lifecycle for pending detailed explanations (`explanation_status === "pending"`).
 */
export function useExploreReportPolling(options: {
  projectId: string;
  sessionId: string | null;
  stepId: string | null;
  enabled: boolean;
  isPending?: (step: ExploreStep) => boolean;
  invalidateSessionsOnSettled?: boolean;
  onSettled?: (step: ExploreStep) => void;
  onRouteUnavailable?: () => void;
}) {
  const {
    projectId,
    sessionId,
    stepId,
    enabled,
    isPending,
    invalidateSessionsOnSettled = true,
    onSettled,
    onRouteUnavailable,
  } = options;
  const queryClient = useQueryClient();
  const isPendingRef = useRef(isPending);
  const onSettledRef = useRef(onSettled);
  const onRouteUnavailableRef = useRef(onRouteUnavailable);
  const pollerRef = useRef<ReportStepPoller | null>(null);

  isPendingRef.current = isPending;
  onSettledRef.current = onSettled;
  onRouteUnavailableRef.current = onRouteUnavailable;

  useEffect(() => {
    if (!enabled || !projectId || !sessionId || !stepId) {
      pollerRef.current?.stop();
      pollerRef.current = null;
      return;
    }

    const isHidden = () => typeof document !== "undefined" && document.visibilityState === "hidden";

    const poller = createReportStepPoller({
      fetchStep: async (signal) => (await fetchExplore.getStep(projectId, sessionId, stepId, signal)).data,
      isPending: (step) => (isPendingRef.current ? isPendingRef.current(step) : step.status === "running"),
      onStep: (step) => {
        queryClient.setQueryData<ExploreSessionDetail>(exploreKeys.session(projectId, sessionId), (prev) =>
          upsertExploreStepInDetail(prev, step),
        );
      },
      onSettled: (step) => {
        if (invalidateSessionsOnSettled) {
          void queryClient.invalidateQueries({ queryKey: exploreKeys.sessions(projectId) });
        }
        void queryClient.invalidateQueries({ queryKey: exploreKeys.session(projectId, sessionId) });
        onSettledRef.current?.(step);
      },
      onRouteUnavailable: () => {
        onRouteUnavailableRef.current?.();
      },
      isHidden,
    });

    pollerRef.current = poller;
    poller.start();

    const handleVisibilityChange = () => {
      if (isHidden()) poller.pause();
      else poller.resume();
    };
    const handleFocus = () => {
      if (!isHidden()) poller.resume();
    };

    if (typeof document !== "undefined") {
      document.addEventListener("visibilitychange", handleVisibilityChange);
    }
    if (typeof window !== "undefined") {
      window.addEventListener("focus", handleFocus);
    }

    return () => {
      poller.stop();
      pollerRef.current = null;
      if (typeof document !== "undefined") {
        document.removeEventListener("visibilitychange", handleVisibilityChange);
      }
      if (typeof window !== "undefined") {
        window.removeEventListener("focus", handleFocus);
      }
    };
  }, [enabled, invalidateSessionsOnSettled, projectId, queryClient, sessionId, stepId]);

  return {
    pollNow: () => pollerRef.current?.pollNow(),
  };
}

export interface SessionTitlePollerOptions {
  fetchSession: (signal: AbortSignal) => Promise<ExploreSession>;
  shouldContinue: (session: ExploreSession, elapsedMs: number) => boolean;
  onSession: (session: ExploreSession) => void;
  onSettled?: (session: ExploreSession | null, reason: "changed" | "timeout" | "unavailable") => void;
  intervalMs?: number;
  timeoutMs?: number;
  now?: () => number;
  isHidden?: () => boolean;
}

export interface SessionTitlePoller {
  start: () => void;
  pause: () => void;
  resume: () => void;
  stop: () => void;
  isActive: () => boolean;
}

/**
 * Pure timer-driven poller for async Explore session auto-title generation / regeneration:
 * - Polls `GET /sessions/{id}` every ~1.5 s without overlapping in-flight requests
 * - Stops immediately once `shouldContinue(session, elapsedMs)` returns false, on 404, or after `timeoutMs` (20 s)
 * - Pauses while the tab is hidden and resumes on visibility/focus
 */
export function createSessionTitlePoller(options: SessionTitlePollerOptions): SessionTitlePoller {
  const intervalMs = options.intervalMs ?? EXPLORE_TITLE_POLL_INTERVAL_MS;
  const timeoutMs = options.timeoutMs ?? EXPLORE_TITLE_POLL_TIMEOUT_MS;
  const now = options.now ?? (() => Date.now());
  const isHidden = options.isHidden ?? (() => false);

  const startedAtMs = now();
  let disposed = false;
  let paused = false;
  let inFlight = false;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let deadlineTimer: ReturnType<typeof setTimeout> | null = null;
  let abortController: AbortController | null = null;

  const clearTimers = () => {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
    if (deadlineTimer !== null) {
      clearTimeout(deadlineTimer);
      deadlineTimer = null;
    }
  };

  const abortInFlight = () => {
    if (abortController) {
      abortController.abort();
      abortController = null;
    }
    inFlight = false;
  };

  const finish = (session: ExploreSession | null, reason: "changed" | "timeout" | "unavailable") => {
    if (disposed) return;
    disposed = true;
    clearTimers();
    abortInFlight();
    options.onSettled?.(session, reason);
  };

  const armDeadline = () => {
    if (disposed || deadlineTimer !== null) return;
    const remaining = Math.max(0, timeoutMs - (now() - startedAtMs));
    if (remaining === 0) {
      finish(null, "timeout");
      return;
    }
    deadlineTimer = setTimeout(() => {
      deadlineTimer = null;
      finish(null, "timeout");
    }, remaining);
  };

  const scheduleNext = () => {
    if (disposed || paused || isHidden()) return;
    const elapsed = now() - startedAtMs;
    if (elapsed >= timeoutMs) {
      finish(null, "timeout");
      return;
    }
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
    const delay = Math.min(intervalMs, Math.max(0, timeoutMs - elapsed));
    timer = setTimeout(() => {
      timer = null;
      void runPoll();
    }, delay);
  };

  const runPoll = async () => {
    if (disposed || paused || isHidden() || inFlight) return;
    const elapsedBefore = now() - startedAtMs;
    if (elapsedBefore >= timeoutMs) {
      finish(null, "timeout");
      return;
    }
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }

    const controller = new AbortController();
    abortController = controller;
    inFlight = true;

    try {
      const session = await options.fetchSession(controller.signal);
      if (disposed || controller.signal.aborted) return;
      inFlight = false;
      abortController = null;

      options.onSession(session);
      const elapsedAfter = now() - startedAtMs;
      if (!options.shouldContinue(session, elapsedAfter)) {
        finish(session, elapsedAfter >= timeoutMs ? "timeout" : "changed");
        return;
      }
      scheduleNext();
    } catch (error) {
      if (disposed || controller.signal.aborted) return;
      inFlight = false;
      abortController = null;

      if (error instanceof ApiError && (error.status === 404 || error.code === "NOT_FOUND")) {
        finish(null, "unavailable");
        return;
      }
      scheduleNext();
    }
  };

  return {
    start: () => {
      if (disposed) return;
      armDeadline();
      paused = isHidden();
      if (!paused) scheduleNext();
    },
    pause: () => {
      if (disposed) return;
      paused = true;
      if (timer !== null) {
        clearTimeout(timer);
        timer = null;
      }
      abortInFlight();
    },
    resume: () => {
      if (disposed || isHidden()) return;
      const elapsed = now() - startedAtMs;
      if (elapsed >= timeoutMs) {
        finish(null, "timeout");
        return;
      }
      const wasPaused = paused;
      paused = false;
      if (wasPaused || !inFlight) {
        void runPoll();
      }
    },
    stop: () => {
      disposed = true;
      clearTimers();
      abortInFlight();
    },
    isActive: () => !disposed && !paused,
  };
}

/**
 * Polls `GET /sessions/{id}` while a session's auto-title is being generated or regenerated,
 * updating both the session detail cache and the sessions list cache in place.
 */
export function useExploreSessionTitlePolling(options: {
  projectId: string;
  sessionId: string | null;
  enabled: boolean;
  pollKey: number;
  shouldContinue: (session: ExploreSession, elapsedMs: number) => boolean;
  onSettled?: (session: ExploreSession | null, reason: "changed" | "timeout" | "unavailable") => void;
}) {
  const { projectId, sessionId, enabled, pollKey, shouldContinue, onSettled } = options;
  const queryClient = useQueryClient();
  const shouldContinueRef = useRef(shouldContinue);
  const onSettledRef = useRef(onSettled);

  shouldContinueRef.current = shouldContinue;
  onSettledRef.current = onSettled;

  useEffect(() => {
    if (!enabled || !projectId || !sessionId || pollKey <= 0) return;

    const isHidden = () => typeof document !== "undefined" && document.visibilityState === "hidden";

    const poller = createSessionTitlePoller({
      fetchSession: async (signal) => (await fetchExplore.getSession(projectId, sessionId, signal)).data.session,
      shouldContinue: (session, elapsedMs) => shouldContinueRef.current(session, elapsedMs),
      onSession: (session) => {
        queryClient.setQueryData<ExploreSessionDetail>(exploreKeys.session(projectId, sessionId), (prev) =>
          prev ? { ...prev, session } : prev,
        );
        queryClient.setQueryData<ExploreSession[]>(exploreKeys.sessions(projectId), (prev) =>
          upsertExploreSessionInList(prev, session),
        );
      },
      onSettled: (session, reason) => {
        if (session) {
          void queryClient.invalidateQueries({ queryKey: exploreKeys.sessions(projectId) });
        }
        onSettledRef.current?.(session, reason);
      },
      isHidden,
    });

    poller.start();

    const handleVisibilityChange = () => {
      if (isHidden()) poller.pause();
      else poller.resume();
    };
    const handleFocus = () => {
      if (!isHidden()) poller.resume();
    };

    if (typeof document !== "undefined") {
      document.addEventListener("visibilitychange", handleVisibilityChange);
    }
    if (typeof window !== "undefined") {
      window.addEventListener("focus", handleFocus);
    }

    return () => {
      poller.stop();
      if (typeof document !== "undefined") {
        document.removeEventListener("visibilitychange", handleVisibilityChange);
      }
      if (typeof window !== "undefined") {
        window.removeEventListener("focus", handleFocus);
      }
    };
  }, [enabled, pollKey, projectId, queryClient, sessionId]);
}
