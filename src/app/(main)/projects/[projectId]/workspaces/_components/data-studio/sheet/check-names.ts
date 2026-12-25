const CHECK_NAMES: Record<string, string> = {
  mcd: "Unusual rows across several columns",
  isolation_forest: "Unusual rows",
  sorted_by_outcome: "Rows sorted by the outcome",
  key_candidates: "Columns that identify a record",
  structured_text: "Text with a fixed pattern",
  label_variants: "Different spellings of one label",
  exact_duplicates: "Duplicate rows",
  change_points: "Sudden change along the rows",
  out_of_range: "Values out of range",
  missing_word: "Words that stand for a missing value",
  outcome_relation: "Relation to the outcome",
  outcome_association: "Relation to the outcome",
  outcome_profile: "Distribution of the outcome",
  leakage: "Columns that give the outcome away",
  intake_cells: "Numbers and text in one column",
  mixed_types: "Numbers and text in one column",
  co_missing: "Values missing together",
  little_mcar: "Pattern in the missing values",
  floor_ceiling: "Many values at one end of the scale",
  zero_inflation: "Many zeros",
  rounding: "Rounded values",
  rare_event: "Rare event",
  sparse_levels: "Rare categories",
  linear_combination: "Columns computed from each other",
  cluster_icc: "Rows that belong to groups",
  end_codes: "Numbers that may be codes",
  extreme_values: "Values far from the rest",
  cross_rules: "Columns that contradict each other",
  missing_words: "Words that stand for a missing value",
  scale_spread: "Columns on very different scales",
  unit_scale: "Values that may be in another unit",
  unit_candidates: "Columns that may name repeated cases",
  drift: "Change over time",
  careless: "Careless survey answers",
  time_grid: "Gaps between the recorded times",
  unit_time_order: "Time order within each case",
  attrition: "Cases that drop out",
  unit_attributes: "Fixed traits that change within a case",
  weights: "Survey weights",
  label_issues: "Labels that may be wrong",
};

/** A check's name in words, without who ran it. */
export function plainCheckName(raw: string | null | undefined): string {
  const name = (raw ?? "").replace(/^agent:\s*/i, "").trim();
  if (!name) return "Check result";
  return CHECK_NAMES[name] ?? name.replaceAll("_", " ").replace(/^\w/, (c) => c.toUpperCase());
}
