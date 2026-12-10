import { z } from "zod";

import type { ApiResult } from "@/types/api";

import { getApiBaseUrl } from "../config";
import apiService from "../core";
import { projectPath } from "../request";

export type PaperIndexStatus = "queued" | "parsing" | "ready" | "failed" | "deleting" | (string & {});

export const paperIndexStatusSchema = z
  .enum(["queued", "parsing", "ready", "failed", "deleting"])
  .or(z.string())
  .default("queued");

/** `[x0, y0, x1, y1]` in PDF points with top-left origin (as normalized from RagFlow positions). */
export type PaperBbox = [number, number, number, number];

function normalizeBboxInput(raw: unknown): PaperBbox | null | undefined {
  if (raw === null || raw === undefined) return null;

  if (Array.isArray(raw)) {
    const nums = raw.map((value) => (typeof value === "number" ? value : Number(value)));
    if (nums.every((n) => Number.isFinite(n))) {
      // Standard [x0, y0, x1, y1]
      if (nums.length === 4) {
        return [nums[0], nums[1], nums[2], nums[3]];
      }
      // RagFlow raw 5-tuple [page, x0, x1, y0, y1]
      if (nums.length === 5) {
        return [nums[1], nums[3], nums[2], nums[4]];
      }
    }
    // Nested RagFlow positions [[page, x0, x1, y0, y1]] -> take first box
    if (raw.length > 0 && Array.isArray(raw[0])) {
      return normalizeBboxInput(raw[0]);
    }
    return null;
  }

  if (typeof raw === "object") {
    const obj = raw as Record<string, unknown>;
    const x0 = Number(obj.x0 ?? obj.left);
    const y0 = Number(obj.y0 ?? obj.top);
    const x1 = Number(obj.x1 ?? obj.right);
    const y1 = Number(obj.y1 ?? obj.bottom);
    if ([x0, y0, x1, y1].every((n) => Number.isFinite(n))) {
      return [x0, y0, x1, y1];
    }
  }

  return null;
}

export const paperBboxSchema: z.ZodType<PaperBbox | null> = z.preprocess(
  (raw) => normalizeBboxInput(raw),
  z.tuple([z.number(), z.number(), z.number(), z.number()]).nullable(),
);

export const paperIndexItemSchema = z
  .object({
    id: z.string().optional(),
    project_id: z.string().optional().default(""),
    project_file_id: z.string(),
    filename: z.string().nullable().optional().default(null),
    title: z.string().nullable().optional().default(null),
    doi: z.string().nullable().optional().default(null),
    sha256: z.string().nullable().optional().default(null),
    ragflow_dataset_id: z.string().nullable().optional().default(null),
    ragflow_document_id: z.string().nullable().optional().default(null),
    status: paperIndexStatusSchema.optional().default("queued"),
    progress: z.coerce.number().nullable().optional().default(null),
    error: z.string().nullable().optional().default(null),
    chunk_count: z.coerce.number().int().nonnegative().nullable().optional().default(null),
    indexed_at: z.string().nullable().optional().default(null),
    created_at: z.string().nullable().optional().default(null),
    updated_at: z.string().nullable().optional().default(null),
  })
  .passthrough()
  .transform((item) => ({
    ...item,
    id: item.id ?? item.project_file_id,
  }));

export interface PaperIndexItem {
  id: string;
  project_id: string;
  project_file_id: string;
  filename: string | null;
  title: string | null;
  doi: string | null;
  sha256: string | null;
  ragflow_dataset_id: string | null;
  ragflow_document_id: string | null;
  status: PaperIndexStatus;
  /** Either a 0..1 fraction or 0..100 percentage; normalized via `formatPaperProgress`. */
  progress: number | null;
  error: string | null;
  chunk_count: number | null;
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
    page: z.coerce.number().int().positive().nullable().optional().default(null),
    bbox: paperBboxSchema.optional().default(null),
    quote: z.string().optional().default(""),
    chunk_id: z.string().nullable().optional().default(null),
    score: z.coerce.number().nullable().optional().default(null),
    confirmed: z.boolean().optional().default(false),
    evidence_id: z.string().nullable().optional().default(null),
  })
  .passthrough();

export interface PaperCitation {
  n: number;
  project_file_id: string;
  filename: string | null;
  title: string | null;
  paper: string | null;
  page: number | null;
  bbox: PaperBbox | null;
  quote: string;
  chunk_id: string | null;
  score: number | null;
  confirmed: boolean;
  evidence_id: string | null;
}

export const paperAnswerPayloadSchema = z
  .object({
    answer: z.string().optional().default(""),
    citations: z.array(paperCitationSchema).optional().default([]),
    not_found: z.boolean().optional().default(false),
    retrieval: z.record(z.string(), z.unknown()).nullable().optional().default(null),
  })
  .passthrough();

export interface PaperAnswerPayload {
  answer: string;
  citations: PaperCitation[];
  not_found: boolean;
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
    page: z.coerce.number().int().positive().nullable().optional().default(null),
    bbox: paperBboxSchema.optional().default(null),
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

export type ExploreAskScope = "data" | "papers";

export interface IndexPaperInput {
  project_file_id: string;
}

const papersPath = (projectId: string) => `${projectPath(projectId)}/papers`;
const paperItemPath = (projectId: string, paperId: string) => `${papersPath(projectId)}/${encodeURIComponent(paperId)}`;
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
