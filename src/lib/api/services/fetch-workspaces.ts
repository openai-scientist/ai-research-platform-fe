import type { ApiResult } from "@/types/api";

import apiService from "../core";
import { projectPath } from "../request";

/** The stages of a study that have a workspace; Writing has none. */
export const WORKSPACE_KINDS = ["data", "question", "design", "execution"] as const;
export type WorkspaceKind = (typeof WORKSPACE_KINDS)[number];

export const WORKSPACE_KIND_INFO: Record<WorkspaceKind, { label: string; stage: string; description: string }> = {
  data: {
    label: "Data preparation",
    stage: "Dataset",
    description:
      "Check, clean and explore one dataset with the agent, then publish a Data Card for the next stages. Your files are in Datasets.",
  },
  question: {
    label: "Hypothesis",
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
    description: "Run a design that was approved in Design, and follow its results.",
  },
};

export interface ProjectWorkspace {
  id: string;
  project_id: string;
  kind: string;
  name: string;
  last_seq: number;
  created_at?: string;
  archived_at?: string | null;
  stage_workspace_id?: string | null;
}

/** Backend lists older workspaces first; use the id to break timestamp ties when available. */
export function defaultStageWorkspace(items: readonly ProjectWorkspace[], kind: WorkspaceKind) {
  return items
    .filter(
      (item) => item.kind === kind && !item.archived_at && !item.stage_workspace_id && !/^\[dsw-run:/i.test(item.name),
    )
    .sort((a, b) =>
      a.created_at && b.created_at ? a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id) : 0,
    )[0];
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
};
