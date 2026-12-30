import { z } from "zod";

import type { ApiResult } from "@/types/api";

import apiService from "../core";
import { projectPath } from "../request";
import type { AskRow, FormulatorChart } from "./fetch-data-ask";
import {
  type ExploreAnsweredFrom,
  type ExploreAskScope,
  type PaperAnswerPayload,
  type PaperCitation,
  type PaperSourceSnapshotEntry,
  paperAnswerPayloadSchema,
  paperCitationSchema,
  paperSourceSnapshotEntrySchema,
} from "./fetch-papers";

export const exploreSourceSealSchema = z.object({
  workspace_id: z.string(),
  workspace_name: z.string(),
});

export interface ExploreSourceSeal {
  workspace_id: string;
  workspace_name: string;
}

export type ExploreSourceKind = "raw" | "intake" | "published" | (string & {});
export type ExploreSourceLayout = "file" | "package" | (string & {});

export const exploreSourceResourceSchema = z.object({
  name: z.string(),
  role: z.string().nullable().optional().default(null),
  row_count: z.number().nullable().optional().default(null),
});

export interface ExploreSourceResource {
  name: string;
  role: string | null;
  row_count: number | null;
}

export const exploreSourceSchema = z.object({
  dataset_id: z.string(),
  dataset_name: z.string(),
  version_id: z.string(),
  version_label: z.string(),
  rows: z.number().nullable(),
  columns: z.number(),
  column_names: z.array(z.string()).optional(),
  source_kind: z.string(),
  readable: z.boolean(),
  reason: z.string().nullable(),
  sealed_in: z.array(exploreSourceSealSchema),
  layout: z.string().nullable().optional(),
  resource_count: z.number().int().nonnegative().nullable().optional(),
  resources: z.array(exploreSourceResourceSchema).nullable().optional(),
  combination_confirmed: z.boolean().nullable().optional(),
  combine_status: z.string().nullable().optional(),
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
  columns: number;
  /** Absent on an older API, which sends the count alone. */
  column_names?: string[];
  source_kind: ExploreSourceKind;
  readable: boolean;
  reason: string | null;
  sealed_in: ExploreSourceSeal[];
  /** `"file"` (or absent) for single-table uploads, `"package"` for multi-resource Data Packages. */
  layout?: ExploreSourceLayout | null;
  /** Number of resources in the version (`1` for a single file, or the package's resource count). */
  resource_count?: number | null;
  /** Tabular resources inside a Data Package version; absent/null for plain single-file versions. */
  resources?: ExploreSourceResource[] | null;
  /** False for uncombined multi-file collections until relationships/combination are explicitly configured. */
  combination_confirmed?: boolean | null;
  /** Optional combine status (`"unconfigured"` for new uncombined collections). */
  combine_status?: string | null;
}

export type ExploreSessionTitleSource = "default" | "data" | "auto" | "user";

export const exploreSessionTitleSourceSchema = z.enum(["default", "data", "auto", "user"]);

export const exploreSessionSchema = z.object({
  id: z.string(),
  title: z.string(),
  title_source: exploreSessionTitleSourceSchema.nullable().optional(),
  first_question: z.string().nullable().optional(),
  dataset_names: z.array(z.string()).nullable().optional(),
  created_at: z.string(),
  created_by: z.string(),
  last_activity_at: z.string().nullable(),
  dataset_version_ids: z.array(z.string()),
  dataset_resources: z.record(z.string(), z.array(z.string())).nullable().optional(),
  paper_file_ids: z.array(z.string()).optional(),
  paper_names: z.array(z.string()).nullable().optional(),
  step_count: z.number(),
});

export interface ExploreSession {
  id: string;
  title: string;
  title_source?: ExploreSessionTitleSource | null;
  first_question?: string | null;
  dataset_names?: string[] | null;
  created_at: string;
  created_by: string;
  last_activity_at: string | null;
  dataset_version_ids: string[];
  /** Optional version UUID -> ordered list of selected resource names for multi-table collections. */
  dataset_resources?: Record<string, string[]> | null;
  paper_file_ids?: string[];
  paper_names?: string[] | null;
  step_count: number;
}

export const exploreStepTableSchema = z.object({
  dataset_version_id: z.string(),
  name: z.string(),
  resource_name: z.string().nullable().optional(),
  part: z.enum(["all", "exploration"]),
  rows_read: z.number(),
  with_outcome: z.boolean(),
});

export interface ExploreStepTable {
  dataset_version_id: string;
  name: string;
  resource_name?: string | null;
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
  .passthrough()
  .nullable();

export type ExploreStepKind = "answer" | "report" | "paper_answer";
export type ExploreStepStatus = "ok" | "error" | "running" | "cancelled" | "unsupported";
export type ExploreExplanationStatus = "pending" | "ready" | "failed";
export type ExploreReportProgressType =
  | "route"
  | "retrieve"
  | "verify"
  | "synthesize"
  | "code"
  | "explore"
  | "chart"
  | "summary"
  | "report"
  | "error"
  | (string & {});

export const exploreExplanationStatusSchema = z.enum(["pending", "ready", "failed"]);

export const exploreExplanationCodeLinesSchema = z.tuple([z.number().int(), z.number().int()]);

export const exploreExplanationMethodStepSchema = z.object({
  title: z.string(),
  detail: z.string().optional().default(""),
  formula: z.string().nullable().optional().default(null),
  code_lines: exploreExplanationCodeLinesSchema.nullable().optional().default(null),
});

export interface ExploreExplanationMethodStep {
  title: string;
  detail: string;
  formula: string | null;
  code_lines: [number, number] | null;
}

export const exploreExplanationDetailSchema = z.object({
  language: z.string().optional().default("vi"),
  result: z.string().optional().default(""),
  method: z.array(exploreExplanationMethodStepSchema).optional().default([]),
  why: z.string().optional().default(""),
  meaning: z.string().optional().default(""),
  caveats: z.array(z.string()).optional().default([]),
});

export interface ExploreExplanationDetail {
  language: string;
  result: string;
  method: ExploreExplanationMethodStep[];
  why: string;
  meaning: string;
  caveats: string[];
}

export const exploreChartInsightSchema = z.object({
  title: z.string(),
  takeaways: z.array(z.string()).optional().default([]),
});

export interface ExploreChartInsight {
  title: string;
  takeaways: string[];
}

export type ExploreProgressSourceKind = "dataset" | "paper" | (string & {});

export const exploreProgressSourceSchema = z.object({
  id: z.string().optional().default(""),
  label: z.string(),
  kind: z.enum(["dataset", "paper"]).or(z.string()).optional().default("dataset"),
});

export interface ExploreProgressSource {
  id: string;
  label: string;
  kind: ExploreProgressSourceKind;
}

export const exploreReportProgressSchema = z.object({
  at: z.string().optional().default(""),
  type: z
    .enum(["route", "retrieve", "verify", "synthesize", "code", "explore", "chart", "summary", "report", "error"])
    .or(z.string())
    .optional()
    .default("explore"),
  label: z.string(),
  sources: z.array(exploreProgressSourceSchema).optional(),
});

export interface ExploreReportProgressItem {
  at: string;
  type: ExploreReportProgressType;
  label: string;
  sources?: ExploreProgressSource[];
}

export type ExploreChartSpec = FormulatorChart | Record<string, unknown>;

export const exploreVerificationSchema = z.object({
  status: z.enum(["pass", "blocked", "unverified"]),
  reasons: z.array(z.string()),
  checks: z.array(z.object({ code: z.string(), status: z.string(), reason: z.string().nullable().optional() })),
});
export type ExploreVerification = z.infer<typeof exploreVerificationSchema>;

export const exploreReportMarkdownBlockSchema = z.object({
  type: z.literal("markdown"),
  text: z.string().optional().default(""),
  verification: exploreVerificationSchema.nullable().optional(),
});

export interface ExploreReportMarkdownBlock {
  type: "markdown";
  text: string;
  verification?: ExploreVerification | null;
}

export const exploreReportChartBlockSchema = z.object({
  type: z.literal("chart"),
  verification: exploreVerificationSchema.nullable().optional(),
  evidence: z.record(z.string(), z.unknown()).nullable().optional(),
  chart_id: z.string(),
  title: z.string().optional().default(""),
  chart: z.record(z.string(), z.unknown()).nullable().optional().default(null),
  rows: z.array(askRowSchema).optional().default([]),
  row_count: z.number().nullable().optional().default(null),
  columns: z.array(z.string()).optional().default([]),
  code: z.string().nullable().optional().default(null),
  insight: exploreChartInsightSchema.nullable().optional().default(null),
  explanation_status: exploreExplanationStatusSchema.nullable().optional().default(null),
  explanation_detail: exploreExplanationDetailSchema.nullable().optional().default(null),
});

export interface ExploreReportChartBlock {
  type: "chart";
  verification?: ExploreVerification | null;
  evidence?: Record<string, unknown> | null;
  chart_id: string;
  title: string;
  chart: ExploreChartSpec | null;
  rows: AskRow[];
  row_count: number | null;
  columns: string[];
  code: string | null;
  insight: ExploreChartInsight | null;
  explanation_status?: ExploreExplanationStatus | null;
  explanation_detail?: ExploreExplanationDetail | null;
}

export const exploreReportTableBlockSchema = z.object({
  type: z.literal("table"),
  verification: exploreVerificationSchema.nullable().optional(),
  evidence: z.object({ chart_unavailable: z.boolean().optional() }).passthrough().nullable().optional(),
  title: z.string().optional().default(""),
  rows: z.array(askRowSchema).optional().default([]),
  row_count: z.number().nullable().optional().default(null),
  columns: z.array(z.string()).optional().default([]),
});

export interface ExploreReportTableBlock {
  type: "table";
  verification?: ExploreVerification | null;
  evidence?: { chart_unavailable?: boolean; [key: string]: unknown } | null;
  title: string;
  rows: AskRow[];
  row_count: number | null;
  columns: string[];
}

export const exploreReportBlockSchema = z.discriminatedUnion("type", [
  exploreReportMarkdownBlockSchema,
  exploreReportChartBlockSchema,
  exploreReportTableBlockSchema,
]);

export type ExploreReportBlock = ExploreReportMarkdownBlock | ExploreReportChartBlock | ExploreReportTableBlock;

export const exploreReportSchema = z.object({
  title: z.string().optional().default(""),
  summary: z.string().optional().default(""),
  blocks: z.array(exploreReportBlockSchema).optional().default([]),
});

export interface ExploreReport {
  title: string;
  summary: string;
  blocks: ExploreReportBlock[];
}

export const exploreStepSchema = z.object({
  id: z.string(),
  session_id: z.string(),
  parent_step_id: z.string().nullable().optional().default(null),
  kind: z.enum(["answer", "report", "paper_answer"]).optional().default("answer"),
  question: z.string(),
  status: z.enum(["ok", "error", "running", "cancelled", "unsupported"]),
  outcome: z
    .enum([
      "answered",
      "clarification",
      "insufficient_evidence",
      "permission_denied",
      "execution_error",
      "running",
      "cancelled",
    ])
    .nullable()
    .optional(),
  clarification: z
    .object({ kind: z.string().optional(), question: z.string(), choices: z.array(z.string()) })
    .nullable()
    .optional(),
  verification: exploreVerificationSchema.nullable().optional(),
  provenance: z
    .object({
      selected_sources: z.array(z.record(z.string(), z.unknown())),
      loaded_sources: z.array(z.record(z.string(), z.unknown())),
      used_sources: z.array(z.string()).nullable(),
      execution_source_evidence: z.string(),
      constraints: z.record(z.string(), z.unknown()),
      df_version: z.string().nullable(),
    })
    .nullable()
    .optional(),
  message: z.string().nullable().optional().default(null),
  error_code: z.string().nullable().optional(),
  code: z.string().nullable().optional().default(null),
  rows: z
    .array(askRowSchema)
    .nullable()
    .optional()
    .transform((v) => v ?? []),
  rows_hidden: z
    .boolean()
    .nullable()
    .optional()
    .transform((v) => v ?? undefined),
  row_count: z.number().nullable().optional().default(null),
  columns: z
    .array(z.string())
    .nullable()
    .optional()
    .transform((v) => v ?? []),
  chart: formulatorChartSchema.optional().default(null),
  explanation: z.string().nullable().optional(),
  explanation_status: exploreExplanationStatusSchema.nullable().optional().default(null),
  explanation_detail: exploreExplanationDetailSchema.nullable().optional().default(null),
  refined_goal: z
    .union([z.record(z.string(), z.unknown()), z.string()])
    .nullable()
    .optional()
    .default(null),
  tables: z
    .array(exploreStepTableSchema)
    .nullable()
    .optional()
    .transform((v) => v ?? undefined),
  /** The documents the question consulted for what the columns mean. */
  reference_documents: z
    .array(z.object({ project_file_id: z.string() }))
    .nullable()
    .optional()
    .transform((v) => v ?? undefined),
  part: z
    .enum(["all", "exploration"])
    .nullable()
    .optional()
    .transform((v) => v ?? undefined),
  rows_read: z
    .number()
    .nullable()
    .optional()
    .transform((v) => v ?? undefined),
  with_outcome: z
    .boolean()
    .nullable()
    .optional()
    .transform((v) => v ?? undefined),
  label: z.string().nullable().optional(),
  df_version: z.string().nullable().optional().default(null),
  started_at: z.string().nullable().optional(),
  duration_ms: z.number().nullable().optional(),
  insight: exploreChartInsightSchema.nullable().optional().default(null),
  progress: z
    .array(exploreReportProgressSchema)
    .nullable()
    .optional()
    .transform((v) => v ?? []),
  report: exploreReportSchema.nullable().optional().default(null),
  /** Optional fields populated on `paper_answer` / routed steps (top-level or nested under `payload` / `paper_answer`). */
  answered_from: z.enum(["data", "papers"]).nullable().optional(),
  source_file_ids: z
    .array(z.string())
    .nullable()
    .optional()
    .transform((v) => v ?? undefined),
  source_hashes: z.record(z.string(), z.string()).nullable().optional(),
  sources_snapshot: z
    .array(paperSourceSnapshotEntrySchema)
    .nullable()
    .optional()
    .transform((v) => v ?? undefined),
  snapshot: z.record(z.string(), z.unknown()).nullable().optional(),
  answer: z.string().nullable().optional(),
  citations: z
    .array(paperCitationSchema)
    .nullable()
    .optional()
    .transform((v) => v ?? undefined),
  not_found: z
    .boolean()
    .nullable()
    .optional()
    .transform((v) => v ?? undefined),
  retrieval: z.record(z.string(), z.unknown()).nullable().optional(),
  payload: paperAnswerPayloadSchema.nullable().optional(),
  paper_answer: paperAnswerPayloadSchema.nullable().optional(),
  created_at: z.string(),
  created_by: z.string(),
});

/** One exploratory question and its answer (or multi-chart report); `parent_step_id` is the step it follows up on. */
export interface ExploreStep {
  /** The documents the question consulted for what the columns mean. */
  reference_documents?: Array<{ project_file_id: string }>;
  id: string;
  session_id: string;
  parent_step_id: string | null;
  /** `"answer"` (default when absent on legacy rows), `"report"`, or `"paper_answer"`. */
  kind?: ExploreStepKind;
  question: string;
  status: ExploreStepStatus;
  outcome?:
    | "answered"
    | "clarification"
    | "insufficient_evidence"
    | "permission_denied"
    | "execution_error"
    | "running"
    | "cancelled"
    | null;
  clarification?: { kind?: string; question: string; choices: string[] } | null;
  verification?: ExploreVerification | null;
  provenance?: {
    selected_sources: Record<string, unknown>[];
    loaded_sources: Record<string, unknown>[];
    used_sources: string[] | null;
    execution_source_evidence: string;
    constraints: Record<string, unknown>;
    df_version: string | null;
  } | null;
  message: string | null;
  error_code?: string | null;
  code: string | null;
  rows: AskRow[];
  rows_hidden?: boolean;
  row_count: number | null;
  columns: string[];
  chart: FormulatorChart | null;
  explanation?: string | null;
  /** Background detailed-explanation lifecycle (`"pending" | "ready" | "failed" | null`). */
  explanation_status?: ExploreExplanationStatus | null;
  /** Structured detailed explanation (null until `explanation_status === "ready"`). */
  explanation_detail?: ExploreExplanationDetail | null;
  refined_goal: Record<string, unknown> | string | null;
  tables?: ExploreStepTable[];
  /** Step-level summary across `tables`: `"exploration"` if any table was, sum of `rows_read`, and `with_outcome`. */
  part?: "all" | "exploration";
  rows_read?: number;
  with_outcome?: boolean;
  label?: string | null;
  df_version: string | null;
  /** ISO datetime when the ask or report began (absent/null on older rows). */
  started_at?: string | null;
  /** Total duration in milliseconds (absent/null on older rows). */
  duration_ms?: number | null;
  /** Stored chart insight on answer steps (null until requested via `/insight`). */
  insight?: ExploreChartInsight | null;
  /** Progress items streamed/polled while a report step runs. */
  progress?: ExploreReportProgressItem[];
  /** Built multi-block report on report steps (null while running). */
  report?: ExploreReport | null;
  /** Routing / snapshot / paper-answer fields (top-level or nested under `payload` / `paper_answer`). */
  answered_from?: ExploreAnsweredFrom | null;
  source_file_ids?: string[];
  source_hashes?: Record<string, string> | null;
  sources_snapshot?: PaperSourceSnapshotEntry[];
  snapshot?: Record<string, unknown> | null;
  answer?: string | null;
  citations?: PaperCitation[];
  not_found?: boolean;
  retrieval?: Record<string, unknown> | null;
  payload?: PaperAnswerPayload | null;
  paper_answer?: PaperAnswerPayload | null;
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
  personal: z.boolean().optional(),
});

export interface ExploreSessionDataColumn {
  name: string;
  dtype: string;
  hidden: boolean;
  /** Its personal values are replaced by codes. */
  personal?: boolean;
}

export const exploreSessionDataTableSchema = z.object({
  dataset_version_id: z.string(),
  dataset_name: z.string().optional().default(""),
  table: z.string().optional().default(""),
  resource_name: z.string().nullable().optional(),
  role: z.string().nullable().optional(),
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
  /** Optional resource name when loaded from a Data Package version. */
  resource_name?: string | null;
  /** Optional package resource role (`primary`, `lookup`, `stack`, `aside`). */
  role?: string | null;
  row_count: number | null;
  part: "all" | "exploration" | (string & {});
  columns: ExploreSessionDataColumn[];
  preview: AskRow[];
  /** Per-table error code such as `SEALED_IN_SEVERAL`, `DATASET_FILE_MISSING`, or `PACKAGE_SEALED_UNSUPPORTED`. */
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
  dataset_resources?: Record<string, string[]>;
  paper_file_ids?: string[];
}

export interface UpdateExploreSessionInput {
  title?: string | null;
  dataset_version_ids?: string[];
  dataset_resources?: Record<string, string[]>;
  paper_file_ids?: string[];
}

export interface AskExploreInput {
  reference_document_ids?: string[];
  question: string;
  parent_step_id?: string | null;
  request_id?: string | null;
  scope?: ExploreAskScope;
  clarification_confirmation?: { source_id: string; metric_column: string; confirmed: true };
}

export interface AnalyzeExploreInput {
  reference_document_ids?: string[];
  question: string;
  parent_step_id?: string | null;
  max_steps?: number;
  request_id?: string | null;
  clarification_confirmation?: { source_id: string; metric_column: string; confirmed: true };
}

export interface GenerateExploreInsightInput {
  chart_id?: string | null;
}

export interface ExplainExploreStepInput {
  chart_id?: string | null;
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

export interface ExploreSuggestionItem {
  text: string;
  scope?: ExploreAnsweredFrom | null;
}

/** Tolerantly parses `GET /explore/sessions/{s}/suggestions` (`string[]`, `{ suggestions: [...] }`, or `{ items: [...] }`). */
export function parseExploreSuggestions(raw: unknown): ExploreSuggestionItem[] {
  let list: unknown[] = [];
  if (Array.isArray(raw)) {
    list = raw;
  } else if (raw && typeof raw === "object") {
    const rec = raw as Record<string, unknown>;
    if (Array.isArray(rec.suggestions)) list = rec.suggestions;
    else if (Array.isArray(rec.items)) list = rec.items;
    else if (Array.isArray(rec.questions)) list = rec.questions;
  }

  const seen = new Set<string>();
  const out: ExploreSuggestionItem[] = [];
  for (const item of list) {
    let text = "";
    let scope: ExploreAnsweredFrom | null = null;
    if (typeof item === "string") {
      text = item.trim();
    } else if (item && typeof item === "object") {
      const obj = item as Record<string, unknown>;
      const rawText = obj.text ?? obj.question ?? obj.prompt;
      if (typeof rawText === "string") text = rawText.trim();
      if (obj.scope === "data" || obj.scope === "papers") scope = obj.scope;
      else if (obj.source === "data" || obj.source === "papers") scope = obj.source;
    }
    if (!text) continue;
    const key = text.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ text, scope });
  }
  return out;
}

export const fetchExplore = {
  classifyIntent: async (projectId: string, question: string, scope: "data" | "papers") => {
    const response = await apiService.post<ApiResult<unknown>>(`${explorePath(projectId)}/intent`, { question, scope });
    return z
      .object({ intent: z.enum(["answer", "report", "report_unavailable", "clarify"]), reason: z.string() })
      .parse(response.data.data);
  },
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
        ...(input.dataset_resources !== undefined ? { dataset_resources: input.dataset_resources } : {}),
        ...(input.paper_file_ids !== undefined ? { paper_file_ids: input.paper_file_ids } : {}),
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

  /** Requests async title regeneration (`POST /sessions/{id}/title/regenerate`, 202; 409 TITLE_IS_USER). */
  regenerateSessionTitle: async (
    projectId: string,
    sessionId: string,
    signal?: AbortSignal,
  ): Promise<ApiResult<ExploreSession | null>> => {
    const raw = (
      await apiService.post<ApiResult<unknown>>(`${sessionPath(projectId, sessionId)}/title/regenerate`, {}, { signal })
    ).data;
    if (!raw || typeof raw !== "object") {
      return { success: true, message: "", data: null, meta: { request_id: "", pagination: null } };
    }
    const parsed = exploreSessionSchema.safeParse(raw.data);
    return {
      ...raw,
      data: parsed.success ? (parsed.data as ExploreSession) : null,
    };
  },

  /** An explorer failure still comes back as a stored step with status `error`. */
  ask: async (
    projectId: string,
    sessionId: string,
    input: AskExploreInput,
    signal?: AbortSignal,
  ): Promise<ApiResult<ExploreStep>> => {
    const body: AskExploreInput = {
      question: input.question,
    };
    if (input.reference_document_ids?.length) body.reference_document_ids = input.reference_document_ids;
    if (input.parent_step_id) body.parent_step_id = input.parent_step_id;
    if (input.request_id) body.request_id = input.request_id;
    if (input.scope) body.scope = input.scope;
    if (input.clarification_confirmation) body.clarification_confirmation = input.clarification_confirmation;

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

  /** Starts a background multi-chart report (`POST /sessions/{id}/analyze`), returning 202 with a running step. */
  analyze: async (
    projectId: string,
    sessionId: string,
    input: AnalyzeExploreInput,
    signal?: AbortSignal,
  ): Promise<ApiResult<ExploreStep>> => {
    const body: AnalyzeExploreInput = {
      question: input.question,
    };
    if (input.reference_document_ids?.length) body.reference_document_ids = input.reference_document_ids;
    if (input.parent_step_id) body.parent_step_id = input.parent_step_id;
    if (typeof input.max_steps === "number") body.max_steps = input.max_steps;
    if (input.request_id) body.request_id = input.request_id;
    if (input.clarification_confirmation) body.clarification_confirmation = input.clarification_confirmation;

    const res = (
      await apiService.post<ApiResult<ExploreStep>>(`${sessionPath(projectId, sessionId)}/analyze`, body, { signal })
    ).data;
    return parseResultData(exploreStepSchema as z.ZodType<ExploreStep>, res);
  },

  /** Polls a single step (`GET /sessions/{id}/steps/{step_id}`), used while a report step is running. */
  getStep: async (
    projectId: string,
    sessionId: string,
    stepId: string,
    signal?: AbortSignal,
  ): Promise<ApiResult<ExploreStep>> => {
    const res = (
      await apiService.get<ApiResult<ExploreStep>>(
        `${sessionPath(projectId, sessionId)}/steps/${encodeURIComponent(stepId)}`,
        undefined,
        { signal },
      )
    ).data;
    return parseResultData(exploreStepSchema as z.ZodType<ExploreStep>, res);
  },

  /** Cancels a running report step (`POST /sessions/{id}/steps/{step_id}/cancel`). */
  cancelStep: async (
    projectId: string,
    sessionId: string,
    stepId: string,
  ): Promise<ApiResult<CancelExploreAskResponse>> => {
    const res = (
      await apiService.post<ApiResult<CancelExploreAskResponse>>(
        `${sessionPath(projectId, sessionId)}/steps/${encodeURIComponent(stepId)}/cancel`,
        {},
      )
    ).data;
    return parseResultData(cancelExploreAskResponseSchema as z.ZodType<CancelExploreAskResponse>, res);
  },

  /** Generates or fetches a stored chart insight (`POST /sessions/{id}/steps/{step_id}/insight`). */
  generateInsight: async (
    projectId: string,
    sessionId: string,
    stepId: string,
    input: GenerateExploreInsightInput = {},
    signal?: AbortSignal,
  ): Promise<ApiResult<ExploreChartInsight>> => {
    const body: { chart_id?: string } = {};
    if (input.chart_id) body.chart_id = input.chart_id;
    const res = (
      await apiService.post<ApiResult<ExploreChartInsight>>(
        `${sessionPath(projectId, sessionId)}/steps/${encodeURIComponent(stepId)}/insight`,
        body,
        { signal },
      )
    ).data;
    return parseResultData(exploreChartInsightSchema as z.ZodType<ExploreChartInsight>, res);
  },

  /** Fetches 3–4 starter question suggestions from checked dataset schemas and paper profiles. */
  getSuggestions: async (
    projectId: string,
    sessionId: string,
    signal?: AbortSignal,
  ): Promise<ApiResult<ExploreSuggestionItem[]>> => {
    const res = (
      await apiService.get<ApiResult<unknown>>(`${sessionPath(projectId, sessionId)}/suggestions`, undefined, {
        signal,
      })
    ).data;
    return { ...res, data: parseExploreSuggestions(res.data) };
  },

  /** Triggers or rewrites a step's detailed explanation (`POST /sessions/{id}/steps/{step_id}/explain`). */
  explainStep: async (
    projectId: string,
    sessionId: string,
    stepId: string,
    input: ExplainExploreStepInput = {},
    signal?: AbortSignal,
  ): Promise<ApiResult<ExploreStep>> => {
    const body: { chart_id?: string } = {};
    if (input.chart_id) body.chart_id = input.chart_id;
    const res = (
      await apiService.post<ApiResult<ExploreStep>>(
        `${sessionPath(projectId, sessionId)}/steps/${encodeURIComponent(stepId)}/explain`,
        body,
        { signal },
      )
    ).data;
    return parseResultData(exploreStepSchema as z.ZodType<ExploreStep>, res);
  },
};
