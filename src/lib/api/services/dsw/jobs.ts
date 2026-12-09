import type { ApiResult } from "@/types/api";

import apiService from "../../core";
import { dataWorkspacePath } from "../fetch-workspaces";

export type DataJobStatus = "queued" | "finished" | "failed";

export type DataJobKind = "checks" | "seal" | "preview" | "compare" | "verify" | "eda" | string;

export interface DataJob<TResult = unknown> {
  id: string;
  kind: DataJobKind | null;
  status: DataJobStatus;
  result?: TResult | null;
  error?: unknown;
}

export type JobPollerPhase = "idle" | "submitting" | "queued" | "finished" | "failed";

export interface JobPollerState<TResult = unknown> {
  phase: JobPollerPhase;
  job: DataJob<TResult> | null;
  result: TResult | null;
  errorMessage: string | null;
  errorCode: string | null;
}

export function initialJobPollerState<TResult = unknown>(): JobPollerState<TResult> {
  return {
    phase: "idle",
    job: null,
    result: null,
    errorMessage: null,
    errorCode: null,
  };
}

const EXCEPTION_TYPE_NAME = /^[A-Z][A-Za-z0-9_]*$/;

/** True when a failed job's error is only a bare Python exception type name (e.g. `ValueError`). */
export function isBareExceptionName(value: string): boolean {
  return EXCEPTION_TYPE_NAME.test(value.trim());
}

/** Extracts the backend error code from a failed job, if present. */
export function jobErrorCode(job: Pick<DataJob, "error">): string | null {
  const { error } = job;
  if (error && typeof error === "object" && "code" in error && typeof error.code === "string" && error.code) {
    return error.code;
  }
  return null;
}

/** Extracts the backend error message from a failed job as plain text. */
export function jobErrorMessage(job: Pick<DataJob, "error">): string {
  const { error } = job;
  if (typeof error === "string" && error.trim()) return error.trim();
  if (error && typeof error === "object" && "message" in error && typeof error.message === "string" && error.message) {
    return error.message;
  }
  return "The job failed. Please try again.";
}

/** Formats a failed job's error for inline display, prefixing bare exception names with the job label. */
export function formatJobErrorMessage(job: Pick<DataJob, "error">, label = "Job"): string {
  const raw = jobErrorMessage(job);
  if (isBareExceptionName(raw)) {
    return `${label} failed: ${raw}`;
  }
  return raw;
}

/** Pure transition from a polled `DataJob` to `JobPollerState`. */
export function reduceJobUpdate<TResult>(job: DataJob<TResult>, label = "Job"): JobPollerState<TResult> {
  if (job.status === "queued") {
    return {
      phase: "queued",
      job,
      result: null,
      errorMessage: null,
      errorCode: null,
    };
  }
  if (job.status === "finished") {
    return {
      phase: "finished",
      job,
      result: (job.result ?? null) as TResult | null,
      errorMessage: null,
      errorCode: null,
    };
  }
  return {
    phase: "failed",
    job,
    result: null,
    errorMessage: formatJobErrorMessage(job, label),
    errorCode: jobErrorCode(job),
  };
}

export const DEFAULT_JOB_POLL_MS = 1500;

export interface PollJobOptions<TResult> {
  pollMs?: number;
  signal?: AbortSignal;
  onUpdate?: (job: DataJob<TResult>) => void;
  delay?: (ms: number, signal?: AbortSignal) => Promise<void>;
}

function defaultDelay(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException("Aborted", "AbortError"));
      return;
    }
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener(
      "abort",
      () => {
        clearTimeout(timer);
        reject(new DOMException("Aborted", "AbortError"));
      },
      { once: true },
    );
  });
}

/** Generic job poll loop decoupled from axios so unit tests can drive arbitrary job sequences. */
export async function pollJobUntilSettled<TResult>(
  fetchOnce: (signal?: AbortSignal) => Promise<DataJob<TResult>>,
  options: PollJobOptions<TResult> = {},
): Promise<DataJob<TResult>> {
  const { pollMs = DEFAULT_JOB_POLL_MS, signal, onUpdate, delay = defaultDelay } = options;
  for (;;) {
    if (signal?.aborted) {
      throw new DOMException("Aborted", "AbortError");
    }
    const job = await fetchOnce(signal);
    onUpdate?.(job);
    if (job.status !== "queued") {
      return job;
    }
    await delay(pollMs, signal);
  }
}

export const dswJobs = {
  getJob: async <TResult = unknown>(
    projectId: string,
    workspaceId: string,
    jobId: string,
    signal?: AbortSignal,
  ): Promise<ApiResult<DataJob<TResult>>> => {
    const response = await apiService.get<ApiResult<DataJob<TResult>>>(
      `${dataWorkspacePath(projectId, workspaceId)}/jobs/${encodeURIComponent(jobId)}`,
      undefined,
      { signal },
    );
    return response.data;
  },

  waitForJob: async <TResult = unknown>(
    projectId: string,
    workspaceId: string,
    jobId: string,
    options: PollJobOptions<TResult> = {},
  ): Promise<DataJob<TResult>> => {
    return pollJobUntilSettled<TResult>(
      async (signal) => (await dswJobs.getJob<TResult>(projectId, workspaceId, jobId, signal)).data,
      options,
    );
  },
};
