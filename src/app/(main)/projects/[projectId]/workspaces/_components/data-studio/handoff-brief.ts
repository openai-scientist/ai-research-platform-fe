import type { BriefLine, DecisionBrief } from "../decision-summary";
import { objectionReply, unitAfter } from "../question-studio/plain-copy";

const count = (n: number) => n.toLocaleString("en-US");
const many = (n: number, one: string, more = `${one}s`) => `${count(n)} ${n === 1 ? one : more}`;
const list = (names: readonly string[]) =>
  names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}` : (names[0] ?? "");
const OPEN = "What is still open?";

export const warn = (text: string): BriefLine => ({ text, tone: "warn" });
export const good = (text: string): BriefLine => ({ text, tone: "good" });

/** What is left open: first what somebody still had to do, then the limits everybody knows of. */
export function openLines(undone: readonly (string | null)[], known: readonly (string | null)[]): BriefLine[] {
  const [first, then] = [counted(undone), counted(known)];
  if (!first && !then) return [good("Nothing was recorded.")];
  return [...(first ? [warn(first)] : []), ...(then ? [then] : [])];
}

/** Counts as one sentence: "2 checks not passed, 3 known limits."; null when there is nothing to count. */
export function counted(parts: readonly (string | null)[]): string | null {
  const said = parts.filter(Boolean).join(", ");
  return said ? `${said}.` : null;
}

const later = (stage: string) => `${stage} can start from it. Only a newer handoff can replace it.`;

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
  splitsCases = false,
  confirms = true,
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
  /** Someone or something in the project read them already: they can confirm nothing new. */
  keptWasRead?: boolean;
  /** Rows of one case are both among them and among the others. */
  splitsCases?: boolean;
  /** The data meets what a confirmation needs: Design refuses one on data that does not. */
  confirms?: boolean;
  /** Columns with empty cells left in the table. */
  missing?: readonly { name: string; cells: number }[];
  /** Columns that may not be used as inputs. */
  blocked: readonly string[];
  /** The checks that did not pass, each as a sentence. */
  gaps: readonly string[];
  limitations: readonly string[];
}): DecisionBrief {
  const size = [`${name}: ${many(rows, "row")}, ${many(columns, "column")}.`];
  if (rowsBefore !== null && rowsBefore >= rows) {
    const removed = rowsBefore - rows;
    size.push(removed > 0 ? `Cleaning removed ${many(removed, "row")}.` : "Cleaning removed no rows.");
  }

  let trust: BriefLine = good("A result can be confirmed once, on rows kept aside.");
  let note: string | undefined;
  if (noFinalCheck) trust = warn("For a first look only. No rows are kept aside for a final check.");
  else if (keptWasRead) trust = warn("For a first look only. The rows kept aside were already looked at.");
  else if (!confirms) {
    trust = warn(
      splitsCases
        ? "For a first look only. Rows that belong together are on both sides of the split."
        : "For a first look only. The data does not pass every check a confirmation needs.",
    );
    if (splitsCases) note = "To confirm a result, prepare the data again and keep whole cases aside.";
  } else if (keptAside) {
    trust = good(`A result can be confirmed once, on ${many(keptAside, "row")} kept aside.`);
    if (!keptIsClean && rowsBefore !== null && rowsBefore > rows) note = "Those rows were counted before cleaning.";
  }

  const open: BriefLine[] = [];
  if (missing.length > 0) {
    const most = [...missing].sort((x, y) => y.cells - x.cells);
    const named = most.slice(0, 3).map((column) => `${column.name} (${many(column.cells, "row")})`);
    if (most.length > 3) named.push(many(most.length - 3, "more column"));
    open.push(warn(`Values are missing in ${list(named)}.`));
  }
  if (open.length === 0 || gaps.length + limitations.length > 0)
    open.push(
      ...openLines(
        [gaps.length > 0 ? `${many(gaps.length, "check")} not passed` : null],
        [limitations.length > 0 ? many(limitations.length, "known limit") : null],
      ),
    );

  return {
    answers: [
      { ask: "What is handed over?", says: size },
      {
        ask: "What will it explain?",
        says: [outcome ? `${outcome}.` : warn("No outcome is named yet.")],
        note: blocked.length > 0 ? `Not to be used as inputs: ${list(blocked)}.` : undefined,
      },
      { ask: "How far can we trust it?", says: [trust], note },
      { ask: OPEN, says: open },
    ],
    after: later("Hypothesis"),
  };
}

export function hypothesisBrief({
  question,
  hypotheses,
  objections,
  reviewStale,
  limitations,
  dataConfirms = true,
}: {
  question: string | null;
  hypotheses: readonly { rival?: boolean | null; sesoi?: { value?: number; metric?: string } | null }[];
  objections: readonly CountedObjection[];
  /** The reviewer has not read the last changes. */
  reviewStale: boolean;
  limitations: number;
  /** The data it rests on may confirm a result, not only suggest one. */
  dataConfirms?: boolean;
}): DecisionBrief {
  const named = (rival: boolean) => hypotheses.flatMap((h, i) => (Boolean(h.rival) === rival ? [`H${i + 1}`] : []));
  // a package whose only hypothesis is called a rival still tests that one
  const onlyRivals = named(false).length === 0;
  const main = named(onlyRivals);
  const rivals = onlyRivals ? [] : named(true);
  const against =
    rivals.length > 0 ? `, against ${list(rivals)} as the other explanation${rivals.length > 1 ? "s" : ""}` : "";
  const sizes = hypotheses.flatMap((h, i) =>
    (onlyRivals || !h.rival) && typeof h.sesoi?.value === "number"
      ? [
          `${main.length > 1 ? `H${i + 1}: a` : "A"}n effect of at least ${h.sesoi.value}${
            h.sesoi.metric ? ` ${unitAfter(h.sesoi.value, h.sesoi.metric)}` : ""
          }.`,
        ]
      : [],
  );
  const review = objectionCount(objections);
  const open = openLines(
    [
      review.open > 0 ? `${many(review.open, "reviewer objection")} not answered` : null,
      review.kept > 0
        ? `${review.open > 0 ? review.kept : many(review.kept, "reviewer objection")} answered without a fix`
        : null,
    ],
    [limitations > 0 ? many(limitations, "known limit") : null],
  );
  return {
    answers: [
      {
        ask: "What will be tested?",
        says: [question ?? `${many(hypotheses.length, "hypothesis", "hypotheses")} on one question.`],
        note: main.length > 0 ? `${list(main)}${against}.` : undefined,
      },
      {
        ask: "What counts as a real effect?",
        says: sizes.length > 0 ? sizes : [warn("No smallest effect that matters is set yet.")],
      },
      {
        ask: "How far can we trust it?",
        says: [
          "It is an idea, not a result. Nothing is tested yet.",
          ...(dataConfirms ? [] : [warn("This data can give a first answer, not a confirmed one.")]),
          ...(reviewStale ? [warn("The reviewer has not read the last changes.")] : []),
        ],
      },
      { ask: OPEN, says: open },
    ],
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
