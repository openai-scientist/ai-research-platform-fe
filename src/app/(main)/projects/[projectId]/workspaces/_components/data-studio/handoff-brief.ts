import type { DecisionBrief } from "../decision-summary";
import { objectionReply } from "../question-studio/plain-copy";

const count = (n: number) => n.toLocaleString("en-US");
const many = (n: number, one: string, more = `${one}s`) => `${count(n)} ${n === 1 ? one : more}`;
const list = (names: readonly string[]) =>
  names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}` : (names[0] ?? "");
const stop = (text: string) => (/[.!?]$/.test(text) ? text : `${text}.`);
/** Weak points beyond these are counted, and stand in full further down. */
const SHOWN = 4;

function shorten(weak: string[]): string[] {
  if (weak.length <= SHOWN) return weak;
  return [...weak.slice(0, SHOWN - 1), `${weak.length - SHOWN + 1} more, listed below.`];
}

const later = (stage: string) =>
  `the person who asked accepts it, and ${stage} can start from it. You can close the request until it is accepted. After that it stays, and only a newer handoff replaces it.`;

export function dataBrief({
  name,
  rows,
  rowsBefore,
  columns,
  outcome,
  noFinalCheck,
  keptAside,
  keptIsClean = false,
  keptWasRead = false,
  missing = [],
  blocked,
  gaps,
  limitations,
}: {
  name: string;
  rows: number;
  /** The rows before cleaning, when they are known. */
  rowsBefore: number | null;
  columns: number;
  outcome: string | null;
  /** No rows were set apart for a final check. */
  noFinalCheck: boolean;
  /** Rows kept for the final check; null when not known. */
  keptAside: number | null;
  /** They are counted on the cleaned table rather than before it. */
  keptIsClean?: boolean;
  /** A test of the project read them already: they serve only once. */
  keptWasRead?: boolean;
  /** Columns with empty cells left in the table. */
  missing?: readonly { name: string; cells: number }[];
  /** Columns that may not be used as inputs. */
  blocked: readonly string[];
  /** The checks that did not pass, each as a sentence. */
  gaps: readonly string[];
  limitations: readonly string[];
}): DecisionBrief {
  const facts: string[] = [];
  if (rowsBefore !== null && rowsBefore >= rows) {
    const removed = rowsBefore - rows;
    facts.push(
      removed > 0 ? `Cleaning removed ${count(removed)} of ${count(rowsBefore)} rows.` : "Cleaning removed no rows.",
    );
  }
  if (keptAside && !noFinalCheck) {
    const before = !keptIsClean && rowsBefore !== null && rowsBefore > rows ? ", counted before cleaning" : "";
    facts.push(`${many(keptAside, "row")} kept aside${keptWasRead ? "" : " for the final check"}${before}.`);
  } else if (!noFinalCheck) facts.push("Some rows are kept aside for the final check.");
  if (blocked.length > 0) facts.push(`Not to be used as inputs: ${list(blocked)}.`);
  const weak = [...gaps, ...limitations].map(stop);
  if (missing.length > 0) {
    const most = [...missing].sort((a, b) => b.cells - a.cells);
    const named = most.slice(0, 3).map((c) => `${c.name} in ${many(c.cells, "row")}`);
    if (most.length > 3) named.push(`${many(most.length - 3, "more column")}`);
    weak.unshift(`Values are missing: ${list(named)}.`);
  }
  if (keptAside && keptWasRead && !noFinalCheck)
    weak.unshift(
      "A test already read the rows kept aside, so a new result from this data cannot be confirmed on them.",
    );
  if (noFinalCheck) weak.unshift("No rows are kept aside, so a result from this data cannot be confirmed on it.");
  return {
    approves: `${name}: ${many(rows, "row")}, ${many(columns, "column")}${outcome ? `. The outcome is ${outcome}` : ""}.`,
    facts,
    weak: shorten([...new Set(weak)]),
    after: later("Hypothesis"),
  };
}

export function hypothesisBrief({
  hypotheses,
  objections,
  reviewStale,
  limitations,
}: {
  hypotheses: readonly { rival?: boolean | null }[];
  objections: readonly CountedObjection[];
  /** The reviewer has not read the last changes. */
  reviewStale: boolean;
  limitations: number;
}): DecisionBrief {
  const named = (rival: boolean) => hypotheses.flatMap((h, i) => (Boolean(h.rival) === rival ? [`H${i + 1}`] : []));
  const main = named(false);
  const rivals = named(true);
  const facts: string[] = [];
  if (main.length > 0) facts.push(`${list(main)} can be tested.`);
  if (rivals.length > 0) facts.push(`${list(rivals)} ${rivals.length === 1 ? "is" : "are"} the other explanation.`);
  const weak: string[] = [];
  const review = objectionCount(objections);
  if (review.total > 0 && review.settled === review.total) facts.push(review.text);
  else if (review.total > 0) weak.push(review.text);
  if (reviewStale) weak.push("The reviewer has not read the last changes.");
  if (limitations > 0)
    weak.push(`${many(limitations, "limitation is", "limitations are")} carried along, listed below.`);
  return {
    approves: `One question and ${many(hypotheses.length, "hypothesis", "hypotheses")} for Design to plan a test of.`,
    facts,
    weak,
    after: later("Design"),
  };
}

/** One objection as it is counted; `dropped` when it gave no evidence and nobody has to answer it. */
export interface CountedObjection {
  outcome?: string | null;
  dropped?: boolean;
}

/** How the reviewer's objections stand, in one sentence used wherever they are counted: only a fix settles one. */
export function objectionCount(objections: readonly CountedObjection[]) {
  const answered = objections.filter((o) => o.outcome);
  const settled = answered.filter((o) => objectionReply(o.outcome ?? "").settled).length;
  const total = objections.length;
  const kept = answered.length - settled;
  const dropped = objections.filter((o) => !o.outcome && o.dropped).length;
  const open = total - answered.length - dropped;
  const parts = [
    settled > 0 ? `${settled} settled by a fix` : null,
    kept > 0 ? `${kept} answered without a fix` : null,
    open > 0 ? `${open} not answered` : null,
    dropped > 0 ? `${dropped} set aside for lack of evidence` : null,
  ].filter(Boolean);
  const text = `The reviewer raised ${many(total, "objection")}: ${parts.join(", ")}.`;
  return { total, settled, kept, open, dropped, text };
}
