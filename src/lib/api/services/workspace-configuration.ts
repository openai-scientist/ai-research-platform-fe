import type { ApiResult } from "@/types/api";

import apiService from "../core";
import { projectPath } from "../request";
import { workspacePath } from "./fetch-workspaces";

export type ConfigApplies = "run" | "design" | "now";

export interface ConfigurationSetting {
  key: string;
  title: string;
  help: string;
  intent: string | null;
  applies: ConfigApplies | string;
  value_schema: Record<string, unknown>;
  choices: string[] | null;
  value: unknown;
  origin: "default" | "platform" | "project" | "workspace" | string;
  set_here: boolean;
  inherited: unknown;
}

export interface ConfigurationOpenRun {
  workspace_id: string;
  run_id: string;
  number: number;
}

export interface ConfigurationView {
  scope: string;
  version: number;
  settings: ConfigurationSetting[];
  open_runs: ConfigurationOpenRun[];
}

export interface ConfigurationPatch {
  version: number;
  set?: Record<string, unknown>;
  unset?: string[];
}

export interface ConfigurationVersion {
  version: number;
  published_by_user_id: string | null;
  created_at: string;
  settings: Record<string, unknown>;
  changes: Record<string, { from: unknown; to: unknown }>;
}

export interface ConfigurationRollback {
  version: number;
  to_version: number;
}

/**
 * The configuration of a Workspace, of the project itself when `workspaceId` is null, or of the Platform
 * when `projectId` is null too (Platform Admin only; every project inherits it).
 */
const configBase = (projectId: string | null, workspaceId: string | null) => {
  if (!projectId) return "/admin/configuration";
  return workspaceId
    ? `${workspacePath(projectId, workspaceId)}/configuration`
    : `${projectPath(projectId)}/configuration`;
};

export const workspaceConfigurationApi = {
  get: async (
    projectId: string | null,
    workspaceId: string | null,
    signal?: AbortSignal,
  ): Promise<ApiResult<ConfigurationView>> => {
    const res = await apiService.get<ApiResult<ConfigurationView>>(configBase(projectId, workspaceId), undefined, {
      signal,
    });
    return res.data;
  },

  patch: async (
    projectId: string | null,
    workspaceId: string | null,
    body: ConfigurationPatch,
  ): Promise<ApiResult<ConfigurationView>> => {
    const res = await apiService.patch<ApiResult<ConfigurationView>>(configBase(projectId, workspaceId), body);
    return res.data;
  },

  listVersions: async (
    projectId: string | null,
    workspaceId: string | null,
    signal?: AbortSignal,
  ): Promise<ApiResult<ConfigurationVersion[]>> => {
    const res = await apiService.get<ApiResult<ConfigurationVersion[]>>(
      `${configBase(projectId, workspaceId)}/versions`,
      undefined,
      { signal },
    );
    return res.data;
  },

  rollback: async (
    projectId: string | null,
    workspaceId: string | null,
    body: ConfigurationRollback,
  ): Promise<ApiResult<ConfigurationView>> => {
    const res = await apiService.post<ApiResult<ConfigurationView>>(
      `${configBase(projectId, workspaceId)}/rollback`,
      body,
    );
    return res.data;
  },
};
