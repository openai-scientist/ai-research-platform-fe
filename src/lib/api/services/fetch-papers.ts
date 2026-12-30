import { z } from "zod";

import type { ApiResult } from "@/types/api";

import { getApiBaseUrl } from "../config";
import apiService from "../core";
import { projectPath } from "../request";
import { type DocumentClassification, parseDocumentClassification } from "./fetch-project-files";

export type PaperIndexStatus =
  | "queued"
  | "parsing"
  | "embedding"
  | "searchable"
  | "profiling"
  | "ready"
  | "failed"
  | "deleting"
  | (string & {});

export const paperIndexStatusSchema = z
  .enum(["queued", "parsing", "embedding", "searchable", "profiling", "ready", "failed", "deleting"])
  .or(z.string())
  .default("queued");

/** `[x0, y0, x1, y1]` in PDF points with top-left origin. */
export type PaperBbox = [number, number, number, number];

/** Bounding box with optional 1-based PDF page number (from backend 5-tuple `[page, x0, y0, x1, y1]`). */
export interface PaperPositionedBbox {
  page: number | null;
  rect: PaperBbox;
}

export type PaperCitationSupport = "strong" | "weak";
export type ExploreAnsweredFrom = "data" | "papers";

function toNullableNumber(raw: unknown): unknown {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === "string") {
    const trimmed = raw.trim();
    if (!trimmed) return null;
    const parsed = Number(trimmed);
    return Number.isFinite(parsed) ? parsed : raw;
  }
  if (typeof raw === "number") {
    return Number.isFinite(raw) ? raw : raw;
  }
  return raw;
}

const nullableFiniteNumberSchema = z.preprocess(toNullableNumber, z.number().finite().nullable());
const nullableIntSchema = z.preprocess(toNullableNumber, z.number().int().nullable());
const nullableNonNegativeIntSchema = z.preprocess(toNullableNumber, z.number().int().nonnegative().nullable());
const nullablePositiveIntSchema = z.preprocess(toNullableNumber, z.number().int().positive().nullable());
const nullablePositiveNumberSchema = z.preprocess(toNullableNumber, z.number().positive().nullable());

export function normalizeSinglePositionedBbox(raw: unknown): PaperPositionedBbox | null {
  if (raw === null || raw === undefined) return null;

  if (Array.isArray(raw)) {
    const nums = raw.map((value) => (typeof value === "number" ? value : Number(value)));
    if (nums.every((n) => Number.isFinite(n))) {
      // Standard 4-tuple [x0, y0, x1, y1]
      if (nums.length === 4) {
        return { page: null, rect: [nums[0], nums[1], nums[2], nums[3]] };
      }
      // Backend contract 5-tuple [page, x0, y0, x1, y1] (1-based page, top-left PDF points)
      if (nums.length === 5) {
        const page = nums[0] >= 1 ? Math.trunc(nums[0]) : null;
        return { page, rect: [nums[1], nums[2], nums[3], nums[4]] };
      }
    }
    return null;
  }

  if (typeof raw === "object") {
    const obj = raw as Record<string, unknown>;
    if ("rect" in obj && Array.isArray(obj.rect)) {
      const inner = normalizeSinglePositionedBbox(obj.rect);
      if (!inner) return null;
      const rawPage = obj.page === null || obj.page === undefined ? Number.NaN : Number(obj.page);
      const page = Number.isFinite(rawPage) && rawPage >= 1 ? Math.trunc(rawPage) : inner.page;
      return { page, rect: inner.rect };
    }
    const x0 = Number(obj.x0 ?? obj.left);
    const y0 = Number(obj.y0 ?? obj.top);
    const x1 = Number(obj.x1 ?? obj.right);
    const y1 = Number(obj.y1 ?? obj.bottom);
    if ([x0, y0, x1, y1].every((n) => Number.isFinite(n))) {
      const rawPage = obj.page === null || obj.page === undefined ? Number.NaN : Number(obj.page);
      const page = Number.isFinite(rawPage) && rawPage >= 1 ? Math.trunc(rawPage) : null;
      return { page, rect: [x0, y0, x1, y1] };
    }
  }

  return null;
}

export function normalizeBboxInput(raw: unknown): PaperBbox | null {
  if (raw === null || raw === undefined) return null;
  if (Array.isArray(raw) && raw.length > 0 && (Array.isArray(raw[0]) || typeof raw[0] === "object")) {
    return normalizeSinglePositionedBbox(raw[0])?.rect ?? null;
  }
  return normalizeSinglePositionedBbox(raw)?.rect ?? null;
}

export function normalizePositionedBboxesInput(raw: unknown): PaperPositionedBbox[] {
  if (raw === null || raw === undefined) return [];
  if (Array.isArray(raw)) {
    const single = normalizeSinglePositionedBbox(raw);
    if (single) return [single];
    const out: PaperPositionedBbox[] = [];
    for (const entry of raw) {
      const item = normalizeSinglePositionedBbox(entry);
      if (item) out.push(item);
    }
    return out;
  }
  const single = normalizeSinglePositionedBbox(raw);
  return single ? [single] : [];
}

const bboxTupleSchema = z.tuple([z.number(), z.number(), z.number(), z.number()]);

export const paperBboxSchema: z.ZodType<PaperBbox | null> = z.preprocess(
  (raw) => normalizeBboxInput(raw),
  bboxTupleSchema.nullable(),
);

export const paperPositionedBboxSchema: z.ZodType<PaperPositionedBbox> = z.object({
  page: z.number().int().positive().nullable(),
  rect: bboxTupleSchema,
});

export const paperPositionedBboxesSchema: z.ZodType<PaperPositionedBbox[]> = z.preprocess(
  (raw) => normalizePositionedBboxesInput(raw),
  z.array(paperPositionedBboxSchema),
);

export const paperBboxesSchema: z.ZodType<PaperBbox[]> = z.preprocess(
  (raw) => normalizePositionedBboxesInput(raw).map((entry) => entry.rect),
  z.array(bboxTupleSchema),
);

export const paperProfilePreviewSchema = z
  .object({
    title: z.string().nullable().optional().default(null),
    authors: z.array(z.string()).optional().default([]),
    year: nullableIntSchema.optional().default(null),
    field: z.string().nullable().optional().default(null),
    topics: z.array(z.string()).optional().default([]),
    paper_type: z.string().nullable().optional().default(null),
    summary: z.string().nullable().optional().default(null),
  })
  .passthrough();

export interface PaperProfilePreview {
  title: string | null;
  authors: string[];
  year: number | null;
  field: string | null;
  topics: string[];
  paper_type: string | null;
  summary: string | null;
}

export const paperProfileKeyFindingSchema = z
  .object({
    text: z.string(),
    page: nullablePositiveIntSchema.optional().default(null),
    chunk_id: z.string().nullable().optional().default(null),
  })
  .passthrough();

export interface PaperProfileKeyFinding {
  text: string;
  page: number | null;
  chunk_id: string | null;
}

export const paperProfileStyleSchema = z
  .object({
    tone: z.string().nullable().optional().default(null),
    math_density: z.string().nullable().optional().default(null),
    evidence: z.string().nullable().optional().default(null),
  })
  .passthrough();

export interface PaperProfileStyle {
  tone: string | null;
  math_density: string | null;
  evidence: string | null;
}

export const paperProfileSchema = z
  .object({
    title: z.string().nullable().optional().default(null),
    authors: z.array(z.string()).optional().default([]),
    year: nullableIntSchema.optional().default(null),
    field: z.string().nullable().optional().default(null),
    topics: z.array(z.string()).optional().default([]),
    paper_type: z.string().nullable().optional().default(null),
    research_questions: z.array(z.string()).optional().default([]),
    methods: z.array(z.string()).optional().default([]),
    datasets: z.array(z.string()).optional().default([]),
    key_findings: z.array(paperProfileKeyFindingSchema).optional().default([]),
    limitations: z.array(z.string()).optional().default([]),
    style: paperProfileStyleSchema.nullable().optional().default(null),
    summary: z.string().nullable().optional().default(null),
    keywords: z.array(z.string()).optional().default([]),
  })
  .passthrough();

export interface PaperProfile {
  title: string | null;
  authors: string[];
  year: number | null;
  field: string | null;
  topics: string[];
  paper_type: string | null;
  research_questions: string[];
  methods: string[];
  datasets: string[];
  key_findings: PaperProfileKeyFinding[];
  limitations: string[];
  style: PaperProfileStyle | null;
  summary: string | null;
  keywords: string[];
}

export interface PaperProfileRecord {
  project_file_id: string | null;
  profile: PaperProfile;
  edited_by: string | null;
  updated_at: string | null;
  model: string | null;
  prompt_version: string | null;
}

export interface UpdatePaperProfileInput {
  title?: string | null;
  authors?: string[];
  year?: number | null;
  field?: string | null;
  topics?: string[];
  paper_type?: string | null;
  research_questions?: string[];
  methods?: string[];
  datasets?: string[];
  key_findings?: Array<{ text: string; page?: number | null; chunk_id?: string | null }>;
  limitations?: string[];
  summary?: string | null;
  keywords?: string[];
}

/** Tolerantly parses `GET`/`PATCH /projects/{p}/papers/{id}/profile` (either wrapped `{ profile, edited_by, ... }` or flat profile). */
export function parsePaperProfileRecord(raw: unknown): PaperProfileRecord | null {
  if (!raw || typeof raw !== "object") return null;
  const record = raw as Record<string, unknown>;
  const nested = record.profile && typeof record.profile === "object" ? record.profile : record;
  const parsed = paperProfileSchema.safeParse(nested);
  if (!parsed.success) return null;
  return {
    project_file_id: typeof record.project_file_id === "string" ? record.project_file_id : null,
    profile: parsed.data as PaperProfile,
    edited_by: typeof record.edited_by === "string" ? record.edited_by : null,
    updated_at: typeof record.updated_at === "string" ? record.updated_at : null,
    model: typeof record.model === "string" ? record.model : null,
    prompt_version: typeof record.prompt_version === "string" ? record.prompt_version : null,
  };
}

export const paperIndexItemSchema = z
  .object({
    id: z.string().optional(),
    project_id: z.string().optional().default(""),
    project_file_id: z.string(),
    document_type: z.enum(["paper", "document"]).optional(),
    filename: z.string().nullable().optional().default(null),
    title: z.string().nullable().optional().default(null),
    display_name: z.string().nullable().optional(),
    name_suggestion: z
      .object({ status: z.string(), name: z.string().nullable().optional() })
      .passthrough()
      .nullable()
      .optional(),
    doi: z.string().nullable().optional().default(null),
    sha256: z.string().nullable().optional().default(null),
    pipeline_version: z.string().nullable().optional().default(null),
    ragflow_dataset_id: z.string().nullable().optional().default(null),
    ragflow_document_id: z.string().nullable().optional().default(null),
    status: paperIndexStatusSchema.optional().default("queued"),
    progress: nullableFiniteNumberSchema.optional().default(null),
    error: z.string().nullable().optional().default(null),
    profile_error: z.string().nullable().optional().default(null),
    chunk_count: nullableNonNegativeIntSchema.optional().default(null),
    profile_preview: paperProfilePreviewSchema.nullable().optional().default(null),
    profile: paperProfilePreviewSchema.nullable().optional(),
    classification: z.unknown().optional(),
    indexed_at: z.string().nullable().optional().default(null),
    created_at: z.string().nullable().optional().default(null),
    updated_at: z.string().nullable().optional().default(null),
  })
  .passthrough()
  .transform((item) => {
    const preview = item.profile_preview ?? item.profile ?? null;
    const classification =
      item.classification === undefined ? undefined : parseDocumentClassification(item.classification);
    return {
      ...item,
      id: item.id ?? item.project_file_id,
      title: item.title ?? preview?.title ?? null,
      profile_preview: preview,
      ...(classification !== undefined ? { classification } : {}),
    };
  });

export interface PaperIndexItem {
  id: string;
  project_id: string;
  project_file_id: string;
  document_type?: "paper" | "document";
  filename: string | null;
  /** The name it was uploaded with, when it was renamed since. */
  uploaded_filename?: string | null;
  title: string | null;
  display_name?: string | null;
  name_suggestion?: { status: string; name?: string | null } | null;
  doi: string | null;
  sha256: string | null;
  pipeline_version?: string | null;
  ragflow_dataset_id?: string | null;
  ragflow_document_id?: string | null;
  status: PaperIndexStatus;
  /** Either a 0..1 fraction or 0..100 percentage; normalized via `formatPaperProgress`. */
  progress: number | null;
  error: string | null;
  profile_error?: string | null;
  chunk_count: number | null;
  profile_preview?: PaperProfilePreview | null;
  /** Optional document classification state when provided by backend. */
  classification?: DocumentClassification | null;
  indexed_at: string | null;
  created_at: string | null;
  updated_at: string | null;
}

export const paperCitationSchema = z
  .object({
    n: z.coerce.number().int().positive(),
    project_file_id: z.string(),
    filename: z.string().nullable().optional().default(null),
    title: z.string().nullable().optional().default(null),
    paper: z.string().nullable().optional().default(null),
    page: nullablePositiveIntSchema.optional().default(null),
    bbox: paperBboxSchema.optional().default(null),
    bboxes: paperPositionedBboxesSchema.optional().default([]),
    page_width: nullablePositiveNumberSchema.optional().default(null),
    page_height: nullablePositiveNumberSchema.optional().default(null),
    quote: z
      .string()
      .nullable()
      .optional()
      .transform((v) => v ?? ""),
    chunk_id: z.string().nullable().optional().default(null),
    score: nullableFiniteNumberSchema.optional().default(null),
    support: z.enum(["strong", "weak"]).nullable().optional().default(null),
    section_heading: z.string().nullable().optional().default(null),
    locator: z
      .discriminatedUnion("type", [
        z.object({ type: z.literal("row"), row: z.number(), sheet: z.string().optional() }),
        z.object({ type: z.literal("section"), headings: z.array(z.string()), chunk_index: z.number() }),
        z.object({ type: z.literal("page"), page: z.number() }),
      ])
      .nullable()
      .optional(),
    authors: z
      .array(z.string())
      .nullable()
      .optional()
      .transform((items) => (items ? items.map((a) => a.trim()).filter(Boolean) : [])),
    confirmed: z.boolean().optional().default(false),
    evidence_id: z.string().nullable().optional().default(null),
  })
  .passthrough()
  .transform((citation) => {
    let positionedBboxes: PaperPositionedBbox[] = citation.bboxes;
    if (positionedBboxes.length === 0 && citation.bbox) {
      positionedBboxes = [{ page: citation.page, rect: citation.bbox }];
    }
    const bboxes = positionedBboxes.map((entry) => entry.rect);
    return {
      ...citation,
      bbox: citation.bbox ?? bboxes[0] ?? null,
      bboxes,
      positioned_bboxes: positionedBboxes,
    };
  });

export interface PaperCitation {
  n: number;
  project_file_id: string;
  filename: string | null;
  title: string | null;
  paper: string | null;
  page: number | null;
  bbox: PaperBbox | null;
  bboxes?: PaperBbox[];
  positioned_bboxes?: PaperPositionedBbox[];
  page_width?: number | null;
  page_height?: number | null;
  quote: string;
  chunk_id: string | null;
  score: number | null;
  support?: PaperCitationSupport | null;
  section_heading?: string | null;
  locator?:
    | { type: "row"; row: number; sheet?: string }
    | { type: "section"; headings: string[]; chunk_index: number }
    | { type: "page"; page: number }
    | null;
  authors?: string[];
  confirmed: boolean;
  evidence_id: string | null;
}

export const paperSourceSnapshotEntrySchema = z
  .object({
    project_file_id: z.string(),
    sha256: z.string().nullable().optional().default(null),
    pipeline_version: z.string().nullable().optional().default(null),
    filename: z.string().nullable().optional().default(null),
    title: z.string().nullable().optional().default(null),
  })
  .passthrough();

export interface PaperSourceSnapshotEntry {
  project_file_id: string;
  sha256: string | null;
  pipeline_version: string | null;
  filename: string | null;
  title: string | null;
}

export const paperAnswerPayloadSchema = z
  .object({
    answer: z.string().optional().default(""),
    citations: z.array(paperCitationSchema).optional().default([]),
    not_found: z.boolean().optional().default(false),
    clarification: z.boolean().optional(),
    answered_from: z.enum(["data", "papers"]).nullable().optional().default(null),
    source_file_ids: z.array(z.string()).optional(),
    source_hashes: z.record(z.string(), z.string()).nullable().optional(),
    sources_snapshot: z.array(paperSourceSnapshotEntrySchema).optional(),
    snapshot: z.record(z.string(), z.unknown()).nullable().optional(),
    retrieval: z.record(z.string(), z.unknown()).nullable().optional().default(null),
  })
  .passthrough();

export interface PaperAnswerPayload {
  answer: string;
  citations: PaperCitation[];
  not_found: boolean;
  clarification?: boolean;
  answered_from?: ExploreAnsweredFrom | null;
  source_file_ids?: string[];
  source_hashes?: Record<string, string> | null;
  sources_snapshot?: PaperSourceSnapshotEntry[];
  snapshot?: Record<string, unknown> | null;
  retrieval: Record<string, unknown> | null;
}

export const paperEvidenceSchema = z
  .object({
    id: z.string(),
    project_id: z.string().optional().default(""),
    step_id: z.string(),
    n: z.coerce.number().int().positive(),
    project_file_id: z.string(),
    sha256: z.string().nullable().optional().default(null),
    page: nullablePositiveIntSchema.optional().default(null),
    bbox: paperBboxSchema.optional().default(null),
    bboxes: paperBboxesSchema.optional().default([]),
    quote: z.string().optional().default(""),
    confirmed_by: z.string().nullable().optional().default(null),
    confirmed_at: z.string().nullable().optional().default(null),
  })
  .passthrough();

export interface PaperEvidenceItem {
  id: string;
  project_id: string;
  step_id: string;
  n: number;
  project_file_id: string;
  sha256: string | null;
  page: number | null;
  bbox: PaperBbox | null;
  bboxes?: PaperBbox[];
  quote: string;
  confirmed_by: string | null;
  confirmed_at: string | null;
}

export interface PapersListResponse {
  enabled: boolean;
  items: PaperIndexItem[];
}

export const papersListResponseSchema = z
  .object({
    enabled: z.boolean().optional().default(true),
    items: z.array(paperIndexItemSchema).optional().default([]),
  })
  .passthrough();

export type ExploreAskScope = "auto" | "data" | "papers";

export interface IndexPaperInput {
  project_file_id: string;
}

const papersPath = (projectId: string) => `${projectPath(projectId)}/papers`;
const paperItemPath = (projectId: string, projectFileId: string) =>
  `${papersPath(projectId)}/${encodeURIComponent(projectFileId)}`;
const paperProfilePath = (projectId: string, projectFileId: string) =>
  `${paperItemPath(projectId, projectFileId)}/profile`;
const confirmCitationPath = (projectId: string, sessionId: string, stepId: string, n: number) =>
  `${projectPath(projectId)}/explore/sessions/${encodeURIComponent(sessionId)}/steps/${encodeURIComponent(stepId)}/citations/${encodeURIComponent(String(n))}/confirm`;

/** Same-origin URL for inline PDF streaming via Next.js `/api/v1/*` rewrite. */
export function getProjectFileContentUrl(projectId: string, fileId: string): string {
  return `${getApiBaseUrl()}${projectPath(projectId)}/files/${encodeURIComponent(fileId)}/content`;
}

function parseResultData<T>(schema: z.ZodType<T>, result: ApiResult<T>): ApiResult<T> {
  const parsed = schema.safeParse(result.data);
  if (parsed.success) {
    return { ...result, data: parsed.data };
  }
  return result;
}

/**
 * Tolerantly parses `GET /projects/{p}/papers` data:
 * - Primary backend shape: `{ enabled: boolean, items: PaperIndexItem[] }`
 * - Also tolerates bare `PaperIndexItem[]` arrays or `{ papers: [...] }`
 */
export function parsePapersListResponse(raw: unknown): PapersListResponse {
  if (Array.isArray(raw)) {
    const parsed = z.array(paperIndexItemSchema).safeParse(raw);
    return {
      enabled: true,
      items: parsed.success ? (parsed.data as PaperIndexItem[]) : [],
    };
  }

  if (raw && typeof raw === "object") {
    const record = raw as Record<string, unknown>;
    const enabled = typeof record.enabled === "boolean" ? record.enabled : true;
    let rawItems: unknown[] = [];
    if (Array.isArray(record.items)) {
      rawItems = record.items;
    } else if (Array.isArray(record.papers)) {
      rawItems = record.papers;
    }
    const parsed = z.array(paperIndexItemSchema).safeParse(rawItems);
    return {
      enabled,
      items: parsed.success ? (parsed.data as PaperIndexItem[]) : [],
    };
  }

  return { enabled: false, items: [] };
}

export const fetchPapers = {
  /** Lists indexed papers and feature enabled flag (`GET /projects/{p}/papers` -> `{ enabled, items }`). */
  list: async (projectId: string, signal?: AbortSignal): Promise<ApiResult<PapersListResponse>> => {
    const res = (await apiService.get<ApiResult<unknown>>(papersPath(projectId), undefined, { signal })).data;
    return { ...res, data: parsePapersListResponse(res.data) };
  },

  /** Starts indexing a project file (`POST /projects/{p}/papers`; 202 parsing, 409 UNSUPPORTED_KIND | LEGAL_HOLD | ALREADY_INDEXED). */
  index: async (projectId: string, input: IndexPaperInput): Promise<ApiResult<PaperIndexItem>> => {
    const res = (await apiService.post<ApiResult<PaperIndexItem>>(papersPath(projectId), input)).data;
    return parseResultData(paperIndexItemSchema as z.ZodType<PaperIndexItem>, res);
  },

  /** Retries parsing an indexed paper (`POST /projects/{p}/papers/{id}/reindex`). */
  reindex: async (projectId: string, paperId: string): Promise<ApiResult<PaperIndexItem>> => {
    const res = (await apiService.post<ApiResult<PaperIndexItem>>(`${paperItemPath(projectId, paperId)}/reindex`, {}))
      .data;
    return parseResultData(paperIndexItemSchema as z.ZodType<PaperIndexItem>, res);
  },

  /** Removes a paper from the index without deleting the underlying project file (`DELETE /projects/{p}/papers/{id}`; 409 PAPER_HAS_EVIDENCE). */
  remove: async (projectId: string, paperId: string): Promise<void> => {
    await apiService.delete(paperItemPath(projectId, paperId));
  },

  /** Fetches the structured research profile for a paper (`GET /projects/{p}/papers/{id}/profile`). */
  getProfile: async (
    projectId: string,
    paperId: string,
    signal?: AbortSignal,
  ): Promise<ApiResult<PaperProfileRecord | null>> => {
    const res = (await apiService.get<ApiResult<unknown>>(paperProfilePath(projectId, paperId), undefined, { signal }))
      .data;
    return { ...res, data: parsePaperProfileRecord(res.data) };
  },

  /** Updates user-edited fields on a paper's research profile (`PATCH /projects/{p}/papers/{id}/profile`). */
  updateProfile: async (
    projectId: string,
    paperId: string,
    input: UpdatePaperProfileInput,
  ): Promise<ApiResult<PaperProfileRecord | null>> => {
    const res = (await apiService.patch<ApiResult<unknown>>(paperProfilePath(projectId, paperId), input)).data;
    return { ...res, data: parsePaperProfileRecord(res.data) };
  },

  /** Confirms citation `[n]` on a `paper_answer` step as immutable project evidence. */
  confirmCitation: async (
    projectId: string,
    sessionId: string,
    stepId: string,
    n: number,
  ): Promise<ApiResult<PaperEvidenceItem>> => {
    const res = (
      await apiService.post<ApiResult<PaperEvidenceItem>>(confirmCitationPath(projectId, sessionId, stepId, n), {})
    ).data;
    return parseResultData(paperEvidenceSchema as z.ZodType<PaperEvidenceItem>, res);
  },
};
