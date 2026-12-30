import type { ExecutionState } from "@/lib/api/services/fetch-execution";
import type { ResearchReport } from "@/lib/api/services/fetch-research";

import { answerShown, worthOf } from "../../_components/execution/evidence";
import { comparisonName, sharedEdges, verdict } from "../../_components/execution/execution-model";
import type { IntervalRow } from "../../_components/execution/interval-plot";
import { opening } from "../../_components/execution/short-text";
import type { ChipTone } from "../../_components/execution/step-parts";
import type { Section } from "./report-chapters";
import { draftLines, isConfirmed, once, type Said } from "./report-model";
import { conclusionsOf, type Finding } from "./study-model";

/* What the paper says, chapter by chapter: the page and its PDF are both set from this. */

/** Hypotheses that got the same answer, read under it once. */
export interface AnswerGroup {
  label: string;
  tone: ChipTone;
  text: string;
  worth?: string;
  said: { member: string; tag: string; text: string }[];
}

export function summaryOf(report: ResearchReport, state: ExecutionState | undefined) {
  const { answer, decides, not_usable_for } = report.first_screen;
  const confirmed = isConfirmed(report);
  // the rows kept aside were opened, also when nothing came out of it
  const opened = confirmed || Boolean(state?.answers.some((a) => a.part === "sealed"));
  const noResult = (state?.answers ?? []).flatMap((a) => (a.why_no_result ? [{ text: a.why_no_result }] : []));
  const reasons = once([...noResult, ...not_usable_for.map((text) => ({ text }))])
    .map((r) => r.text.replace(/^A confirmed claim: (\w)/, (_, c: string) => c.toUpperCase()))
    // said before the confirmation ran: once it has, it is no caveat
    .filter((text) => !opened || !/rows kept aside are whole/.test(text));
  const answers = new Map<string, AnswerGroup>();
  answer.forEach((a, i) => {
    const meta = answerShown(a, a.hypothesis);
    const worth = a.answer === "not_answerable" ? undefined : worthOf(a)?.label;
    const key = `${meta.label}|${worth}`;
    const group = answers.get(key) ?? { ...meta, worth, said: [] };
    group.said.push({ member: a.member, tag: `H${i + 1}`, text: a.hypothesis });
    answers.set(key, group);
  });
  return {
    answers: [...answers.values()],
    /** Several hypotheses: each is named by its tag. */
    tagged: answer.length > 1,
    conclusions: state ? conclusionsOf(state) : [],
    decides: decides?.use ? decides : null,
    caveats: answer.length ? { title: confirmed ? "Keep in mind" : "Why this is not confirmed", items: reasons } : null,
  };
}

const REWORDED = /changed its meaning from version/;
/** Said in the summary, with the two cases apart. */
const DECIDES = /^What the answer decides:/;

/** The facts of one chapter of the draft. `skip`: what the paper says elsewhere. */
export function factsOf(sections: readonly Section[] | undefined, skip: ReadonlySet<string>) {
  const lines = (sections ?? []).map((section) => ({
    title: section.title,
    lines: draftLines(section).filter((l) => !skip.has(l.text) && !DECIDES.test(l.text)),
  }));
  return {
    parts: lines
      .map((part) => ({ ...part, lines: part.lines.filter((l) => !REWORDED.test(l.text)) }))
      .filter((part) => part.lines.length),
    // the history of the wording is a record, not what the chapter is about
    reworded: lines.flatMap((part): Said[] => part.lines.filter((l) => REWORDED.test(l.text))),
  };
}

/** A fact longer than this fills more than five lines. */
export const LONG = 420;

/** What stands in a chapter of a printed paper, and what of it is left to its appendix in full. */
export function shortened<T extends { text: string }>(items: readonly T[], first: number): { shown: T[]; rest: T[] } {
  const cut = (item: T) => {
    if (item.text.length <= LONG) return item;
    const text = opening(item.text);
    // one endless sentence: cut between two words
    return { ...item, text: text.length <= LONG ? text : `${text.slice(0, text.lastIndexOf(" ", LONG))} …` };
  };
  const shown = items.slice(0, first).map(cut);
  return { shown, rest: items.filter((item, at) => shown[at]?.text !== item.text) };
}

/** What came out of each comparison, once: two stopped by the same cause say it together. */
export function verdictsOf(findings: readonly Finding[]): { text: string; tags: string[] }[] {
  const said = new Map<string, string[]>();
  for (const { comparison, reading, tags } of findings) {
    const text = verdict(comparison, reading);
    said.set(text, [...new Set([...(said.get(text) ?? []), ...tags])]);
  }
  return [...said].map(([text, tags]) => ({ text, tags }));
}

/** One figure for all the comparisons that share a measure and a margin. */
export function figuresOf(findings: readonly Finding[]) {
  const figures = new Map<string, { of: Finding["comparison"]; rows: IntervalRow[] }>();
  for (const { comparison: c, reading } of findings) {
    const d = reading.decision;
    if (!d || d.estimate === null) continue;
    const key = `${c.metric}|${c.margin}|${c.higherIsBetter}`;
    const figure = figures.get(key) ?? { of: c, rows: [] };
    figure.rows.push({
      label: comparisonName(c),
      estimate: d.estimate,
      low: d.interval?.[0] ?? null,
      high: d.interval?.[1] ?? null,
    });
    figures.set(key, figure);
  }
  return [...figures].map(([key, figure]) => ({ key, ...figure }));
}

/** One axis for all the tests of a study, so two of them can be compared by eye. */
export const edgesOf = (findings: readonly Finding[]) =>
  sharedEdges(
    findings.map(({ comparison, reading }) => ({
      metric: comparison.metric,
      margin: comparison.margin,
      values: [reading.decision?.estimate, ...(reading.decision?.interval ?? [])],
    })),
  );
