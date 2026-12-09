import type { ApiResult } from "@/types/api";

import apiService from "../core";
import { type DatasetVersionItem, fetchDatasets } from "./fetch-datasets";
import { dataWorkspacePath } from "./fetch-workspaces";

/** Data Formulator's chart spec: which mark to draw and which column feeds each channel. */
export interface FormulatorChart {
  chart_type?: string | null;
  encodings?: Record<string, unknown> | null;
  config?: Record<string, unknown> | null;
}

export type AskRow = Record<string, unknown>;

export type SealMethod = "none" | "random" | "tail_by_order" | "by_time" | "by_group";

export interface DataJobStepProgress {
  key: string;
  title: string;
  status: "waiting" | "running" | "done" | "failed";
  detail?: string | null;
}

export interface DataJob {
  id: string;
  kind: string;
  status: "queued" | "running" | "finished" | "failed";
  result?: unknown;
  error?: unknown;
  progress?: unknown;
  steps?: unknown;
}

export interface ChecksRequest {
  dataset_version_id: string;
  outcome: string | null;
  positive?: string | null;
}

export interface SealRequest {
  method: SealMethod;
  fraction: number;
  columns: string[];
  outcome?: string | null;
}

export interface SchemaColumn {
  name: string;
  type: string | null;
}

export interface DatasetVersionSchema {
  versionId: string;
  rowCount: number | null;
  columns: SchemaColumn[];
  fileMissing: boolean;
  errorCode: string | null;
  errorMessage: string | null;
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

export type SealStatus = "not_sealed" | "sealed" | "exploratory";

export interface DataWorkspaceState {
  checked: boolean;
  sealed: boolean;
  sealStatus: SealStatus;
  outcome: string | null;
}

export interface DataHandoffSummary {
  platformVersionId: string | null;
  rows: number | null;
  columns: number | null;
  positiveClass: string | null;
}

/**
 * What the Data studio needs from `/data/progress`, read from the fields the backend always sends:
 * - checked: `clean_version` is the id of the clean version the core holds; it is null until a check run read a
 *   dataset version (the response then carries only the phases).
 * - sealed: the `intake` phase's `seal_decided` exit condition (also its `sealed` count) holds once a seal was
 *   decided, a "no seal by choice" decision included.
 * - sealStatus: distinguishes `not_sealed`, `sealed` (`sealed_part`), and `exploratory` (`exploratory_only` when
 *   method `none` was chosen).
 * - outcome: the `understand` phase's `outcome` count, the column the study declared.
 */
export function workspaceState(progress: DataProgress | null | undefined): DataWorkspaceState {
  const phases = progress?.phases ?? [];
  const intake = phases.find((phase) => phase.key === "intake");
  const understand = phases.find((phase) => phase.key === "understand");
  const decided = intake?.exit?.find((condition) => condition.key === "seal_decided")?.met;
  const sealed = decided === true || intake?.sealed === true;
  const constraints = Array.isArray(progress?.constraints) ? progress.constraints : [];
  const exploratory = constraints.some(
    (item) => Boolean(item) && typeof item === "object" && (item as { kind?: unknown }).kind === "exploratory_only",
  );
  let sealStatus: SealStatus = "not_sealed";
  if (sealed) {
    sealStatus = exploratory ? "exploratory" : "sealed";
  }
  return {
    checked: Boolean(progress?.clean_version),
    sealed,
    sealStatus,
    outcome: typeof understand?.outcome === "string" && understand.outcome ? understand.outcome : null,
  };
}

/** The backend error code of a failed job, if present. */
export function jobErrorCode(job: Pick<DataJob, "error">): string | null {
  const { error } = job;
  if (error && typeof error === "object" && "code" in error && typeof error.code === "string" && error.code) {
    return error.code;
  }
  return null;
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

/**
 * Reads structured step progress from a checks job when the backend supplies it.
 * Returns `null` when the backend job payload only has `{ id, kind, status }`.
 */
export function parseChecksJobSteps(
  job: Pick<DataJob, "steps" | "progress"> | null | undefined,
): DataJobStepProgress[] | null {
  if (!job) return null;
  let rawSteps: unknown[] | null = null;
  if (Array.isArray(job.steps)) {
    rawSteps = job.steps;
  } else if (job.progress && typeof job.progress === "object") {
    const nested = (job.progress as { steps?: unknown }).steps;
    if (Array.isArray(nested)) rawSteps = nested;
  }
  if (!rawSteps || rawSteps.length === 0) return null;

  const parsed: DataJobStepProgress[] = [];
  for (let i = 0; i < rawSteps.length; i++) {
    const item = rawSteps[i];
    if (!item || typeof item !== "object") continue;
    const rec = item as Record<string, unknown>;
    const title = text(rec.title) ?? text(rec.label) ?? text(rec.name);
    if (!title) continue;
    const rawStatus = (text(rec.status) ?? "waiting").toLowerCase();
    let status: DataJobStepProgress["status"] = "waiting";
    if (rawStatus === "done" || rawStatus === "completed" || rawStatus === "finished" || rawStatus === "ok") {
      status = "done";
    } else if (rawStatus === "running" || rawStatus === "in_progress" || rawStatus === "active") {
      status = "running";
    } else if (rawStatus === "failed" || rawStatus === "error") {
      status = "failed";
    }
    parsed.push({
      key: text(rec.key) ?? `step-${i}`,
      title,
      status,
      detail: text(rec.detail) ?? text(rec.summary),
    });
  }
  return parsed.length > 0 ? parsed : null;
}

const JOB_POLL_MS = 1500;

const dataPath = (projectId: string, workspaceId: string) => dataWorkspacePath(projectId, workspaceId);

export const fetchDataAsk = {
  runChecks: async (projectId: string, workspaceId: string, body: ChecksRequest): Promise<ApiResult<DataJob>> => {
    const response = await apiService.post<ApiResult<DataJob>>(`${dataPath(projectId, workspaceId)}/checks`, {
      dataset_version_id: body.dataset_version_id,
      outcome: body.outcome,
      positive: body.positive ?? null,
    });
    return response.data;
  },
  seal: async (projectId: string, workspaceId: string, body: SealRequest): Promise<ApiResult<DataJob>> => {
    const response = await apiService.post<ApiResult<DataJob>>(`${dataPath(projectId, workspaceId)}/seal`, body);
    return response.data;
  },
  /**
   * Declares the outcome column on an already-checked workspace before sealing.
   * TODO(backend-outcome-route): Wire directly to the dedicated declare-outcome endpoint once the backend
   * worker publishes its route and payload shape (e.g. `PATCH .../data/outcome`). Until then, re-runs
   * `POST .../data/checks` with the loaded `dataset_version_id` and chosen `outcome`.
   */
  declareOutcome: async (
    projectId: string,
    workspaceId: string,
    outcome: string,
    datasetVersionId: string | null,
    signal?: AbortSignal,
  ): Promise<DataJob | null> => {
    if (!datasetVersionId) return null;
    const { data: job } = await fetchDataAsk.runChecks(projectId, workspaceId, {
      dataset_version_id: datasetVersionId,
      outcome,
      positive: null,
    });
    return fetchDataAsk.waitForJob(projectId, workspaceId, job.id, signal);
  },
  /**
   * Reads schema-only metadata (column names, types, row count, storage status) for a dataset version.
   * Never requests raw rows.
   * TODO(backend-schema-preview): Wire to the backend's dataset-version schema-preview route once published
   * so column types and storage file availability come directly from the server.
   */
  getVersionSchema: async (
    projectId: string,
    datasetId: string,
    versionId: string,
    knownVersion?: DatasetVersionItem | null,
    signal?: AbortSignal,
  ): Promise<DatasetVersionSchema> => {
    let version = knownVersion ?? null;
    if (!version || version.id !== versionId) {
      const list = await fetchDatasets.getVersions(projectId, datasetId, { limit: 100 }, signal);
      version = list.data.find((item) => item.id === versionId) ?? null;
    }
    if (!version) {
      return {
        versionId,
        rowCount: null,
        columns: [],
        fileMissing: true,
        errorCode: "DATASET_VERSION_NOT_FOUND",
        errorMessage: "This dataset version could not be found.",
      };
    }
    if (version.storage === "local") {
      return {
        versionId: version.id,
        rowCount: version.row_count,
        columns: version.column_names.map((name) => ({ name, type: null })),
        fileMissing: true,
        errorCode: "PLATFORM_STORAGE_REQUIRED",
        errorMessage: "This version is stored locally and not on platform storage.",
      };
    }
    return {
      versionId: version.id,
      rowCount: version.row_count,
      columns: version.column_names.map((name) => ({ name, type: null })),
      fileMissing: false,
      errorCode: null,
      errorMessage: null,
    };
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
  /** Polls a job every 1.5 s until finished or failed; calls `onUpdate` on each poll. */
  waitForJob: async (
    projectId: string,
    workspaceId: string,
    jobId: string,
    signal?: AbortSignal,
    onUpdate?: (job: DataJob) => void,
  ): Promise<DataJob> => {
    for (;;) {
      const { data } = await fetchDataAsk.getJob(projectId, workspaceId, jobId, signal);
      onUpdate?.(data);
      if (data.status !== "queued" && data.status !== "running") return data;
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
  getHandoff: async (
    projectId: string,
    workspaceId: string,
    signal?: AbortSignal,
  ): Promise<ApiResult<Record<string, unknown>>> => {
    const response = await apiService.get<ApiResult<Record<string, unknown>>>(
      `${dataPath(projectId, workspaceId)}/handoff`,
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

const PLATFORM_SOURCE_PREFIX = "platform:";

const countOrNull = (value: unknown): number | null =>
  typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : null;

/** Reads `/data/handoff` for the platform dataset version id and table dimensions. */
export function parseHandoffSummary(raw: unknown): DataHandoffSummary {
  if (!raw || typeof raw !== "object") {
    return { platformVersionId: null, rows: null, columns: null, positiveClass: null };
  }
  const doc = raw as Record<string, unknown>;
  const dv =
    doc.dataset_version && typeof doc.dataset_version === "object"
      ? (doc.dataset_version as Record<string, unknown>)
      : null;
  const cv =
    doc.clean_version && typeof doc.clean_version === "object" ? (doc.clean_version as Record<string, unknown>) : null;
  const source = text(dv?.source);
  const platformVersionId =
    source?.startsWith(PLATFORM_SOURCE_PREFIX) && source.length > PLATFORM_SOURCE_PREFIX.length
      ? source.slice(PLATFORM_SOURCE_PREFIX.length)
      : null;
  const rawPositive = doc.positive_class;
  let positiveClass: string | null = null;
  if (typeof rawPositive === "string" && rawPositive) {
    positiveClass = rawPositive;
  } else if (typeof rawPositive === "number" || typeof rawPositive === "boolean") {
    positiveClass = String(rawPositive);
  }
  return {
    platformVersionId,
    rows: countOrNull(cv?.rows) ?? countOrNull(dv?.rows),
    columns: countOrNull(cv?.columns) ?? countOrNull(dv?.columns),
    positiveClass,
  };
}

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
