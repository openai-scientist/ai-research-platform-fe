import type { ApiResult } from "@/types/api";

import apiService from "../../core";
import { dataWorkspacePath } from "../fetch-workspaces";
import type { DataJob } from "./jobs";
import { withRunScope } from "./run-scope";
import type { StepState } from "./steps-params-versions";

export interface EdaExplanation {
  see: string;
  why: string;
  detail: string;
}

export interface EdaItem {
  layer: string;
  kind: string;
  title: string;
  columns: string[];
  spec: Record<string, unknown> | null;
  explanation: EdaExplanation;
  n: number;
  part: string;
  based_on: string[];
  gated: boolean;
  held_back: string[];
}

export interface EdaLayerStatus {
  layer: string;
  state: string;
  reason: string;
}

export interface EdaStoryResult {
  vega_lite: string;
  layers: EdaLayerStatus[];
  items: EdaItem[];
  more: EdaItem[];
}

export interface OutcomeAskRequest {
  expected?: string[];
  note?: string | null;
}

export interface PredictionRecord {
  id: string;
  version: number;
  based_on: string[];
  seal: string;
  columns: string[];
  expected: string[];
  note: string;
  sequence: number;
}

export interface OutcomeQuestionItem {
  text: string;
  form: string;
  columns: string[];
  based_on: string[];
  note: string;
}

export interface OutcomeViewResponse {
  item: EdaItem;
  prediction: PredictionRecord;
  look: string;
  above_noise: Record<string, unknown>[];
  against_prediction: {
    beat_the_bar: string[];
    did_not: string[];
    not_expected: string[];
  };
  questions: OutcomeQuestionItem[];
}

export type ClaimStatus = "exploratory_uncorrected" | "corrected";
export type FeatureLearning = "local" | "data" | "outcome";

export interface FeatureItem {
  type: "Feature";
  id: string;
  version: number;
  based_on: string[];
  name: string;
  kind: string;
  columns: string[];
  params: Record<string, unknown>;
  formula: string;
  reason: string;
  proposed_by: string;
  clean_version: string;
  learning: FeatureLearning;
  label: string;
  learned_from: "all" | "exploration" | null;
  look: string | null;
  rows_digest: string | null;
  locality: Record<string, unknown>;
  after_outcome: boolean;
  runs: number;
  looks: number;
  claim: ClaimStatus;
  claim_label: string;
  correction: Record<string, unknown>;
  state: StepState;
  reviewer: string | null;
  review_reason: string | null;
  attempts: { runs: number; looks: number };
}

export interface PatternItem {
  type: "Pattern";
  status?: string;
  duplicate_of?: string | null;
  id: string;
  version: number;
  based_on: string[];
  description: string;
  run: string;
  columns: string[];
  size: number;
  question: string | null;
  question_label?: string;
  reads_outcome: boolean;
  after_outcome: boolean;
  runs: number;
  looks: number;
  claim: ClaimStatus;
  claim_label: string;
  correction: Record<string, unknown>;
  proposed_by: string;
  attempts: { runs: number; looks: number };
}

const base = (projectId: string, workspaceId: string) => dataWorkspacePath(projectId, workspaceId);

export const dswEdaFeaturesPatternsOutcome = {
  getLatestEda: async (
    projectId: string,
    workspaceId: string,
    signal?: AbortSignal,
    runId?: string | null,
  ): Promise<ApiResult<DataJob<EdaStoryResult> | null>> => {
    const response = await apiService.get<ApiResult<DataJob<EdaStoryResult> | null>>(
      withRunScope(`${base(projectId, workspaceId)}/eda`, runId),
      undefined,
      { signal },
    );
    return response.data;
  },

  runEda: async (
    projectId: string,
    workspaceId: string,
    runId?: string | null,
  ): Promise<ApiResult<DataJob<EdaStoryResult>>> => {
    const response = await apiService.post<ApiResult<DataJob<EdaStoryResult>>>(
      withRunScope(`${base(projectId, workspaceId)}/eda`, runId),
    );
    return response.data;
  },

  showOutcome: async (
    projectId: string,
    workspaceId: string,
    body: OutcomeAskRequest,
    runId?: string | null,
  ): Promise<ApiResult<OutcomeViewResponse>> => {
    const response = await apiService.post<ApiResult<OutcomeViewResponse>>(
      withRunScope(`${base(projectId, workspaceId)}/eda/outcome`, runId),
      body,
    );
    return response.data;
  },

  listFeatures: async (
    projectId: string,
    workspaceId: string,
    signal?: AbortSignal,
    runId?: string | null,
  ): Promise<ApiResult<FeatureItem[]>> => {
    const response = await apiService.get<ApiResult<FeatureItem[]>>(
      withRunScope(`${base(projectId, workspaceId)}/features`, runId),
      undefined,
      { signal },
    );
    return response.data;
  },

  listPatterns: async (
    projectId: string,
    workspaceId: string,
    signal?: AbortSignal,
    runId?: string | null,
  ): Promise<ApiResult<PatternItem[]>> => {
    const response = await apiService.get<ApiResult<PatternItem[]>>(
      withRunScope(`${base(projectId, workspaceId)}/patterns`, runId),
      undefined,
      { signal },
    );
    return response.data;
  },
};
