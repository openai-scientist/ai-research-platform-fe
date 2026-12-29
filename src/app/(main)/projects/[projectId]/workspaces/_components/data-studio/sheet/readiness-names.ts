/** What each readiness check makes sure of, as one line a researcher can read. */
const READINESS_CHECKS: Record<string, string> = {
  findings: "Every finding has a decision",
  steps: "Cleaning follows the rules for this data",
  rebuild: "Cleaning the original file again gives the same data",
  rerun: "Checking the cleaned data again finds nothing new",
  data_version: "The original file is unchanged",
  outcome_named: "The outcome column is named",
  verified_clean: "The cleaned data passed its checks",
  outcome_checked: "The outcome was read only after rows were kept aside",
  outcome_declared_first: "The outcome was named before it was read",
  leakage_checked: "Every column was checked for giving the outcome away",
  phase_exits_met: "Every earlier step was finished",
  timing_answered: "It is known which columns exist at prediction time",
  confirmatory_seal: "Rows are kept aside for the final test",
  seal_before_looks: "Rows were kept aside before any look at the outcome",
  unit_known: "It is clear what one row stands for",
  seal_fits_time_order: "The split respects the order in time",
  units_kept_together: "Rows that belong together are on one side of the split",
};

/** The same checks when they are not met. */
const READINESS_GAPS: Record<string, string> = {
  findings: "Some findings have no decision yet",
  steps: "A cleaning step breaks a rule for this data",
  rebuild: "Cleaning the original file again does not give the same data",
  rerun: "Checking the cleaned data again finds something new",
  data_version: "The original file has changed",
  outcome_named: "No outcome column is named",
  verified_clean: "The cleaned data did not pass every check",
  outcome_checked: "The outcome was not checked after rows were kept aside",
  outcome_declared_first: "The outcome was read before it was named",
  leakage_checked: "Not every column was checked for giving the outcome away",
  phase_exits_met: "An earlier step still has an open point, named under Limitations",
  timing_answered: "It is not known which columns exist at prediction time",
  confirmatory_seal: "No rows are kept aside for the final test",
  seal_before_looks: "The outcome was looked at before rows were kept aside",
  unit_known: "It is not known what one row stands for, so one case may be on several rows",
  seal_fits_time_order: "The split mixes earlier and later rows",
  units_kept_together: "Rows that belong together are on both sides of the split",
};

export function readinessGap(name: string): string {
  return READINESS_GAPS[name] ?? `Not met: ${readinessCheckName(name)}`;
}

export function readinessCheckName(name: string): string {
  return READINESS_CHECKS[name] ?? name.replaceAll("_", " ").replace(/^\w/, (c) => c.toUpperCase());
}
