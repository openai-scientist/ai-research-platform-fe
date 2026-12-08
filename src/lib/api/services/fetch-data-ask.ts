import type { ApiResult } from "@/types/api";

import apiService from "../core";
import { projectPath } from "../request";

export interface ProjectWorkspace {
  id: string;
  project_id: string;
  kind: string;
  name: string;
  last_seq: number;
}

/** Data Formulator's chart spec: which mark to draw and which column feeds each channel. */
export interface FormulatorChart {
  chart_type?: string | null;
  encodings?: Record<string, unknown> | null;
  config?: Record<string, unknown> | null;
}

export type AskRow = Record<string, unknown>;

export interface DataAskAnswer {
  status: "ok" | "error";
  message?: string | null;
  question: string;
  code: string | null;
  rows: AskRow[];
  row_count: number;
  columns: string[];
  chart: FormulatorChart | null;
  refined_goal: string | null;
  df_version: string | number | null;
  /** `all`: every row was read; `exploration`: only the exploration rows. */
  part: "all" | "exploration";
  rows_read: number;
  with_outcome: boolean;
  /** The backend's own wording for the exploration part, shown as a badge. */
  label: string | null;
}

export const DATA_WORKSPACE_KIND = "data";

const workspacesPath = (projectId: string) => `${projectPath(projectId)}/workspaces`;

export const fetchDataAsk = {
  getWorkspaces: async (projectId: string, signal?: AbortSignal): Promise<ApiResult<ProjectWorkspace[]>> => {
    const response = await apiService.get<ApiResult<ProjectWorkspace[]>>(workspacesPath(projectId), undefined, {
      signal,
    });
    return response.data;
  },
  ask: async (
    projectId: string,
    workspaceId: string,
    question: string,
    signal?: AbortSignal,
  ): Promise<ApiResult<DataAskAnswer>> => {
    const response = await apiService.post<ApiResult<DataAskAnswer>>(
      `${workspacesPath(projectId)}/${encodeURIComponent(workspaceId)}/data/ask`,
      { question },
      { signal },
    );
    return response.data;
  },
};
