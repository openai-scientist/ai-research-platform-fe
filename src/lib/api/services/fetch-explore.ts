import type { ApiResult } from "@/types/api";

import apiService from "../core";
import { projectPath } from "../request";
import type { AskRow, FormulatorChart } from "./fetch-data-ask";

export interface ExploreSourceSeal {
  workspace_id: string;
  workspace_name: string;
}

export type ExploreSourceKind = "raw" | "intake" | "published" | (string & {});

/**
 * One platform-stored dataset version available to explore in the project library.
 * Local-storage versions are omitted by `GET /explore/sources`.
 */
export interface ExploreSource {
  dataset_id: string;
  dataset_name: string;
  version_id: string;
  version_label: string;
  rows: number | null;
  /** Column count (the backend returns `len(column_names)` rather than column names). */
  columns: number;
  source_kind: ExploreSourceKind;
  readable: boolean;
  reason: string | null;
  sealed_in: ExploreSourceSeal[];
}

export interface ExploreSession {
  id: string;
  title: string;
  first_question?: string | null;
  created_at: string;
  created_by: string;
  last_activity_at: string | null;
  dataset_version_ids: string[];
  step_count: number;
}

export interface ExploreStepTable {
  dataset_version_id: string;
  name: string;
  part: "all" | "exploration";
  rows_read: number;
  with_outcome: boolean;
}

/** One exploratory question and its answer; `parent_step_id` is the step whose result it follows up on. */
export interface ExploreStep {
  id: string;
  session_id: string;
  parent_step_id: string | null;
  question: string;
  status: "ok" | "error";
  message: string | null;
  code: string | null;
  rows: AskRow[];
  rows_hidden?: boolean;
  row_count: number | null;
  columns: string[];
  chart: FormulatorChart | null;
  explanation?: string | null;
  refined_goal: Record<string, unknown> | string | null;
  tables?: ExploreStepTable[];
  /** Step-level summary across `tables`: `"exploration"` if any table was, sum of `rows_read`, and `with_outcome`. */
  part?: "all" | "exploration";
  rows_read?: number;
  with_outcome?: boolean;
  label?: string | null;
  df_version: string | null;
  created_at: string;
  created_by: string;
}

export interface ExploreSessionDetail {
  session: ExploreSession;
  steps: ExploreStep[];
}

export interface CreateExploreSessionInput {
  title?: string;
  dataset_version_ids?: string[];
}

export interface UpdateExploreSessionInput {
  title?: string;
  dataset_version_ids?: string[];
}

export interface AskExploreInput {
  question: string;
  parent_step_id?: string | null;
}

/** Minimum client timeout for slow Explore `/ask` model-gateway runs (must stay >= 180 s). */
export const EXPLORE_ASK_TIMEOUT_MS = 240_000;

const explorePath = (projectId: string) => `${projectPath(projectId)}/explore`;
const sourcesPath = (projectId: string) => `${explorePath(projectId)}/sources`;
const sessionsPath = (projectId: string) => `${explorePath(projectId)}/sessions`;
const sessionPath = (projectId: string, sessionId: string) =>
  `${sessionsPath(projectId)}/${encodeURIComponent(sessionId)}`;

export const fetchExplore = {
  listSources: async (projectId: string, signal?: AbortSignal): Promise<ApiResult<ExploreSource[]>> =>
    (await apiService.get<ApiResult<ExploreSource[]>>(sourcesPath(projectId), undefined, { signal })).data,

  listSessions: async (projectId: string, signal?: AbortSignal): Promise<ApiResult<ExploreSession[]>> =>
    (await apiService.get<ApiResult<ExploreSession[]>>(sessionsPath(projectId), undefined, { signal })).data,

  createSession: async (projectId: string, input: CreateExploreSessionInput = {}): Promise<ApiResult<ExploreSession>> =>
    (
      await apiService.post<ApiResult<ExploreSession>>(sessionsPath(projectId), {
        ...(input.title ? { title: input.title } : {}),
        ...(input.dataset_version_ids !== undefined ? { dataset_version_ids: input.dataset_version_ids } : {}),
      })
    ).data,

  getSession: async (
    projectId: string,
    sessionId: string,
    signal?: AbortSignal,
  ): Promise<ApiResult<ExploreSessionDetail>> =>
    (
      await apiService.get<ApiResult<ExploreSessionDetail>>(sessionPath(projectId, sessionId), undefined, {
        signal,
      })
    ).data,

  updateSession: async (
    projectId: string,
    sessionId: string,
    input: UpdateExploreSessionInput,
  ): Promise<ApiResult<ExploreSession>> =>
    (await apiService.patch<ApiResult<ExploreSession>>(sessionPath(projectId, sessionId), input)).data,

  deleteSession: async (projectId: string, sessionId: string): Promise<void> => {
    await apiService.delete(sessionPath(projectId, sessionId));
  },

  /** An explorer failure still comes back as a stored step with status `error`. */
  ask: async (
    projectId: string,
    sessionId: string,
    input: AskExploreInput,
    signal?: AbortSignal,
  ): Promise<ApiResult<ExploreStep>> =>
    (
      await apiService.post<ApiResult<ExploreStep>>(
        `${sessionPath(projectId, sessionId)}/ask`,
        input.parent_step_id
          ? { question: input.question, parent_step_id: input.parent_step_id }
          : { question: input.question },
        { signal, timeout: EXPLORE_ASK_TIMEOUT_MS },
      )
    ).data,
};
