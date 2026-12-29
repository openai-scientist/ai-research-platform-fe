import type { ApiResult } from "@/types/api";

import apiService from "../core";
import { projectPath, requestDownload } from "../request";

/** The experiment design Workspace (ED): designs on a question and a data handoff, step by step. */

/** The steps of the standard, as the server names them; the numbers are those of plans kept from before. */
export const DESIGN_STEPS = [
  "estimand",
  "variables",
  "rows",
  "analysis",
  "rule",
  "power",
  "robustness",
  "dry_run",
  "lock",
  "B0",
  "B1",
  "B2",
  "B3",
  "B4",
  "B5",
  "B6",
  "S1",
  "S2",
  "S3",
  "S4",
  "S5",
  "S6",
  "S7",
  "S8",
  "S9",
] as const;
export type DesignStep = (typeof DESIGN_STEPS)[number];
export type QuestionType =
  | "describe"
  | "compare_groups"
  | "predict"
  | "compare_methods"
  | "ablation"
  | "cluster"
  | "forecast"
  | "explore";
export type DesignStatus = "draft" | "proposed" | "approved" | "rejected" | "committed" | "superseded";

export interface WorkspaceItem {
  id: string;
  project_id: string;
  kind: "data" | "question" | "design" | "execution";
  name: string;
  last_seq: number;
}

export interface Problem {
  code: string;
  field: string;
  message: string;
  blocking: boolean;
}

export interface ColumnFact {
  name: string;
  role: string | null;
  forbidden: boolean;
  measured_after_outcome: boolean;
  timing_open: boolean;
  level: string;
}

export interface RowFilter {
  column: string;
  op: "==" | "!=" | "<" | "<=" | ">" | ">=" | "in" | "not_in";
  value: unknown;
}

export interface VariableAnswer {
  column: string;
  before: "yes" | "no" | "unknown";
  changed_by_exposure: "yes" | "no" | "maybe" | "unknown";
  changed_by_outcome?: "yes" | "no" | "unknown";
}

export interface Decisions {
  level: "exploration" | "confirmation";
  outcome?: string | null;
  primary_metric?: string | null;
  sesoi?: number | null;
  sesoi_unknown?: boolean;
  groups?: { a: RowFilter[]; b: RowFilter[]; a_label: string; b_label: string } | null;
  arms?: string[];
  variables?: VariableAnswer[];
  features?: string[];
  horizon?: number | null;
  target?: number | null;
  population?: string | null;
  intercurrent?: Intercurrent[];
  known_before?: string | null;
  sesoi_basis?: SesoiBasis | null;
  sesoi_source?: string | null;
  forecast?: number | null;
  forks_off?: { id: string; reason: string }[];
  /** Nested sets of columns one model reads, smallest first. */
  feature_sets?: { id: string; label: string; columns: string[] }[];
  /** The largest set is also compared with a guess that uses no column. */
  full_against_baseline?: boolean;
  /** How the units came to be in their group, as the researcher tells it. */
  assignment?: string | null;
  /** Kept as given: set through the assistant, never edited on the screen. */
  rival_checks?: unknown[];
  own_methods?: unknown[];
  own_method_confirmations?: Record<string, string>;
  missing_mechanism?: "mcar" | "mar" | "mnar" | null;
  missing_reason?: string | null;
  subgroups?: { column: string; reason: string; direction?: string }[];
}

export type SesoiBasis = "literature" | "practical" | "resource" | "convention";
export type IntercurrentStrategy = "excluded" | "treatment_policy" | "composite" | "while_observed" | "hypothetical";

export interface Intercurrent {
  event: string;
  strategy: IntercurrentStrategy;
  note?: string;
}

export interface InputGap {
  field: string;
  level: "required" | "recommended";
  step: string;
  method: string;
  message: string;
}

export interface DagCheck {
  exposure: string;
  outcome: string;
  adjustment: string[];
  problems: string[];
  warnings: string[];
  valid: boolean;
}

/** Step 5: one result the rule can meet and how it will be read, fixed before any result. */
export interface Reading {
  id: string;
  when: string;
  conclusion: string;
  hypothesis: "fits" | "against" | "not_settled" | "no_test" | "qualifies";
  say: string;
}

/** Step 5: a figure the report will show, fixed before any result. */
export interface FigurePlan {
  id: string;
  key: string;
  title: string;
  shows: string;
  data: string;
  answers: string;
}

export interface FamilyMember {
  id: string;
  statement: string;
  primary: boolean;
  claim?: string | null;
}

export type FamilyCombine = "holm" | "all" | "separate";

/** How this hypothesis is read with the others of its input document. */
export interface FamilyPlan {
  key: string;
  this: string;
  members: FamilyMember[];
  primary: number;
  combine: FamilyCombine;
  combine_set_by: "standard" | "researcher";
  reason: string | null;
  alpha: number;
  text: string;
}

/** The family's table: each hypothesis with its design as it stands, and how they combine. */
export interface Family {
  key: string;
  combine: FamilyCombine;
  combine_set_by: "standard" | "researcher";
  reason: string | null;
  options: { value: FamilyCombine; text: string }[];
  can_change: boolean;
  hypotheses: {
    hypothesis: string;
    statement: string;
    primary: boolean;
    claim?: string | null;
    design_id: string | null;
    title?: string;
    status?: DesignStatus;
    level?: "exploration" | "confirmation" | null;
    metric?: string | null;
    rule?: string | null;
    sesoi?: number | null;
    alpha?: number | null;
    power?: number | null;
    fits_when?: string[];
    against_when?: string[];
    prediction?: string | null;
  }[];
}

/** One program Execution runs, as the shared contract states it. */
export interface HandedExperiment {
  experiment_id: string;
  type: string;
  hypothesis_ids: string[];
  family?: string | null;
  metric?: string | null;
  method?: string | null;
  outcome?: string[];
  exposure?: string[];
  covariates?: string[];
  reference_level?: string | null;
  event_level?: string | null;
  transforms?: {
    kind: string;
    variables: string[];
    into?: string | null;
    cut?: number;
    levels?: string[];
    against?: string[];
  }[];
  alpha?: number;
  sesoi?: number | null;
  rows?: string | null;
  role?: string | null;
}

export interface Handoff {
  experiment_index: { plan_sha256: string; experiments: HandedExperiment[] };
  sections: { key: string; stage: string; content: Record<string, unknown> }[];
}

/** What the researcher has on screen when they ask the assistant. */
export interface AskScreen {
  stage: string;
  stage_label?: string;
  step?: string | null;
  tab?: string | null;
  in_view?: string[];
  shown?: string[];
  focus?: { kind: string; label: string; text?: string } | null;
  unsaved?: { field: string; saved: string; draft: string }[];
  waiting?: string[];
  editable?: boolean;
}

export interface Margin {
  value: number;
  kind: "literature_low" | "literature_high" | "suggested" | "researcher" | "detectable";
  source: string;
}

export interface Estimand {
  claim: "descriptive" | "associational" | "predictive" | "exploratory";
  population: string;
  unit: string;
  exposure: string;
  contrast: string;
  outcome: string | null;
  measure: string | null;
  summary: string;
  intercurrent: Intercurrent[];
  level: "exploration" | "confirmation";
  direction?: string;
  prediction?: string;
  falsification?: string;
}

export interface VariableRow {
  column: string;
  use: "outcome" | "group" | "feature" | "adjust" | "split_key" | "excluded" | "unused";
  role: string | null;
  timing: "before" | "after" | "open" | "unknown";
  ground: string;
  by: "researcher" | "data_stage" | "standard";
}

export interface DataLimit {
  id: string;
  kind: string;
  text: string;
  columns: string[];
}

export interface DataStrategy {
  rows_total: number;
  rows_used: number | null;
  part: "sealed_part" | "blind_all_rows" | "exploration_rows" | "all_rows";
  split: string;
  looks: string[];
  limitations: DataLimit[];
  known_before: string | null;
  declared: boolean;
}

export interface PowerPoint {
  margin: number;
  power: number;
  meaningful: number | null;
  equivalent: number | null;
}

export interface Diagnosis {
  method: "analytic" | "twin_folds" | "pending" | "not_applicable";
  alpha: number;
  se: number | null;
  detectable: number | null;
  power_at_sesoi: number | null;
  equivalence_at_zero: number | null;
  adequate: boolean | null;
  curve: PowerPoint[];
  inputs: Record<string, unknown>;
  note: string;
  /** A comparison of models: the same curve with a larger spread assumed (power is a band). */
  band?: PowerPoint[];
  power_at_sesoi_low?: number | null;
  detectable_high?: number | null;
  inflation?: number | null;
}

export interface MissingPlan {
  rows: { column: string; use: string; share: number }[];
  largest: number | null;
  mechanism: "mcar" | "mar" | "mnar" | null;
  reason: string | null;
  primary: "none" | "complete_case" | "impute_in_fold" | "pending";
  primary_text: string;
  sensitivity: string[];
  limit: string | null;
}

export interface Balance {
  rows: { column: string; smd: number; a: string; b: string }[];
  largest: number | null;
  verdict: "balanced" | "some" | "severe" | "pending";
  text: string;
}

export interface EValuePlan {
  scale: string;
  baseline: number | null;
  at_sesoi: number | null;
  curve: { effect: number; risk_ratio: number; e_value: number }[];
  report: string;
  text: string;
}

export interface SampleSize {
  n: number;
  parameters: number;
  prevalence: number | null;
  r2: number;
  r2_basis: string;
  criteria: { name: string; required: number; source: string }[];
  required: number;
  enough: boolean;
  text: string;
}

export interface SubgroupPlan {
  subgroups: { column: string; reason: string; direction: string; test: string; credible: string[] }[];
  multiplicity: string;
  text: string;
}

export interface Estimator {
  name: string;
  model: string;
  contrast: string;
  interval: string;
  source: string;
}

export interface TablePlan {
  id: string;
  title: string;
  rows: string[];
  columns: string[];
  note: string;
}

export interface Fork {
  id: string;
  name: string;
  change: string;
  why: string;
  source: "standard" | "limitation" | "rival" | "data_stage";
  kept: boolean;
  reason_off: string | null;
}

export interface Rival {
  statement: string;
  testable: boolean;
  how: string;
}

export interface Deviation {
  field: string;
  standard_value: unknown;
  value: unknown;
  reason: string;
}

export interface Choice {
  field: string;
  value: unknown;
  set_by: "researcher" | "standard" | "agent_accepted" | "deviation";
  why: string;
  alternatives: { value: string; why_not: string }[];
}

export interface Config {
  id: string;
  model: string;
  steps: string[];
  arm: string | null;
  role: "baseline" | "compared" | "reference" | "estimate";
}

export interface LeakItem {
  code: string;
  text: string;
  status: "pass" | "fail" | "warn" | "not_applicable";
  detail: string;
}

export interface DryRun {
  plan_hash: string;
  status: "passed" | "failed" | "mismatch" | "leak";
  rows: number;
  twin: boolean;
  configs: { id: string; ok: boolean; folds: number; seconds: number; error: string | null; line: number | null }[];
  leakage: LeakItem[];
  problems: Problem[];
  splits_total: number;
  estimate_seconds: number;
  budget_seconds: number;
  over_budget: boolean;
  scorer_verified: boolean;
  environment: { id?: string; python?: string; libraries?: Record<string, string | null> };
  attempt: number;
  note: string;
  provenance?: Record<string, unknown>;
  /** ed-1.2: the primary metric of every fold of the twin, by configuration (step 6 reads it). */
  twin_folds?: Record<string, { repeat: number; fold: number; [metric: string]: number | null }[]>;
}

export interface CritiqueItem {
  id: string;
  source: "code" | "critic";
  ref: string;
  text: string;
  verdict: "pass" | "fix" | "limit";
  blocking: boolean;
  resolution: "fixed" | "limit" | null;
  reason: string | null;
}

export interface Protocol {
  standard: string;
  decisions: Decisions;
  question_type: QuestionType;
  level: "exploration" | "confirmation";
  ceiling: { level: string; basis: string | null; reasons: string[] };
  features: string[];
  adjust_for: string[];
  roles: Record<string, string>;
  matrix: Config[];
  validation: {
    scheme: string;
    folds: number | null;
    repeats: number | null;
    origins: number | null;
    group_by: string[];
    time_by: string[];
    sealed: boolean;
    blind: boolean;
    tuning: string;
    learned_in_fold: string[];
    locked_out: { value: string; why_not: string }[];
  };
  analysis: {
    primary_metric: string | null;
    secondary_metrics: string[];
    test: string;
    multiplicity: string;
    comparisons: number;
    rule: { template: string; sesoi: number | null; text: string; family?: string | null };
    sensitivity: string[];
  };
  precision: { justification: string; half_width: number | null; enough: boolean | null; note: string } | null;
  deviations: Deviation[];
  choices: Choice[];
  limits: string[];
  statement: string | null;
  execution: { run_returns: string; unseen_seeds_recheck: boolean; budgets: Record<string, number> } | null;
  dry_run: DryRun | null;
  critique: { items: CritiqueItem[]; independent: boolean; model: string | null; note: string } | null;
  /* the outputs of the nine steps (ed-1.2); absent on a plan of ed-1.1 */
  estimand?: Estimand;
  variables?: VariableRow[];
  strategy?: DataStrategy;
  if_then?: { id: string; signal: string; action: string }[];
  diagnosis?: Diagnosis;
  forks?: Fork[];
  rivals?: Rival[];
  dag_check?: DagCheck;
  margins?: Margin[];
  readings?: Reading[];
  figures?: FigurePlan[];
  family?: FamilyPlan | null;
  missing?: MissingPlan | null;
  balance?: Balance | null;
  e_value?: EValuePlan | null;
  sample_size?: SampleSize | null;
  subgroups?: SubgroupPlan | null;
  tables?: TablePlan[];
  estimator?: Estimator | null;
}

export interface StepReview {
  step: string;
  proposals: {
    field: string;
    value: unknown;
    why: string;
    source: string;
    checks: { valid: boolean; adds?: string[]; removes?: string[]; message?: string };
  }[];
  notes: string[];
  challenges: { target: string; text: string; severity: "major" | "minor" }[];
  models: { methodologist: string; skeptic: string | null };
  independent: boolean;
  plan_hash: string;
  seq: number;
}

export interface DesignVersion {
  version: number;
  status: DesignStatus;
  created_at: string;
  by: string | null;
  hash: string | null;
  reason?: string;
  /** Approved by its own designer: the project had no other Project Manager. */
  self_approved?: boolean;
}

export interface Design {
  id: string;
  title: string;
  status: DesignStatus;
  versions: DesignVersion[];
  created_by: string | null;
  question: {
    object_id: string;
    version: number;
    status: string;
    external: boolean;
    question_type: QuestionType;
    text: string;
    looked: string;
    /** The hypothesis as the Design Input Standard gave it, and what the input lacks. */
    hypothesis?: {
      diagram?: { nodes: { name: string; measured: boolean }[]; edges: [string, string][] } | null;
      confounders?: { name: string; measured: boolean; reason: string }[];
      outcome?: { column?: string } | null;
      contrast?: { kind?: string; sets?: { id: string; label: string; columns: string[] }[] } | null;
      asked?: { sesoi?: number | null } | null;
      sesoi_suggestion?: { value?: number | null } | null;
      [key: string]: unknown;
    } | null;
    input_gaps?: InputGap[];
  };
  data: {
    workspace_id: string;
    clean_version_id: string;
    rows: number;
    outcome: string | null;
    outcome_kind: string;
    readiness: string;
    sealed_rows: number | null;
    /** The sealed rows were opened before, for this or an earlier design; null when that is not known. */
    sealed_spent?: boolean | null;
    /** They were opened by the Execution run of this very design: unseen when its test read them. */
    sealed_opened_here?: boolean;
    constraints: { kind: string; columns: string[] }[];
    columns: ColumnFact[];
  };
  decisions: Decisions | null;
  deviations: Deviation[];
  statement: string | null;
  base_seq: number;
  protocol: Protocol | null;
  problems: Problem[];
  submit_blockers: Problem[];
  limits: string[];
  /** `movable`: the plan can move to the newer version of its data. */
  stale: { question: boolean; data: boolean; movable?: boolean };
  sealed_held_by: string | null;
  run_function: { by: "platform" | "user" | "agent"; sha256: string | null };
  dry_run: { running: boolean; attempts: number; budget: number };
  /** `stale`: the critic read an earlier version of the plan. */
  critique: { runs: number; budget: number; stale?: boolean };
  suggestions: { field: string; value: unknown; why: string | null; by: string | null; seq: number }[];
  /** The latest review of each step by its agents (ed-1.2). */
  reviews?: Record<string, StepReview>;
  /** The assistant's latest draft answer to each critique item; the researcher uses it or not. */
  drafts?: Record<string, { resolution: "limit" | "fixed"; text: string; seq: number }>;
  steps: { step: DesignStep; state: "done" | "open" | "waiting" | "running"; held_by: string[] }[];
  /** What the agents' reviews and the critic's checks hold for. */
  plan_hash?: string | null;
  /** The critic's verdict on each item marked fixed, on this version of the plan. */
  fix_checks?: Record<string, { resolved: boolean; why: string }>;
  /** The designs made from the same input document; null when the design came alone. */
  family?: {
    key: string;
    members: {
      hypothesis: string;
      statement: string;
      primary: boolean;
      design_id: string | null;
      status: DesignStatus | null;
    }[];
  } | null;
}

export type ColumnRole =
  | "outcome"
  | "exposure"
  | "candidate_predictor"
  | "covariate"
  | "id"
  | "time"
  | "unit_key"
  | "weight"
  | "other";
export type ColumnMeasured = "before_time_zero" | "at_time_zero" | "after_time_zero" | "at_outcome" | "unknown";
export type Claim = "descriptive" | "associational" | "predictive" | "exploratory";
export type Direction = "increase" | "decrease" | "differ" | "no_difference" | "none";

/** The fields of the Design Input Standard a handoff draft carries; others are sent back as they came. */
export interface DraftColumn {
  name: string;
  meaning: string;
  kind: "numeric" | "binary" | "categorical" | "ordinal" | "date" | "text" | "id";
  role: ColumnRole;
  measured: ColumnMeasured;
  [key: string]: unknown;
}

export interface DraftData {
  rows: number;
  unit: string;
  unit_keys?: string[];
  one_row_per_unit?: boolean | null;
  time_order_column?: string | null;
  dictionary: DraftColumn[];
  sealed?: { method: string; rows: number; opened: boolean } | null;
  [key: string]: unknown;
}

export interface DraftHypothesisFields {
  id: string;
  question_type: QuestionType;
  claim: Claim;
  population: { text: string; [key: string]: unknown };
  contrast: {
    kind: "groups" | "models" | "arms" | "components" | "feature_sets" | "none";
    text: string;
    groups?: Decisions["groups"];
    [key: string]: unknown;
  };
  direction: Direction;
  origin: { kind: "theory" | "literature" | "exploration"; [key: string]: unknown };
  outcome?: { column: string; positive_class?: unknown; horizon?: string | null } | null;
  [key: string]: unknown;
}

export interface HandoffDraft {
  sha256: string;
  /** False when the study changed after it was handed on: no design can be made from this one. */
  current?: boolean;
  hypotheses: {
    id: string;
    statement: string | null;
    look: string | null;
    prediction: string | null;
    refuted_if: string | null;
    /** True for an explanation the main hypothesis is tested against. */
    rival?: boolean;
    /** The columns the hypothesis predicts with, and those of them it takes as already known. */
    predictors?: string[];
    baseline?: string[];
    /** True for a relation tested by what it adds to a prediction. */
    as_prediction?: boolean;
  }[];
  fields: {
    data: DraftData | null;
    hypotheses: DraftHypothesisFields[];
    researcher: { prior_knowledge: string; intended_use?: string; [key: string]: unknown };
  };
}

export interface HandoffDesignBody {
  title: string;
  hypothesis_id: string;
  sha256: string;
  fields: Record<string, unknown>;
}

/** What designs would be made from: a handoff file, or the reviewed fields of an accepted handoff. */
export type DesignCheckBody = { hypothesis_ids: string[] } & (
  | { input: Record<string, unknown> }
  | { link_id: string; sha256: string; fields: Record<string, unknown> }
);

export interface DesignListItem {
  id: string;
  title: string;
  status: DesignStatus;
  version: number;
  created_by: string | null;
  question: { key: string; text: string };
  /** "H1"; null when the design was typed in without one. */
  hypothesis?: string | null;
  level: string | null;
  runs: number | null;
  locked_hash: string | null;
  metric: string | null;
  question_type: QuestionType;
  dry_run: "passed" | "failed" | "mismatch" | "leak" | null;
  steps: ("done" | "open" | "waiting" | "running")[];
}

export interface StepTeaching {
  title: string;
  /** ed-1.2: the source the step follows, and what it hands on. */
  method?: string;
  output?: string;
  know: string;
  enter: string[];
  where: string[];
  unsure: string;
  guess: string;
}

export interface Standard {
  id: string;
  title: string;
  metrics: Record<string, { offered?: string[]; locked?: Record<string, string> } & Record<string, unknown>>;
  arms: Record<string, { factor: string; label: string; needs?: string; learns?: boolean }>;
  /** v1.1: what an ablation may remove from the full pipeline. */
  ablation?: { components: Record<string, { label: string; step: string; needs?: string; learns?: boolean }> };
  steps: Partial<Record<DesignStep, StepTeaching>>;
  sesoi_bases?: Record<SesoiBasis, string>;
  claims?: Record<string, string>;
}

export interface Why {
  field: string;
  step: DesignStep;
  teach: StepTeaching;
  choice?: Choice;
  standard?: string[];
}

export interface Difference {
  field: string;
  a: unknown;
  b: unknown;
}

/** A design that was submitted at least once, whichever run it is in, and where it stands. */
export interface DesignReview {
  id: string;
  title: string | null;
  status: DesignStatus;
  run_id: string | null;
  run_number: number | null;
  /** Its run still takes a decision. */
  open: boolean;
  submitted_by: string;
  submitted_at: string;
  decided_by: string | null;
  decided_at: string | null;
  /** The reader is a Project Manager who may approve it now. */
  can_approve: boolean;
}

export interface Assignment {
  question_key: string;
  assignee_user_id: string;
  due: string | null;
  by: string;
  seq: number;
  /** The question's text and the latest design of it; null before it has one. */
  question?: string | null;
  design_id?: string | null;
  run_id?: string | null;
  /** The member has not submitted a design of it since. */
  open?: boolean;
}

/** One record of the Workspace's Study Record, as the SSE stream sends it (``event: record``). */
export interface StudyRecordItem {
  id: string;
  seq: number;
  kind: string;
  object_id: string | null;
  object_kind: string | null;
  version: number | null;
  status: string | null;
  payload: Record<string, unknown>;
  actor: { kind: string; user_id: string | null; label: string | null };
  created_at: string;
}

/** The live text of an answer (``event: delta``): never stored. */
export interface StreamDelta {
  type: "message.delta";
  turn_id: string;
  role: string;
  model: string;
  text: string;
}

export type ExportFormat = "pdf" | "tex" | "ipynb" | "json";

/** One block of the analysis plan; text carries **bold** and `code` marks. */
export type PlanBlock =
  | { type: "pairs"; rows: [string, string][] }
  | { type: "table"; head: string[]; rows: string[][]; spec: string }
  | { type: "text"; text: string }
  | { type: "list"; items: string[] }
  | { type: "quote"; text: string }
  | { type: "subhead"; text: string };

/** The analysis plan as the platform shows it: the same sections the PDF is compiled from. */
export interface PlanDocument {
  title: string;
  question: string;
  design: string;
  version: number;
  status: string;
  lock_hash: string | null;
  project: string;
  locked: boolean;
  sections: { id: string; title: string; blocks: PlanBlock[] }[];
}

const base = (projectId: string, workspaceId: string) =>
  `${projectPath(projectId)}/workspaces/${encodeURIComponent(workspaceId)}/design`;
const one = (projectId: string, workspaceId: string, designId: string) =>
  `${base(projectId, workspaceId)}/designs/${encodeURIComponent(designId)}`;

async function data<T>(promise: Promise<{ data: ApiResult<T> }>): Promise<T> {
  return (await promise).data.data;
}

/** A call that waits for a model to answer: longer than the client's 30 s, within the rewrite proxy's 240 s. */
export const MODEL_TIMEOUT_MS = 180_000;

const runQuery = (runId: string | undefined) => (runId ? `?run_id=${encodeURIComponent(runId)}` : "");

export const fetchDesign = {
  workspaces: (projectId: string, signal?: AbortSignal) =>
    data<WorkspaceItem[]>(
      apiService.get<ApiResult<WorkspaceItem[]>>(`${projectPath(projectId)}/workspaces`, undefined, { signal }),
    ),
  openWorkspace: (projectId: string, name: string) =>
    data<WorkspaceItem>(
      apiService.post<ApiResult<WorkspaceItem>>(`${projectPath(projectId)}/workspaces`, { kind: "design", name }),
    ),
  standard: (projectId: string, workspaceId: string, signal?: AbortSignal) =>
    data<Standard>(
      apiService.get<ApiResult<Standard>>(`${base(projectId, workspaceId)}/standard`, undefined, { signal }),
    ),
  /** The designs of one run (``none``: those made outside any run). */
  list: (projectId: string, workspaceId: string, runId: string, signal?: AbortSignal) =>
    data<DesignListItem[]>(
      apiService.get<ApiResult<DesignListItem[]>>(
        `${base(projectId, workspaceId)}/designs`,
        { run_id: runId },
        { signal },
      ),
    ),
  /** `runId` is needed away from the design's own page, once two design runs are open. */
  get: (projectId: string, workspaceId: string, designId: string, signal?: AbortSignal, runId?: string) =>
    data<Design>(
      apiService.get<ApiResult<Design>>(`${one(projectId, workspaceId, designId)}${runQuery(runId)}`, undefined, {
        signal,
      }),
    ),
  /** A design made from a document of the Design Input Standard (logos.design-input/1.0). */
  createFromInput: (
    projectId: string,
    workspaceId: string,
    body: { title: string; hypothesis_id: string; input: Record<string, unknown> },
    runId?: string,
  ) =>
    data<Design>(
      apiService.post<ApiResult<Design>>(`${base(projectId, workspaceId)}/designs/from-input${runQuery(runId)}`, body),
    ),
  /** Asked before a run is opened for the designs: refused when none of them could be made. */
  checkInput: (projectId: string, workspaceId: string, body: DesignCheckBody) =>
    data<{ ready: string[]; refused: { hypothesis: string; message: string }[] }>(
      apiService.post<ApiResult<{ ready: string[]; refused: { hypothesis: string; message: string }[] }>>(
        `${base(projectId, workspaceId)}/designs/check`,
        body,
        // a file is checked against its data, which is read for it
        { timeout: 600_000 },
      ),
    ),
  /** The draft of the design fields of each snapshot an accepted Hypothesis handoff hands on. */
  handoffDraft: (projectId: string, workspaceId: string, linkId: string, signal?: AbortSignal) =>
    data<HandoffDraft[]>(
      apiService.get<ApiResult<HandoffDraft[]>>(
        `${base(projectId, workspaceId)}/handoff/${encodeURIComponent(linkId)}/draft`,
        // read from the handing-over stage, before a run is chosen
        { run_id: "none" },
        { signal },
      ),
    ),
  /** A design of one hypothesis of an accepted handoff, with the fields the researcher reviewed. */
  createFromHandoff: (
    projectId: string,
    workspaceId: string,
    linkId: string,
    body: HandoffDesignBody,
    runId?: string,
  ) =>
    data<Design>(
      apiService.post<ApiResult<Design>>(
        `${base(projectId, workspaceId)}/handoff/${encodeURIComponent(linkId)}/designs${runQuery(runId)}`,
        body,
        // pinning the data reads it: a short timeout would invite a second design
        { timeout: 600_000 },
      ),
    ),
  /** A design for each hypothesis of an input document, read together as one family. */
  createFamilyFromInput: (
    projectId: string,
    workspaceId: string,
    body: { title: string; hypothesis_ids?: string[]; input: Record<string, unknown> },
    runId?: string,
  ) =>
    data<{
      family: string;
      created: { hypothesis: string; id: string }[];
      refused: { hypothesis: string; message: string }[];
    }>(
      apiService.post<
        ApiResult<{
          family: string;
          created: { hypothesis: string; id: string }[];
          refused: { hypothesis: string; message: string }[];
        }>
      >(`${base(projectId, workspaceId)}/designs/from-input/family${runQuery(runId)}`, body),
    ),
  family: (projectId: string, workspaceId: string, key: string) =>
    data<Family>(
      apiService.get<ApiResult<Family>>(`${base(projectId, workspaceId)}/families/${encodeURIComponent(key)}`),
    ),
  putFamily: (
    projectId: string,
    workspaceId: string,
    key: string,
    body: { combine: FamilyCombine; reason?: string | null },
  ) =>
    data<{ key: string; combine: FamilyCombine }>(
      apiService.put<ApiResult<{ key: string; combine: FamilyCombine }>>(
        `${base(projectId, workspaceId)}/families/${encodeURIComponent(key)}`,
        body,
      ),
    ),
  /** What a locked design hands on: the experiment index and the protocol and design sections. */
  handoff: (projectId: string, workspaceId: string, designId: string) =>
    data<Handoff>(apiService.get<ApiResult<Handoff>>(`${one(projectId, workspaceId, designId)}/handoff`)),
  /** A question to the researcher's own assistant about a design, with what they have on screen. */
  ask: (projectId: string, workspaceId: string, designId: string, body: { text: string; screen?: AskScreen | null }) =>
    data<{ turn_id: string; session_id: string }>(
      apiService.post<ApiResult<{ turn_id: string; session_id: string }>>(
        `${one(projectId, workspaceId, designId)}/ask`,
        body,
      ),
    ),
  create: (
    projectId: string,
    workspaceId: string,
    body: {
      title: string;
      data_workspace_id: string;
      external?: { question_type: QuestionType; text: string; looked: "before" | "after" | "unknown" };
      question?: { object_id: string; version: number };
    },
  ) => data<Design>(apiService.post<ApiResult<Design>>(`${base(projectId, workspaceId)}/designs`, body)),
  putDecisions: (
    projectId: string,
    workspaceId: string,
    designId: string,
    body: { decisions: Decisions; base_seq: number; accepted?: string[] },
  ) => data<Design>(apiService.put<ApiResult<Design>>(`${one(projectId, workspaceId, designId)}/decisions`, body)),
  putDeviations: (projectId: string, workspaceId: string, designId: string, deviations: Deviation[], baseSeq: number) =>
    data<Design>(
      apiService.put<ApiResult<Design>>(`${one(projectId, workspaceId, designId)}/deviations`, {
        deviations,
        base_seq: baseSeq,
      }),
    ),
  /** `fromPlan`: the sentence was written from the plan's rule and signed as it was. */
  putStatement: (
    projectId: string,
    workspaceId: string,
    designId: string,
    statement: string,
    baseSeq: number,
    fromPlan = false,
  ) =>
    data<Design>(
      apiService.put<ApiResult<Design>>(`${one(projectId, workspaceId, designId)}/statement`, {
        statement,
        base_seq: baseSeq,
        ...(fromPlan && { drafted_by: "plan" }),
      }),
    ),
  refresh: (projectId: string, workspaceId: string, designId: string) =>
    data<Design>(apiService.post<ApiResult<Design>>(`${one(projectId, workspaceId, designId)}/refresh`)),
  dryRun: (projectId: string, workspaceId: string, designId: string) =>
    data<{ job_id: string; attempt: number; allowed: number }>(
      apiService.post<ApiResult<{ job_id: string; attempt: number; allowed: number }>>(
        `${one(projectId, workspaceId, designId)}/dry-run`,
      ),
    ),
  /** The critic checks the items marked fixed against the plan as it is now. */
  verifyFixes: (projectId: string, workspaceId: string, designId: string) =>
    data<Design>(
      apiService.post<ApiResult<Design>>(`${one(projectId, workspaceId, designId)}/critique/verify`, undefined, {
        timeout: MODEL_TIMEOUT_MS,
      }),
    ),
  critique: (projectId: string, workspaceId: string, designId: string) =>
    data<Design>(
      apiService.post<ApiResult<Design>>(`${one(projectId, workspaceId, designId)}/critique`, undefined, {
        timeout: MODEL_TIMEOUT_MS,
      }),
    ),
  /** The step's agents: the methodologist proposes, the skeptic challenges, code checks. */
  reviewStep: (projectId: string, workspaceId: string, designId: string, step: string) =>
    data<Design>(
      apiService.post<ApiResult<Design>>(`${one(projectId, workspaceId, designId)}/steps/${step}/review`, undefined, {
        timeout: MODEL_TIMEOUT_MS,
      }),
    ),
  answer: (
    projectId: string,
    workspaceId: string,
    designId: string,
    itemId: string,
    body: { resolution: "fixed" | "limit"; reason: string | null; base_seq: number },
  ) =>
    data<Design>(
      apiService.put<ApiResult<Design>>(
        `${one(projectId, workspaceId, designId)}/critique/${encodeURIComponent(itemId)}`,
        body,
      ),
    ),
  submit: (projectId: string, workspaceId: string, designId: string) =>
    data<Design>(apiService.post<ApiResult<Design>>(`${one(projectId, workspaceId, designId)}/submit`)),
  approve: (projectId: string, workspaceId: string, designId: string) =>
    data<Design>(apiService.post<ApiResult<Design>>(`${one(projectId, workspaceId, designId)}/approve`)),
  giveBack: (projectId: string, workspaceId: string, designId: string, reason: string) =>
    data<Design>(apiService.post<ApiResult<Design>>(`${one(projectId, workspaceId, designId)}/return`, { reason })),
  document: (projectId: string, workspaceId: string, designId: string, signal?: AbortSignal) =>
    data<PlanDocument>(
      apiService.get<ApiResult<PlanDocument>>(`${one(projectId, workspaceId, designId)}/document`, undefined, {
        signal,
      }),
    ),
  why: (projectId: string, workspaceId: string, designId: string, field: string, signal?: AbortSignal) =>
    data<Why>(apiService.get<ApiResult<Why>>(`${one(projectId, workspaceId, designId)}/why`, { field }, { signal })),
  compare: (projectId: string, workspaceId: string, runId: string, a: string, b: string, signal?: AbortSignal) =>
    data<{ a: string; b: string; differences: Difference[] }>(
      apiService.get<ApiResult<{ a: string; b: string; differences: Difference[] }>>(
        `${base(projectId, workspaceId)}/designs/${encodeURIComponent(a)}/compare/${encodeURIComponent(b)}`,
        { run_id: runId },
        { signal },
      ),
    ),
  reviews: (projectId: string, workspaceId: string, signal?: AbortSignal) =>
    data<DesignReview[]>(
      apiService.get<ApiResult<DesignReview[]>>(`${base(projectId, workspaceId)}/reviews`, undefined, { signal }),
    ),
  assignments: (projectId: string, workspaceId: string, signal?: AbortSignal) =>
    data<Assignment[]>(
      apiService.get<ApiResult<Assignment[]>>(`${base(projectId, workspaceId)}/assignments`, undefined, { signal }),
    ),
  assign: (
    projectId: string,
    workspaceId: string,
    body: { question_key: string; assignee_user_id: string; due: string | null },
  ) => data<Assignment>(apiService.post<ApiResult<Assignment>>(`${base(projectId, workspaceId)}/assignments`, body)),
  openSession: (projectId: string, workspaceId: string) =>
    data<{ id: string; status: string }>(
      apiService.post<ApiResult<{ id: string; status: string }>>(
        `${projectPath(projectId)}/workspaces/${encodeURIComponent(workspaceId)}/sessions`,
        { mode: "together", role: "assistant" },
      ),
    ),
  /** The sessions of the design Workspace whose turn waits for an approval, by turn. */
  waitingSessions: (projectId: string, workspaceId: string) =>
    data<{ id: string; turn_id: string }[]>(
      apiService.get<ApiResult<{ id: string; turn_id: string }[]>>(`${base(projectId, workspaceId)}/sessions/waiting`),
    ),
  /** The assistant's conversations about a design that wait for another member. */
  waitingForOthers: (projectId: string, workspaceId: string, designId: string) =>
    data<{ id: string; turn_id: string; asked_user_id: string | null }[]>(
      apiService.get<ApiResult<{ id: string; turn_id: string; asked_user_id: string | null }[]>>(
        `${base(projectId, workspaceId)}/sessions/waiting`,
        { design_id: designId, others: true },
      ),
    ),
  /** Take back what the assistant waits on another member for: nothing is applied, and the run can be finished. */
  dismissWaiting: (projectId: string, workspaceId: string, designId: string, sessionId: string) =>
    data<null>(
      apiService.post<ApiResult<null>>(
        `${base(projectId, workspaceId)}/designs/${encodeURIComponent(designId)}/sessions/${encodeURIComponent(sessionId)}/dismiss`,
      ),
    ),
  /** Approve or reject a call that waits for the researcher; the turn goes on. */
  decide: (projectId: string, workspaceId: string, sessionId: string, callId: string, approve: boolean) =>
    data<{ turn_id: string }>(
      apiService.post<ApiResult<{ turn_id: string }>>(
        `${projectPath(projectId)}/workspaces/${encodeURIComponent(workspaceId)}/sessions/${encodeURIComponent(sessionId)}/approvals`,
        { decisions: [{ call_id: callId, approve }] },
      ),
    ),
  sendTurn: (projectId: string, workspaceId: string, sessionId: string, text: string) =>
    data<{ turn_id: string }>(
      apiService.post<ApiResult<{ turn_id: string }>>(
        `${projectPath(projectId)}/workspaces/${encodeURIComponent(workspaceId)}/sessions/${encodeURIComponent(sessionId)}/turns`,
        { text },
      ),
    ),
  /** Hands a family of locked designs on to Execution; `familyKey` is the design's id when it was made alone. */
  handOn: (projectId: string, workspaceId: string, familyKey: string, runId: string) =>
    data<{ id: string; version: number }>(
      apiService.post<ApiResult<{ id: string; version: number }>>(
        `${base(projectId, workspaceId)}/families/${encodeURIComponent(familyKey)}/hand-on${runQuery(runId)}`,
      ),
    ),
  /** With a run, only the records of that run. */
  streamUrl: (projectId: string, workspaceId: string, runId?: string) =>
    `${projectPath(projectId)}/workspaces/${encodeURIComponent(workspaceId)}/events${runId ? `?run_id=${encodeURIComponent(runId)}` : ""}`,
  download: (projectId: string, workspaceId: string, designId: string, format: ExportFormat) =>
    requestDownload(`${one(projectId, workspaceId, designId)}/export/${format}`),
};
