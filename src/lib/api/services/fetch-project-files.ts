import { z } from "zod";

import type { ApiResult } from "@/types/api";

import apiService from "../core";
import { projectPath, requestDownload } from "../request";
import type { FileDownload, ListParams } from "../types";

export type ProjectFileKind = "pdf" | "docx" | "text" | "csv" | "excel";

export type DocumentClassificationStatus =
  | "not_requested"
  | "queued"
  | "running"
  | "suggested"
  | "uncertain"
  | "failed";

export type DocumentClassificationType = "paper" | "other";

export const documentClassificationStatusSchema = z
  .enum(["not_requested", "queued", "running", "suggested", "uncertain", "failed"])
  .catch("not_requested");

export const documentClassificationTypeSchema = z.enum(["paper", "other"]);

export interface DocumentClassification {
  project_file_id: string | null;
  sha256: string | null;
  status: DocumentClassificationStatus;
  suggestion: DocumentClassificationType | null;
  rationale: string | null;
  model: string | null;
  prompt_version: string | null;
  input_scope: string | null;
  attempts: number | null;
  confirmed_type: DocumentClassificationType | null;
  confirmed_by: string | null;
  confirmed_at: string | null;
  updated_at: string | null;
  legacy_indexed: boolean;
  error: string | null;
}

const rawDocumentClassificationSchema = z
  .object({
    project_file_id: z.string().nullable().optional().default(null),
    sha256: z.string().nullable().optional().default(null),
    status: documentClassificationStatusSchema.optional().default("not_requested"),
    suggestion: documentClassificationTypeSchema.nullable().optional().default(null),
    rationale: z.string().nullable().optional().default(null),
    model: z.string().nullable().optional().default(null),
    prompt_version: z.string().nullable().optional().default(null),
    input_scope: z.string().nullable().optional().default(null),
    attempts: z.coerce.number().int().nonnegative().nullable().optional().default(null),
    confirmed_type: documentClassificationTypeSchema.nullable().optional().default(null),
    type: documentClassificationTypeSchema.nullable().optional(),
    confirmed_by: z.string().nullable().optional().default(null),
    confirmed_at: z.string().nullable().optional().default(null),
    updated_at: z.string().nullable().optional().default(null),
    legacy_indexed: z.boolean().optional().default(false),
    error: z.string().nullable().optional().default(null),
  })
  .passthrough();

export function parseDocumentClassification(raw: unknown): DocumentClassification | null {
  if (!raw || typeof raw !== "object") return null;
  const parsed = rawDocumentClassificationSchema.safeParse(raw);
  if (!parsed.success) return null;
  const data = parsed.data;
  return {
    project_file_id: data.project_file_id ?? null,
    sha256: data.sha256 ?? null,
    status: data.status,
    suggestion: data.suggestion ?? null,
    rationale: data.rationale ?? null,
    model: data.model ?? null,
    prompt_version: data.prompt_version ?? null,
    input_scope: data.input_scope ?? null,
    attempts: data.attempts ?? null,
    confirmed_type: data.confirmed_type ?? data.type ?? null,
    confirmed_by: data.confirmed_by ?? null,
    confirmed_at: data.confirmed_at ?? null,
    updated_at: data.updated_at ?? null,
    legacy_indexed: Boolean(data.legacy_indexed),
    error: data.error ?? null,
  };
}

export function isClassifiableDocumentKind(kind: ProjectFileKind): boolean {
  return kind === "pdf" || kind === "docx" || kind === "text";
}

export function isClassificationInProgress(classification?: DocumentClassification | null): boolean {
  return classification?.status === "queued" || classification?.status === "running";
}

export interface ProjectFileItem {
  id: string;
  project_id: string;
  filename: string;
  /** The name it was uploaded under, once the AI gave it a name from its content. */
  uploaded_filename?: string | null;
  kind: ProjectFileKind;
  content_type: string;
  size_bytes: number;
  sha256: string;
  created_by_user_id: string;
  created_at: string;
  /** Optional embedded document classification summary when provided by backend. */
  classification?: DocumentClassification | null;
  /** Whether the list contains another document with the same content. */
  duplicate?: boolean;
  /** True when this upload reused an existing document. */
  uploadReused?: boolean;
}

export interface ProjectFileListParams extends ListParams {
  q?: string;
  kind?: ProjectFileKind;
  documentation_only?: boolean;
}

export type ProjectFileListResponse = ApiResult<ProjectFileItem[]>;

const filesPath = (projectId: string) => `${projectPath(projectId)}/files`;
const filePath = (projectId: string, fileId: string) => `${filesPath(projectId)}/${encodeURIComponent(fileId)}`;
const fileClassificationPath = (projectId: string, fileId: string) => `${filePath(projectId, fileId)}/classification`;

function normalizeProjectFileItem(item: ProjectFileItem): ProjectFileItem {
  if (item.classification === undefined) return item;
  return {
    ...item,
    classification: parseDocumentClassification(item.classification),
  };
}

export const fetchProjectFiles = {
  getList: async (
    projectId: string,
    params?: ProjectFileListParams,
    signal?: AbortSignal,
  ): Promise<ProjectFileListResponse> => {
    const response = await apiService.get<ProjectFileListResponse>(filesPath(projectId), params, { signal });
    const payload = response.data;
    return {
      ...payload,
      data: Array.isArray(payload.data) ? payload.data.map(normalizeProjectFileItem) : [],
    };
  },
  upload: async (
    projectId: string,
    file: File,
    onProgress?: (progress: number) => void,
    signal?: AbortSignal,
  ): Promise<ApiResult<ProjectFileItem>> => {
    const form = new FormData();
    form.append("file", file);
    const response = await apiService.upload<ApiResult<ProjectFileItem>>(filesPath(projectId), form, onProgress, {
      signal,
    });
    const payload = response.data;
    return {
      ...payload,
      data: payload.data
        ? {
            ...normalizeProjectFileItem(payload.data),
            ...((payload.meta as typeof payload.meta & { duplicate?: boolean }).duplicate !== undefined
              ? { uploadReused: (payload.meta as typeof payload.meta & { duplicate?: boolean }).duplicate }
              : {}),
          }
        : payload.data,
    };
  },
  download: (projectId: string, fileId: string, signal?: AbortSignal): Promise<FileDownload> =>
    requestDownload(`${filePath(projectId, fileId)}/download`, signal),
  delete: async (projectId: string, fileId: string): Promise<ApiResult<null>> => {
    const response = await apiService.delete<ApiResult<null>>(filePath(projectId, fileId));
    return response.data;
  },
  /** Fetches AI classification & confirmation state (`GET /projects/{p}/files/{id}/classification`). */
  getClassification: async (
    projectId: string,
    fileId: string,
    signal?: AbortSignal,
  ): Promise<ApiResult<DocumentClassification | null>> => {
    const response = await apiService.get<ApiResult<unknown>>(fileClassificationPath(projectId, fileId), undefined, {
      signal,
    });
    return { ...response.data, data: parseDocumentClassification(response.data.data) };
  },
  /** Queues or retries AI document type suggestion (`POST /projects/{p}/files/{id}/classification/suggest`). */
  requestClassification: async (
    projectId: string,
    fileId: string,
  ): Promise<ApiResult<DocumentClassification | null>> => {
    const response = await apiService.post<ApiResult<unknown>>(
      `${fileClassificationPath(projectId, fileId)}/suggest`,
      {},
    );
    return { ...response.data, data: parseDocumentClassification(response.data.data) };
  },
  /** Records explicit user confirmation (`PUT /projects/{p}/files/{id}/classification`, `{ type: "paper" | "other" }`). */
  confirmClassification: async (
    projectId: string,
    fileId: string,
    type: DocumentClassificationType,
  ): Promise<ApiResult<DocumentClassification | null>> => {
    const response = await apiService.put<ApiResult<unknown>>(fileClassificationPath(projectId, fileId), { type });
    return { ...response.data, data: parseDocumentClassification(response.data.data) };
  },
};
