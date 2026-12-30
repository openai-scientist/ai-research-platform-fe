"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import {
  type DataJob,
  dswJobs,
  formatJobErrorMessage,
  initialJobPollerState,
  type JobPollerState,
  jobErrorCode,
  reduceJobUpdate,
} from "@/lib/api/services/dsw/jobs";
import { ApiError, type ApiResult } from "@/types/api";

export interface UseDswJobOptions {
  /** Human-readable label prefixed to bare Python exception names (e.g. `"Checks"`, `"Verify"`). */
  label?: string;
  /** Polling interval in milliseconds (defaults to 1500 ms). */
  pollMs?: number;
}

export interface UseDswJobReturn<TResult> {
  state: JobPollerState<TResult>;
  isRunning: boolean;
  /** Starts a 202 async job, polls `GET /jobs/{id}` until settled, and returns the finished result (or throws `ApiError` on failure). */
  start: (starter: () => Promise<ApiResult<DataJob<TResult>>>) => Promise<TResult>;
  /** Aborts any active poll without marking the job failed. */
  cancel: () => void;
  /** Resets poller state back to `idle`. */
  reset: () => void;
}

/**
 * Shared DSW async job poller hook: starts any 202 job (`checks`, `seal`, `preview`, `compare`,
 * `verify`, `eda`), polls `GET /data/jobs/{id}`, tracks `idle -> submitting -> queued -> finished | failed`,
 * and aborts cleanly on unmount or re-invocation.
 */
export function useDswJob<TResult = unknown>(
  projectId: string,
  workspaceId: string,
  options: UseDswJobOptions = {},
): UseDswJobReturn<TResult> {
  const { label = "Job", pollMs } = options;
  const [state, setState] = useState<JobPollerState<TResult>>(() => initialJobPollerState<TResult>());
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
      abortRef.current = null;
    };
  }, []);

  const cancel = useCallback(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    setState((prev) =>
      prev.phase === "submitting" || prev.phase === "queued" ? initialJobPollerState<TResult>() : prev,
    );
  }, []);

  const reset = useCallback(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    setState(initialJobPollerState<TResult>());
  }, []);

  const start = useCallback(
    async (starter: () => Promise<ApiResult<DataJob<TResult>>>): Promise<TResult> => {
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      setState({
        phase: "submitting",
        job: null,
        result: null,
        errorMessage: null,
        errorCode: null,
      });

      try {
        const { data: created } = await starter();
        if (controller.signal.aborted) {
          throw new DOMException("Aborted", "AbortError");
        }
        setState(reduceJobUpdate(created, label));

        const settled =
          created.status === "queued"
            ? await dswJobs.waitForJob<TResult>(projectId, workspaceId, created.id, {
                pollMs,
                signal: controller.signal,
                onUpdate: (updated) => {
                  if (!controller.signal.aborted) {
                    setState(reduceJobUpdate(updated, label));
                  }
                },
              })
            : created;

        if (controller.signal.aborted) {
          throw new DOMException("Aborted", "AbortError");
        }

        const finalState = reduceJobUpdate(settled, label);
        setState(finalState);

        if (settled.status === "failed") {
          throw new ApiError(409, jobErrorCode(settled) ?? "JOB_FAILED", formatJobErrorMessage(settled, label));
        }

        return (settled.result ?? null) as TResult;
      } catch (error) {
        if (controller.signal.aborted || (error instanceof DOMException && error.name === "AbortError")) {
          if (abortRef.current === null || abortRef.current === controller) {
            setState((prev) =>
              prev.phase === "submitting" || prev.phase === "queued" ? initialJobPollerState<TResult>() : prev,
            );
          }
          throw error;
        }
        const errorCode = error instanceof ApiError ? error.code : null;
        const errorMessage = error instanceof Error && error.message.trim() ? error.message : `${label} failed.`;
        setState((prev) => ({
          ...prev,
          phase: "failed",
          result: null,
          errorCode,
          errorMessage,
        }));
        throw error;
      }
    },
    [label, pollMs, projectId, workspaceId],
  );

  const isRunning = state.phase === "submitting" || state.phase === "queued";

  return useMemo(
    () => ({
      state,
      isRunning,
      start,
      cancel,
      reset,
    }),
    [cancel, isRunning, reset, start, state],
  );
}
