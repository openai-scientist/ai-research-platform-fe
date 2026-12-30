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
  /** The whole hypothesis; none from a server that does not send it yet. */
  statement?: string | null;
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
  /** While it runs: "rows" read, "sandbox" open, "harness" training or "scorer" scoring. */
  stage?: string | null;
  failure?: unknown;
  result?: {
    /** `compared` and `reference`: null for one estimate, which sets no two models against each other. */
    items: {
      key: string;
      label: string;
      metric: string;
      compared: string | null;
      reference: string | null;
      evidence: Evidence;
    }[];
    arms: { config: string; name: string; metric: string; value: number; by_fold?: number[] }[];
    rows: number;
    not_computed: unknown[];
  } | null;
  check?: {
    status: string;
    problems: unknown[];
    /** Whether the outcome could have leaked into the models: each check with how it went. */
    leakage?: { code: string; text: string; status: string; detail?: string | null }[];
  } | null;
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

/** One point of the independent reviewer, as it stands now. */
export interface ReviewPoint {
  id: string;
  text: string;
  /** The part of the work it is about, and what it could mislead a reader into. */
  where?: string;
  harm?: string;
  level?: "blocks" | "important" | "minor";
  /** What was done with it; `mentioned`: taken up on an older run, how is not recorded. Null while nobody answered. */
  answer?: "fixed" | "limit" | "disagree" | "mentioned" | null;
  reason?: string;
  by?: string;
  /** Set by the reviewer alone, on reading the work again, with `why`. */
  closed?: boolean | null;
  why?: string;
}

export interface Review {
  stage: string;
  state: string;
  reason: string | null;
  points: ReviewPoint[];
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
  /** Assembled with the rows kept aside closed: nothing in it is confirmed. */
  unopened?: boolean;
}

/** Why the results of a hypothesis settle nothing; the numbers depend on the code. */
export interface UnsettledCause {
  code: string;
  folds?: number;
  opposite?: number;
  share?: number;
  in_time_order?: boolean;
  times_more_data?: number;
  read_with?: number;
}

export interface RoundTwoDraft {
  because: string;
  changes: string[];
  rows: "sealed_rows_still_closed" | "new_data_needed";
  sealed_rows: number | null;
}

/** What the study answers for one hypothesis, once the results are read. */
export interface HypothesisAnswer {
  member: string;
  design: string;
  answer: string;
  /** "confirmation", "exploration" or "not_usable": what the answer is worth. */
  level?: string | null;
  part?: Part | null;
  /** The comparisons the answer was read from. */
  results?: { key: string; answer: string; estimate?: number | null; low?: number | null; high?: number | null }[];
  /** The smallest difference the plan tests; null when it only tests which is better. */
  size_that_matters?: number | string | null;
  reasons?: string[];
  conditions?: string[];
  why_no_result?: string | null;
  causes: UnsettledCause[];
  /** The draft of a second round, when the results left the hypothesis open. */
  round_two: RoundTwoDraft | null;
  round_two_approved: boolean;
}

export interface ExecutionState {
  /** Null with no handed design: `note` says why. */
  family: ExecutionFamily | null;
  note?: string;
  data_readable?: boolean;
  runs: SandboxRun[];
  seal: Seal | null;
  seal_warnings: unknown[];
  deviations: {
    design: string;
    what: string;
    why: string;
    changes_test: boolean;
    after_results?: boolean;
    by: string;
    at: string;
  }[];
  reading: { readings: Reading[]; forks: Fork[]; not_computed: unknown[] } | null;
  /** One per hypothesis; empty before the results are read. */
  answers: HypothesisAnswer[];
  /** The second rounds approved, by hypothesis. */
  rounds: Record<string, { note?: string }>;
  /** `from_draft`: the assistant's draft, saved as it was shown. */
  conclusions: Record<string, { member: string; text: string; by: string; from_draft?: boolean }>;
  /** Written while the rows kept aside stay closed: a lead, with what the development rows say. */
  initial: Record<string, { member: string; text: string; by: string; from_draft?: boolean; readings: Reading[] }>;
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
  /** How an estimate is worked out; absent when models are compared. */
  estimator?: { name?: string | null; model?: string | null; interval?: string | null } | null;
  estimand: {
    population: string;
    contrast: string;
    outcome: string;
    measure: string;
    /** The result that would refute the hypothesis, as fixed before the run. */
    falsification?: string | null;
  };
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
  /** How the development rows are split to score a model on rows it did not learn from. */
  validation?: {
    scheme: string;
    folds?: number | null;
    repeats?: number | null;
    origins?: number | null;
    unit?: string[];
    tuning?: string | null;
  } | null;
  /** What each result would say of the hypothesis. */
  readings?: { id: string; when: string; conclusion: string; hypothesis: string; say: string }[];
  /** How likely the test is to find what it looks for. */
  diagnosis?: { adequate?: boolean | null; power_at_sesoi?: number | null } | null;
  sample_size?: { n: number; required?: number | null; enough?: boolean | null } | null;
  /** What the plan says it will and will not conclude, approved with it. */
  statement?: string | null;
}

/** A figure the locked plan asked for. Its rows are the numbers to draw: their fields depend on the kind (`key`). */
export interface ExecutionFigure {
  design: string;
  id: string;
  key?: string | null;
  title: string;
  shows: string;
  state: string;
  rows?: Record<string, unknown>[];
  references?: { kind: string; axis?: string; value?: number | null; part?: string }[];
}

/** What the package holds, or would hold: the plan in full, readable before any result. */
export interface ExecutionContents {
  assembled: boolean;
  title: string;
  data: {
    rows: number;
    outcome: string | null;
    sealed: { rows: number } | null;
    /** What each column means, as the data stage handed it on. */
    dictionary?: { column: string; unit?: string | null }[];
  };
  /** The research question as the hypothesis stage handed it on. */
  question?: {
    hypotheses?: { statement: string }[];
    question?: { text?: string | null } | null;
    /** What the answer is for. */
    purpose?: { use?: string | null; if_a?: string | null; if_b?: string | null } | null;
  } | null;
  designs: ExecutionDesign[];
  figures: ExecutionFigure[];
  /** What the papers read say beside each result. */
  literature: PaperComparison[];
  limitations: Limitation[];
}

export interface PaperComparison {
  member: string;
  paper: string;
  relation: "agrees" | "differs" | "extends" | "not_comparable";
  why: string;
  title?: string | null;
  doi?: string | null;
  quote?: string | null;
  /** Whether the quote was found in the paper's text. */
  quote_checked?: boolean | null;
  risk_of_bias?: string | null;
}

/** What a reader has to keep in mind; the fields beside `source` depend on where it comes from. */
export interface Limitation {
  source: string;
  member?: string | null;
  text?: string | null;
  code?: string;
  detail?: string | null;
  kind?: string;
  required?: number | null;
  rows?: number | null;
  power_at_the_margin?: number | null;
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
    answers: [],
    rounds: {},
    conclusions: {},
    initial: {},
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
  conclude: (projectId: string, workspaceId: string, runId: string, member: string, text: string, fromDraft = false) =>
    data<unknown>(
      apiService.post<ApiResult<unknown>>(scoped(projectId, workspaceId, "/execution/conclusions", runId), {
        member,
        text,
        from_draft: fromDraft,
      }),
    ),
  /** Kept with whether a result had been seen, which the server reads from the record. */
  deviate: (
    projectId: string,
    workspaceId: string,
    runId: string,
    body: { design: string; what: string; why: string; changes_test: boolean },
  ) =>
    data<unknown>(
      apiService.post<ApiResult<unknown>>(scoped(projectId, workspaceId, "/execution/deviations", runId), body),
    ),
  /** Records the decision; it starts nothing. */
  approveRoundTwo: (projectId: string, workspaceId: string, runId: string, member: string, note: string) =>
    data<unknown>(
      apiService.post<ApiResult<unknown>>(scoped(projectId, workspaceId, "/execution/round-two", runId), {
        member,
        note,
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
  streamUrl: (projectId: string, workspaceId: string, runId: string) =>
    scoped(projectId, workspaceId, "/events", runId),
};
