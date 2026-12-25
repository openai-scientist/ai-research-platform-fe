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

export function readinessCheckName(name: string): string {
  return READINESS_CHECKS[name] ?? name.replaceAll("_", " ").replace(/^\w/, (c) => c.toUpperCase());
}
