import type { ApiResult } from "@/types/api";

import apiService from "../../core";
import { dataWorkspacePath } from "../fetch-workspaces";
import type { HandedConstraint, Readiness } from "./handoff";
import { withRunScope } from "./run-scope";

export const DIAGNOSE_GROUP_KEYS = [
  "missing",
  "duplicates",
  "unusual values",
  "labels",
  "pattern shifts",
  "relationships",
  "other",
] as const;

export type DiagnoseGroupKey = (typeof DIAGNOSE_GROUP_KEYS)[number];

export const DIAGNOSE_GROUP_LABELS: Record<DiagnoseGroupKey, string> = {
  missing: "Missing values",
  duplicates: "Duplicates",
  "unusual values": "Unusual values",
  labels: "Inconsistent labels",
  "pattern shifts": "Pattern changes",
  relationships: "Relationships",
  other: "Other checks",
};

export interface StudioSummaryBrief {
  id?: string;
  version?: number;
  domain?: string | null;
  certainty?: string | null;
  datasheet?: Record<string, unknown> | null;
  evidence?: unknown;
  alternatives?: unknown;
  reason?: string | null;
  stale?: boolean;
}

export interface StudioSummaryDictionaryColumn {
  id?: string;
  version?: number;
  column: string;
  meaning?: string | null;
  unit?: string | null;
  role?: string | null;
  sourced?: boolean;
  label?: string | null;
  document?: string | null;
  confirmed_by?: string | null;
  stale?: boolean;
  display?: {
    meaning?: string | null;
    meaning_excerpt?: boolean;
  };
}

export interface StudioSummaryDictionary {
  columns: StudioSummaryDictionaryColumn[];
  document_count: number;
  extract_count: number;
}

export interface StudioSummarySurvey {
  dataset_version?: string | null;
  dataset_name?: string | null;
  rows?: number | null;
  columns?: number | null;
  outcome?: string | null;
  findings?: number | null;
  clear?: number | null;
  skipped?: number | null;
  affected_columns?: number | null;
  by_check?: Record<string, number> | null;
  recommendation?: string | null;
  looks?: number | null;
}

export interface StudioSummaryDiagnoseFinding {
  id?: string;
  version?: number;
  check?: string | null;
  kind?: string | null;
  columns?: string[];
  status?: string | null;
  reason?: string | null;
  source?: string | null;
  part?: string | null;
  based_on?: unknown;
  documented?: boolean;
  stale?: boolean;
  counts?: Record<string, unknown> | null;
  statistics?: Record<string, unknown> | null;
  display?: {
    reason?: string | null;
    reason_excerpt?: boolean;
  };
  treatments?: string[];
}

export interface StudioSummaryDiagnose {
  groups: Record<string, StudioSummaryDiagnoseFinding[]>;
  total: number;
  classified: number;
  open: number;
  other_results: number;
  signals: number;
  treated: number;
}

export interface StudioSummaryTreatStep {
  id?: string;
  version?: number;
  kind?: string | null;
  step_class?: string | null;
  columns?: string[];
  params?: Record<string, unknown> | null;
  findings?: string[];
  reason?: string | null;
  state?: string | null;
  reviewer?: string | null;
  review_reason?: string | null;
  evidence?: unknown;
  basis?: unknown;
  approved_by?: string | null;
  stale?: boolean;
  display?: {
    reason?: string | null;
    alternative?: string | null;
    not_chosen_because?: string | null;
  };
}

export interface StudioSummaryEdaObservation {
  text: string;
  title?: string | null;
  columns: string[];
  based_on: unknown[];
  source: string;
  n?: number | null;
  part?: string | null;
}

export type StudioCheckStatus = "passed" | "blocked" | "unavailable";

export interface StudioCheckCounts {
  total: number;
  available: number;
  passed: number;
  blocked: number;
  unavailable: number;
}

export interface StudioReadinessCheckItem {
  name: string;
  tier?: string | null;
  status: StudioCheckStatus;
  why?: string | null;
}

export interface StudioReadinessTier {
  level: string;
  reached?: boolean | null;
  counts: StudioCheckCounts;
  checks: StudioReadinessCheckItem[];
}

export interface StudioVerificationCheckItem {
  name: string;
  status: StudioCheckStatus;
  why?: string | null;
}

export interface StudioPhaseBlocker {
  phase: string;
  name: string;
  state: string;
  why?: string | null;
  evidence?: Record<string, unknown>;
}

export interface StudioCritiqueDisagreement {
  index: number;
  kind?: string | null;
  objection?: string | null;
  status?: string | null;
  reason?: string | null;
  severity?: string | null;
  critic_evidence?: unknown;
  assistant_evidence?: unknown;
  decision?: {
    choice?: string | null;
    reason?: string | null;
    by?: string | null;
    at?: string | null;
  } | null;
  display?: {
    objection?: string | null;
    decision_choice?: string | null;
    decision_reason?: string | null;
    raw_index: number;
  };
  clear_when?: string | null;
  blocking_purposes?: string[];
}

export interface StudioLimitationItem {
  source: "verification" | "critique" | string;
  detail: unknown;
}

export interface StudioReviewSummary {
  workflow: {
    current_phase: string | null;
    summarized_phases: string[];
    history_available: boolean;
  };
  publication: {
    published: boolean;
  };
  readiness: {
    level: string | null;
    assessed: boolean;
    counts: StudioCheckCounts;
    tiers: StudioReadinessTier[];
    scoped: Array<Record<string, unknown>>;
  };
  verification: {
    available: boolean;
    verification_id: string | null;
    counts: StudioCheckCounts | null;
    checks: StudioVerificationCheckItem[];
  };
  blockers: {
    readiness: StudioReadinessCheckItem[];
    phases: StudioPhaseBlocker[];
  };
  limitations: {
    total: number;
    items: StudioLimitationItem[];
    scoped_total: number;
  };
  critique: {
    state: string | null;
    object_id: string | null;
    version: number | null;
    dataset_version: string | null;
    total: number;
    disagreements: StudioCritiqueDisagreement[];
  };
  safeguards: {
    constraints: HandedConstraint[];
    note: string;
  };
  provenance: {
    clean_version: string | null;
    verification_id: string | null;
  };
}

export interface StudioSummary {
  brief: StudioSummaryBrief | null;
  dictionary: StudioSummaryDictionary;
  survey: StudioSummarySurvey | null;
  diagnose: StudioSummaryDiagnose;
  treat: {
    steps: StudioSummaryTreatStep[];
  };
  eda: {
    observations: StudioSummaryEdaObservation[];
  };
  readiness: Readiness | null;
  review: StudioReviewSummary;
}

/** Kinds that are no problem of the data, as the backend lists them (`NOT_PROBLEMS`): nothing to classify. */
export const NON_PROBLEM_KINDS: ReadonlySet<string> = new Set([
  "clear",
  "skipped",
  "outcome_profile",
  "noise_reference",
  "outcome_association",
  "leakage_reference",
]);

export function isActionableDiagnoseFinding(finding: Pick<StudioSummaryDiagnoseFinding, "kind" | "source">): boolean {
  return !NON_PROBLEM_KINDS.has(finding.kind ?? "") && finding.source !== "rejected";
}

/** `keptWasRead`: the rows kept aside were already looked at, so they can confirm nothing new. */
export function formatReadinessLevelLabel(
  level: string | null | undefined,
  assessed: boolean,
  keptWasRead = false,
): string {
  if (!assessed || !level) return "Not assessed";
  const normalized = level.toLowerCase();
  if (keptWasRead && normalized !== "preparing") return "Ready for exploration";
  if (normalized === "confirmation" || normalized === "confirmatory") return "Ready for confirmation";
  if (normalized === "analysis") return "Ready for analysis";
  if (normalized === "exploration" || normalized === "exploratory") return "Exploration only";
  if (normalized === "preparing") return "Preparing";
  return level.replaceAll("_", " ").replace(/^\w/, (c) => c.toUpperCase());
}

export const dswStudioSummary = {
  getSummary: async (
    projectId: string,
    workspaceId: string,
    signal?: AbortSignal,
    runId?: string | null,
  ): Promise<ApiResult<StudioSummary>> => {
    const path = withRunScope(`${dataWorkspacePath(projectId, workspaceId)}/studio-summary`, runId);
    const response = await apiService.get<ApiResult<StudioSummary>>(path, undefined, { signal });
    return response.data;
  },
};
