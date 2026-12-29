/** What the data checks look for, in the words the platform uses in a sentence ("found: rows that repeat another row"). */
const FINDING_WORDS: Record<string, string> = {
  careless_irv: "rows with nearly one answer to every question",
  careless_longstring: "rows with one answer many times in a row",
  careless_mahalanobis: "rows whose answers are unlike everyone else's",
  change_point: "a sudden change along the rows",
  cluster_icc: "rows of one group that are alike",
  co_missing: "cells that are missing together",
  cross_rule: "rows whose columns contradict each other",
  end_code: "a number that may be a code, not an amount",
  exact_duplicates: "rows that repeat another row exactly",
  extreme_values: "values far from all the others",
  floor_ceiling: "many values piled at the lowest or highest end",
  invalid_weights: "weights that cannot weigh a row",
  key_candidate: "a column that may name each row",
  label_issues: "answers that may be recorded wrongly",
  label_variant: "one answer written in several ways",
  leakage_reference: "how well the columns together tell the outcome",
  leakage_signal: "a column that may give the outcome away",
  linear_combination: "columns worked out from one another",
  little_mcar: "missing cells that follow a pattern",
  missing_word: "words that stand for a missing value",
  mixed_types: "numbers and words mixed in one column",
  multivariate_outlier: "rows with an unusual mix of values",
  noise_reference: "how strong a link luck alone can make",
  out_of_range: "values outside what is possible",
  outcome_association: "columns that go together with the outcome",
  outcome_profile: "how the outcome is spread",
  rare_event: "an answer that is very rare",
  repeated_configuration: "rows that agree on every other column",
  scale_spread: "columns on very different scales",
  sorted_by_outcome: "a file sorted by the outcome",
  sparse_levels: "answers that very few rows hold",
  structured_text_candidate: "text that holds an order, a unit or a list",
  time_gaps: "gaps between the recorded times",
  unit_attribute_varies: "a fixed trait that changes within one case",
  unit_candidate: "a column that may name cases seen more than once",
  unit_scale: "numbers that look written in another unit",
  unit_time_duplicate: "one case recorded twice at one time",
  unit_time_unordered: "cases whose rows are not in time order",
  zero_at_end: "zeros that may mean no value was taken",
  zero_inflation: "a very large share of zeros",
};

/** A sentence without the codes of the data checks; the names of columns stay. */
export function findingWords(text: string): string {
  return (
    text
      // what the assistant settled in the researcher's place, under the name of the field
      .replace(
        /\b(?!Chosen\b)([a-z]+(?:_[a-z]+)*)(?: \([^)]*\))?: decided by the assistant, not by the researcher: (['"])([\s\S]+?)\2, because /gi,
        (_, field: string, _quote: string, choice: string) =>
          `The assistant chose ${field.toLowerCase() === "sesoi" ? "the smallest difference that matters" : `the ${field.toLowerCase().replaceAll("_", " ")}`}, not the researcher: ${choice}. Why: `,
      )
      // a kept-aside part drawn by single rows, though some rows belong to one case
      .replace(/\bunits_kept_together: (?=a seal over)/g, "")
      .replace(
        /\ba seal over rows that repeat a unit \(([^)]*)\): rows of one unit are on both sides; seal by_group on the unit to confirm\b/gi,
        (_, unit: string) =>
          `rows with the same ${unit} are both in the rows kept aside and in the others; to confirm, keep aside every row of a ${unit} together`,
      )
      // a check of a step that was not met: what is missing says it, the rule itself does not
      .replace(
        /^(?!Open when)[A-Z][^:]{2,60}: [\s\S]+ \((?:not met|not known yet): ([^()]+)\)$/,
        (_, missing: string) => missing.charAt(0).toUpperCase() + missing.slice(1),
      )
      .replace(/ \(not met when the study moved to [^()]+\)$/, "")
      // what a confirmed point of the review still needs, in a sentence of its own
      .replace(
        /[. ]*\(it takes ([\s\S]+)\)\s*$/,
        (_, needs: string) =>
          `. What it still needs: ${needs.charAt(0).toUpperCase()}${needs.slice(1).replace(/[. ]+$/, "")}.`,
      )
      // the same finding more than once
      .replace(/\) x(\d+)(?=[,.;]|$)/g, ", $1 times)")
      // the name of a stop only points the agent at its question
      .replace(/\s*\(stop [a-z_]+\)/g, "")
      // what a step was left with when the run went on
      .replace(/\bopen when the study moved on \(\d+\): /gi, "Left open when the run moved on: ")
      .replace(
        /\ba seal over rows that change along the file keeps their order, or says why(?: \(not known yet: not settled: ([^)]*)\))?/gi,
        (_, column?: string) =>
          `nobody settled whether the rows kept aside should follow the order of the file${column ? ` (${column} changes along it)` : ""}`,
      )
      // which step it was left at adds nothing
      .replace(/^[A-Z][a-z]+: (?=nobody settled )/, "")
      .replace(/ \(not known yet: not settled: ([^)]*)\)/g, " (not settled for $1)")
      .replace(/\b[a-z]+(?:_[a-z]+)+\b/g, (code) => FINDING_WORDS[code] ?? code)
  );
}
