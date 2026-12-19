import type { ApiResult } from "@/types/api";

import { getApiBaseUrl } from "../../config";
import apiService from "../../core";
import { projectPath } from "../../request";
import type { DatasetVersionItem } from "../fetch-datasets";
import { dataWorkspacePath } from "../fetch-workspaces";
import type { DocumentExtractItem } from "./dictionary-context-documents";
import { withRunScope } from "./run-scope";

export type ConstraintKind =
  | "outcome"
  | "positive_class"
  | "forbidden_column"
  | "keep_row_order"
  | "split_by_group"
  | "sealed_part"
  | "exploratory_only"
  | "learn_in_fold"
  | "weights"
  | "survey_design"
  | "time_index";

export type ReadinessLevel = "exploration" | "analysis" | "confirmation";

export type RowFilterOperator = "==" | "!=" | "<" | "<=" | ">" | ">=" | "in" | "not_in" | "not_missing";

export interface HandedConstraint {
  kind: ConstraintKind | string;
  columns: string[];
  value: unknown;
  binding: boolean;
  rule: string;
  based_on: string[];
}

export interface RowFilter {
  column: string;
  op: RowFilterOperator;
  value?: unknown;
  reason: string;
}

export interface HandedView {
  id: string;
  name: string;
  purpose: string;
  columns: string[];
  filters: RowFilter[];
  reason: string;
  rows: number;
  tier3_sha256: string;
}

export interface ReadinessCondition {
  name: string;
  holds: boolean;
  why: string;
}

export interface ReadinessLevelState {
  level: ReadinessLevel;
  reached: boolean;
  conditions: ReadinessCondition[];
}

export interface ScopedReadinessLevel {
  columns: string[];
  views: string[];
  level: ReadinessLevel;
  limitation: string;
  why: string;
}

export interface Readiness {
  level: ReadinessLevel;
  levels: ReadinessLevelState[];
  scoped: ScopedReadinessLevel[];
}

export interface HandedDataVersion {
  id: string;
  raw_sha256: string;
  tier1_sha256: string;
  source: string;
  rows: number;
  columns: number;
}

export interface HandedCleanVersion {
  id: string;
  number: number;
  branch: string;
  tier2_sha256: string;
  recipe_sha256: string;
  rows: number;
  columns: number;
  steps: number;
}

export interface HandedVerification {
  id: string;
  clean: boolean;
  label: string;
  limitations: Record<string, unknown>[];
}

export interface OpenTimingQuestion {
  id: string;
  column: string;
  question: string;
}

export interface CandidateQuestion {
  text: string;
  source: string;
  run: string;
  label: string;
  claim: string;
  runs: number;
  looks: number;
}

export interface DataHandoffDocument {
  schema: string;
  schema_version: string;
  suite_version: string;
  dataset_version: HandedDataVersion;
  clean_version: HandedCleanVersion;
  outcome: string | null;
  positive_class: unknown;
  constraints: HandedConstraint[];
  views: HandedView[];
  readiness: Readiness;
  verification: HandedVerification | null;
  open_questions: OpenTimingQuestion[];
  candidate_questions: CandidateQuestion[];
}

export interface TimingQuestionItem {
  id: string;
  column: string | null;
  question: string | null;
  why: string;
  based_on: string[];
  answer: { id: string; known_before: boolean; reason: string } | null;
  withheld: boolean;
  hints?: DocumentExtractItem[];
}

export interface TimingAnswerRequest {
  column: string;
  known_before: boolean;
  reason: string;
}

export interface TimingAnswerResponse {
  answer: Record<string, unknown>;
  constraint: Record<string, unknown> | null;
}

export interface PurposeViewCreateRequest {
  name: string;
  purpose: string;
  columns: string[];
  filters?: RowFilter[];
  reason: string;
}

export interface PublicationReview {
  code: "REVIEW_RUNNING" | "REVIEW_REQUIRED" | "REVIEW_RECHECK_REQUIRED" | "REVIEW_BLOCKED" | "REPAIRS_REQUIRED" | null;
  pending_rechecks: number;
  open_blockers: number;
  requires_restatement: boolean;
}

export function canPublishRevision(preview: PublishPreviewResponse | undefined, note: string) {
  return Boolean(
    preview?.publication_review?.code === null &&
      !preview.integrity_errors.length &&
      (!preview.publication_review.requires_restatement || note.trim()),
  );
}

export interface PublishPreviewResponse {
  publication_review?: PublicationReview;
  revision: number;
  output_sha256: string | null;
  integrity_errors: Array<{ code: string; message: string; [field: string]: unknown }>;
  limitations: Array<{ code: string; text: string; [field: string]: unknown }>;
  claim_level: "exploratory" | "confirmatory";
  seal: { id: string; method: string; late: boolean } | null;
  looks: number;
  looks_before_seal: number;
  label: string;
}

export interface PublishRevisionRequest {
  restatement?: string | null;
}

export interface ExplainedRef {
  kind: string;
  id: string;
  version: number | null;
}

export interface ExplainedSentence {
  text: string;
  refs: ExplainedRef[];
}

export interface DefenceQuestion {
  question: string;
  answer: string | null;
  refs: ExplainedRef[];
  missing: string | null;
}

export interface ExplainedHandoffResponse {
  revision: number;
  handoff: DataHandoffDocument | null;
  handoff_missing: string | null;
  methods: ExplainedSentence[];
  defence_questions: DefenceQuestion[];
  limitations: Record<string, unknown>[];
}

export interface DatasetVersionLineage {
  version: DatasetVersionItem;
  parent: DatasetVersionItem | null;
  children: DatasetVersionItem[];
  workspaces: Array<{ workspace_id: string; name: string; revision: number }>;
}

const base = (projectId: string, workspaceId: string) => dataWorkspacePath(projectId, workspaceId);

export const dswHandoff = {
  getHandoff: async (
    projectId: string,
    workspaceId: string,
    signal?: AbortSignal,
    runId?: string | null,
  ): Promise<ApiResult<DataHandoffDocument>> => {
    const response = await apiService.get<ApiResult<DataHandoffDocument>>(
      withRunScope(`${base(projectId, workspaceId)}/handoff`, runId),
      undefined,
      { signal },
    );
    return response.data;
  },

  getTimingQuestions: async (
    projectId: string,
    workspaceId: string,
    signal?: AbortSignal,
  ): Promise<ApiResult<TimingQuestionItem[]>> => {
    const response = await apiService.get<ApiResult<TimingQuestionItem[]>>(
      `${base(projectId, workspaceId)}/handoff/questions`,
      undefined,
      { signal },
    );
    return response.data;
  },

  answerTiming: async (
    projectId: string,
    workspaceId: string,
    body: TimingAnswerRequest,
    runId?: string | null,
  ): Promise<ApiResult<TimingAnswerResponse>> => {
    const response = await apiService.post<ApiResult<TimingAnswerResponse>>(
      withRunScope(`${base(projectId, workspaceId)}/handoff/answers`, runId),
      body,
    );
    return response.data;
  },

  createPurposeView: async (
    projectId: string,
    workspaceId: string,
    body: PurposeViewCreateRequest,
    runId?: string | null,
  ): Promise<ApiResult<Record<string, unknown>>> => {
    const response = await apiService.post<ApiResult<Record<string, unknown>>>(
      withRunScope(`${base(projectId, workspaceId)}/handoff/views`, runId),
      body,
    );
    return response.data;
  },

  getHandoffSchema: async (
    projectId: string,
    workspaceId: string,
    signal?: AbortSignal,
  ): Promise<ApiResult<Record<string, unknown>>> => {
    const response = await apiService.get<ApiResult<Record<string, unknown>>>(
      `${base(projectId, workspaceId)}/handoff/schema`,
      undefined,
      { signal },
    );
    return response.data;
  },

  getPublishPreview: async (
    projectId: string,
    workspaceId: string,
    revisionNumber: number,
    signal?: AbortSignal,
    runId?: string | null,
  ): Promise<ApiResult<PublishPreviewResponse>> => {
    const response = await apiService.get<ApiResult<PublishPreviewResponse>>(
      withRunScope(`${base(projectId, workspaceId)}/revisions/${revisionNumber}/publish-preview`, runId),
      undefined,
      { signal },
    );
    return response.data;
  },

  publishRevision: async (
    projectId: string,
    workspaceId: string,
    revisionNumber: number,
    body: PublishRevisionRequest = {},
    runId?: string | null,
  ): Promise<ApiResult<DatasetVersionItem>> => {
    const response = await apiService.post<ApiResult<DatasetVersionItem>>(
      withRunScope(`${base(projectId, workspaceId)}/revisions/${revisionNumber}/publish`, runId),
      body,
    );
    return response.data;
  },

  getExplainedHandoff: async (
    projectId: string,
    workspaceId: string,
    revisionNumber: number,
    signal?: AbortSignal,
    runId?: string | null,
  ): Promise<ApiResult<ExplainedHandoffResponse>> => {
    const response = await apiService.get<ApiResult<ExplainedHandoffResponse>>(
      withRunScope(`${base(projectId, workspaceId)}/revisions/${revisionNumber}/explained-handoff`, runId),
      undefined,
      { signal },
    );
    return response.data;
  },

  notebookDownloadUrl: (
    projectId: string,
    workspaceId: string,
    revisionNumber: number,
    runId?: string | null,
  ): string =>
    withRunScope(`${getApiBaseUrl()}${base(projectId, workspaceId)}/revisions/${revisionNumber}/notebook`, runId),

  reviewPackDownloadUrl: (
    projectId: string,
    workspaceId: string,
    revisionNumber: number,
    runId?: string | null,
  ): string =>
    withRunScope(`${getApiBaseUrl()}${base(projectId, workspaceId)}/revisions/${revisionNumber}/review-pack`, runId),

  withdrawDatasetVersion: async (
    projectId: string,
    datasetId: string,
    versionId: string,
    reason: string,
  ): Promise<ApiResult<DatasetVersionItem>> => {
    const response = await apiService.post<ApiResult<DatasetVersionItem>>(
      `${projectPath(projectId)}/datasets/${encodeURIComponent(datasetId)}/versions/${encodeURIComponent(versionId)}/withdraw`,
      { reason },
    );
    return response.data;
  },

  getDatasetVersionLineage: async (
    projectId: string,
    datasetId: string,
    versionId: string,
    signal?: AbortSignal,
  ): Promise<ApiResult<DatasetVersionLineage>> => {
    const response = await apiService.get<ApiResult<DatasetVersionLineage>>(
      `${projectPath(projectId)}/datasets/${encodeURIComponent(datasetId)}/versions/${encodeURIComponent(versionId)}/lineage`,
      undefined,
      { signal },
    );
    return response.data;
  },
};
