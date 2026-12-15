import type { ApiResult } from "@/types/api";

import apiService from "../../core";
import { dataWorkspacePath } from "../fetch-workspaces";
import type { DataJob } from "./jobs";

export type StepState = "proposed" | "approved" | "rejected" | "in_fold";
export type StepClass = "format" | "value" | "rows" | "outcome";

export interface StepItem {
  id: string;
  kind: string;
  step_class: StepClass | string;
  columns: string[];
  params: Record<string, unknown>;
  derived_from: string[];
  findings: string[];
  reason: string;
  proposed_by: string;
  state: StepState;
  reviewer: string | null;
  review_reason: string | null;
  learns: "data" | "outcome" | null;
  learned_from: string | null;
  locality: Record<string, unknown>;
  looks: number;
  label: string | null;
}

export interface RevisionItem {
  object_id: string;
  number: number;
  opened_from_version_id: string;
  purpose: string;
  outcome: string | null;
  steps: StepItem[];
  output_sha256: string | null;
}

export interface StepAddRequest {
  kind: string;
  columns?: string[];
  params?: Record<string, unknown>;
  findings?: string[];
  derived_from?: string[];
  reason: string;
}

export interface StepApprovalRequest {
  reason?: string | null;
}

export interface StepRejectionRequest {
  reason: string;
}

export interface StepUndoRequest {
  reason: string;
}

export interface StepUndoResponse {
  revision: RevisionItem;
  removed: string[];
  dependents: string[];
}

export interface StepPreviewResult {
  step: string;
  locality: Record<string, unknown>;
  part: "exploration" | "all";
  [impactField: string]: unknown;
}

export interface CleanVersionItem {
  type: "CleanVersion";
  id: string;
  version: number;
  based_on: string[];
  dataset_version: string;
  tier1_sha256: string;
  recipe: Record<string, unknown>[];
  recipe_sha256: string;
  suite_version: string;
  tier2_sha256: string;
  number: number;
  branch: string;
  outcome: string | null;
  rows: number;
  columns: number;
}

export interface ParamsIntegrityBound {
  side: "min" | "max";
  limit: number;
}

export interface ParamsChangeItem {
  type: "ParamsChange";
  id: string;
  version: number;
  based_on: string[];
  field: string;
  old: unknown;
  new: unknown;
  reason: string;
  by: string;
  number: number;
}

export interface ParamsResponse {
  params: Record<string, unknown>;
  changes: ParamsChangeItem[];
  integrity: Record<string, ParamsIntegrityBound>;
}

export interface ParamsChangeRequest {
  field: string;
  value: unknown;
  reason: string;
}

export interface ParamsChangeResponse {
  change: ParamsChangeItem;
  stale: number;
}

const base = (projectId: string, workspaceId: string) => dataWorkspacePath(projectId, workspaceId);

export const dswStepsParamsVersions = {
  listSteps: async (projectId: string, workspaceId: string, signal?: AbortSignal): Promise<ApiResult<StepItem[]>> => {
    const response = await apiService.get<ApiResult<StepItem[]>>(`${base(projectId, workspaceId)}/steps`, undefined, {
      signal,
    });
    return response.data;
  },

  previewStep: async (
    projectId: string,
    workspaceId: string,
    stepId: string,
  ): Promise<ApiResult<DataJob<StepPreviewResult>>> => {
    const response = await apiService.post<ApiResult<DataJob<StepPreviewResult>>>(
      `${base(projectId, workspaceId)}/steps/${encodeURIComponent(stepId)}/preview`,
    );
    return response.data;
  },

  addRevisionStep: async (
    projectId: string,
    workspaceId: string,
    revisionNumber: number,
    body: StepAddRequest,
  ): Promise<ApiResult<RevisionItem>> => {
    const response = await apiService.post<ApiResult<RevisionItem>>(
      `${base(projectId, workspaceId)}/revisions/${revisionNumber}/steps`,
      body,
    );
    return response.data;
  },

  removeRevisionStep: async (
    projectId: string,
    workspaceId: string,
    revisionNumber: number,
    stepId: string,
  ): Promise<ApiResult<RevisionItem>> => {
    const response = await apiService.delete<ApiResult<RevisionItem>>(
      `${base(projectId, workspaceId)}/revisions/${revisionNumber}/steps/${encodeURIComponent(stepId)}`,
    );
    return response.data;
  },

  undoRevisionStep: async (
    projectId: string,
    workspaceId: string,
    revisionNumber: number,
    stepId: string,
    body: StepUndoRequest,
  ): Promise<ApiResult<StepUndoResponse>> => {
    const response = await apiService.post<ApiResult<StepUndoResponse>>(
      `${base(projectId, workspaceId)}/revisions/${revisionNumber}/steps/${encodeURIComponent(stepId)}/undo`,
      body,
    );
    return response.data;
  },

  approveRevisionStep: async (
    projectId: string,
    workspaceId: string,
    revisionNumber: number,
    stepId: string,
    body: StepApprovalRequest = {},
  ): Promise<ApiResult<RevisionItem>> => {
    const response = await apiService.post<ApiResult<RevisionItem>>(
      `${base(projectId, workspaceId)}/revisions/${revisionNumber}/steps/${encodeURIComponent(stepId)}/approve`,
      body,
    );
    return response.data;
  },

  rejectRevisionStep: async (
    projectId: string,
    workspaceId: string,
    revisionNumber: number,
    stepId: string,
    body: StepRejectionRequest,
  ): Promise<ApiResult<RevisionItem>> => {
    const response = await apiService.post<ApiResult<RevisionItem>>(
      `${base(projectId, workspaceId)}/revisions/${revisionNumber}/steps/${encodeURIComponent(stepId)}/reject`,
      body,
    );
    return response.data;
  },

  listVersions: async (
    projectId: string,
    workspaceId: string,
    signal?: AbortSignal,
  ): Promise<ApiResult<CleanVersionItem[]>> => {
    const response = await apiService.get<ApiResult<CleanVersionItem[]>>(
      `${base(projectId, workspaceId)}/versions`,
      undefined,
      { signal },
    );
    return response.data;
  },

  getParams: async (
    projectId: string,
    workspaceId: string,
    signal?: AbortSignal,
  ): Promise<ApiResult<ParamsResponse>> => {
    const response = await apiService.get<ApiResult<ParamsResponse>>(
      `${base(projectId, workspaceId)}/params`,
      undefined,
      { signal },
    );
    return response.data;
  },

  changeParam: async (
    projectId: string,
    workspaceId: string,
    body: ParamsChangeRequest,
  ): Promise<ApiResult<ParamsChangeResponse>> => {
    const response = await apiService.post<ApiResult<ParamsChangeResponse>>(
      `${base(projectId, workspaceId)}/params`,
      body,
    );
    return response.data;
  },
};
