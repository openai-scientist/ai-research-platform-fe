import type { Design, Reading, StudyRecordItem } from "@/lib/api/services/fetch-design";

import { words } from "./design-labels";

/** Whether a text names a number, as that number and not as part of another: 1 is not named by 10 or 0.1. */
export function namesNumber(text: string, value: number | null | undefined): boolean {
  if (value === null || value === undefined) return true;
  const digits = String(value).replace(".", "\\.");
  return new RegExp(`(?<![\\d.])${digits}(?!\\d|\\.\\d)`).test(text);
}

export interface Verdict {
  key: "fits" | "fits_side" | "against" | "not_settled";
  title: string;
  /** The results that lead to it, as the plan fixed them. */
  when: string[];
}

const VERDICTS = [
  { key: "fits", title: "The hypothesis holds" },
  { key: "fits_side", title: "It points the predicted way, its size left open" },
  { key: "against", title: "It does not hold" },
  { key: "not_settled", title: "It stays open" },
] as const;

const clause = (text: string) => {
  const said = text.trim().replace(/[.\s]+$/, "");
  return said.charAt(0).toLowerCase() + said.slice(1);
};

/** Said under results worded with "clearly". */
export const CLEARLY = '"Clearly" means the whole 95% interval of the difference lies there.';

/** A condition of a rule that compares models, in plain words; the exact one stays in the plan. */
function plain(reading: Reading, size: number | null | undefined): string {
  const sized = size !== null && size !== undefined;
  const said: Record<string, string> = {
    better_meaningful: `The gain is clearly more than ${size}`,
    better_size_unclear: sized
      ? `There is clearly a gain, but it may be smaller than ${size}`
      : "There is clearly a gain, of any size",
    equivalent: `The difference is clearly smaller than ${size}, either way`,
    worse: "The result is clearly worse",
    inconclusive: "The data cannot tell either way",
  };
  return said[reading.id] ?? reading.when;
}

/** The same results where the outcome is higher or lower, not better or worse. */
export function sideWords(id: string, size: string | null): string | null {
  const said: Record<string, string> = {
    better_meaningful: `The outcome is clearly higher, by more than ${size}`,
    better_size_unclear: `The outcome is clearly higher${size ? `, but perhaps by less than ${size}` : ""}`,
    equivalent: `The difference is clearly smaller than ${size}, either way`,
    worse_meaningful: `The outcome is clearly lower, by more than ${size}`,
    worse: `The outcome is clearly lower${size ? `, but perhaps by less than ${size}` : ""}`,
    inconclusive: "The data cannot tell either way",
  };
  return said[id] ?? null;
}

/** What the test is read on: "the change in exam_score with each extra hour". */
export function readOn(design: Pick<Design, "protocol" | "decisions">): string {
  const change = design.decisions?.exposure && design.protocol?.estimand?.contrast;
  if (change) return clause(change);
  const metric = words(design.protocol?.analysis.primary_metric).toLowerCase();
  if (/difference/.test(metric)) return `the ${metric}`;
  return `the difference in ${metric || "the main measure"}`;
}

/** What each result will be concluded as, read from the plan's own rule; empty for a plan that names none. */
export function verdicts(design: Design): Verdict[] {
  const protocol = design.protocol;
  // two groups of rows are higher or lower, not better: their conditions stay as the rule words them
  const models = design.question?.question_type !== "compare_groups";
  const size = design.decisions?.sesoi;
  const say = (r: Reading) => {
    if (models) return plain(r, size);
    const amount = design.decisions?.exposure ? sideWords(r.id, size == null ? null : String(size)) : null;
    return amount ?? r.when;
  };
  return VERDICTS.flatMap(({ key, title }) => {
    const when = (protocol?.readings ?? []).filter((r) => r.hypothesis === key).map(say);
    return when.length > 0 ? [{ key, title, when: [...new Set(when)] }] : [];
  });
}

/** The verdicts in two or three words, where each stands beside the results that lead to it. */
export const SHORT_TITLES: Record<Verdict["key"], string> = {
  fits: "Holds",
  fits_side: "Right direction",
  against: "Does not hold",
  not_settled: "Stays open",
};

/** The results that lead to a verdict in one line; those with no shorter form stay as they are, one line each. */
export function shortWhen(when: readonly string[]): string[] {
  const lines = when.map((line) =>
    line
      .replace(/^The outcome is clearly /, "Clearly ")
      .replace(/^The difference is clearly smaller than (.+), either way$/, "Clearly within $1, either way"),
  );
  // lower by more and lower by less than the size: lower, whatever the amount
  const sides = lines.filter((line) => /^Clearly lower\b/.test(line));
  const said = sides.length > 1 ? ["Clearly lower", ...lines.filter((line) => !/^Clearly lower\b/.test(line))] : lines;
  if (!said.every((line) => /^Clearly (higher|lower|within)\b/.test(line))) return said;
  return [said.map((line, i) => (i ? clause(line) : line)).join(", or ")];
}

/** The sentence of the plan, written from its rule alone; null when the plan has no rule to say it from. */
export function planStatement(design: Design): string | null {
  const said = verdicts(design);
  if (said.length === 0) return null;
  const sesoi = design.decisions?.sesoi;
  const of = (key: Verdict["key"]) =>
    said
      .find((v) => v.key === key)
      ?.when.map(clause)
      .join(", or if ");
  const parts: string[] = [];
  const holds = of("fits");
  const fails = of("against");
  parts.push(
    holds
      ? `I will conclude that the hypothesis holds if ${holds}`
      : "No result of this plan can show that the hypothesis holds",
  );
  const side = of("fits_side");
  if (side) parts.push(`I will say that it points the predicted way, with its size left open, if ${side}`);
  if (fails) parts.push(`I will conclude that it does not hold if ${fails}`);
  const open = of("not_settled");
  if (open) parts.push(`I will call it inconclusive if ${open}`);
  const size =
    sesoi === null || sesoi === undefined ? "" : ` The smallest difference that matters to this study is ${sesoi}.`;
  const lead =
    design.protocol?.level === "exploration" ? " Any result is a lead to test again, not a confirmation." : "";
  const text = parts.join(". ");
  const clearly = text.includes("clearly") ? ` ${CLEARLY}` : "";
  return `This is read on ${readOn(design)}.${size} ${text}.${clearly}${lead}`;
}

/**
 * The sentence offered for signing: the one already written while it still fits the plan, else the plan's own.
 * `fromPlan`: the one written came from the plan's rule, so it follows that rule when it changes.
 */
export function offeredStatement(
  design: Design,
  fromPlan = false,
): { text: string; from: "saved" | "plan"; outdated: boolean } {
  const saved = design.statement?.trim() ?? "";
  const own = planStatement(design) ?? "";
  const fits = fromPlan ? saved === own : namesNumber(saved, design.decisions?.sesoi);
  if (saved && (fits || !own)) return { text: saved, from: "saved", outdated: false };
  return { text: own, from: "plan", outdated: Boolean(saved) };
}

/** What still holds up the submission besides the sentence that is signed with it. */
export const leftToDo = (design: Design) => design.submit_blockers.filter((p) => p.field !== "statement");

/**
 * Whether the critic read the plan as it stands. `runs` counts the readings since the plan was last returned, so it
 * is 0 again after a return even though the review of an unchanged plan still holds.
 */
export const isReviewed = (design: Design) =>
  design.critique.runs > 0 || (Boolean(design.protocol?.critique?.model) && !design.critique.stale);

/** Whether the plan was reviewed as it is now and only its signature is missing. */
export const readyToSign = (design: Design) =>
  Boolean(design.protocol) && isReviewed(design) && leftToDo(design).length === 0;

/** Whether the statement last written is the plan's own sentence. */
export const isPlanWorded = (records: readonly StudyRecordItem[], designId: string) =>
  records.findLast((r) => r.kind === "design.statement" && r.object_id === designId)?.payload.drafted_by === "plan";

/** The size the hypothesis names and the plan does not judge by; null when the plan has one. */
export function unusedSize(design: Design): number | null {
  const h = design.question?.hypothesis;
  return design.decisions?.sesoi == null ? (h?.asked?.sesoi ?? h?.sesoi_suggestion?.value ?? null) : null;
}

/** Who worded the statement of a plan, so nobody reads a drafted sentence as the researcher's own. */
export function statementSource(records: readonly StudyRecordItem[], designId: string): string | null {
  const last = records.findLast((r) => r.kind === "design.statement" && r.object_id === designId);
  if (!last) return null;
  if (last.payload.drafted_by === "plan") return "Written from the plan's own rule, signed by the researcher";
  return last.actor.kind === "agent" ? "Drafted by the assistant, signed by the researcher" : null;
}
