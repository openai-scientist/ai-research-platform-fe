import type { ApiResult } from "@/types/api";

import apiService from "../core";
import { projectPath } from "../request";

/** The stages of a study that have a workspace, in their order. */
export const WORKSPACE_KINDS = ["data", "question", "design", "execution", "writing"] as const;
export type WorkspaceKind = (typeof WORKSPACE_KINDS)[number];

export const WORKSPACE_KIND_INFO: Record<WorkspaceKind, { label: string; stage: string; description: string }> = {
  data: {
    label: "Data",
    stage: "Dataset",
    description: "Check a dataset version, keep confirmation rows aside and explore it with questions.",
  },
  question: {
    label: "Question",
    stage: "Hypothesis",
    description: "Turn what you saw in the data into a hypothesis the study can test.",
  },
  design: {
    label: "Design",
    stage: "Experiment design",
    description: "Plan how the hypothesis will be tested: the method, the checks and the stopping rules.",
  },
  execution: {
    label: "Execution",
    stage: "Execution",
    description: "Run the planned experiment and follow its results.",
  },
  writing: {
    label: "Writing",
    stage: "Writing",
    description: "Write the paper from the research package Execution froze.",
  },
};

export interface ProjectWorkspace {
  id: string;
  project_id: string;
  kind: string;
  name: string;
  last_seq: number;
  /** The member the Project Manager gave this workspace, and its dataset, to run; null for nobody. */
  assignee_user_id: string | null;
  /** When that member's work is due (YYYY-MM-DD). */
  due: string | null;
}

export const isWorkspaceKind = (value: string): value is WorkspaceKind =>
  (WORKSPACE_KINDS as readonly string[]).includes(value);

export const workspacesPath = (projectId: string) => `${projectPath(projectId)}/workspaces`;
export const workspacePath = (projectId: string, workspaceId: string) =>
  `${workspacesPath(projectId)}/${encodeURIComponent(workspaceId)}`;
export const dataWorkspacePath = (projectId: string, workspaceId: string) =>
  `${workspacePath(projectId, workspaceId)}/data`;

export const fetchWorkspaces = {
  getList: async (projectId: string, signal?: AbortSignal): Promise<ApiResult<ProjectWorkspace[]>> => {
    const response = await apiService.get<ApiResult<ProjectWorkspace[]>>(workspacesPath(projectId), undefined, {
      signal,
    });
    return response.data;
  },
  create: async (projectId: string, kind: WorkspaceKind, name: string): Promise<ApiResult<ProjectWorkspace>> => {
    const response = await apiService.post<ApiResult<ProjectWorkspace>>(workspacesPath(projectId), { kind, name });
    return response.data;
  },
  assign: async (
    projectId: string,
    workspaceId: string,
    body: { assignee_user_id: string | null; due: string | null },
  ): Promise<ApiResult<ProjectWorkspace>> => {
    const response = await apiService.put<ApiResult<ProjectWorkspace>>(
      `${workspacePath(projectId, workspaceId)}/assignee`,
      body,
    );
    return response.data;
  },
};
