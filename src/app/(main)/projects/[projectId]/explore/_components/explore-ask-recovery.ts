import type { ExploreSessionDetail, ExploreStep } from "@/lib/api/services/fetch-explore";
import { ApiError } from "@/types/api";

import {
  describeStudioError,
  type StudioErrorContext,
  type StudioInlineError,
} from "../../workspaces/_components/data-studio/data-studio-errors";

export const ASK_RECOVERY_MAX_ATTEMPTS = 5;
export const ASK_RECOVERY_DELAY_MS = 3_000;

const normalizeQuestion = (question: string): string => question.trim().replace(/\s+/g, " ").toLowerCase();

/** True when an ask error looks like a client timeout, dropped connection, or proxy 5xx without a backend API code. */
export function isRecoverableAskDrop(error: unknown): boolean {
  if (!error) return false;
  if (error instanceof DOMException && error.name === "AbortError") return false;
  if (error instanceof Error && (error.name === "CanceledError" || error.name === "AbortError")) return false;

  if (error instanceof ApiError) {
    if (error.status === 0 || error.code === "NETWORK_ERROR" || error.code === "STREAM_INCOMPLETE") return true;
    // Proxy timeouts (e.g. Next dev proxy 500/502/504) return a non-JSON body which ApiService tags as HTTP_ERROR.
    if (error.code === "HTTP_ERROR" && (error.status === 0 || error.status >= 500)) return true;
    return false;
  }

  return true;
}

/** Retry a report transport failure once with the same captured request. */
export async function retryReportSubmission<T>(submit: () => Promise<T>, signal: AbortSignal): Promise<T> {
  try {
    return await submit();
  } catch (error) {
    if (signal.aborted || !isRecoverableAskDrop(error)) throw error;
    return submit();
  }
}

/**
 * Looks for a newly created step on the server that matches the asked question after a client timeout or proxy drop.
 * Prefers a step with the same `parent_step_id`; falls back to any new step with the matching question.
 */
export function findRecoveredAskStep(
  steps: readonly ExploreStep[],
  options: {
    knownStepIds: ReadonlySet<string>;
    question: string;
    parentStepId: string | null;
  },
): ExploreStep | null {
  const target = normalizeQuestion(options.question);
  if (!target) return null;

  const candidates = steps.filter(
    (step) => !options.knownStepIds.has(step.id) && normalizeQuestion(step.question) === target,
  );
  if (candidates.length === 0) return null;

  const exactParent = candidates.filter((step) => (step.parent_step_id ?? null) === options.parentStepId);
  const pool = exactParent.length > 0 ? exactParent : candidates;

  // Pick the most recent matching step if more than one appeared.
  return pool.reduce((latest, current) => {
    const latestMs = Date.parse(latest.created_at);
    const currentMs = Date.parse(current.created_at);
    if (Number.isFinite(latestMs) && Number.isFinite(currentMs)) {
      return currentMs >= latestMs ? current : latest;
    }
    return current;
  });
}

function waitMs(ms: number, signal?: AbortSignal): Promise<boolean> {
  if (ms <= 0) return Promise.resolve(!signal?.aborted);
  return new Promise((resolve) => {
    if (signal?.aborted) {
      resolve(false);
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve(true);
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      resolve(false);
    };
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

/**
 * Refetches the session after a client timeout or dropped connection. If the backend already finished
 * (or finishes shortly after) and stored a step for that question, returns it so the UI can show the
 * real answer instead of a misleading error card.
 */
export async function recoverAskAfterDrop(options: {
  fetchSession: (signal?: AbortSignal) => Promise<ExploreSessionDetail>;
  knownStepIds: ReadonlySet<string>;
  question: string;
  parentStepId: string | null;
  signal?: AbortSignal;
  maxAttempts?: number;
  delayMs?: number;
}): Promise<{ step: ExploreStep; detail: ExploreSessionDetail } | null> {
  const attempts = Math.max(1, options.maxAttempts ?? ASK_RECOVERY_MAX_ATTEMPTS);
  const delayMs = options.delayMs ?? ASK_RECOVERY_DELAY_MS;

  for (let attempt = 0; attempt < attempts; attempt += 1) {
    if (options.signal?.aborted) return null;
    if (attempt > 0) {
      const stillAlive = await waitMs(delayMs, options.signal);
      if (!stillAlive) return null;
    }

    try {
      const detail = await options.fetchSession(options.signal);
      if (options.signal?.aborted) return null;
      const step = findRecoveredAskStep(detail.steps, {
        knownStepIds: options.knownStepIds,
        question: options.question,
        parentStepId: options.parentStepId,
      });
      if (step) return { step, detail };
    } catch {
      if (options.signal?.aborted) return null;
      // Transient refetch error; keep trying until attempts are exhausted.
    }
  }

  return null;
}

/**
 * Converts an Explore `/ask` failure into an inline alert:
 * - Real backend `ApiError`s preserve the backend's exact `code` and `message`.
 * - Transport / proxy drops (`HTTP_ERROR`, `NETWORK_ERROR`, or raw fetch failures) never show the
 *   misleading `"HTTP_ERROR"` badge; only explicit gateway timeouts are described as timeouts.
 */
export function describeExploreAskError(error: unknown, context: StudioErrorContext): StudioInlineError {
  if (
    error instanceof ApiError &&
    error.code === "PAPER_MODEL_ERROR" &&
    (error.reason === "provider_timeout" || error.reason === "request_timeout")
  ) {
    return {
      code: error.code,
      title: "Question timed out",
      message: error.message,
      actions: [{ kind: "retry", label: "Try again" }],
    };
  }
  if (error instanceof ApiError && error.code === "ASK_STREAM_TIMEOUT") {
    return {
      code: null,
      title: "Question timed out",
      message: error.message,
      actions: [{ kind: "retry", label: "Try again" }],
    };
  }
  if (
    error instanceof ApiError &&
    error.code !== "HTTP_ERROR" &&
    error.code !== "NETWORK_ERROR" &&
    error.code !== "STREAM_INCOMPLETE"
  ) {
    return describeStudioError(error, context);
  }

  if (error instanceof ApiError && error.code === "HTTP_ERROR") {
    const isTimeout = error.status === 408 || error.status === 504 || error.status === 524;
    const isServerError = error.status >= 500;
    let title = "Could not run question";
    let message = error.message || "The request could not be completed. Please try again.";
    if (isTimeout) {
      title = "Question timed out";
      message =
        "The connection closed before a reply arrived. The answer may still finish shortly, or you can try again.";
    } else if (isServerError) {
      title = "Service unavailable";
      message = "The service could not complete the question. Please try again.";
    }
    return {
      code: null,
      title,
      message,
      actions: [{ kind: "retry", label: "Try again" }],
    };
  }

  return {
    code: null,
    title: "Connection interrupted",
    message: "Unable to reach the server before the question finished. Please try again.",
    actions: [{ kind: "retry", label: "Try again" }],
  };
}
