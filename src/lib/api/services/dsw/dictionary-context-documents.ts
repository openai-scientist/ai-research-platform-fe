import type { ApiResult } from "@/types/api";

import apiService from "../../core";
import { dataWorkspacePath } from "../fetch-workspaces";
import { withRunScope } from "./run-scope";

export const COLUMN_ROLES = [
  "outcome",
  "measure",
  "unit",
  "time",
  "weight",
  "stratum",
  "cluster",
  "identifier",
  "other",
] as const;

export type ColumnRole = (typeof COLUMN_ROLES)[number];

export const DATASHEET_KEYS = [
  "unit_of_observation",
  "collection",
  "sampling",
  "time_and_place",
  "creator",
  "purpose",
  "funding",
  "intended_uses",
] as const;

export type DatasheetKey = (typeof DATASHEET_KEYS)[number];

export type ExtractKind = "column_meaning" | "unit" | "code" | "timing" | "sampling" | "collection" | "other";

export interface ColumnMeaningItem {
  type: "ColumnMeaning";
  id: string;
  version: number;
  based_on: string[];
  column: string;
  meaning: string;
  unit: string | null;
  role: ColumnRole | string;
  document: string | null;
  quote: string | null;
  sourced: boolean;
  proposed_by: string;
  confirmed_by: string | null;
  label: string;
}

export interface SourceDocumentItem {
  name: string;
  sha256: string;
  source: string;
  characters: number;
  file_sha256: string | null;
}

export interface DocumentExtractItem {
  type: "DocumentExtract";
  id: string;
  version: number;
  based_on: string[];
  kind: ExtractKind;
  columns: string[];
  content: string;
  code: string | null;
  document: string;
  quote: string;
  start: number | null;
  by: string;
}

export interface DictionaryResponse {
  columns: ColumnMeaningItem[];
  documents: SourceDocumentItem[];
  extracts: DocumentExtractItem[];
}

export interface RoleConfirmationResponse extends ColumnMeaningItem {
  stale: string[];
}

export interface DataContextEvidence {
  ref: string;
  quote?: string;
  said?: string;
  [field: string]: unknown;
}

export interface DataContextAlternative {
  reading: string;
  why_not: string;
}

export interface DataContextItem {
  type: "DataContext";
  id: string;
  version: number;
  based_on: string[];
  domain: string;
  evidence: DataContextEvidence[];
  alternatives: DataContextAlternative[];
  certainty: "settled" | "uncertain";
  datasheet: Partial<Record<DatasheetKey, string>>;
  by: string;
  reason: string | null;
}

export interface ContextCorrectionRequest {
  reason: string;
  domain?: string | null;
  datasheet?: Partial<Record<DatasheetKey, string>>;
}

const base = (projectId: string, workspaceId: string) => dataWorkspacePath(projectId, workspaceId);

export const dswDictionaryContextDocuments = {
  getDictionary: async (
    projectId: string,
    workspaceId: string,
    signal?: AbortSignal,
    runId?: string | null,
  ): Promise<ApiResult<DictionaryResponse>> => {
    const response = await apiService.get<ApiResult<DictionaryResponse>>(
      withRunScope(`${base(projectId, workspaceId)}/dictionary`, runId),
      undefined,
      { signal },
    );
    return response.data;
  },

  confirmColumnRole: async (
    projectId: string,
    workspaceId: string,
    column: string,
    role: ColumnRole,
    runId?: string | null,
  ): Promise<ApiResult<RoleConfirmationResponse>> => {
    const response = await apiService.post<ApiResult<RoleConfirmationResponse>>(
      withRunScope(`${base(projectId, workspaceId)}/dictionary/${encodeURIComponent(column)}/confirm`, runId),
      { role },
    );
    return response.data;
  },

  uploadDocument: async (
    projectId: string,
    workspaceId: string,
    file: File,
    onProgress?: (progress: number) => void,
    runId?: string | null,
  ): Promise<ApiResult<SourceDocumentItem>> => {
    const formData = new FormData();
    formData.append("file", file);
    const response = await apiService.upload<ApiResult<SourceDocumentItem>>(
      withRunScope(`${base(projectId, workspaceId)}/documents`, runId),
      formData,
      onProgress,
    );
    return response.data;
  },

  getContext: async (
    projectId: string,
    workspaceId: string,
    signal?: AbortSignal,
    runId?: string | null,
  ): Promise<ApiResult<DataContextItem | null>> => {
    const response = await apiService.get<ApiResult<DataContextItem | null>>(
      withRunScope(`${base(projectId, workspaceId)}/context`, runId),
      undefined,
      { signal },
    );
    return response.data;
  },

  correctContext: async (
    projectId: string,
    workspaceId: string,
    body: ContextCorrectionRequest,
    runId?: string | null,
  ): Promise<ApiResult<DataContextItem>> => {
    const response = await apiService.post<ApiResult<DataContextItem>>(
      withRunScope(`${base(projectId, workspaceId)}/context`, runId),
      body,
    );
    return response.data;
  },
};
