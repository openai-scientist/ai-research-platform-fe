"use client";

import { useEffect, useRef } from "react";

import { useQueryClient } from "@tanstack/react-query";

import { useApiMutation, useApiQuery } from "@/hooks/use-api";
import { projectKeys } from "@/lib/api/query-keys";
import {
  type AnalyzeExploreInput,
  type CreateExploreSessionInput,
  type ExploreChartInsight,
  type ExploreSessionDataTable,
  type ExploreSessionDetail,
  type ExploreStep,
  fetchExplore,
  type GenerateExploreInsightInput,
  type UpdateExploreSessionInput,
} from "@/lib/api/services/fetch-explore";
import { ApiError } from "@/types/api";

export const EXPLORE_REPORT_POLL_INTERVAL_MS = 1_500;

export const exploreKeys = {
  all: (projectId: string) => [...projectKeys.detail(projectId), "explore"] as const,
  sources: (projectId: string) => [...projectKeys.detail(projectId), "explore", "sources"] as const,
  sessions: (projectId: string) => [...projectKeys.detail(projectId), "explore", "sessions"] as const,
  session: (projectId: string, sessionId: string) =>
    [...projectKeys.detail(projectId), "explore", "sessions", sessionId] as const,
  sessionData: (projectId: string, sessionId: string) =>
    [...projectKeys.detail(projectId), "explore", "sessions", sessionId, "data"] as const,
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
] as const;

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

export interface ReportStepPollerOptions {
  fetchStep: (signal: AbortSignal) => Promise<ExploreStep>;
  onStep: (step: ExploreStep) => void;
  onSettled?: (step: ExploreStep) => void;
  onRouteUnavailable?: () => void;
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
      if (step.status !== "running") {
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
 * Polls a running report step in the active session every ~1.5 s, updating the cached
 * `ExploreSessionDetail` in place, pausing when the tab is hidden, and resuming on focus.
 */
export function useExploreReportPolling(options: {
  projectId: string;
  sessionId: string | null;
  stepId: string | null;
  enabled: boolean;
  onSettled?: (step: ExploreStep) => void;
  onRouteUnavailable?: () => void;
}) {
  const { projectId, sessionId, stepId, enabled, onSettled, onRouteUnavailable } = options;
  const queryClient = useQueryClient();
  const onSettledRef = useRef(onSettled);
  const onRouteUnavailableRef = useRef(onRouteUnavailable);
  const pollerRef = useRef<ReportStepPoller | null>(null);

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
      onStep: (step) => {
        queryClient.setQueryData<ExploreSessionDetail>(exploreKeys.session(projectId, sessionId), (prev) =>
          upsertExploreStepInDetail(prev, step),
        );
      },
      onSettled: (step) => {
        void queryClient.invalidateQueries({ queryKey: exploreKeys.sessions(projectId) });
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
  }, [enabled, projectId, queryClient, sessionId, stepId]);

  return {
    pollNow: () => pollerRef.current?.pollNow(),
  };
}
