import type { ApiResult } from "@/types/api";

import apiService from "../core";
import { dswProgressPhase } from "./dsw/progress-phase";
import { withRunScope } from "./dsw/run-scope";
import { dataWorkspacePath } from "./fetch-workspaces";

/** Data Formulator's chart spec: which mark to draw and which column feeds each channel. */
export interface FormulatorChart {
  chart_type?: string | null;
  encodings?: Record<string, unknown> | null;
  config?: Record<string, unknown> | null;
  /** Optional chart rows sent by the backend when full table rows are hidden. */
  data?: AskRow[] | null;
}

export type AskRow = Record<string, unknown>;

export type SealMethod = "none" | "random" | "tail_by_order" | "by_time" | "by_group";

export type SchemaColumnType = "integer" | "number" | "boolean" | "datetime" | "text";

export interface SchemaColumn {
  name: string;
  type: SchemaColumnType | string | null;
  /** Empty cells recorded at the publication; null when not known. */
  missing?: number | null;
}

export interface SchemaPreviewData {
  dataset_version_id: string;
  columns: SchemaColumn[];
  rows: number;
  column_count: number;
  /** Rows open and kept aside in a version published here, counted on that version. */
  split?: { exploration: number; confirmation: number } | null;
}

export interface DeclareOutcomeData {
  dataset_version: string;
  outcome: string;
}

export interface ChecksJobResult {
  dataset_version?: unknown;
  findings?: unknown;
  skipped?: unknown;
  looks?: unknown;
  recommendation?: unknown;
  seal?: unknown;
}

export interface DataJob {
  id: string;
  kind: string;
  status: "queued" | "finished" | "failed";
  result?: ChecksJobResult | unknown;
  error?: unknown;
}

export interface ChecksRequest {
  dataset_version_id: string;
  outcome: string | null;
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

export type SealStatus = "not_sealed" | "sealed" | "exploratory";

export interface DataWorkspaceState {
  checked: boolean;
  sealed: boolean;
  sealStatus: SealStatus;
  outcome: string | null;
}

export interface DataHandoffSummary {
  platformVersionId: string | null;
  source?: string | null;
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

const EXCEPTION_TYPE_NAME = /^[A-Z][A-Za-z0-9_]*$/;

/** True when a failed job's `error` is only a bare exception type name (e.g. `RuntimeError`). */
export function isBareExceptionName(value: string): boolean {
  return EXCEPTION_TYPE_NAME.test(value.trim());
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
  if (typeof error === "string" && error.trim()) return error.trim();
  if (error && typeof error === "object" && "message" in error && typeof error.message === "string" && error.message) {
    return error.message;
  }
  return "The job failed. Please try again.";
}

/**
 * Formats a failed job's error for inline display. If the backend only returned an unexpected
 * exception type name (e.g. `ValueError`), prefixes it with `<label> failed: <name>`.
 */
export function formatJobErrorMessage(job: Pick<DataJob, "error">, label = "Checks"): string {
  const raw = jobErrorMessage(job);
  if (isBareExceptionName(raw)) {
    return `${label} failed: ${raw}`;
  }
  return raw;
}

const JOB_POLL_MS = 1500;

const dataPath = (projectId: string, workspaceId: string) => dataWorkspacePath(projectId, workspaceId);

export const fetchDataAsk = {
  /** Reads schema-only metadata (`columns`, `rows`, `column_count`) for a dataset version. Never returns raw rows. */
  getSchema: async (
    projectId: string,
    workspaceId: string,
    datasetVersionId: string,
    signal?: AbortSignal,
  ): Promise<ApiResult<SchemaPreviewData>> => {
    const response = await apiService.get<ApiResult<SchemaPreviewData>>(
      `${dataPath(projectId, workspaceId)}/schema`,
      { dataset_version_id: datasetVersionId },
      { signal },
    );
    return response.data;
  },
  /** Declares the outcome column synchronously on an already-checked workspace. */
  declareOutcome: async (
    projectId: string,
    workspaceId: string,
    outcome: string,
    runId?: string | null,
  ): Promise<ApiResult<DeclareOutcomeData>> => {
    const response = await apiService.post<ApiResult<DeclareOutcomeData>>(
      withRunScope(`${dataPath(projectId, workspaceId)}/outcome`, runId),
      { outcome },
    );
    return response.data;
  },
  runChecks: async (
    projectId: string,
    workspaceId: string,
    body: ChecksRequest,
    signal?: AbortSignal,
    runId?: string | null,
  ): Promise<ApiResult<DataJob>> => {
    const response = await apiService.post<ApiResult<DataJob>>(
      withRunScope(`${dataPath(projectId, workspaceId)}/checks`, runId),
      {
        dataset_version_id: body.dataset_version_id,
        outcome: body.outcome,
      },
      { timeout: 120_000, signal },
    );
    return response.data;
  },
  seal: async (
    projectId: string,
    workspaceId: string,
    body: SealRequest,
    runId?: string | null,
  ): Promise<ApiResult<DataJob>> => {
    const response = await apiService.post<ApiResult<DataJob>>(
      withRunScope(`${dataPath(projectId, workspaceId)}/seal`, runId),
      body,
      {
        timeout: 120_000,
      },
    );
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
    runId?: string | null,
  ): Promise<ApiResult<DataProgress>> => {
    const result = await dswProgressPhase.getProgress(projectId, workspaceId, signal, runId);
    return { ...result, data: { ...result.data } };
  },
  /** Polls a job every 1.5 s until `finished` or `failed`; calls `onUpdate` on each poll. */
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
    runId?: string | null,
  ): Promise<ApiResult<Record<string, unknown>>> => {
    const response = await apiService.get<ApiResult<Record<string, unknown>>>(
      withRunScope(`${dataPath(projectId, workspaceId)}/dictionary`, runId),
      undefined,
      { signal },
    );
    return response.data;
  },
  getHandoff: async (
    projectId: string,
    workspaceId: string,
    signal?: AbortSignal,
    runId?: string | null,
  ): Promise<ApiResult<Record<string, unknown>>> => {
    const response = await apiService.get<ApiResult<Record<string, unknown>>>(
      withRunScope(`${dataPath(projectId, workspaceId)}/handoff`, runId),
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
    return { platformVersionId: null, source: null, rows: null, columns: null, positiveClass: null };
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
    source: source ?? null,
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
