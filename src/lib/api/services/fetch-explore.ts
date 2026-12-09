import { z } from "zod";

import type { ApiResult } from "@/types/api";

import apiService from "../core";
import { projectPath } from "../request";
import type { AskRow, FormulatorChart } from "./fetch-data-ask";

export const exploreSourceSealSchema = z.object({
  workspace_id: z.string(),
  workspace_name: z.string(),
});

export interface ExploreSourceSeal {
  workspace_id: string;
  workspace_name: string;
}

export type ExploreSourceKind = "raw" | "intake" | "published" | (string & {});

export const exploreSourceSchema = z.object({
  dataset_id: z.string(),
  dataset_name: z.string(),
  version_id: z.string(),
  version_label: z.string(),
  rows: z.number().nullable(),
  columns: z.number(),
  source_kind: z.string(),
  readable: z.boolean(),
  reason: z.string().nullable(),
  sealed_in: z.array(exploreSourceSealSchema),
});

/**
 * One platform-stored dataset version available to explore in the project library.
 * Local-storage versions are omitted by `GET /explore/sources`.
 */
export interface ExploreSource {
  dataset_id: string;
  dataset_name: string;
  version_id: string;
  version_label: string;
  rows: number | null;
  /** Column count (the backend returns `len(column_names)` rather than column names). */
  columns: number;
  source_kind: ExploreSourceKind;
  readable: boolean;
  reason: string | null;
  sealed_in: ExploreSourceSeal[];
}

export const exploreSessionSchema = z.object({
  id: z.string(),
  title: z.string(),
  first_question: z.string().nullable().optional(),
  created_at: z.string(),
  created_by: z.string(),
  last_activity_at: z.string().nullable(),
  dataset_version_ids: z.array(z.string()),
  step_count: z.number(),
});

export interface ExploreSession {
  id: string;
  title: string;
  first_question?: string | null;
  created_at: string;
  created_by: string;
  last_activity_at: string | null;
  dataset_version_ids: string[];
  step_count: number;
}

export const exploreStepTableSchema = z.object({
  dataset_version_id: z.string(),
  name: z.string(),
  part: z.enum(["all", "exploration"]),
  rows_read: z.number(),
  with_outcome: z.boolean(),
});

export interface ExploreStepTable {
  dataset_version_id: string;
  name: string;
  part: "all" | "exploration";
  rows_read: number;
  with_outcome: boolean;
}

const askRowSchema = z.record(z.string(), z.unknown());

const formulatorChartSchema = z
  .object({
    chart_type: z.string().nullable().optional(),
    encodings: z.record(z.string(), z.unknown()).nullable().optional(),
    config: z.record(z.string(), z.unknown()).nullable().optional(),
    data: z.array(askRowSchema).nullable().optional(),
  })
  .nullable();

export const exploreStepSchema = z.object({
  id: z.string(),
  session_id: z.string(),
  parent_step_id: z.string().nullable(),
  question: z.string(),
  status: z.enum(["ok", "error"]),
  message: z.string().nullable(),
  code: z.string().nullable(),
  rows: z.array(askRowSchema),
  rows_hidden: z.boolean().optional(),
  row_count: z.number().nullable(),
  columns: z.array(z.string()),
  chart: formulatorChartSchema,
  explanation: z.string().nullable().optional(),
  refined_goal: z.union([z.record(z.string(), z.unknown()), z.string()]).nullable(),
  tables: z.array(exploreStepTableSchema).optional(),
  part: z.enum(["all", "exploration"]).optional(),
  rows_read: z.number().optional(),
  with_outcome: z.boolean().optional(),
  label: z.string().nullable().optional(),
  df_version: z.string().nullable(),
  started_at: z.string().nullable().optional(),
  duration_ms: z.number().nullable().optional(),
  created_at: z.string(),
  created_by: z.string(),
});

/** One exploratory question and its answer; `parent_step_id` is the step whose result it follows up on. */
export interface ExploreStep {
  id: string;
  session_id: string;
  parent_step_id: string | null;
  question: string;
  status: "ok" | "error";
  message: string | null;
  code: string | null;
  rows: AskRow[];
  rows_hidden?: boolean;
  row_count: number | null;
  columns: string[];
  chart: FormulatorChart | null;
  explanation?: string | null;
  refined_goal: Record<string, unknown> | string | null;
  tables?: ExploreStepTable[];
  /** Step-level summary across `tables`: `"exploration"` if any table was, sum of `rows_read`, and `with_outcome`. */
  part?: "all" | "exploration";
  rows_read?: number;
  with_outcome?: boolean;
  label?: string | null;
  df_version: string | null;
  /** ISO datetime when the ask began (absent/null on older rows). */
  started_at?: string | null;
  /** Total duration in milliseconds (absent/null on older rows). */
  duration_ms?: number | null;
  created_at: string;
  created_by: string;
}

export const exploreSessionDetailSchema = z.object({
  session: exploreSessionSchema,
  steps: z.array(exploreStepSchema),
});

export interface ExploreSessionDetail {
  session: ExploreSession;
  steps: ExploreStep[];
}

export const exploreSessionDataColumnSchema = z.object({
  name: z.string(),
  dtype: z.string().optional().default(""),
  hidden: z.boolean().optional().default(false),
});

export interface ExploreSessionDataColumn {
  name: string;
  dtype: string;
  hidden: boolean;
}

export const exploreSessionDataTableSchema = z.object({
  dataset_version_id: z.string(),
  dataset_name: z.string().optional().default(""),
  table: z.string().optional().default(""),
  row_count: z.number().nullable().optional().default(null),
  part: z.enum(["all", "exploration"]).or(z.string()).optional().default("all"),
  columns: z.array(exploreSessionDataColumnSchema).optional().default([]),
  preview: z.array(askRowSchema).optional().default([]),
  error: z.string().nullable().optional().default(null),
  error_message: z.string().nullable().optional(),
});

export interface ExploreSessionDataTable {
  dataset_version_id: string;
  dataset_name: string;
  table: string;
  row_count: number | null;
  part: "all" | "exploration" | (string & {});
  columns: ExploreSessionDataColumn[];
  preview: AskRow[];
  /** Per-table error code such as `SEALED_IN_SEVERAL` or `DATASET_FILE_MISSING`. */
  error?: string | null;
  error_message?: string | null;
}

export const cancelExploreAskResponseSchema = z.object({
  cancelled: z.boolean(),
});

export interface CancelExploreAskResponse {
  cancelled: boolean;
}

export interface CreateExploreSessionInput {
  title?: string;
  dataset_version_ids?: string[];
}

export interface UpdateExploreSessionInput {
  title?: string;
  dataset_version_ids?: string[];
}

export interface AskExploreInput {
  question: string;
  parent_step_id?: string | null;
  request_id?: string | null;
}

/** Minimum client timeout for slow Explore `/ask` model-gateway runs (must stay >= 180 s). */
export const EXPLORE_ASK_TIMEOUT_MS = 240_000;

const explorePath = (projectId: string) => `${projectPath(projectId)}/explore`;
const sourcesPath = (projectId: string) => `${explorePath(projectId)}/sources`;
const sessionsPath = (projectId: string) => `${explorePath(projectId)}/sessions`;
const sessionPath = (projectId: string, sessionId: string) =>
  `${sessionsPath(projectId)}/${encodeURIComponent(sessionId)}`;

function parseResultData<T>(schema: z.ZodType<T>, result: ApiResult<T>): ApiResult<T> {
  const parsed = schema.safeParse(result.data);
  if (parsed.success) {
    return { ...result, data: parsed.data };
  }
  return result;
}

export const fetchExplore = {
  listSources: async (projectId: string, signal?: AbortSignal): Promise<ApiResult<ExploreSource[]>> => {
    const res = (await apiService.get<ApiResult<ExploreSource[]>>(sourcesPath(projectId), undefined, { signal })).data;
    return parseResultData(z.array(exploreSourceSchema) as z.ZodType<ExploreSource[]>, res);
  },

  listSessions: async (projectId: string, signal?: AbortSignal): Promise<ApiResult<ExploreSession[]>> => {
    const res = (await apiService.get<ApiResult<ExploreSession[]>>(sessionsPath(projectId), undefined, { signal }))
      .data;
    return parseResultData(z.array(exploreSessionSchema) as z.ZodType<ExploreSession[]>, res);
  },

  createSession: async (
    projectId: string,
    input: CreateExploreSessionInput = {},
  ): Promise<ApiResult<ExploreSession>> => {
    const res = (
      await apiService.post<ApiResult<ExploreSession>>(sessionsPath(projectId), {
        ...(input.title ? { title: input.title } : {}),
        ...(input.dataset_version_ids !== undefined ? { dataset_version_ids: input.dataset_version_ids } : {}),
      })
    ).data;
    return parseResultData(exploreSessionSchema as z.ZodType<ExploreSession>, res);
  },

  getSession: async (
    projectId: string,
    sessionId: string,
    signal?: AbortSignal,
  ): Promise<ApiResult<ExploreSessionDetail>> => {
    const res = (
      await apiService.get<ApiResult<ExploreSessionDetail>>(sessionPath(projectId, sessionId), undefined, {
        signal,
      })
    ).data;
    return parseResultData(exploreSessionDetailSchema as z.ZodType<ExploreSessionDetail>, res);
  },

  getSessionData: async (
    projectId: string,
    sessionId: string,
    signal?: AbortSignal,
  ): Promise<ApiResult<ExploreSessionDataTable[]>> => {
    const res = (
      await apiService.get<ApiResult<ExploreSessionDataTable[]>>(
        `${sessionPath(projectId, sessionId)}/data`,
        undefined,
        {
          signal,
        },
      )
    ).data;
    return parseResultData(z.array(exploreSessionDataTableSchema) as z.ZodType<ExploreSessionDataTable[]>, res);
  },

  updateSession: async (
    projectId: string,
    sessionId: string,
    input: UpdateExploreSessionInput,
  ): Promise<ApiResult<ExploreSession>> => {
    const res = (await apiService.patch<ApiResult<ExploreSession>>(sessionPath(projectId, sessionId), input)).data;
    return parseResultData(exploreSessionSchema as z.ZodType<ExploreSession>, res);
  },

  deleteSession: async (projectId: string, sessionId: string): Promise<void> => {
    await apiService.delete(sessionPath(projectId, sessionId));
  },

  /** An explorer failure still comes back as a stored step with status `error`. */
  ask: async (
    projectId: string,
    sessionId: string,
    input: AskExploreInput,
    signal?: AbortSignal,
  ): Promise<ApiResult<ExploreStep>> => {
    const body: { question: string; parent_step_id?: string; request_id?: string } = {
      question: input.question,
    };
    if (input.parent_step_id) body.parent_step_id = input.parent_step_id;
    if (input.request_id) body.request_id = input.request_id;

    const res = (
      await apiService.post<ApiResult<ExploreStep>>(`${sessionPath(projectId, sessionId)}/ask`, body, {
        signal,
        timeout: EXPLORE_ASK_TIMEOUT_MS,
      })
    ).data;
    return parseResultData(exploreStepSchema as z.ZodType<ExploreStep>, res);
  },

  /** Cancels an in-flight `/ask` identified by its client-generated `request_id`. */
  cancelAsk: async (
    projectId: string,
    sessionId: string,
    requestId: string,
  ): Promise<ApiResult<CancelExploreAskResponse>> => {
    const res = (
      await apiService.post<ApiResult<CancelExploreAskResponse>>(
        `${sessionPath(projectId, sessionId)}/ask/${encodeURIComponent(requestId)}/cancel`,
        {},
      )
    ).data;
    return parseResultData(cancelExploreAskResponseSchema as z.ZodType<CancelExploreAskResponse>, res);
  },
};
