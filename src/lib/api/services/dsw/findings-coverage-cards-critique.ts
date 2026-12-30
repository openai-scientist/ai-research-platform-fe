import type { ApiResult } from "@/types/api";

import apiService from "../../core";
import { dataWorkspacePath } from "../fetch-workspaces";
import type { DocumentExtractItem } from "./dictionary-context-documents";
import { withRunScope } from "./run-scope";

export type FindingStatus = "error" | "signal" | "unknown";
export type FindingSource = "library" | "agent" | "rejected";
export type DataPart = "all" | "exploration";

export interface FindingItem {
  type: "Finding";
  id: string;
  version: number;
  based_on: string[];
  check: string;
  check_version: string;
  kind: string;
  params: Record<string, unknown>;
  seed: number | null;
  columns: string[];
  counts: Record<string, unknown>;
  statistics: Record<string, unknown>;
  status: FindingStatus;
  part: DataPart;
  reads_outcome: boolean;
  source: FindingSource;
  reason: string | null;
  attempts: Record<string, number>;
  documented?: DocumentExtractItem[];
  history?: FindingItem[];
}

export interface ClassificationRequest {
  status: FindingStatus;
  reason: string;
}

export interface RestorationRequest {
  reason?: string;
}

export interface CoverageFindingSummary {
  id: string;
  check: string;
  kind: string;
  columns: string[];
  status: FindingStatus;
  readings: string[];
  skill: string | null;
}

export interface CoverageEntry {
  kind: string;
  name: string;
  checks: string[];
  state: "checked" | "not_applicable" | "unchecked";
  reasons: string[];
  findings?: CoverageFindingSummary[];
  skill?: string | null;
}

export interface CoverageCard {
  type: "Coverage";
  id: string | null;
  version: number;
  based_on: string[];
  target: string;
  suite_version: string;
  entries: CoverageEntry[];
  see_also: Record<string, unknown>[];
}

export interface CardTechnical {
  text: string;
  sources: Record<string, unknown>[];
}

export interface CardExplanationLevels {
  short: string;
  paragraph: string;
  technical: CardTechnical;
}

export interface FindingCard {
  id: string;
  kind: string;
  columns: string[];
  observed: string;
  numbers: Record<string, unknown>;
  readings: string[] | null;
  status: FindingStatus;
  status_basis: string;
  explanation: CardExplanationLevels;
  missing: Record<string, string>;
}

export interface ProposalCard {
  id: string;
  source: "working_revision";
  state: string;
  what: Record<string, unknown>;
  tier: Record<string, unknown>;
  why: Record<string, unknown>;
  impact: Record<string, unknown> | null;
  risk: string | null;
  alternatives: Record<string, unknown>[] | null;
  question_effect: Record<string, unknown> | null;
  missing: Record<string, string>;
}

export interface CardsResponse {
  findings: FindingCard[];
  proposals: ProposalCard[];
  missing: string | null;
}

export interface SandboxRunItem {
  type: "Run";
  id: string;
  version: number;
  based_on: string[];
  command: string;
  tables: Record<string, string>;
  image: string;
  execution_status: "succeeded" | "failed";
  output_status: "shown" | "partial" | "withheld";
  reason_code: string | null;
  exit_code: number | null;
  output: Record<string, unknown> | null;
  output_sha256: string | null;
  reads_outcome: boolean;
  sequence: number;
}

export type CritiqueState = "running" | "done" | "not_independent" | "stale" | "failed" | "unavailable";

/** `limit`: the point is right and stays, as a limitation of the data. */
export type CritiqueAnswer = "fixed" | "limit" | "disagree";

/** A point of the review as it stands now: only the reviewer closes it, whatever was answered. */
export interface CritiquePoint {
  /** Its number in the list of disagreements. */
  id: number;
  where: string;
  harm: string;
  /** `blocks`: it breaks an integrity rule and holds the handoff; `minor`: no answer is asked. */
  level: "blocks" | "important" | "minor";
  answer: CritiqueAnswer | "mentioned" | null;
  reason: string;
  /** "the researcher" or "the assistant". */
  by: string;
  /** What the reviewer said when it read again after the answer; null when nobody did. */
  closed: boolean | null;
  why: string;
}

export interface CritiqueDisagreement {
  kind?: "missed" | "step" | "conclusion";
  text: string;
  critic_evidence: string[];
  assistant_evidence: string[];
  status: "open" | "unreproduced" | "rejected";
  reason?: string;
  unsourced_numbers?: string[];
  /** Absent for one whose evidence did not hold. */
  point?: CritiquePoint;
}

export interface CritiqueDecisionRequest {
  answer: CritiqueAnswer;
  reason: string;
}

type CritiqueWire = { points?: CritiquePoint[]; critique?: { disagreements?: Partial<CritiqueDisagreement>[] } };

/** Each disagreement with its point as it stands; newer reviews name all their evidence in one list. */
export function withPoints(critique: CritiqueResponse): CritiqueResponse {
  const wire = critique as CritiqueWire | null;
  if (!wire?.critique?.disagreements) return critique;
  const disagreements = wire.critique.disagreements.map((item, index) => ({
    ...item,
    critic_evidence: item.critic_evidence ?? (item as { evidence?: string[] }).evidence ?? [],
    assistant_evidence: item.assistant_evidence ?? [],
    point: wire.points?.find((point) => point.id === index),
  }));
  return { ...wire, critique: { ...wire.critique, disagreements } } as CritiqueResponse;
}

export type CritiqueResponse =
  | null
  | { state: "running" }
  | {
      object_id: string;
      version: number;
      state: Exclude<CritiqueState, "running">;
      dataset_version: string | null;
      limitations: string[];
      /** Absent while a critique that failed or became unavailable is reported by its state alone. */
      critique?: {
        state: string;
        model?: string | null;
        reason?: string;
        limitation?: string;
        dataset_version?: string | null;
        findings?: Record<string, unknown>[];
        disagreements?: CritiqueDisagreement[];
        text?: string;
        runs?: string[];
        looks?: number;
        steps?: string[];
      };
    };

const base = (projectId: string, workspaceId: string) => dataWorkspacePath(projectId, workspaceId);

export const dswFindingsCoverageCardsCritique = {
  listFindings: async (
    projectId: string,
    workspaceId: string,
    source?: FindingSource,
    signal?: AbortSignal,
    runId?: string | null,
  ): Promise<ApiResult<FindingItem[]>> => {
    const response = await apiService.get<ApiResult<FindingItem[]>>(
      withRunScope(`${base(projectId, workspaceId)}/findings`, runId),
      source ? { source } : undefined,
      { signal },
    );
    return response.data;
  },

  classifyFinding: async (
    projectId: string,
    workspaceId: string,
    findingId: string,
    body: ClassificationRequest,
    runId?: string | null,
  ): Promise<ApiResult<FindingItem>> => {
    const response = await apiService.post<ApiResult<FindingItem>>(
      withRunScope(`${base(projectId, workspaceId)}/findings/${encodeURIComponent(findingId)}/classification`, runId),
      body,
    );
    return response.data;
  },

  restoreFinding: async (
    projectId: string,
    workspaceId: string,
    findingId: string,
    body: RestorationRequest = {},
    runId?: string | null,
  ): Promise<ApiResult<FindingItem>> => {
    const response = await apiService.post<ApiResult<FindingItem>>(
      withRunScope(`${base(projectId, workspaceId)}/findings/${encodeURIComponent(findingId)}/restore`, runId),
      body,
    );
    return response.data;
  },

  getCoverage: async (
    projectId: string,
    workspaceId: string,
    signal?: AbortSignal,
  ): Promise<ApiResult<CoverageCard>> => {
    const response = await apiService.get<ApiResult<CoverageCard>>(
      `${base(projectId, workspaceId)}/coverage`,
      undefined,
      { signal },
    );
    return response.data;
  },

  getCards: async (projectId: string, workspaceId: string, signal?: AbortSignal): Promise<ApiResult<CardsResponse>> => {
    const response = await apiService.get<ApiResult<CardsResponse>>(
      `${base(projectId, workspaceId)}/cards`,
      undefined,
      {
        signal,
      },
    );
    return response.data;
  },

  getRun: async (
    projectId: string,
    workspaceId: string,
    runId: string,
    signal?: AbortSignal,
  ): Promise<ApiResult<SandboxRunItem>> => {
    const response = await apiService.get<ApiResult<SandboxRunItem>>(
      `${base(projectId, workspaceId)}/runs/${encodeURIComponent(runId)}`,
      undefined,
      { signal },
    );
    return response.data;
  },

  getCritique: async (
    projectId: string,
    workspaceId: string,
    signal?: AbortSignal,
    runId?: string | null,
  ): Promise<ApiResult<CritiqueResponse>> => {
    const response = await apiService.get<ApiResult<CritiqueResponse>>(
      withRunScope(`${base(projectId, workspaceId)}/critique`, runId),
      undefined,
      { signal },
    );
    return { ...response.data, data: withPoints(response.data.data) };
  },

  startCritique: async (
    projectId: string,
    workspaceId: string,
    runId?: string | null,
  ): Promise<ApiResult<{ state: "running" }>> => {
    const response = await apiService.post<ApiResult<{ state: "running" }>>(
      withRunScope(`${base(projectId, workspaceId)}/critique`, runId),
    );
    return response.data;
  },

  decideDisagreement: async (
    projectId: string,
    workspaceId: string,
    index: number,
    body: CritiqueDecisionRequest,
    runId?: string | null,
  ): Promise<ApiResult<Record<string, unknown>>> => {
    const response = await apiService.post<ApiResult<Record<string, unknown>>>(
      withRunScope(`${base(projectId, workspaceId)}/critique/disagreements/${index}/decision`, runId),
      body,
    );
    return response.data;
  },
};
