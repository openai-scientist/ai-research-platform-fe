import type { ApiResult } from "@/types/api";

import apiService from "../../core";
import { dataWorkspacePath } from "../fetch-workspaces";
import type { DataJob } from "./jobs";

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
  ): Promise<ApiResult<DataJob<VerificationResult>>> => {
    const response = await apiService.post<ApiResult<DataJob<VerificationResult>>>(
      `${base(projectId, workspaceId)}/verify`,
      body,
    );
    return response.data;
  },

  compareVersions: async (
    projectId: string,
    workspaceId: string,
    body: CompareVersionsRequest,
  ): Promise<ApiResult<DataJob<CompareVersionsResult>>> => {
    const response = await apiService.post<ApiResult<DataJob<CompareVersionsResult>>>(
      `${base(projectId, workspaceId)}/compare`,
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
