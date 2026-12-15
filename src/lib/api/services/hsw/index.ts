import type { ApiResult } from "@/types/api";

import apiService from "../../core";
import { workspacePath } from "../fetch-workspaces";

export const questionWorkspacePath = (projectId: string, workspaceId: string) =>
  `${workspacePath(projectId, workspaceId)}/question`;

export type QuestionPhaseKey =
  | "context"
  | "question"
  | "literature"
  | "synthesis"
  | "hypothesis"
  | "critique"
  | "handoff";

export interface QuestionPhaseExit {
  key: string;
  output: string;
  description: string;
  guidance?: string;
  met: boolean;
  minimum?: boolean;
  integrity?: boolean;
  why?: string;
}

export interface QuestionPhaseOutput {
  key: string;
  name: string;
  description: string;
  made: boolean;
}

export interface QuestionPhaseItem {
  phase: number;
  key: QuestionPhaseKey;
  name: string;
  why?: string;
  state: "done" | "in_progress" | "not_started" | "not_applicable";
  current: boolean;
  ready: boolean;
  outputs: QuestionPhaseOutput[];
  exit: QuestionPhaseExit[];
}

export interface QuestionPhasesResponse {
  phases: QuestionPhaseItem[];
  current: QuestionPhaseKey;
  summaries: Array<{
    phase: string;
    summary: string;
    by?: string;
    at?: string;
    open?: string[];
  }>;
  limitations: Array<Record<string, unknown>>;
}

export interface ResearchQuestionItem {
  id: string;
  text: string;
  source?: string;
  why_it_matters?: string;
  kind: string;
  family: string;
  unit?: string;
  population?: string;
  targets?: Record<string, string[]>;
  done_when?: string;
  chosen?: boolean;
  chosen_by?: string | null;
  chosen_reason?: string;
  threats?: string[];
  rivals?: string[];
}

export interface HypothesisItem {
  id: string;
  question_id: string;
  form: string;
  statement: string;
  refuted_if?: string | null;
  rival?: boolean;
  rival_prediction?: string;
  reasoning?: string[];
  columns?: Record<string, string[]>;
  grounds?: string[];
  limits?: string[];
  prediction?: Record<string, unknown> | null;
  sesoi?: Record<string, unknown> | null;
}

export interface QuestionProgressResponse {
  questions: ResearchQuestionItem[];
  hypotheses: HypothesisItem[];
  hypothesis_candidates?: Record<string, unknown>;
  blockers?: Array<Record<string, unknown>>;
  open_blockers?: Array<Record<string, unknown>>;
  data?: {
    workspace_id: string | null;
    version?: string | null;
    domain?: string | null;
    domain_known?: boolean;
    roles?: Record<string, unknown>;
    readiness?: string | null;
    pin_status?: string | null;
    pin_reason?: string | null;
    handoff?: Record<string, unknown> | null;
    held_out?: {
      rows?: number | null;
      late_seal?: boolean | null;
      rows_seen?: number | null;
      unseen?: number | null;
    };
  };
}

export interface QuestionCanvasResponse {
  nodes?: Array<Record<string, unknown>>;
  edges?: Array<Record<string, unknown>>;
  pieces?: Record<string, unknown>;
  intake?: {
    problem?: string;
    scope?: string;
    documents?: string[];
    papers?: string[];
  } | null;
}

export interface QuestionLiteratureResponse {
  protocol?: {
    include?: string[];
    exclude?: string[];
    queries?: string[];
    reason?: string;
    kind?: string;
    stopping_rule?: string;
  } | null;
  searches?: Array<Record<string, unknown>>;
  source_proposals?: Array<Record<string, unknown>>;
  screening?: Record<string, unknown>;
  reports?: Array<{
    id?: string;
    title?: string;
    doi?: string | null;
    year?: number | null;
    venue?: string | null;
    authors?: string[];
    included?: boolean;
    stance?: string;
    quote?: string;
    reason?: string;
    verified?: boolean;
    risk_of_bias?: string;
  }>;
  flow?: Record<string, number>;
  scope?: Record<string, unknown> | null;
}

export interface QuestionEvidenceResponse {
  entries?: Array<{
    id?: string;
    type?: string;
    title?: string;
    text?: string;
    source?: string;
    method?: string;
    verification?: string;
    limitation?: string;
    stale?: boolean;
  }>;
  counts?: Record<string, number>;
  limitations?: Array<Record<string, unknown>>;
}

export interface QuestionHandoffResponse {
  question?: ResearchQuestionItem | null;
  hypotheses?: HypothesisItem[];
  limitations?: Array<Record<string, unknown>>;
  readiness?: string;
  handed?: boolean;
  [key: string]: unknown;
}

export const hswApi = {
  getPhases: async (
    projectId: string,
    workspaceId: string,
    signal?: AbortSignal,
  ): Promise<ApiResult<QuestionPhasesResponse>> => {
    const res = await apiService.get<ApiResult<QuestionPhasesResponse>>(
      `${workspacePath(projectId, workspaceId)}/phases`,
      undefined,
      { signal },
    );
    return res.data;
  },

  getProgress: async (
    projectId: string,
    workspaceId: string,
    signal?: AbortSignal,
  ): Promise<ApiResult<QuestionProgressResponse>> => {
    const res = await apiService.get<ApiResult<QuestionProgressResponse>>(
      `${questionWorkspacePath(projectId, workspaceId)}/progress`,
      undefined,
      { signal },
    );
    return res.data;
  },

  getCanvas: async (
    projectId: string,
    workspaceId: string,
    signal?: AbortSignal,
  ): Promise<ApiResult<QuestionCanvasResponse>> => {
    const res = await apiService.get<ApiResult<QuestionCanvasResponse>>(
      `${questionWorkspacePath(projectId, workspaceId)}/canvas`,
      undefined,
      { signal },
    );
    return res.data;
  },

  getLiterature: async (
    projectId: string,
    workspaceId: string,
    signal?: AbortSignal,
  ): Promise<ApiResult<QuestionLiteratureResponse>> => {
    const res = await apiService.get<ApiResult<QuestionLiteratureResponse>>(
      `${questionWorkspacePath(projectId, workspaceId)}/literature`,
      undefined,
      { signal },
    );
    return res.data;
  },

  getEvidence: async (
    projectId: string,
    workspaceId: string,
    signal?: AbortSignal,
  ): Promise<ApiResult<QuestionEvidenceResponse>> => {
    const res = await apiService.get<ApiResult<QuestionEvidenceResponse>>(
      `${questionWorkspacePath(projectId, workspaceId)}/evidence`,
      undefined,
      { signal },
    );
    return res.data;
  },

  getHandoff: async (
    projectId: string,
    workspaceId: string,
    signal?: AbortSignal,
  ): Promise<ApiResult<QuestionHandoffResponse>> => {
    const res = await apiService.get<ApiResult<QuestionHandoffResponse>>(
      `${questionWorkspacePath(projectId, workspaceId)}/handoff`,
      undefined,
      { signal },
    );
    return res.data;
  },

  saveIntake: async (
    projectId: string,
    workspaceId: string,
    body: { problem: string; scope?: string; documents?: string[]; papers?: string[] },
  ): Promise<ApiResult<Record<string, unknown>>> => {
    const res = await apiService.post<ApiResult<Record<string, unknown>>>(
      `${questionWorkspacePath(projectId, workspaceId)}/intake`,
      body,
    );
    return res.data;
  },

  savePurpose: async (
    projectId: string,
    workspaceId: string,
    body: { use: string; users?: string; if_a: string; if_b: string; same_action?: boolean },
  ): Promise<ApiResult<Record<string, unknown>>> => {
    const res = await apiService.post<ApiResult<Record<string, unknown>>>(
      `${questionWorkspacePath(projectId, workspaceId)}/purpose`,
      body,
    );
    return res.data;
  },

  proposeQuestion: async (
    projectId: string,
    workspaceId: string,
    body: {
      text: string;
      kind: string;
      family: string;
      why_it_matters?: string;
      unit?: string;
      population?: string;
      targets?: Record<string, string[]>;
      done_when?: string;
    },
  ): Promise<ApiResult<Record<string, unknown>>> => {
    const res = await apiService.post<ApiResult<Record<string, unknown>>>(
      `${questionWorkspacePath(projectId, workspaceId)}/questions`,
      body,
    );
    return res.data;
  },

  chooseQuestion: async (
    projectId: string,
    workspaceId: string,
    questionId: string,
    reason: string,
  ): Promise<ApiResult<Record<string, unknown>>> => {
    const res = await apiService.post<ApiResult<Record<string, unknown>>>(
      `${questionWorkspacePath(projectId, workspaceId)}/questions/${encodeURIComponent(questionId)}/choose`,
      { reason },
    );
    return res.data;
  },

  writeHypothesis: async (
    projectId: string,
    workspaceId: string,
    body: {
      question_id: string;
      form: string;
      statement: string;
      refuted_if?: string | null;
      rival?: boolean;
      rival_prediction?: string;
    },
  ): Promise<ApiResult<Record<string, unknown>>> => {
    const res = await apiService.post<ApiResult<Record<string, unknown>>>(
      `${questionWorkspacePath(projectId, workspaceId)}/hypotheses`,
      body,
    );
    return res.data;
  },

  runCritique: async (projectId: string, workspaceId: string): Promise<ApiResult<Record<string, unknown>>> => {
    const res = await apiService.post<ApiResult<Record<string, unknown>>>(
      `${questionWorkspacePath(projectId, workspaceId)}/critique`,
      {},
    );
    return res.data;
  },

  startTurn: async (
    projectId: string,
    workspaceId: string,
    text: string,
  ): Promise<ApiResult<Record<string, unknown>>> => {
    const res = await apiService.post<ApiResult<Record<string, unknown>>>(
      `${workspacePath(projectId, workspaceId)}/turns`,
      { text },
    );
    return res.data;
  },

  askTutor: async (
    projectId: string,
    workspaceId: string,
    text: string,
  ): Promise<ApiResult<Record<string, unknown>>> => {
    const res = await apiService.post<ApiResult<Record<string, unknown>>>(
      `${workspacePath(projectId, workspaceId)}/ask`,
      { text },
    );
    return res.data;
  },
};
