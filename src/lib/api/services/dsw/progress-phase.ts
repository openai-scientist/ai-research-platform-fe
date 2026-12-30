import { ApiError, type ApiResult } from "@/types/api";

import apiService from "../../core";
import type { DatasetPreviewData } from "../fetch-datasets";
import { dataWorkspacePath, workspacePath } from "../fetch-workspaces";
import type { CoverageCard, CritiqueState } from "./findings-coverage-cards-critique";
import type { HandedConstraint, HandedVerification, Readiness } from "./handoff";
import type { DataJob } from "./jobs";
import { withRunScope } from "./run-scope";
import type { RevisionItem } from "./steps-params-versions";

export type PhaseKey =
  | "choose"
  | "intake"
  | "understand"
  | "survey"
  | "diagnose"
  | "treat"
  | "explore"
  | "verify"
  | "handoff";

export type BackendPhaseState = "not_started" | "in_progress" | "done" | "not_applicable";

export interface ProgressExitCondition {
  key: string;
  text: string;
  met: boolean;
  minimum?: boolean;
  evidence?: { patterns?: string[] };
  why?: string | null;
}

export interface ProgressPhaseItem {
  phase: number;
  key: PhaseKey;
  name: string;
  goal: string;
  state: BackendPhaseState;
  current: boolean;
  ready?: boolean;
  exit: ProgressExitCondition[];
  // Phase-specific counts from backend `handoff._rows`:
  data_version?: string;
  sealed?: boolean;
  columns?: number;
  outcome?: string | null;
  findings?: number;
  problems?: number;
  unclassified?: number;
  coverage_card?: boolean;
  steps?: number;
  pending?: number;
  clean_versions?: number;
  predictions?: number;
  outcome_looks?: number;
  verifications?: number;
  critique?: CritiqueState | null;
  views?: number;
  answers?: number;
  open?: number;
  published?: boolean;
  [count: string]: unknown;
}

export interface DataProgressResponse {
  /** The points of the review that hold the handoff, each by its number among the disagreements. */
  open_blockers?: Array<{ id: number; text?: string; clear_when?: string }>;
  publication_review?: import("./handoff").PublicationReview;
  phases: ProgressPhaseItem[];
  critique: CritiqueState | null;
  critique_limitations: string[];
  constraints: HandedConstraint[];
  readiness: Readiness | null;
  verification: HandedVerification | null;
  label: string | null;
  coverage: CoverageCard | null;
  clean_version: string | null;
}

export interface PhaseChangeRequest {
  to: PhaseKey;
  summary: string;
  reason?: string | null;
}

export interface PhaseSummaryRecord {
  type: "PhaseSummary";
  id: string;
  version: number;
  based_on: string[];
  phase: PhaseKey;
  text: string;
  open: string[];
  counts: Record<string, unknown>;
  by: string;
  number: number;
}

export interface PhaseEnteredRecord {
  type: "PhaseEntered";
  id: string;
  version: number;
  based_on: string[];
  phase: PhaseKey;
  from_phase: PhaseKey | null;
  reason: string | null;
  by: string;
  number: number;
}

export interface LimitationRecord {
  type: "Limitation";
  id: string;
  version: number;
  based_on: string[];
  kind: string;
  text: string;
  columns: string[];
}

export interface PhaseChangeResponse {
  summary: PhaseSummaryRecord;
  entered: PhaseEnteredRecord;
  limitations: LimitationRecord[];
}

export type SchemaColumnType = "integer" | "number" | "boolean" | "datetime" | "text";

export interface SchemaColumn {
  name: string;
  type: SchemaColumnType | string | null;
}

export interface VersionSchema {
  dataset_version_id: string;
  columns: SchemaColumn[];
  rows: number;
  column_count: number;
  /** Rows open and kept aside in a version published here, counted on that version; `opened`: a test read them. */
  split?: { exploration: number; confirmation: number; opened?: boolean } | null;
}

export type SealMethod = "none" | "random" | "tail_by_order" | "by_time" | "by_group";

export interface SealRecommendation {
  method: SealMethod;
  fraction: number | null;
  columns: string[];
  reason: string;
}

export interface SealRecord {
  type: "Seal";
  id: string;
  version: number;
  based_on: string[];
  method: SealMethod;
  fraction: number;
  columns: string[];
  raw_sha256: string;
  tier1_sha256: string;
  rows_sha256: string;
  seed: number;
  rows: number;
  exploration_rows: number;
  confirmation_rows: number;
  exploration_digest: string;
  confirmation_digest: string;
  label: "confirmatory" | "exploratory";
  strata: string | null;
}

export interface ChecksRequest {
  dataset_version_id: string;
  outcome?: string | null;
  positive?: string | null;
}

export interface ChecksJobResult {
  dataset_version: string;
  findings: number;
  skipped: number;
  looks: number;
  recommendation: SealRecommendation;
  seal: SealRecord | null;
}

export interface DeclareOutcomeResponse {
  dataset_version: string;
  outcome: string;
}

export interface SealRequest {
  method: SealMethod;
  fraction?: number | null;
  columns?: string[];
}

export type WorkspacePurpose = "explore" | "predict_or_test" | "describe" | "prepare_for_others";

export interface OpenWorkspaceRequest {
  version_id: string;
  purpose: WorkspacePurpose;
  outcome?: string | null;
}

export interface OpenWorkspaceWarning {
  code: "withdrawn" | "superseded" | string;
  message: string;
  reason?: string | null;
  replaced_by?: string | null;
}

export interface OpenedWorkspaceResponse {
  revision: RevisionItem;
  claim_level: "exploratory" | "confirmatory";
  seal_suggestion: { suggested: boolean; reason: string } | null;
  warnings: OpenWorkspaceWarning[];
}

/** The outcome the study declared: a constraint of the plan names it, on older servers the phase does. */
export function outcomeOf(progress: Pick<DataProgressResponse, "constraints" | "phases"> | null | undefined) {
  const named = progress?.constraints?.find((c) => c.kind === "outcome")?.columns[0];
  return named ?? (progress?.phases?.find((p) => p.key === "understand")?.outcome || null);
}

const base = (projectId: string, workspaceId: string) => dataWorkspacePath(projectId, workspaceId);

export const dswProgressPhase = {
  getProgress: async (
    projectId: string,
    workspaceId: string,
    signal?: AbortSignal,
    runId?: string | null,
  ): Promise<ApiResult<DataProgressResponse>> => {
    const response = await apiService.get<ApiResult<DataProgressResponse>>(
      withRunScope(`${base(projectId, workspaceId)}/progress`, runId),
      undefined,
      { signal },
    );
    const result = response.data;
    // Older servers include phases inline. The workspace phase service now owns them.
    if (Array.isArray(result.data.phases)) return result;
    let phases: ProgressPhaseItem[] = [];
    try {
      const phaseResponse = await apiService.get<ApiResult<{ phases?: ProgressPhaseItem[] }>>(
        withRunScope(`${workspacePath(projectId, workspaceId)}/phases`, runId),
        undefined,
        { signal },
      );
      phases = phaseResponse.data.data.phases ?? [];
    } catch (error) {
      if (!(error instanceof ApiError && error.code === "NO_PHASES")) throw error;
    }
    return { ...result, data: { ...result.data, phases } };
  },

  changePhase: async (
    projectId: string,
    workspaceId: string,
    body: PhaseChangeRequest,
    runId?: string | null,
  ): Promise<ApiResult<PhaseChangeResponse>> => {
    const response = await apiService.post<ApiResult<PhaseChangeResponse>>(
      withRunScope(`${workspacePath(projectId, workspaceId)}/phases`, runId),
      body,
    );
    return response.data;
  },

  getRunPreview: async (
    projectId: string,
    workspaceId: string,
    signal: AbortSignal,
    runId?: string | null,
  ): Promise<ApiResult<DatasetPreviewData>> => {
    const response = await apiService.get<ApiResult<DatasetPreviewData>>(
      withRunScope(`${base(projectId, workspaceId)}/preview`, runId),
      undefined,
      { signal },
    );
    return response.data;
  },

  getSchema: async (
    projectId: string,
    workspaceId: string,
    datasetVersionId: string,
    signal?: AbortSignal,
  ): Promise<ApiResult<VersionSchema>> => {
    const response = await apiService.get<ApiResult<VersionSchema>>(
      `${base(projectId, workspaceId)}/schema`,
      { dataset_version_id: datasetVersionId },
      { signal },
    );
    return response.data;
  },

  runChecks: async (
    projectId: string,
    workspaceId: string,
    body: ChecksRequest,
    runId?: string | null,
  ): Promise<ApiResult<DataJob<ChecksJobResult>>> => {
    const response = await apiService.post<ApiResult<DataJob<ChecksJobResult>>>(
      withRunScope(`${base(projectId, workspaceId)}/checks`, runId),
      body,
    );
    return response.data;
  },

  declareOutcome: async (
    projectId: string,
    workspaceId: string,
    outcome: string,
    runId?: string | null,
  ): Promise<ApiResult<DeclareOutcomeResponse>> => {
    const response = await apiService.post<ApiResult<DeclareOutcomeResponse>>(
      withRunScope(`${base(projectId, workspaceId)}/outcome`, runId),
      { outcome },
    );
    return response.data;
  },

  seal: async (
    projectId: string,
    workspaceId: string,
    body: SealRequest,
    runId?: string | null,
  ): Promise<ApiResult<DataJob<ChecksJobResult>>> => {
    const response = await apiService.post<ApiResult<DataJob<ChecksJobResult>>>(
      withRunScope(`${base(projectId, workspaceId)}/seal`, runId),
      body,
    );
    return response.data;
  },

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
};
