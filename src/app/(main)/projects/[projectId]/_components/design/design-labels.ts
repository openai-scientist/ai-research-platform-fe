import type { CritiqueItem, DesignStatus, DesignStep, QuestionType } from "@/lib/api/services/fetch-design";

export const QUESTION_TYPES: Record<QuestionType, { label: string; hint: string }> = {
  compare_groups: { label: "Compare two groups", hint: "Is the outcome different between two groups?" },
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
  draft: { label: "Draft", variant: "outline" },
  proposed: { label: "Waiting for approval", variant: "secondary" },
  approved: { label: "Approved", variant: "default" },
  rejected: { label: "Returned", variant: "destructive" },
  committed: { label: "Locked", variant: "default" },
  superseded: { label: "Superseded", variant: "outline" },
};

const WORDS: Record<string, string> = {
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

/**
 * The points of a review that did not pass. Only a blocking one holds up the submission (the backend's
 * `critique_problems`), and only by being fixed; the others may be answered or left.
 */
export function critiqueCounts(items: readonly Pick<CritiqueItem, "verdict" | "blocking" | "resolution">[]) {
  const open = items.filter((i) => i.verdict !== "pass");
  const required = open.filter((i) => i.blocking);
  const optional = open.filter((i) => !i.blocking);
  return {
    required: required.length,
    requiredAnswered: required.filter((i) => i.resolution === "fixed").length,
    optional: optional.length,
    optionalAnswered: optional.filter((i) => i.resolution !== null).length,
  };
}
