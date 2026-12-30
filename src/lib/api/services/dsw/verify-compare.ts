import type { ApiResult } from "@/types/api";

import apiService from "../../core";
import { dataWorkspacePath } from "../fetch-workspaces";
import type { DataJob } from "./jobs";
import { withRunScope } from "./run-scope";

export interface VerifyRequest {
  version?: string | null;
}

export interface VerificationCondition {
  name: string;
  holds: boolean;
  [detail: string]: unknown;
}

export interface VerificationResult {
  type: "Verification";
  id: string;
  version: number;
  based_on: string[];
  clean_version: string;
  conditions: VerificationCondition[];
  rebuilt_sha256: string | null;
  limitations: Record<string, unknown>[];
  clean: boolean;
  label: string;
}

export interface CompareVersionsRequest {
  a: string;
  b: string;
}

export interface CompareVersionsResult {
  a: string;
  b: string;
  steps: {
    a: Record<string, unknown>[];
    b: Record<string, unknown>[];
  };
  impact: Record<string, unknown>;
  why: Record<string, unknown>[];
  who: Record<string, unknown>[];
  text: string;
}

export interface RevisionComparison {
  a: number;
  b: number;
  what: Record<string, unknown>;
  impact: Record<string, unknown>;
  why: Record<string, unknown>[];
  who: Record<string, unknown>[];
}

const base = (projectId: string, workspaceId: string) => dataWorkspacePath(projectId, workspaceId);

export const dswVerifyCompare = {
  verify: async (
    projectId: string,
    workspaceId: string,
    body: VerifyRequest = {},
    runId?: string | null,
  ): Promise<ApiResult<DataJob<VerificationResult>>> => {
    const response = await apiService.post<ApiResult<DataJob<VerificationResult>>>(
      withRunScope(`${base(projectId, workspaceId)}/verify`, runId),
      body,
    );
    return response.data;
  },

  readVersionComparison: async (
    projectId: string,
    workspaceId: string,
    pair: CompareVersionsRequest,
    signal: AbortSignal,
    runId?: string | null,
  ): Promise<ApiResult<CompareVersionsResult>> => {
    const response = await apiService.get<ApiResult<CompareVersionsResult>>(
      withRunScope(`${base(projectId, workspaceId)}/compare`, runId),
      { a: pair.a, b: pair.b },
      { signal, timeout: 120_000 },
    );
    return response.data;
  },

  compareVersions: async (
    projectId: string,
    workspaceId: string,
    body: CompareVersionsRequest,
    runId?: string | null,
  ): Promise<ApiResult<DataJob<CompareVersionsResult>>> => {
    const response = await apiService.post<ApiResult<DataJob<CompareVersionsResult>>>(
      withRunScope(`${base(projectId, workspaceId)}/compare`, runId),
      body,
    );
    return response.data;
  },

  compareRevisions: async (
    projectId: string,
    workspaceId: string,
    a: number,
    b: number,
    signal?: AbortSignal,
  ): Promise<ApiResult<RevisionComparison>> => {
    const response = await apiService.get<ApiResult<RevisionComparison>>(
      `${base(projectId, workspaceId)}/revisions/${a}/compare/${b}`,
      undefined,
      { signal },
    );
    return response.data;
  },
};
