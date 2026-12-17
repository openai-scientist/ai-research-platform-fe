import type { ApiResult } from "@/types/api";

import apiService from "../../core";
import { dataWorkspacePath } from "../fetch-workspaces";
import { withRunScope } from "./run-scope";

export interface SkillEntryItem {
  name: string;
  description: string;
  when: string;
  scope: "platform" | "project" | string;
  source: string;
  version: number;
  sha256: string;
  status: string;
  pinned: boolean;
  upgrade: { version: number } | null;
}

export interface SkillUpgradeResponse {
  name: string;
  from: number;
  version: number;
  sha256: string;
}

const base = (projectId: string, workspaceId: string) => dataWorkspacePath(projectId, workspaceId);

export const dswSkills = {
  listSkills: async (
    projectId: string,
    workspaceId: string,
    signal?: AbortSignal,
  ): Promise<ApiResult<SkillEntryItem[]>> => {
    const response = await apiService.get<ApiResult<SkillEntryItem[]>>(
      `${base(projectId, workspaceId)}/skills`,
      undefined,
      { signal },
    );
    return response.data;
  },

  upgradeSkill: async (
    projectId: string,
    workspaceId: string,
    name: string,
    runId?: string | null,
  ): Promise<ApiResult<SkillUpgradeResponse>> => {
    const response = await apiService.post<ApiResult<SkillUpgradeResponse>>(
      withRunScope(`${base(projectId, workspaceId)}/skills/${encodeURIComponent(name)}/upgrade`, runId),
    );
    return response.data;
  },
};
