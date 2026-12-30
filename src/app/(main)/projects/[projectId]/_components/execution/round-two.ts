import type { StudyRecordItem } from "@/lib/api/services/fetch-design";
import type {
  ExecutionState,
  HypothesisAnswer,
  RoundTwoDraft,
  UnsettledCause,
} from "@/lib/api/services/fetch-execution";

/* A second round: drafted by the backend for a hypothesis its results left open, and approved by a person.
   Approving starts nothing. The next plan is a new design, locked like any other. */

export type DraftedAnswer = HypothesisAnswer & { round_two: RoundTwoDraft };

/** The hypotheses a second round is drafted for. */
export const draftedRounds = (state: ExecutionState): DraftedAnswer[] =>
  state.answers.filter((a): a is DraftedAnswer => a.round_two !== null);

export const undecidedRounds = (state: ExecutionState) => draftedRounds(state).filter((a) => !a.round_two_approved);

const count = (n: number, one: string) => `${n.toLocaleString("en-US")} ${one}${n === 1 ? "" : "s"}`;

/** Why the results settle nothing, in words a newcomer reads. */
export function causeText(cause: UnsettledCause): string {
  const slice = cause.in_time_order ? "period" : "test split";
  switch (cause.code) {
    case "changes_across_folds":
      return `The result is not stable: ${cause.opposite ?? "some"} of ${count(cause.folds ?? 0, slice)} point the other way.`;
    case "one_fold_carries_it":
      return `One ${slice} out of ${cause.folds} carries ${Math.round((cause.share ?? 0) * 100)}% of the difference.`;
    case "too_imprecise":
      return cause.times_more_data
        ? `Too few rows for a clear answer: about ${cause.times_more_data.toLocaleString("en-US")} times as many would be needed.`
        : "Too few rows for a clear answer.";
    case "adjusted_for_many_tests":
      return `It was one of ${count(cause.read_with ?? 2, "test")} read together, and it does not stand out once that is counted in.`;
    case "close_to_the_limit":
      return "The result is too close to the limit to call either way.";
    default:
      return "The comparisons of this hypothesis do not agree.";
  }
}

/** What the next round does differently. */
export function changeText(code: string, draft: RoundTwoDraft): string {
  switch (code) {
    case "ask_when_it_holds":
      return "Ask when, or for whom, the effect holds, not only whether it holds overall.";
    case "more_data":
      return "Use more rows.";
    case "fewer_comparisons":
      return "Compare fewer things at once.";
    case "confirm_on_sealed":
      return `Test it on the ${draft.sealed_rows ? count(draft.sealed_rows, "row") : "rows"} kept aside.`;
    default:
      return "Change what the plan compares.";
  }
}

/** On which rows the next round may conclude. */
export function rowsText(draft: RoundTwoDraft): string {
  if (draft.rows === "sealed_rows_still_closed")
    return "The rows kept aside are still closed, so the next round can confirm its result on them.";
  return "It needs new data. These rows were already read, so testing on them again gives only a lead.";
}

/** Decisions a package must hold: written after it was assembled, they are missing from it. */
const HELD = [
  "execution.conclusion",
  "execution.initial_conclusion",
  "execution.round_two_approved",
  "execution.deviation",
];

/** Whether a conclusion or an approval came after the last package. The package's own `stale` does not say it. */
export function changedSincePackage(state: ExecutionState, records: readonly StudyRecordItem[]): boolean {
  const pack = state.package;
  if (!pack) return false;
  const made = records.findLast((r) => r.object_id === pack.object_id && r.version === pack.version);
  return made !== undefined && records.some((r) => r.seq > made.seq && HELD.includes(r.kind));
}
