import type { ApiResult } from "@/types/api";

import apiService from "../core";
import { projectPath } from "../request";
import type { WorkspaceRunRecord } from "./hsw";

/* The Execution Workspace: a family of locked designs carried out as locked, up to the research package.
   The shapes are those of the backend's answers. */

export type Part = "development" | "sealed";

export interface ExecutionMember {
  design_id: string;
  version: number;
  title: string;
  member: string;
  kind: string;
  primary: boolean;
  level: string;
  lock_hash: string;
}

export interface ExecutionFamily {
  object_id: string;
  version: number;
  key: string;
  combine: string | null;
  data: { sealed: { method: string; rows: number; spent: boolean } | null };
  members: ExecutionMember[];
  /** The designs that also run on the rows kept aside. */
  confirms: string[];
  /** The parts each design runs on. */
  parts: Record<string, Part[]>;
}

export interface Evidence {
  estimate: number;
  method?: string;
}

export interface SandboxRun {
  design: string;
  part: Part;
  status: "running" | "done" | "interrupted";
  job_id: string;
  fork?: string | null;
  deadline?: string | null;
  failure?: unknown;
  result?: {
    items: { key: string; label: string; metric: string; compared: string; reference: string; evidence: Evidence }[];
    arms: { config: string; name: string; metric: string; value: number }[];
    rows: number;
    not_computed: unknown[];
  } | null;
  check?: { status: string; problems: unknown[] } | null;
  seconds?: number | null;
  at?: string | null;
}

export interface Decision {
  key: string;
  conclusion: string;
  text: string;
  interval: [number, number] | null;
  estimate: number | null;
  /** The error rate the rule was read at: the interval covers the rest. */
  alpha?: number;
}

export interface Reading {
  design: string;
  member: string;
  part: Part;
  key: string;
  item: string;
  level: string;
  reasons: string[];
  decision: Decision | null;
  why_no_conclusion: string | null;
}

/** An extra analysis the locked plan asked for. */
export interface Fork {
  design: string;
  member: string;
  part: Part;
  fork: string;
  name: string;
  kind: string;
  item: string | null;
  decision: Decision | null;
  holds: boolean | null;
  why: string | null;
}

export interface Analysis {
  seq: number;
  member: string;
  part: Part;
  purpose: string;
  result: {
    items?: { label: string; n?: number; estimate: number | null; low?: number | null; high?: number | null }[];
    notes?: string | null;
  } | null;
  failure: unknown;
  level: string;
  at: string;
}

export interface Review {
  stage: string;
  state: string;
  reason: string | null;
  points: { id: string; on: string; text: string; taken_up_by: { kind: string; ref: string | number }[] }[];
  seq: number;
}

export interface Seal {
  reason: string;
  opened_before: boolean;
  at: string;
  by?: string | null;
}

export interface PackageSummary {
  object_id: string;
  version: number;
  title: string;
  stale: string[];
}

export interface ExecutionState {
  /** Null with no handed design: `note` says why. */
  family: ExecutionFamily | null;
  note?: string;
  data_readable?: boolean;
  runs: SandboxRun[];
  seal: Seal | null;
  seal_warnings: unknown[];
  deviations: { design: string; what: string; why: string; changes_test: boolean; by: string; at: string }[];
  reading: { readings: Reading[]; forks: Fork[]; not_computed: unknown[] } | null;
  conclusions: Record<string, { member: string; text: string; by: string }>;
  drafts: Record<string, { member: string; text: string }>;
  analyses: Analysis[];
  requests: { what: string; why: string; to: string; at: string }[];
  reviews: Review[];
  asked: { moment: string; turn_id: string; session_id: string }[];
  package: PackageSummary | null;
}

export type PhaseKey = "receive" | "run" | "confirm" | "read" | "package";

export interface ExecutionPhase {
  phase: number;
  key: PhaseKey;
  name: string;
  value: string;
  state: "done" | "in_progress" | "not_started" | "not_applicable";
  current: boolean;
  ready: boolean;
  why_not: string;
  exit: { key: string; text: string; met: boolean; why: string; hint: string }[];
}

export interface ExecutionPhases {
  phases: ExecutionPhase[];
  current: PhaseKey;
}

export interface ExecutionDesign {
  design: string;
  member: string;
  question: string;
  level: string;
  estimand: { population: string; contrast: string; outcome: string; measure: string };
  metric: string;
  rule: { smallest_difference: number | null; higher_is_better: boolean; text: string };
  /** `arm` and `columns`: what a configuration that compares sets of columns is given. */
  configs: {
    id: string;
    model: string;
    role: string;
    arm_label: string | null;
    arm?: string | null;
    columns?: string[];
  }[];
  features: string[];
}

/** What the package holds, or would hold: the plan in full, readable before any result. */
export interface ExecutionContents {
  assembled: boolean;
  title: string;
  data: { rows: number; outcome: string | null; sealed: { rows: number } | null };
  /** The research question as the hypothesis stage handed it on. */
  question?: { hypotheses?: { statement: string }[] } | null;
  designs: ExecutionDesign[];
  figures: { design: string; id: string; title: string; shows: string; state: string }[];
}

export interface ExecutionRun extends WorkspaceRunRecord {
  inputs?: { object_id: string; version: number; object_kind: string }[];
  lineage?: { link?: { id: string } | null } | null;
}

/** With nothing handed to the run the answer is only ``family: null`` and a note: the lists are filled in. */
export function fullState(state: Partial<ExecutionState>): ExecutionState {
  return {
    family: null,
    runs: [],
    seal: null,
    seal_warnings: [],
    deviations: [],
    reading: null,
    conclusions: {},
    drafts: {},
    analyses: [],
    requests: [],
    reviews: [],
    asked: [],
    package: null,
    ...state,
  };
}

const base = (projectId: string, workspaceId: string) =>
  `${projectPath(projectId)}/workspaces/${encodeURIComponent(workspaceId)}`;
const scoped = (projectId: string, workspaceId: string, path: string, runId: string) =>
  `${base(projectId, workspaceId)}${path}?run_id=${encodeURIComponent(runId)}`;

const data = async <T>(request: Promise<{ data: ApiResult<T> }>): Promise<T> => (await request).data.data;

export const fetchExecution = {
  runs: (projectId: string, workspaceId: string, signal?: AbortSignal) =>
    data<ExecutionRun[]>(
      apiService.get<ApiResult<ExecutionRun[]>>(`${base(projectId, workspaceId)}/runs`, undefined, { signal }),
    ),
  /** Starts an Execution Run on the one family the accepted link handed on. */
  start: (projectId: string, workspaceId: string, body: { title: string; handoff_link_id: string }) =>
    data<ExecutionRun>(
      apiService.post<ApiResult<ExecutionRun>>(`${base(projectId, workspaceId)}/runs`, body, { timeout: 600_000 }),
    ),
  finish: (projectId: string, workspaceId: string, runId: string) =>
    data<ExecutionRun>(
      apiService.post<ApiResult<ExecutionRun>>(`${base(projectId, workspaceId)}/runs/${runId}/finish`, {
        status: "completed",
      }),
    ),
  state: async (projectId: string, workspaceId: string, runId: string, signal?: AbortSignal) =>
    fullState(
      await data<Partial<ExecutionState>>(
        apiService.get<ApiResult<Partial<ExecutionState>>>(
          scoped(projectId, workspaceId, "/execution", runId),
          undefined,
          { signal },
        ),
      ),
    ),
  phases: (projectId: string, workspaceId: string, runId: string, signal?: AbortSignal) =>
    data<ExecutionPhases>(
      apiService.get<ApiResult<ExecutionPhases>>(scoped(projectId, workspaceId, "/phases", runId), undefined, {
        signal,
      }),
    ),
  contents: (projectId: string, workspaceId: string, runId: string, signal?: AbortSignal) =>
    data<ExecutionContents>(
      apiService.get<ApiResult<ExecutionContents>>(
        scoped(projectId, workspaceId, "/execution/package/contents", runId),
        undefined,
        { signal },
      ),
    ),
  retry: (projectId: string, workspaceId: string, runId: string, part: Part) =>
    data<{ started: unknown[] }>(
      apiService.post<ApiResult<{ started: unknown[] }>>(scoped(projectId, workspaceId, "/execution/runs", runId), {
        part,
      }),
    ),
  openSeal: (projectId: string, workspaceId: string, runId: string, reason: string) =>
    data<unknown>(
      apiService.post<ApiResult<unknown>>(scoped(projectId, workspaceId, "/execution/seal", runId), { reason }),
    ),
  conclude: (projectId: string, workspaceId: string, runId: string, member: string, text: string) =>
    data<unknown>(
      apiService.post<ApiResult<unknown>>(scoped(projectId, workspaceId, "/execution/conclusions", runId), {
        member,
        text,
      }),
    ),
  /** Takes about a minute: a reviewer reads the conclusions first. */
  assemble: (projectId: string, workspaceId: string, runId: string, title: string) =>
    data<PackageSummary & { files: unknown[] }>(
      apiService.post<ApiResult<PackageSummary & { files: unknown[] }>>(
        scoped(projectId, workspaceId, "/execution/package", runId),
        { title },
        { timeout: 240_000 },
      ),
    ),
  packageZip: async (projectId: string, workspaceId: string, runId: string, signal?: AbortSignal) =>
    (
      await apiService.get<Blob>(scoped(projectId, workspaceId, "/execution/package.zip", runId), undefined, {
        responseType: "blob",
        timeout: 120_000,
        signal,
      })
    ).data,
  /** In guided mode nothing starts by itself: the steps that wait, by key. */
  ready: (projectId: string, workspaceId: string, runId: string, signal?: AbortSignal) =>
    data<Record<string, string>>(
      apiService.get<ApiResult<Record<string, string>>>(scoped(projectId, workspaceId, "/ready", runId), undefined, {
        signal,
      }),
    ),
  goOn: (projectId: string, workspaceId: string, runId: string, key: string) =>
    data<unknown>(apiService.post<ApiResult<unknown>>(scoped(projectId, workspaceId, "/continue", runId), { key })),
  streamUrl: (projectId: string, workspaceId: string, runId: string) =>
    scoped(projectId, workspaceId, "/events", runId),
};
