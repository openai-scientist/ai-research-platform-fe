import type { ApiResult } from "@/types/api";

import apiService from "../core";
import { projectPath } from "../request";
import { workspacePath } from "./fetch-workspaces";
import type { WorkspaceRunRecord } from "./hsw";

export interface StageRun extends WorkspaceRunRecord {
  workspace: { id: string; kind: string | null; name: string | null };
  datasets?: RunDataset[];
  inputs?: unknown[];
  plan?: Record<string, unknown> | null;
}

export interface RunDataset {
  dataset_id: string;
  dataset_name: string | null;
  version_id: string;
  number: number;
  kind: string;
  rows: number | null;
  role: string;
  key?: string;
}

export interface RunPreview {
  datasets: RunDataset[];
  combination: Record<string, unknown> | null;
  opens_workspace: boolean;
  queues_checks: boolean;
  starts_agent: boolean;
}

export interface RunInput {
  dataset_version_id: string;
  role: "primary" | "stack" | "lookup";
  key?: string;
  package_sha256?: string | null;
}

export interface QuestionRunIntakeInput {
  mode: "literature_only";
  objective?: string | null;
  documents?: Array<{ file_id: string; sha256?: string | null }>;
  public_sources?: "selected_only" | "search_allowed" | "propose_first";
}

export interface RunStart {
  title: string;
  purpose?: string;
  inputs?: RunInput[];
  aim?: "explore" | "predict_or_test" | "describe" | "prepare_for_others";
  outcome?: string;
  until?: string;
  mode?: "guided" | "together" | "auto";
  defer_checks?: boolean;
  question_link_id?: string;
  question_intake?: QuestionRunIntakeInput;
}

export interface RunDetail extends StageRun {
  records: Array<Record<string, unknown>>;
  next_after: number | null;
}

export function extractRunRecipeRevision(detail: RunDetail | undefined): number | null {
  const objects = (detail?.outputs as { objects?: unknown } | null | undefined)?.objects;
  if (!Array.isArray(objects)) return null;
  let best: number | null = null;
  for (const item of objects) {
    if (!item || typeof item !== "object") continue;
    const rec = item as Record<string, unknown>;
    if (rec.kind === "recipe" && typeof rec.version === "number" && Number.isFinite(rec.version)) {
      if (best === null || rec.version > best) best = rec.version;
    }
  }
  return best;
}

export const stageRuns = {
  history: async (projectId: string, signal?: AbortSignal) =>
    (await apiService.get<ApiResult<StageRun[]>>(`${projectPath(projectId)}/history`, undefined, { signal })).data,
  detail: async (
    projectId: string,
    workspaceId: string,
    runId: string,
    after: number,
    signal?: AbortSignal,
    limit?: number,
  ) =>
    (
      await apiService.get<ApiResult<RunDetail>>(
        `${workspacePath(projectId, workspaceId)}/runs/${encodeURIComponent(runId)}`,
        limit !== undefined ? { after, limit } : { after },
        { signal },
      )
    ).data,
  preview: async (projectId: string, workspaceId: string, body: RunStart) =>
    (await apiService.post<ApiResult<RunPreview>>(`${workspacePath(projectId, workspaceId)}/runs/preview`, body)).data,
  start: async (projectId: string, workspaceId: string, body: RunStart) =>
    (await apiService.post<ApiResult<WorkspaceRunRecord>>(`${workspacePath(projectId, workspaceId)}/runs`, body)).data,
  finish: async (
    projectId: string,
    workspaceId: string,
    runId: string,
    status: "completed" | "stopped" | "abandoned",
    reason?: string,
    options?: {
      handoff?: boolean;
      revision?: number;
      restatement?: string | null;
    },
  ) =>
    (
      await apiService.post<ApiResult<WorkspaceRunRecord>>(
        `${workspacePath(projectId, workspaceId)}/runs/${encodeURIComponent(runId)}/finish`,
        {
          status,
          reason: reason ? reason : null,
          ...(options?.handoff ? { handoff: true } : {}),
          ...(options?.revision !== undefined ? { revision: options.revision } : {}),
          ...(options?.restatement ? { restatement: options.restatement } : {}),
        },
      )
    ).data,
};
