import type { ResearchReport, StageHeadline } from "@/lib/api/services/fetch-research";
import type { WorkspaceKind } from "@/lib/api/services/fetch-workspaces";

/* The chapters of the paper, written from what each stage says of itself: the server gives the facts, not the text. */

export interface Section {
  title: string;
  stage: WorkspaceKind;
  sentences: { text: string; why?: string | null }[];
}

export type Chapters = Record<"introduction" | "methods" | "results", Section[]>;

const known = (text: string | null | undefined) => (text && !/^(unknown|none|n\/a)$/i.test(text.trim()) ? text : null);
const stop = (text: string) => (/[.!?]$/.test(text) ? text : `${text}.`);
const count = (n: number, one: string) => `${n.toLocaleString("en-US")} ${one}${n === 1 ? "" : "s"}`;

function dataLines(h: StageHeadline): Section["sentences"] {
  const lines: Section["sentences"] = [];
  const domain = known(h.domain);
  if (domain) lines.push({ text: stop(domain) });
  if (h.rows) {
    const size = [count(h.rows, "row"), ...(h.columns ? [count(h.columns, "column")] : [])].join(" and ");
    const aside = h.rows_kept_aside ? `; ${count(h.rows_kept_aside, "row")} kept aside for one final check` : "";
    lines.push({ text: `The table has ${size}${aside}.` });
  }
  const row = known(h.row_is);
  if (row) lines.push({ text: stop(`One row is: ${row.charAt(0).toLowerCase()}${row.slice(1)}`) });
  const from = known(h.collected_by);
  if (from) lines.push({ text: stop(`Collected by: ${from}`) });
  const where = known(h.time_and_place);
  if (where) lines.push({ text: stop(`When and where: ${where}`) });
  for (const gap of h.not_known ?? []) lines.push({ text: stop(`Not known: ${gap.what}`), why: gap.implication });
  return lines;
}

function planLines(h: StageHeadline): Section["sentences"] {
  const e = h.estimand;
  const lines: Section["sentences"] = [];
  if (e?.summary) lines.push({ text: stop(`What is estimated: ${e.summary}`) });
  if (known(e?.population))
    lines.push({ text: stop(`In whom: ${e?.population}`), why: e?.unit ? `Unit: ${e.unit}` : null });
  if (h.sesoi != null) lines.push({ text: `The smallest difference that matters is ${h.sesoi}.` });
  if (e?.falsification) lines.push({ text: stop(e.falsification) });
  return lines;
}

/** Said by the title, or by the lines above it. */
const REPEATS = /^(?:The question chosen|What the design estimates|What the results say of the hypothesis): /;

export function chaptersOf(report: Pick<ResearchReport, "flow">): Chapters {
  const stage = (kind: WorkspaceKind) => (report.flow ?? []).find((f) => f.kind === kind && f.made);
  const said = (kind: WorkspaceKind) => (stage(kind)?.concluded ?? []).filter((c) => !REPEATS.test(c.text));
  const of = (title: string, kind: WorkspaceKind, sentences: Section["sentences"]): Section[] =>
    sentences.length ? [{ title, stage: kind, sentences }] : [];
  const data = stage("data")?.headline;
  const plan = stage("design")?.headline;
  const why = known(stage("question")?.headline?.why_it_matters);
  return {
    introduction: [
      ...of("The question", "question", [...(why ? [{ text: stop(why) }] : []), ...said("question")]),
      ...of("What the open rows had shown before", "data", said("data")),
    ],
    methods: [
      ...of("The data", "data", data ? dataLines(data) : []),
      ...of("The plan", "design", [...(plan ? planLines(plan) : []), ...said("design")]),
    ],
    results: of("What the run recorded", "execution", said("execution")),
  };
}
