import { ApiError, type ApiResult } from "@/types/api";

import apiService from "../../core";
import { dataWorkspacePath } from "../fetch-workspaces";
import { dswHandoff } from "./handoff";
import type { DataJob } from "./jobs";
import { withRunScope } from "./run-scope";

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

export type OpenWorkspacePurpose = "explore" | "predict_or_test" | "describe" | "prepare_for_others";

export interface OpenWorkspaceRequest {
  version_id: string;
  purpose: OpenWorkspacePurpose;
  outcome?: string | null;
}

export interface OpenedWorkspaceResponse {
  revision: RevisionItem;
  claim_level: "exploratory" | "confirmatory";
  seal_suggestion: Record<string, unknown> | null;
  warnings: Array<Record<string, unknown>>;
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
  openWorkspace: async (
    projectId: string,
    workspaceId: string,
    body: OpenWorkspaceRequest,
    runId?: string | null,
  ): Promise<ApiResult<OpenedWorkspaceResponse>> => {
    const response = await apiService.post<ApiResult<OpenedWorkspaceResponse>>(
      withRunScope(`${base(projectId, workspaceId)}/open`, runId),
      body,
    );
    return response.data;
  },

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
    runId?: string | null,
  ): Promise<ApiResult<DataJob<StepPreviewResult>>> => {
    const response = await apiService.post<ApiResult<DataJob<StepPreviewResult>>>(
      withRunScope(`${base(projectId, workspaceId)}/steps/${encodeURIComponent(stepId)}/preview`, runId),
    );
    return response.data;
  },

  addRevisionStep: async (
    projectId: string,
    workspaceId: string,
    revisionNumber: number,
    body: StepAddRequest,
    runId?: string | null,
  ): Promise<ApiResult<RevisionItem>> => {
    const response = await apiService.post<ApiResult<RevisionItem>>(
      withRunScope(`${base(projectId, workspaceId)}/revisions/${revisionNumber}/steps`, runId),
      body,
    );
    return response.data;
  },

  removeRevisionStep: async (
    projectId: string,
    workspaceId: string,
    revisionNumber: number,
    stepId: string,
    runId?: string | null,
  ): Promise<ApiResult<RevisionItem>> => {
    const response = await apiService.delete<ApiResult<RevisionItem>>(
      withRunScope(
        `${base(projectId, workspaceId)}/revisions/${revisionNumber}/steps/${encodeURIComponent(stepId)}`,
        runId,
      ),
    );
    return response.data;
  },

  undoRevisionStep: async (
    projectId: string,
    workspaceId: string,
    revisionNumber: number,
    stepId: string,
    body: StepUndoRequest,
    runId?: string | null,
  ): Promise<ApiResult<StepUndoResponse>> => {
    const response = await apiService.post<ApiResult<StepUndoResponse>>(
      withRunScope(
        `${base(projectId, workspaceId)}/revisions/${revisionNumber}/steps/${encodeURIComponent(stepId)}/undo`,
        runId,
      ),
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
    runId?: string | null,
  ): Promise<ApiResult<RevisionItem>> => {
    const response = await apiService.post<ApiResult<RevisionItem>>(
      withRunScope(
        `${base(projectId, workspaceId)}/revisions/${revisionNumber}/steps/${encodeURIComponent(stepId)}/approve`,
        runId,
      ),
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
    runId?: string | null,
  ): Promise<ApiResult<RevisionItem>> => {
    const response = await apiService.post<ApiResult<RevisionItem>>(
      withRunScope(
        `${base(projectId, workspaceId)}/revisions/${revisionNumber}/steps/${encodeURIComponent(stepId)}/reject`,
        runId,
      ),
      body,
    );
    return response.data;
  },

  listVersions: async (
    projectId: string,
    workspaceId: string,
    signal?: AbortSignal,
    runId?: string | null,
  ): Promise<ApiResult<CleanVersionItem[]>> => {
    const response = await apiService.get<ApiResult<CleanVersionItem[]>>(
      withRunScope(`${base(projectId, workspaceId)}/versions`, runId),
      undefined,
      { signal },
    );
    return response.data;
  },

  getParams: async (
    projectId: string,
    workspaceId: string,
    signal?: AbortSignal,
    runId?: string | null,
  ): Promise<ApiResult<ParamsResponse>> => {
    const response = await apiService.get<ApiResult<ParamsResponse>>(
      withRunScope(`${base(projectId, workspaceId)}/params`, runId),
      undefined,
      { signal },
    );
    return response.data;
  },

  changeParam: async (
    projectId: string,
    workspaceId: string,
    body: ParamsChangeRequest,
    runId?: string | null,
  ): Promise<ApiResult<ParamsChangeResponse>> => {
    const response = await apiService.post<ApiResult<ParamsChangeResponse>>(
      withRunScope(`${base(projectId, workspaceId)}/params`, runId),
      body,
    );
    return response.data;
  },
};

export interface EnsureWorkspaceOpenedResult {
  opened: boolean;
  alreadyOpen: boolean;
  openedVersionId: string | null;
}

/**
 * Resolves an openable dataset version (`intake` or `published`, never raw `original`) from
 * lineage and opens Revision 1 of the Workspace's `recipe` object via `POST .../data/open`.
 * Treats `409 WORKSPACE_ALREADY_OPENED` as an idempotent success.
 */
export async function ensureWorkspaceOpened({
  projectId,
  workspaceId,
  datasetId,
  versionId,
  purpose,
  outcome,
  signal,
  runId,
}: {
  projectId: string;
  workspaceId: string;
  datasetId: string;
  versionId: string;
  purpose: OpenWorkspacePurpose;
  outcome?: string | null;
  signal?: AbortSignal;
  runId?: string | null;
}): Promise<EnsureWorkspaceOpenedResult> {
  let openableId: string | null = null;
  try {
    const { data: lineage } = await dswHandoff.getDatasetVersionLineage(projectId, datasetId, versionId, signal);
    if (lineage.version.kind === "intake" || lineage.version.kind === "published") {
      openableId = lineage.version.id;
    } else {
      const candidate =
        lineage.children.find((child) => child.kind === "intake") ??
        lineage.children.find((child) => child.kind === "published") ??
        null;
      openableId = candidate?.id ?? null;
    }
  } catch {
    return { opened: false, alreadyOpen: false, openedVersionId: null };
  }

  if (!openableId || signal?.aborted) {
    return { opened: false, alreadyOpen: false, openedVersionId: null };
  }

  try {
    await dswStepsParamsVersions.openWorkspace(
      projectId,
      workspaceId,
      { version_id: openableId, purpose, outcome: outcome ?? null },
      runId,
    );
    return { opened: true, alreadyOpen: false, openedVersionId: openableId };
  } catch (error) {
    if (error instanceof ApiError && error.code === "WORKSPACE_ALREADY_OPENED") {
      return { opened: true, alreadyOpen: true, openedVersionId: openableId };
    }
    throw error;
  }
}
