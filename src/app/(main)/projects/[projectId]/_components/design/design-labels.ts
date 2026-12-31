import type { CritiqueItem, DesignStatus, DesignStep, QuestionType } from "@/lib/api/services/fetch-design";

import { findingWords } from "../finding-words";

export const QUESTION_TYPES: Record<QuestionType, { label: string; hint: string }> = {
  compare_groups: { label: "Compare", hint: "Is the outcome different between two groups, or with more of an amount?" },
  compare_methods: { label: "Compare methods", hint: "Does one way of modelling beat another?" },
  ablation: {
    label: "Ablation",
    hint: "Which parts of a pipeline matter? Each one is removed in turn from the full pipeline.",
  },
  predict: { label: "Predict", hint: "How well can the outcome be predicted, and better than a baseline?" },
  describe: { label: "Describe", hint: "How large is a mean or a proportion, and how precisely?" },
  cluster: { label: "Find groups", hint: "Are there stable groups in the data?" },
  forecast: { label: "Forecast", hint: "What comes next in a series over time?" },
  explore: { label: "Explore", hint: "Which relations deserve a hypothesis? Nothing is confirmed." },
};

export const STEP_TITLES: Record<DesignStep, string> = {
  estimand: "What is estimated",
  variables: "Which columns",
  rows: "Which rows",
  analysis: "How it is analysed",
  rule: "Decision rule",
  power: "Can it detect it",
  robustness: "Robustness",
  dry_run: "Dry run",
  lock: "Critique and lock",
  B0: "Inputs",
  B1: "Decisions",
  B2: "What will run",
  B3: "Fair test",
  B4: "Decision rule",
  B5: "Dry run",
  B6: "Critique and lock",
  S1: "What is estimated",
  S2: "Which columns",
  S3: "Which rows",
  S4: "How it is analysed",
  S5: "Decision rule",
  S6: "Can it detect it",
  S7: "Robustness",
  S8: "Dry run",
  S9: "Critique",
};

export const STATUS: Record<
  DesignStatus,
  { label: string; variant: "default" | "secondary" | "outline" | "destructive" }
> = {
  draft: { label: "Not submitted", variant: "outline" },
  proposed: { label: "Waiting for approval", variant: "secondary" },
  approved: { label: "Approved", variant: "default" },
  rejected: { label: "Returned", variant: "destructive" },
  committed: { label: "Locked", variant: "default" },
  superseded: { label: "Superseded", variant: "outline" },
};

const WORDS: Record<string, string> = {
  mcar: "Completely at random",
  mar: "At random, given other columns",
  mnar: "Because of the missing value itself",
  "imbalance:none": "No handling",
  "imbalance:class_weight": "Class weight",
  "imbalance:smote": "SMOTE",
  "scaling:none": "No scaling",
  "scaling:standard": "Standard scaling",
  "tuning:defaults": "Library defaults",
  "tuning:search": "Tuned",
  "ablation:scaling": "Without scaling",
  "ablation:class_weight": "Without class weights",
  "ablation:smote": "Without SMOTE",
  "ablation:tuning": "Without tuning",
  subset_first: "Screen on a subset first",
  search: "Tuning (inner search)",
  average_precision: "Average precision",
  roc_auc: "ROC AUC",
  brier: "Brier score",
  log_loss: "Log loss",
  mae: "Mean absolute error",
  rmse: "Root mean squared error",
  r2: "R²",
  risk_difference: "Risk difference",
  mean_difference: "Mean difference",
  proportion: "Proportion",
  mean: "Mean",
  stability: "Stability",
  repeated_kfold: "Repeated k-fold",
  group_kfold: "Group k-fold",
  rolling_origin: "Rolling origin (by time)",
  rolling_origin_grouped: "Rolling origin, units kept whole",
  sealed_part: "Sealed part, used once",
  none_blind: "Blind analysis of all rows",
  none: "Whole table",
  bootstrap_stability: "Bootstrap stability",
  exploration_part: "Exploration part",
  corrected_resampled_t: "Corrected resampled t-test",
  bayesian_correlated_t: "Bayesian correlated t-test",
  spread_over_origins: "Difference at each origin",
  paired_bootstrap_on_sealed: "Paired bootstrap on the sealed part",
  registered_method_ci: "Interval of the registered method",
  design_based_ci: "Design-based interval",
  fdr_screen: "False discovery rate screen",
  logistic_regression: "Logistic regression",
  linear_regression: "Linear regression",
  random_forest: "Random forest",
  gradient_boosting: "Gradient boosting",
  small_random_search: "Small random search inside the folds",
  per_arm: "Set by the arm",
  none_needed: "Not needed",
  holm: "Holm",
  benjamini_hochberg: "Benjamini–Hochberg",
  impute_missing: "Fill missing values",
  encode_categories: "Encode categories",
  scale_numeric: "Scale numbers",
};

/** A setting's value in words, where the same code means different things in different settings. */
export function settingWords(field: string, value: unknown): string {
  if (field.endsWith("tuning") && value === "none") return "No tuning (library defaults)";
  return words(value === null || value === undefined ? null : String(value));
}

/** A code of the standard as words: its own label when it has one, else the code with spaces. */
export function words(code: string | null | undefined): string {
  if (!code) return "—";
  return WORDS[code] ?? code.replaceAll("_", " ").replace(/^\w/, (c) => c.toUpperCase());
}

/** A name of the standard inside a sentence: "mean absolute error", while "SMOTE" and "Holm" keep their capitals. */
export function inline(code: string | null | undefined): string {
  const name = words(code);
  return /^(?:[A-Z]{2}|R²|Holm|Benjamini|Bayesian|Brier)/.test(name) ? name : name[0].toLowerCase() + name.slice(1);
}

/** A sentence the standard wrote with its own codes ("the difference in mae"), in words; column names stay. */
export function plainCodes(text: string): string {
  return findingWords(
    text
      .replace(/\bimpute in fold\b/g, "gaps filled inside each training fold")
      .replace(/\b(?:[a-z0-9]+(?:_[a-z0-9]+)+|mae|rmse|r2)\b/g, (code) => (code in WORDS ? inline(code) : code)),
  );
}

/** How many rows the test reads: the plan's own count, else what is left once the rows kept aside are taken out. */
export function rowsTested(
  strategy: { rows_used?: number | null; rows_total: number; part: string } | null | undefined,
  sealed: number | null | undefined,
): number | null {
  if (!strategy) return null;
  return (
    strategy.rows_used ??
    (strategy.part === "exploration_rows" ? strategy.rows_total - (sealed ?? 0) : strategy.rows_total)
  );
}

/** A model of the plan by name, without how it was given. */
export function modelWords(model: string): string {
  return words(model.replace(/^(?:registered|estimate):/, ""));
}

/** The method a plan rests on: the fullest model it compares, not the constant guess the others are set against. */
export function planMethod(matrix: readonly { model: string; role: string }[], otherwise = ""): string {
  const main = matrix.findLast((c) => c.role === "compared" || c.role === "estimate") ?? matrix[0];
  return words(main?.model.replace(/^registered:|^estimate:/, "") ?? otherwise);
}

const METRIC_MEANING: Record<string, (outcome: string) => string> = {
  mae: (y) => `How far a prediction of ${y} is off on average, in its own unit. A few very wrong rows count little.`,
  rmse: (y) => `How far a prediction of ${y} is off, in its own unit, with large misses counted more.`,
  r2: (y) => `The share of the differences in ${y} the model explains. 1 is perfect, 0 is no better than the average.`,
  roc_auc: () => "How often the model ranks a real case above a non-case. 0.5 is a coin toss, 1 is perfect.",
  average_precision: () => "How many of the rows it flags are real cases. Suits an outcome that is rare.",
  brier: () => "How close the predicted chances are to what happened. 0 is perfect.",
  log_loss: () => "Like the Brier score, but a confident wrong prediction costs much more.",
  risk_difference: () => "How many more in 100 have the outcome in one group than in the other.",
  mean_difference: (y) => `How much higher the average of ${y} is in one group than in the other.`,
};

/** What a metric tells, in one line, for a person who has to choose one. Null when the name already says it. */
export function metricMeaning(metric: string, outcome?: string | null): string | null {
  return METRIC_MEANING[metric]?.(outcome ?? "the outcome") ?? null;
}

/** The metrics that are read in the outcome's own unit; the others have a scale of their own. */
const IN_OUTCOME_UNIT = new Set(["mae", "rmse", "mean_difference"]);

/** The unit a difference in this metric is given in, as a sentence. */
export function sizeUnit(metric?: string | null, outcome?: string | null): string {
  if (!metric) return "In the unit of the metric you choose.";
  if (IN_OUTCOME_UNIT.has(metric)) return `In the unit of ${outcome ?? "the outcome"}.`;
  return `On the scale of ${words(metric)}.`;
}

const DECISIONS: Record<string, string> = {
  level: "What you aim for",
  outcome: "The outcome",
  primary_metric: "The one metric that decides",
  groups: "The two groups",
  exposure: "The amount it is read against",
  diagram: "The causal diagram",
  prior_evidence: "What published studies found",
  missing_reason: "Why values are missing, in your words",
  arms: "What you compare",
  feature_sets: "The sets of columns compared",
  full_against_baseline: "Compare the full model with a guess that uses no column",
  variables: "The variables taken into account",
  features: "The variables the models read",
  horizon: "The forecast horizon",
  target: "The precision you need",
  population: "Who the result speaks for",
  intercurrent: "Events that change what the outcome means",
  sesoi: "The smallest difference that matters",
  sesoi_basis: "Where the smallest difference comes from",
  assignment: "How the units came to be in their group",
  missing_mechanism: "Why values are missing",
  subgroups: "The subgroups",
  rival_checks: "How the rival explanations are told apart",
};

/** A decision of the plan by the name a person knows it by. */
export function decisionLabel(field: string): string {
  return DECISIONS[field] ?? words(field);
}

/** A point of the review as a sentence: no name of a field, no address of an item, no doubled stop. */
export function pointText(text: string): string {
  return text
    .replace(/: decision \w+(?=\))/g, "")
    .replace(/, item (?:code|critic):[^\s)]+(?=\))/g, "")
    .replace(/(?<!\.)([.)])\.(?=[\s)]|$)/g, "$1")
    .replace(/\.;/g, ";");
}

/** Where a point of the review looked, without the plan's inner fields ("hypothesis.rivals[0]", "if_then"). */
export function refText(ref: string): string {
  const field = /^[a-z]\w*(?:\.\w+|\[\d+\])+$|^[a-z]+(?:_[a-z]+)+$/;
  return ref
    .split(/,\s*/)
    .filter((part) => !field.test(part))
    .join(", ");
}

/** The part of the plan a gap of the design input belongs to: "S1" by its title, "rows" as a word. */
export function gapStep(step: string): string {
  return STEP_TITLES[step as DesignStep] ?? words(step);
}

/** "Solves 1 open problem": what a proposal does to the plan's list of problems, without their codes. */
export function problemCount(verb: "Solves" | "Adds", codes: readonly string[] | undefined): string {
  const count = codes?.length ?? 0;
  return `${verb} ${count} ${verb === "Solves" ? "open " : ""}${count === 1 ? "problem" : "problems"}`;
}

export function minutes(seconds: number): string {
  if (seconds < 60) return `${Math.max(1, Math.round(seconds))} s`;
  return `${(seconds / 60).toFixed(seconds < 600 ? 1 : 0)} min`;
}

/**
 * H1, H2… for a hypothesis. A short id is the document's own label and stays; a long one is numbered by its place
 * among the design's family members, and has no label when the design came alone.
 */
export function hypothesisBadge(id: unknown, family?: readonly { hypothesis: string }[] | null): string | null {
  if (typeof id !== "string" || !id) return null;
  if (id.length <= 8) return id;
  const at = family?.findIndex((member) => member.hypothesis === id) ?? -1;
  return at < 0 ? null : `H${at + 1}`;
}

/** The plan no longer answers the approved question: put it back, or accept the change with a reason. */
export const PROMISE_ITEM = "code:promise";

type Point = Pick<CritiqueItem, "id" | "verdict" | "blocking" | "resolution">;

/** Whether a point holds up the submission until it is settled (the backend's `critique_problems`). */
export function isRequired(item: Pick<Point, "id" | "blocking">): boolean {
  return item.blocking || item.id === PROMISE_ITEM;
}

/** A blocking point is settled only by a fix; a change of the question only by accepting it. */
export function isSettled(item: Point): boolean {
  if (item.id === PROMISE_ITEM) return item.resolution === "limit";
  return item.blocking ? item.resolution === "fixed" : item.resolution !== null;
}

/** The assistant gave this answer: nobody is to read it as the researcher's own. */
export function answeredByAssistant(item: Pick<CritiqueItem, "resolution" | "by">): boolean {
  return item.resolution !== null && Boolean(item.by) && item.by !== "the researcher";
}

/** The points of a review that did not pass: those that hold up the submission, and those that may be left. */
export function critiqueCounts(items: readonly Point[]) {
  const open = items.filter((i) => i.verdict !== "pass");
  const required = open.filter(isRequired);
  const optional = open.filter((i) => !isRequired(i));
  return {
    required: required.length,
    requiredAnswered: required.filter(isSettled).length,
    optional: optional.length,
    optionalAnswered: optional.filter((i) => i.resolution !== null).length,
  };
}
