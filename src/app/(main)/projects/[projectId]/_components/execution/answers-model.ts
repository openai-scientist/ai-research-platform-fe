import type { HypothesisAnswer, Reading } from "@/lib/api/services/fetch-execution";

import type { Comparison } from "./execution-model";

/* Which comparison answers which hypothesis, so that a result two hypotheses share is shown once. */

/** The comparisons an answer was read from, as `comparisons` names them. */
export const answeredBy = (answer: Pick<HypothesisAnswer, "results">): string[] => [
  ...new Set(
    (answer.results ?? []).map(({ key }) => {
      const parts = key.split("/");
      return `${parts[0]}/${parts.at(-1)}`;
    }),
  ),
];

const said = (r: Reading | undefined) =>
  r && [r.decision?.conclusion, r.decision?.estimate, r.decision?.interval, r.decision?.alpha, r.why_no_conclusion];

/** The same models, measure and numbers: two designs of one family can run the very same test. */
const sameAs = (c: Comparison) =>
  JSON.stringify([
    c.compared,
    c.reference,
    c.metric,
    c.unit,
    c.margin,
    c.higherIsBetter,
    said(c.lead),
    said(c.confirmation),
  ]);

/** Each different comparison once, with the ids of all that say it. */
export function distinct(list: readonly Comparison[]): { c: Comparison; ids: string[] }[] {
  const found = new Map<string, { c: Comparison; ids: string[] }>();
  for (const c of list) {
    const entry = found.get(sameAs(c));
    if (entry) entry.ids.push(c.id);
    else found.set(sameAs(c), { c, ids: [c.id] });
  }
  return [...found.values()];
}

/** The comparisons without repeats, those that answer a hypothesis first: the order every list and chart keeps. */
export function listed(read: readonly Comparison[], answers: readonly Pick<HypothesisAnswer, "results">[]) {
  const answering = new Set(answers.flatMap(answeredBy));
  const rows = distinct(read).map((row) => ({ ...row, answers: row.ids.some((id) => answering.has(id)) }));
  return rows.sort((a, b) => Number(b.answers) - Number(a.answers));
}

/** The answers put together when they rest on the same comparisons, in the order they came. */
export function byEvidence<T extends { answer: Pick<HypothesisAnswer, "results"> }>(
  answers: readonly T[],
  read: readonly Comparison[],
): { answers: T[]; evidence: Comparison[] }[] {
  const groups = new Map<string, { answers: T[]; evidence: Comparison[] }>();
  for (const [i, one] of answers.entries()) {
    const ids = answeredBy(one.answer);
    const evidence = read.filter((c) => ids.includes(c.id));
    const key = evidence.length ? evidence.map(sameAs).join("|") : `alone:${i}`;
    const group = groups.get(key);
    if (group) group.answers.push(one);
    else groups.set(key, { answers: [one], evidence });
  }
  return [...groups.values()];
}
