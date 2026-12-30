import { NON_PROBLEM_KINDS } from "@/lib/api/services/dsw/studio-summary";
import type {
  ExecutionDesign,
  HypothesisAnswer,
  Limitation,
  PaperComparison,
} from "@/lib/api/services/fetch-execution";

import { findingWords } from "../finding-words";
import { itemText } from "./execution-model";
import { ENOUGH_POWER } from "./plan-words";
import { besideSize, deniesSize, type Measured } from "./size-claim";
import type { ChipTone } from "./step-parts";

/* What a result is worth: the answer to each hypothesis, the papers beside it, and what limits it. */

const ANSWERS: Record<string, { label: string; tone: ChipTone; text: string }> = {
  yes: { label: "Holds", tone: "emerald", text: "What the hypothesis predicted holds." },
  more_unclear_size: {
    label: "Right direction, size unclear",
    tone: "sky",
    text: "The result is on the side the hypothesis predicted, but it is not clear that the difference is big enough to matter.",
  },
  no: { label: "Does not hold", tone: "rose", text: "The data rule out what the hypothesis predicted." },
  inconclusive: { label: "Not settled", tone: "amber", text: "The data fit both answers, so the question stays open." },
  not_answerable: { label: "No answer", tone: "muted", text: "No result came out for this hypothesis." },
};

export const answerMeta = (answer: string): (typeof ANSWERS)[string] =>
  ANSWERS[answer] ?? { label: "No answer", tone: "muted", text: "No result came out for this hypothesis." };

const FITS = { label: "Fits so far", tone: "emerald" } as const;
const AGAINST = { label: "Does not fit so far", tone: "rose" } as const;

/**
 * The answer as a reader sees it: a lead only fits "so far". A result on the predicted side is set beside the size
 * the hypothesis names when the plan tested none, so "adds less than one point" does not read as met by a larger gain.
 */
export function answerShown(
  answer: Pick<HypothesisAnswer, "answer" | "level"> & Measured,
  statement?: string | null,
): (typeof ANSWERS)[string] {
  const meta = answerMeta(answer.answer);
  const lead = answer.level === "exploration";
  if (answer.answer === "more_unclear_size") {
    const size = besideSize(answer, statement);
    if (size === "against")
      return {
        ...(lead ? AGAINST : { ...AGAINST, label: "Does not fit" }),
        text: "The whole interval is on the other side of the size the hypothesis names. The plan did not test that size, so this does not formally reject it.",
      };
    if (size === null && deniesSize(statement)) return ANSWERS.inconclusive;
    if (lead && size !== "open" && answer.size_that_matters == null)
      return { ...meta, ...FITS, tone: size === "fits" ? "emerald" : "sky" };
    return meta;
  }
  if (lead && answer.answer === "yes") return { ...meta, ...FITS };
  if (lead && answer.answer === "no") return { ...meta, ...AGAINST };
  return meta;
}

export function worthOf(answer: Pick<HypothesisAnswer, "level">): { label: string; tone: ChipTone } | null {
  switch (answer.level) {
    case "confirmation":
      return { label: "Confirmed test", tone: "emerald" };
    case "exploration":
      return { label: "Lead, not proof", tone: "amber" };
    case "not_usable":
      return { label: "Not usable as evidence", tone: "rose" };
    default:
      return null;
  }
}

/* ---- the papers ---- */

export const RELATIONS: { key: PaperComparison["relation"]; label: string; tone: ChipTone }[] = [
  { key: "agrees", label: "Agrees", tone: "emerald" },
  { key: "differs", label: "Differs", tone: "rose" },
  { key: "extends", label: "Goes further", tone: "sky" },
  { key: "not_comparable", label: "Cannot be compared", tone: "muted" },
];

export function papersReading(papers: readonly PaperComparison[]): string {
  const comparable = papers.filter((p) => p.relation !== "not_comparable");
  const all = papers.length === 1 ? "The one paper read" : `None of the ${papers.length} papers read`;
  if (!comparable.length)
    return papers.length === 1
      ? `${all} does not test the same thing, so it neither supports nor contradicts this result.`
      : `${all} tests the same thing, so they neither support nor contradict this result.`;
  const said = RELATIONS.slice(0, 3).flatMap(({ key }) => {
    const n = comparable.filter((p) => p.relation === key).length;
    const verb = { agrees: ["agrees", "agree"], differs: ["differs", "differ"], extends: ["goes", "go"] }[
      key as "agrees" | "differs" | "extends"
    ];
    return n ? [`${n} ${verb[n === 1 ? 0 : 1]}${key === "extends" ? " further" : ""}`] : [];
  });
  return `Of ${papers.length} ${papers.length === 1 ? "paper" : "papers"} read, ${said.join(", ")}.`;
}

/* ---- the limits ---- */

export interface LimitGroup {
  key: "strength" | "data" | "question";
  title: string;
  note: string;
  items: string[];
}

const GROUPS: Omit<LimitGroup, "items">[] = [
  { key: "strength", title: "How strong the evidence is", note: "Why the result weighs less than it seems." },
  { key: "data", title: "The data and the plan", note: "What was assumed or left as it is." },
  { key: "question", title: "The question and the papers", note: "What earlier stages left open." },
];

const GROUP_OF: Record<string, LimitGroup["key"]> = {
  diagnosis: "strength",
  sample_size: "strength",
  level: "strength",
  review: "strength",
  plan: "data",
  data: "data",
  dry_run: "data",
};

/** What the Hypothesis stage chose in the researcher's place, by the name it is recorded under. */
const JUDGED =
  /^([a-z_]+)(?: \([^)]*\))?: decided by the assistant, not by the researcher: (['"])([\s\S]+?)\2, because ([\s\S]+)$/;

/** The columns come last: the finding itself can hold an "on" ("columns on very different scales on age"). */
const FOUND = /^data stage found (.+) (?:on|in) (.+)$/;

/** One limit as a sentence for a reader; null when it says nothing they can use. */
export function limitText(l: Limitation, designs: readonly ExecutionDesign[]): string | null {
  if (l.source === "diagnosis") {
    const chance = l.power_at_the_margin;
    // the package names the chance of every test: only a low one, or the older note of a weak plan, is a limit
    if (chance == null ? l.kind : chance >= ENOUGH_POWER) return null;
    return chance == null
      ? "The test is too weak to reliably find the smallest difference that matters."
      : `The test is weak: it would find the smallest difference that matters only about ${Math.round(chance * 100)} times in 100.`;
  }
  if (l.source === "sample_size" && l.required != null && l.rows != null)
    return `Too few rows: the plan needs ${l.required.toLocaleString("en-US")} and has ${l.rows.toLocaleString("en-US")}.`;
  // a check that raised a warning is named by what should hold: only its detail says what was found
  const raw = l.source === "dry_run" ? (l.detail ?? l.text) : l.text;
  if (!raw) return null;
  const judged = raw.match(JUDGED);
  if (judged) {
    const [, stop, , choice, why] = judged;
    if (stop !== "sesoi")
      return `Chosen by the assistant in the Hypothesis stage (${stop.replaceAll("_", " ")}): ${choice}. Why: ${why}`;
    // the plan was signed after this: the size it uses is no longer the assistant's alone
    const used = [...new Set(designs.flatMap((d) => d.rule.smallest_difference ?? []))];
    const signed = used.length ? ` The plan signed in Design uses ${used.join(" and ")}.` : "";
    return `The smallest difference that matters was first proposed by the assistant, in the Hypothesis stage: ${choice}.${signed} Why: ${why}`;
  }
  const found = raw.match(FOUND);
  if (found) {
    if (NON_PROBLEM_KINDS.has(found[1].replaceAll(" ", "_"))) return null;
    const where = found[2].replace(/^the table \((.+)\)$/, "$1");
    return `Found in the data: ${found[1].replaceAll("_", " ")} (${where}).`;
  }
  const text = itemText(findingWords(raw), designs)
    // a rule of an earlier stage, then what was not met: only the second is a limit
    .replace(/^[A-Z][a-z]+: .*\((?:fail|left open): ([\s\S]+)\)$/, "$1")
    .replace(/^[a-z]+(?:_[a-z]+)+(?= on the table)/, (kind) => kind.replaceAll("_", " "))
    // the number of a rule of the standard
    .replace(/ \([A-Z]{2}-[A-Z]{2}-\d+\)/g, "")
    .replace(/^literature: /, "")
    .replace(/^1 columns are used on the assumption that they are/, "1 column is used on the assumption that it is")
    .replace(/^1 papers the searches found were/, "1 paper the searches found was")
    .replace(/^1 kept papers rest on their/, "1 kept paper rests on its")
    // the list of data cuts that follows is for a program
    .replace(/:, #[\s\S]*$/, ".")
    .replace(/^Noted by the independent review \(#\d+\): /, "")
    .replace(/^Challenge point \d+ on,? not resolved: /, "A reviewer's point is still open: ")
    .trim();
  return text ? text.charAt(0).toUpperCase() + text.slice(1) : null;
}

/** The limits by what they are about, each said once. The reviewer's points and the requests have their own cards. */
export function limitGroups(
  limits: readonly Limitation[],
  designs: readonly ExecutionDesign[],
  /** Already said beside the answer. */
  said: readonly string[] = [],
): LimitGroup[] {
  const items: Record<LimitGroup["key"], string[]> = { strength: [], data: [], question: [] };
  const seen = new Set(said.map((s) => itemText(s, designs)));
  // the plan puts what should hold before what was found: read alone, it says the opposite
  const checks = limits.flatMap((l) => (l.source === "dry_run" && l.detail && l.text ? [`${l.text} `] : []));
  for (const l of limits) {
    if (l.source === "request" || (l.source === "review" && !l.kind)) continue;
    const check = checks.find((c) => l.source === "plan" && l.text?.startsWith(c));
    const text = limitText(check ? { ...l, text: l.text?.slice(check.length) } : l, designs);
    if (!text || seen.has(text)) continue;
    // the plan repeats the detail of its dry run
    if (l.source === "dry_run" && items.data.some((t) => t.includes(text))) continue;
    seen.add(text);
    items[l.text?.match(FOUND) ? "data" : (GROUP_OF[l.source] ?? "question")].push(text);
  }
  return GROUPS.map((g) => ({ ...g, items: items[g.key] })).filter((g) => g.items.length);
}
