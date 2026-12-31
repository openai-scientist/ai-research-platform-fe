import type { ApiResult } from "@/types/api";

import apiService from "../core";
import { projectPath } from "../request";
import { workspacePath } from "./fetch-workspaces";
import type { WorkspaceRunRecord } from "./hsw";

export interface StageRun extends WorkspaceRunRecord {
  workspace: { id: string; kind: string | null; name: string | null; primary?: boolean };
  datasets?: RunDataset[];
  inputs?: unknown[];
  plan?: Record<string, unknown> | null;
  question_intake?: {
    mode: "literature_only" | "dsw";
    objective?: string | null;
    public_sources?: string;
    documents?: Array<{ file_id: string; sha256?: string | null }>;
  } | null;
  lineage?: { link?: { id: string; version?: number; source_workspace_id?: string; source_run_id?: string } } | null;
}

export interface RunDataset {
  dataset_id: string;
  dataset_name: string | null;
  version_id: string;
  number: number;
  kind: string;
  layout?: string | null;
  package_sha256?: string | null;
  rows: number | null;
  role: string;
  key?: string;
}

export interface RunPreview {
  split?: RunSplit | null;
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

export interface RunSplit {
  method: "random" | "tail_by_order" | "by_time" | "by_group";
  fraction: number;
  column?: string;
}

export interface RunStart {
  title: string;
  purpose?: string;
  inputs?: RunInput[];
  aim?: "explore" | "predict_or_test" | "describe" | "prepare_for_others";
  outcome?: string;
  split?: RunSplit;
  until?: string;
  defer_checks?: boolean;
  question_link_id?: string;
  question_intake?: QuestionRunIntakeInput;
}

/** One estimate behind an answer, and where it was read from. */
export interface ClosingNumber {
  what: string | null;
  estimate: number;
  low: number | null;
  high: number | null;
  interval_level?: number | null;
  unit: string | null;
  in_words?: string | null;
  size_that_matters: number | null;
  source: { stage: string; analysis: string; where: Record<string, unknown>; run?: string };
}

/** The page a study ends with at one run (`logos.closing/1`): the answer so far and what it lacks. */
export interface RunClosing {
  run: { id: string; number: number; title: string | null; status: string; finished_at: string | null };
  question: string | null;
  answered: boolean;
  answer: string;
  why_not_answered: string | null;
  /** Null when there is no answer, or several that each have their own. */
  level: string | null;
  numbers: ClosingNumber[];
  person_says: Array<{ what: string; text: string }>;
  other_looks: Array<{ run: string; stage: string; what: string | null; output: Record<string, unknown> }>;
  not_done: string[];
  could_change_it: string[];
  /** Frozen when the run ended early; any other run is read as it is now. */
  kept: boolean;
}

export interface RunDetail extends StageRun {
  goal_review?: { seq: number; reason: string; suggestion: string | null } | null;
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
  /** Read live for a run nobody ended early, which gathers what every stage holds: it can take a minute. */
  closing: async (projectId: string, workspaceId: string, runId: string, signal?: AbortSignal) =>
    (
      await apiService.get<ApiResult<RunClosing>>(
        `${workspacePath(projectId, workspaceId)}/runs/${encodeURIComponent(runId)}/closing`,
        undefined,
        { signal, timeout: 120_000 },
      )
    ).data,
  preview: async (projectId: string, workspaceId: string, body: RunStart) =>
    (
      await apiService.post<ApiResult<RunPreview>>(`${workspacePath(projectId, workspaceId)}/runs/preview`, body, {
        timeout: 600_000,
      })
    ).data,
  // Opening a run reads and measures its data, minutes for a large collection; the run exists before
  // that ends, so a short timeout would invite a second run.
  start: async (projectId: string, workspaceId: string, body: RunStart) =>
    (
      await apiService.post<ApiResult<WorkspaceRunRecord>>(`${workspacePath(projectId, workspaceId)}/runs`, body, {
        timeout: 600_000,
      })
    ).data,
  resolveGoal: async (
    projectId: string,
    workspaceId: string,
    runId: string,
    decision: { seq: number } & ({ action: "update"; purpose: string } | { action: "stop" }),
  ) =>
    apiService.post<ApiResult<{ action: "update" | "stop" }>>(
      `${workspacePath(projectId, workspaceId)}/runs/${encodeURIComponent(runId)}/goal-review`,
      decision,
    ),
  finish: async (
    projectId: string,
    workspaceId: string,
    runId: string,
    status: "completed" | "stopped" | "abandoned",
    reason?: string,
    options?: {
      handoff?: boolean;
      /** The next stage gets it with the same decision, or the Project Manager is asked when there is another one. */
      handOn?: boolean;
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
          ...(options?.handOn ? { hand_on: true } : {}),
          ...(options?.revision !== undefined ? { revision: options.revision } : {}),
          ...(options?.restatement ? { restatement: options.restatement } : {}),
        },
      )
    ).data,
};
