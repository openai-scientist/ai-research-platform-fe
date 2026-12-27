import type { Design, StudyRecordItem } from "@/lib/api/services/fetch-design";

import type { DecisionBrief } from "../../workspaces/_components/decision-summary";
import { weakness } from "../execution/plan-words";
import { critiqueCounts, decisionLabel, PROMISE_ITEM, pointText, words } from "./design-labels";
import { namesNumber } from "./design-sign";

const count = (n: number) => n.toLocaleString("en-US");

const NUMBER_WORDS = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"];

/** Whether the hypothesis names this size, in digits or as a word: "by more than one millisecond". */
function namesSize(text: string, size: number): boolean {
  const word = NUMBER_WORDS[size];
  return namesNumber(text, size) || (Boolean(word) && new RegExp(`\\b(?:than|least) ${word}\\b`, "i").test(text));
}

/** The rows kept aside were looked at before this plan could test on them; its own run opening them is the plan. */
export function openedBefore(design: Design): boolean {
  return design.data.sealed_spent === true && !design.data.sealed_opened_here;
}

/** What is weak in one plan, worst first. */
export function designWeakness(design: Design): string[] {
  const protocol = design.protocol;
  if (!protocol) return [];
  const weak: string[] = [];
  if (openedBefore(design))
    weak.push("The rows kept aside were already opened by an earlier run, so the result can only be a lead.");
  else if (protocol.level !== "confirmation") weak.push("The result can only be a lead, not a confirmed result.");
  weak.push(...weakness({ diagnosis: protocol.diagnosis, sample_size: protocol.sample_size }));
  if (protocol.diagnosis?.adequate !== false && protocol.analysis.rule.sesoi == null)
    weak.push(
      "No smallest difference that matters is set, so a tiny difference counts and the chance to find one is unknown.",
    );
  else if (protocol.diagnosis?.adequate !== false && protocol.diagnosis?.power_at_sesoi == null)
    weak.push(`The chance that this test finds a difference of ${protocol.analysis.rule.sesoi} was not estimated.`);
  const sesoi = protocol.analysis.rule.sesoi;
  const anyGain = protocol.readings?.some((r) => r.id === "better_size_unclear" && r.hypothesis === "fits");
  if (sesoi != null && anyGain && namesSize(design.question.text, sesoi))
    weak.push(
      `The hypothesis names a difference of ${sesoi}, but this plan also says it holds when there is clearly a gain that may be smaller.`,
    );
  return weak;
}

const told = (value: unknown): string | null => {
  if (value === null || value === undefined || value === "") return "not set";
  if (typeof value === "string") return value.length <= 40 ? words(value) : null;
  if (typeof value === "boolean") return value ? "yes" : "no";
  return typeof value === "number" ? String(value) : null;
};

/** A point of the review answered after the return: the last answer given to it. */
type Answered = { id: string; fixed: boolean; reason: string };

/** Why a plan sent again was returned before, and what was changed since; null when it never was. */
export function sentAgain(
  records: readonly StudyRecordItem[],
  designId: string,
): { reason: string; changes: string[]; answered: Answered[] } | null {
  const own = records.filter((r) => r.object_id === designId);
  const returned = own.findLast((r) => r.kind === "object.rejected");
  if (!returned) return null;
  const saves = own.filter((r) => r.kind === "design.decided");
  const of = (r: StudyRecordItem | undefined) => (r?.payload.decisions ?? {}) as Record<string, unknown>;
  const before = of(saves.findLast((r) => r.seq < returned.seq));
  const after = of(saves.at(-1));
  const changes = Object.keys(after).flatMap((field) => {
    if (field.endsWith("_unknown") || JSON.stringify(before[field] ?? null) === JSON.stringify(after[field] ?? null))
      return [];
    const [was, now] = [told(before[field]), told(after[field])];
    return [`${decisionLabel(field)}: ${was !== null && now !== null ? `${was} → ${now}` : "changed"}`];
  });
  if (own.some((r) => r.kind === "design.statement" && r.seq > returned.seq))
    changes.push("The researcher's statement was written again.");
  const answered = new Map<string, Answered>();
  for (const r of own) {
    if (r.kind !== "design.critique_answered" || r.seq < returned.seq) continue;
    const id = String(r.payload.item_id ?? "");
    answered.set(id, { id, fixed: r.payload.resolution === "fixed", reason: String(r.payload.reason ?? "") });
  }
  return { reason: String(returned.payload.reason ?? ""), changes, answered: [...answered.values()] };
}

/** The saved reason is the assistant's draft, word for word: nobody is to read it as the researcher's own. */
export function draftedReason(design: Pick<Design, "drafts">, item: { id: string; reason?: string | null }): boolean {
  const same = (text: string | null | undefined) => (text ?? "").replace(/\s+/g, " ").trim();
  return same(item.reason) !== "" && same(design.drafts?.[item.id]?.text) === same(item.reason);
}

/** What the Project Manager reads before locking a plan. */
export function designBrief(design: Design): DecisionBrief & {
  /** Changes of the approved question the researcher accepted, with the reason given. */
  accepted: { text: string; reason: string; drafted: boolean }[];
  /** Points of the review nobody answered. */
  open: string[];
} {
  const protocol = design.protocol;
  const items = protocol?.critique?.items ?? [];
  const points = critiqueCounts(items);
  const unanswered = points.optional - points.optionalAnswered;
  const weak = designWeakness(design);
  if (unanswered > 0)
    weak.push(`${unanswered} ${unanswered === 1 ? "point" : "points"} of the review left without an answer.`);
  const facts: string[] = [];
  if (protocol?.dry_run?.status === "passed") facts.push("The whole plan ran once on a practice copy of the data.");
  const sealed = design.data.sealed_rows;
  if (protocol?.level === "confirmation" && sealed && !openedBefore(design))
    facts.push(`Tested once on ${count(sealed)} rows nobody has looked at.`);
  return {
    approves: design.question.text || design.title,
    facts,
    weak,
    after:
      "the plan is locked and Execution runs exactly this version. It cannot be unlocked: a later change is recorded as a change of the plan and approved again.",
    accepted: items
      .filter((i) => i.id === PROMISE_ITEM && i.resolution === "limit")
      .map((i) => ({ text: pointText(i.text), reason: i.reason ?? "", drafted: draftedReason(design, i) })),
    open: items
      .filter((i) => i.verdict !== "pass" && i.resolution === null)
      .sort((a, b) => Number(b.source === "critic") - Number(a.source === "critic"))
      .map((i) => pointText(i.text)),
  };
}

const ACCEPTS = {
  at_once: "it is accepted at once, because you asked for it yourself",
  you: "you accept it",
  requester: "the person who asked accepts it",
  done: "",
} as const;

/**
 * What is read before locked designs go to Execution. `accepts`: who does once it is approved, as the reader is
 * told; at once when the reader approves their own request.
 */
export function handedBrief(designs: readonly Design[], accepts: keyof typeof ACCEPTS = "requester"): DecisionBrief {
  const several = designs.length > 1;
  return {
    approves: several
      ? `${designs.length} locked designs, to be run exactly as planned.`
      : "One locked design, to be run exactly as planned.",
    facts: [],
    weak: designs.flatMap((d) => designWeakness(d).map((w) => (several ? `${d.title}: ${w}` : w))),
    after: `${accepts === "done" ? "" : `${ACCEPTS[accepts]}, and `}Execution can start. Rows kept aside can be opened only once, and that run asks before it opens them.`,
  };
}
