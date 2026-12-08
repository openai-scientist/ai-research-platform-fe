import type { ApiResult } from "@/types/api";

import apiService from "../core";
import { dataWorkspacePath } from "./fetch-workspaces";

/** Data Formulator's chart spec: which mark to draw and which column feeds each channel. */
export interface FormulatorChart {
  chart_type?: string | null;
  encodings?: Record<string, unknown> | null;
  config?: Record<string, unknown> | null;
}

export type AskRow = Record<string, unknown>;

export type SealMethod = "none" | "random" | "tail_by_order" | "by_time" | "by_group";

export interface DataJob {
  id: string;
  kind: string;
  status: "queued" | "finished" | "failed";
  result?: unknown;
  error?: unknown;
}

export interface ChecksRequest {
  dataset_version_id: string;
  outcome: string | null;
  positive: string | null;
}

export interface SealRequest {
  method: SealMethod;
  fraction: number;
  columns: string[];
}

/** One of the phases `progress` lists: `exit` holds its conditions, the other keys are counts the phase rests on. */
export interface ProgressPhase {
  key: string;
  exit?: { key: string; met: boolean }[];
  [count: string]: unknown;
}

export interface DataProgress {
  phases: ProgressPhase[];
  clean_version: string | null;
  [field: string]: unknown;
}

export interface DataWorkspaceState {
  checked: boolean;
  sealed: boolean;
  outcome: string | null;
}

/**
 * What the Ask page needs from `/data/progress`, read from the fields the backend always sends:
 * - checked: `clean_version` is the id of the clean version the core holds; it is null until a check run read a
 *   dataset version (the response then carries only the phases).
 * - sealed: the `intake` phase's `seal_decided` exit condition (also its `sealed` count) holds once a seal was
 *   decided, a "no seal by choice" decision included.
 * - outcome: the `understand` phase's `outcome` count, the column the study declared.
 */
export function workspaceState(progress: DataProgress | null | undefined): DataWorkspaceState {
  const phases = progress?.phases ?? [];
  const intake = phases.find((phase) => phase.key === "intake");
  const understand = phases.find((phase) => phase.key === "understand");
  const decided = intake?.exit?.find((condition) => condition.key === "seal_decided")?.met;
  return {
    checked: Boolean(progress?.clean_version),
    sealed: decided === true || intake?.sealed === true,
    outcome: typeof understand?.outcome === "string" && understand.outcome ? understand.outcome : null,
  };
}

/** The reason a job failed, as text: the backend sends a string or an object with a `message`. */
export function jobErrorMessage(job: Pick<DataJob, "error">): string {
  const { error } = job;
  if (typeof error === "string" && error) return error;
  if (error && typeof error === "object" && "message" in error && typeof error.message === "string") {
    return error.message;
  }
  return "The job failed. Please try again.";
}

const JOB_POLL_MS = 1500;

const dataPath = (projectId: string, workspaceId: string) => dataWorkspacePath(projectId, workspaceId);

export const fetchDataAsk = {
  runChecks: async (projectId: string, workspaceId: string, body: ChecksRequest): Promise<ApiResult<DataJob>> => {
    const response = await apiService.post<ApiResult<DataJob>>(`${dataPath(projectId, workspaceId)}/checks`, body);
    return response.data;
  },
  seal: async (projectId: string, workspaceId: string, body: SealRequest): Promise<ApiResult<DataJob>> => {
    const response = await apiService.post<ApiResult<DataJob>>(`${dataPath(projectId, workspaceId)}/seal`, body);
    return response.data;
  },
  getJob: async (
    projectId: string,
    workspaceId: string,
    jobId: string,
    signal?: AbortSignal,
  ): Promise<ApiResult<DataJob>> => {
    const response = await apiService.get<ApiResult<DataJob>>(
      `${dataPath(projectId, workspaceId)}/jobs/${encodeURIComponent(jobId)}`,
      undefined,
      { signal },
    );
    return response.data;
  },
  getProgress: async (
    projectId: string,
    workspaceId: string,
    signal?: AbortSignal,
  ): Promise<ApiResult<DataProgress>> => {
    const response = await apiService.get<ApiResult<DataProgress>>(
      `${dataPath(projectId, workspaceId)}/progress`,
      undefined,
      { signal },
    );
    return response.data;
  },
  /** Polls a job every 1.5 s until it is no longer queued; an aborted signal stops it with the abort error. */
  waitForJob: async (projectId: string, workspaceId: string, jobId: string, signal?: AbortSignal): Promise<DataJob> => {
    for (;;) {
      const { data } = await fetchDataAsk.getJob(projectId, workspaceId, jobId, signal);
      if (data.status !== "queued") return data;
      await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(resolve, JOB_POLL_MS);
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
  },
  getDictionary: async (
    projectId: string,
    workspaceId: string,
    signal?: AbortSignal,
  ): Promise<ApiResult<Record<string, unknown>>> => {
    const response = await apiService.get<ApiResult<Record<string, unknown>>>(
      `${dataPath(projectId, workspaceId)}/dictionary`,
      undefined,
      { signal },
    );
    return response.data;
  },
};

/** One column of the data dictionary: what it means. Type and missing share appear when the backend sends them. */
export interface ColumnProfile {
  name: string;
  role: string | null;
  meaning: string | null;
  unit: string | null;
  /** `có nguồn` when a document's quote backs the meaning, `chưa có nguồn` when none does. */
  source: string | null;
  sourced: boolean;
  type: string | null;
  /** Share of empty cells, 0 to 1. */
  missing: number | null;
}

const text = (value: unknown): string | null => (typeof value === "string" && value ? value : null);

/** Reads `/data/dictionary` into column profiles; raw rows are never part of it. Unknown shapes give no columns. */
export function parseDictionary(raw: unknown): ColumnProfile[] {
  const columns = raw && typeof raw === "object" ? (raw as { columns?: unknown }).columns : null;
  if (!Array.isArray(columns)) return [];
  return columns.flatMap((item: unknown) => {
    if (!item || typeof item !== "object") return [];
    const entry = item as Record<string, unknown>;
    const name = text(entry.column) ?? text(entry.name);
    if (!name) return [];
    const missing = entry.missing_share ?? entry.missing;
    return [
      {
        name,
        role: text(entry.role),
        meaning: text(entry.meaning),
        unit: text(entry.unit),
        source: text(entry.label),
        sourced: entry.sourced === true,
        type: text(entry.dtype) ?? text(entry.type),
        missing: typeof missing === "number" && missing >= 0 && missing <= 1 ? missing : null,
      },
    ];
  });
}
