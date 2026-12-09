import type { ApiResult } from "@/types/api";

import apiService from "../core";
import type { AskRow, FormulatorChart } from "./fetch-data-ask";
import { dataWorkspacePath } from "./fetch-workspaces";

export interface DataThread {
  id: string;
  title: string;
  created_at: string;
  created_by: string;
  step_count: number;
  last_step_at: string | null;
}

/** One question and its answer; `parent_step_id` is the step whose result it was asked of. */
export interface DataStep {
  id: string;
  thread_id: string;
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
  /** `all`: every row without the outcome column; `exploration`: the exploration rows, with the outcome. */
  part: "all" | "exploration";
  rows_read: number;
  with_outcome: boolean;
  label: string | null;
  df_version: string | null;
  created_at: string;
  created_by: string;
}

export interface ThreadDetail {
  thread: DataThread;
  steps: DataStep[];
}

const threadsPath = (projectId: string, workspaceId: string) => `${dataWorkspacePath(projectId, workspaceId)}/threads`;
const threadPath = (projectId: string, workspaceId: string, threadId: string) =>
  `${threadsPath(projectId, workspaceId)}/${encodeURIComponent(threadId)}`;

export const fetchDataThreads = {
  list: async (projectId: string, workspaceId: string, signal?: AbortSignal): Promise<ApiResult<DataThread[]>> =>
    (await apiService.get<ApiResult<DataThread[]>>(threadsPath(projectId, workspaceId), undefined, { signal })).data,
  create: async (projectId: string, workspaceId: string, title?: string): Promise<ApiResult<DataThread>> =>
    (await apiService.post<ApiResult<DataThread>>(threadsPath(projectId, workspaceId), title ? { title } : {})).data,
  get: async (
    projectId: string,
    workspaceId: string,
    threadId: string,
    signal?: AbortSignal,
  ): Promise<ApiResult<ThreadDetail>> =>
    (
      await apiService.get<ApiResult<ThreadDetail>>(threadPath(projectId, workspaceId, threadId), undefined, {
        signal,
      })
    ).data,
  rename: async (
    projectId: string,
    workspaceId: string,
    threadId: string,
    title: string,
  ): Promise<ApiResult<DataThread>> =>
    (await apiService.patch<ApiResult<DataThread>>(threadPath(projectId, workspaceId, threadId), { title })).data,
  remove: async (projectId: string, workspaceId: string, threadId: string): Promise<void> => {
    await apiService.delete(threadPath(projectId, workspaceId, threadId));
  },
  /** An explorer failure still comes back as a stored step with status `error`. */
  ask: async (
    projectId: string,
    workspaceId: string,
    threadId: string,
    question: string,
    parentStepId: string | null,
    signal?: AbortSignal,
  ): Promise<ApiResult<DataStep>> =>
    (
      await apiService.post<ApiResult<DataStep>>(
        `${threadPath(projectId, workspaceId, threadId)}/ask`,
        parentStepId ? { question, parent_step_id: parentStepId } : { question },
        { signal, timeout: 180_000 },
      )
    ).data,
};
