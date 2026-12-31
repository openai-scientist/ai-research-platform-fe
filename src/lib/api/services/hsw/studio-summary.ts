import type { ApiResult } from "@/types/api";

import apiService from "../../core";
import { workspacePath } from "../fetch-workspaces";

const withRunId = (path: string, runId?: string | null) =>
  runId ? `${path}?${new URLSearchParams({ run_id: runId })}` : path;

export interface HswObjectDetailRef {
  id: string;
  version: number;
  object_id: string | null;
}

export interface HswStudioContextPurpose {
  use?: string | null;
  users?: string | null;
  if_a?: string | null;
  if_b?: string | null;
  same_action?: boolean | null;
  [key: string]: unknown;
}

export interface HswStudioHoldout {
  rows: number | null;
  late_seal: boolean | null;
  rows_seen: number | null;
  /** A test of the project read these rows already: they open once. */
  opened?: boolean;
  seal: Record<string, unknown> | null;
}

export interface HswStudioContextData {
  version: string | null;
  readiness: string | null;
  roles: Record<string, unknown>;
  constraints: Array<Record<string, unknown>>;
  pin_status: string | null;
  pin_reason: string | null;
  rows: number | null;
  holdout: HswStudioHoldout;
}

export interface HswStudioContext {
  objective: string | null;
  objective_display: string | null;
  scope: string | null;
  intake_detail: HswObjectDetailRef | null;
  purpose: HswStudioContextPurpose | null;
  purpose_detail: HswObjectDetailRef | null;
  domain: string | null;
  domain_known: boolean;
  domain_certainty: string | null;
  data: HswStudioContextData;
  claim_ceiling: string | null;
  claim_ceiling_reasons: string[];
  question_detail: HswObjectDetailRef | null;
}

export interface HswStudioQuestion {
  detail: HswObjectDetailRef;
  title: string;
  question: string;
  role: "primary" | "alternative" | string;
  source: string | null;
  rationale: string | null;
  rationale_display: string | null;
  family: string;
  kind: string;
  population: string | null;
  unit: string | null;
  targets: Record<string, string[]>;
  signals: string[];
  hypothesis_ids: string[];
  claim_ceiling: string | null;
  claim_ceiling_reasons: string[];
  threats: string[];
  rivals: string[];
  done_when: string | null;
}

export interface HswStudioHypothesisTest {
  quantity?: string | null;
  unit?: string | null;
  rows?: string | null;
  supports?: string | null;
  refutes?: string | null;
  undecided?: string | null;
  decision?: string | null;
  direction?: string | null;
  needs_new_data?: boolean | null;
  [key: string]: unknown;
}

export interface HswStudioHypothesisSesoi {
  value?: number | string | null;
  metric?: string | null;
  source?: string | null;
  [key: string]: unknown;
}

export interface HswStudioHypothesis {
  detail: HswObjectDetailRef;
  title: string;
  claim: string;
  role: "rival" | "hypothesis" | string;
  question_id: string | null;
  form: string;
  rationale: string[];
  rationale_display: string[];
  grounds: string[];
  chain: Record<string, unknown> | null;
  refuted_if: string | null;
  rival_prediction: string | null;
  prediction: string | null;
  sesoi: HswStudioHypothesisSesoi | null;
  zone: Record<string, unknown> | string | null;
  unit: string | null;
  test: HswStudioHypothesisTest | null;
  columns: Record<string, string[]>;
  look: string | null;
  looked: string | boolean | number | null;
  limits: string[];
}

export interface HswStudioSourceDecision {
  id: string;
  version: number;
  round: string;
  outcome: string;
  criterion: string | null;
}

export interface HswStudioEvidenceCard {
  id: string;
  version: number;
  paper_id: string | null;
  title: string;
  doi: string | null;
  included: boolean;
  reason: string | null;
  criterion: string | null;
  quote: string | null;
  quote_checked: boolean;
  evidence_depth: string | null;
  based_on: string[];
}

export interface HswStudioSource {
  id: string | null;
  title: string;
  year: number | null;
  doi: string | null;
  authors: string[];
  status: string;
  reason: string | null;
  decision: HswStudioSourceDecision | null;
  card: HswStudioEvidenceCard | null;
}

export interface HswStudioDataEntry {
  id: string;
  kind: "analyses" | "findings" | "patterns" | string;
  data_version: string | null;
}

export interface HswStudioHypothesisLink {
  hypothesis_id: string;
  version: number;
  statement: string;
  refs: string[];
  verified_source_ids: string[];
}

export interface HswStudioGap {
  id?: string;
  kind?: string;
  text?: string;
  scope?: string;
  cards?: string[];
  justification?: {
    known?: string;
    open_problem?: string;
    contribution?: string;
  } | null;
  [key: string]: unknown;
}

export interface HswStudioEvidence {
  flow: Record<string, number>;
  screening: {
    protocol_id?: string | null;
    criteria?: Record<string, unknown> | null;
    reports?: unknown[];
    stages?: Record<string, unknown>;
    revisit?: unknown;
  };
  sources: HswStudioSource[];
  verified_literature: HswStudioEvidenceCard[];
  data_entries: HswStudioDataEntry[];
  data_version: string | null;
  hypothesis_links: HswStudioHypothesisLink[];
  gaps: HswStudioGap[];
  stale_card_ids: string[];
}

export interface HswStudioCritiqueResolution {
  id: string;
  version: number;
  outcome: string;
  why: string;
  by: string | null;
  evidence: unknown;
  needs: unknown;
}

export interface HswStudioCritiqueObjection {
  id: string;
  number: number;
  subject: string;
  check: string | null;
  text: string;
  severity: string | null;
  blocking: boolean;
  status: string | null;
  evidence: unknown;
  rejected_why: string | null;
  clear_when: string | null;
  /** What goes wrong when nobody acts on it; empty on a review made before it was asked. */
  harm?: string | null;
  resolution: HswStudioCritiqueResolution | null;
}

export interface HswStudioExitCheck {
  name: string;
  state: "pass" | "fail" | "na" | "unknown" | string;
  why: string | null;
  evidence: Record<string, unknown>;
}

export interface HswStudioExitRequirement {
  step: string;
  applicable: boolean;
  why_not: string | null;
  checks: HswStudioExitCheck[];
  pending: HswStudioExitCheck[];
}

export interface HswStudioEthicsItem {
  key?: string;
  question?: string;
  system?: string;
  answered?: boolean;
  known?: boolean;
  answer?: string;
  choice?: string;
  reason?: string;
  [key: string]: unknown;
}

export interface HswStudioReview {
  workflow: {
    current_phase: string | null;
    visited: string[];
    summarized: string[];
  };
  critique: {
    id: string | null;
    version: number | null;
    state: string | null;
    recorded_state: string | null;
    reason: string | null;
    model: string | null;
    on: string[];
    basis_sha256: string | null;
    objections: HswStudioCritiqueObjection[];
    blockers: Array<Record<string, unknown>>;
    /** Review rounds the open Run has used and may use; null outside an open Run. */
    rounds?: { used: number; max: number } | null;
  };
  preflight: HswStudioExitRequirement;
  exit_requirements: HswStudioExitRequirement[];
  readiness: {
    level: string | null;
    levels: Array<{
      level: string;
      reached: boolean;
      conditions: Array<{ name: string; holds: boolean; why: string }>;
    }>;
    notes?: Array<string | Record<string, unknown>>;
    [key: string]: unknown;
  };
  ethics: {
    items?: HswStudioEthicsItem[];
    review?: { decision?: string; answer?: string; known?: boolean } | null;
    warnings?: string[];
    [key: string]: unknown;
  } | null;
  limitations: {
    carried: Array<string | Record<string, unknown>>;
    readiness_notes: Array<string | Record<string, unknown>>;
  };
  handoff: {
    current: boolean;
    latest: {
      id: string;
      version: number;
      question: string | null;
      document_sha256: string | null;
      document_available: boolean;
      basis_sha256: string | null;
      current: boolean;
      published_readiness?: HswStudioReview["readiness"] | null;
      published_critique_state?: string | null;
    } | null;
  };
  provenance: {
    data_version: string | null;
    pin_status: string | null;
    pin_reason: string | null;
    data_handoff: Record<string, unknown> | null;
  };
}

export interface HswStudioSummary {
  context: HswStudioContext;
  questions: HswStudioQuestion[];
  hypotheses: HswStudioHypothesis[];
  evidence: HswStudioEvidence;
  review: HswStudioReview;
}

export const hswStudioSummaryApi = {
  getSummary: async (
    projectId: string,
    workspaceId: string,
    runId: string,
    signal?: AbortSignal,
  ): Promise<ApiResult<HswStudioSummary>> => {
    const path = withRunId(`${workspacePath(projectId, workspaceId)}/question/studio-summary`, runId);
    const response = await apiService.get<ApiResult<HswStudioSummary>>(path, undefined, { signal });
    return response.data;
  },
};
