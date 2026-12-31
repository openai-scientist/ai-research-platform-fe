import type { CritiqueResolution, Design, StudyRecordItem } from "@/lib/api/services/fetch-design";

import { good, openLines, warn } from "../../workspaces/_components/data-studio/handoff-brief";
import type { BriefAnswer, BriefLine, DecisionBrief } from "../../workspaces/_components/decision-summary";
import { tooWeak, weakness } from "../execution/plan-words";
import { answeredByAssistant, critiqueCounts, decisionLabel, PROMISE_ITEM, pointText, words } from "./design-labels";
import { namesNumber, readOn, shortWhen, type Verdict, verdicts } from "./design-sign";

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
  const weak = testWeakness(design);
  if (!design.protocol) return weak;
  if (openedBefore(design))
    weak.unshift("The rows kept aside were already opened by an earlier run, so the result can only be a lead.");
  else if (design.protocol.level !== "confirmation")
    weak.unshift("The result can only be a lead, not a confirmed result.");
  return weak;
}

/** What the researcher weighs before signing: the plan's weak points and what the review still waits for. */
export function signWeakness(design: Design): string[] {
  const points = critiqueCounts(design.protocol?.critique?.items ?? []);
  const left = points.optional - points.optionalAnswered;
  const weak = designWeakness(design);
  if (left > 0) weak.push(`${left} ${left === 1 ? "point" : "points"} of the review left without an answer.`);
  return weak;
}

/** What is weak in the test itself, whatever rows it reads. */
function testWeakness(design: Design): string[] {
  const protocol = design.protocol;
  if (!protocol) return [];
  const weak: string[] = [];
  weak.push(...weakness({ diagnosis: protocol.diagnosis, sample_size: protocol.sample_size }));
  if (!tooWeak(protocol.diagnosis) && protocol.analysis.rule.sesoi == null)
    weak.push(
      "No smallest difference that matters is set, so a tiny difference counts and the chance to find one is unknown.",
    );
  else if (!tooWeak(protocol.diagnosis) && protocol.diagnosis?.power_at_sesoi == null)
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
type Answered = { id: string; resolution: CritiqueResolution; reason: string };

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
    const resolution = (r.payload.resolution ?? "answered") as CritiqueResolution;
    answered.set(id, { id, resolution, reason: String(r.payload.reason ?? "") });
  }
  return { reason: String(returned.payload.reason ?? ""), changes, answered: [...answered.values()] };
}

/** What a result of this plan is worth, before anything that is weak in the test itself. */
function standing(design: Design): BriefLine {
  if (openedBefore(design))
    return warn("As a lead, not proof. The rows kept aside were already opened by an earlier run.");
  if (design.protocol?.level !== "confirmation") return warn("As a lead, not proof.");
  const sealed = design.data.sealed_rows;
  return sealed
    ? good(`It can confirm the answer once, on ${count(sealed)} rows nobody has looked at.`)
    : good("It can confirm the answer once.");
}

/** How the plan starts a limit of each kind (`critique.py`); any other start is one of the other limits. */
const LIMIT_KINDS = [
  {
    start: "Not told apart by this plan:",
    one: "other explanation not ruled out",
    more: "other explanations not ruled out",
  },
  { start: "The reviewer's opinion:", one: "reviewer point", more: "reviewer points" },
  { start: "Asked for and not answered", one: "request not answered", more: "requests not answered" },
] as const;

/** What a plan leaves open, by kind: all of it is counted, none is picked, and a point it also carries is counted once. */
export function openCounts(design: Design): BriefLine[] {
  const carried = design.protocol?.limits ?? [];
  const items = design.protocol?.critique?.items ?? [];
  const unsaid = items.filter(
    (i) => i.verdict !== "pass" && i.resolution === null && !carried.some((text) => text.includes(i.text)),
  );
  const limits = [
    ...carried,
    ...unsaid.map((i) => (i.source === "critic" ? `The reviewer's opinion: ${i.text}` : i.text)),
  ];
  const kinds = LIMIT_KINDS.map((kind) => ({
    ...kind,
    n: limits.filter((text) => text.startsWith(kind.start)).length,
  }));
  const other = limits.length - kinds.reduce((sum, kind) => sum + kind.n, 0);
  const [rivals, points, requests] = kinds.map(({ n, one, more }) => (n > 0 ? `${n} ${n === 1 ? one : more}` : null));
  return openLines(
    [requests],
    [rivals, points, other > 0 ? `${other} other ${other === 1 ? "limit" : "limits"}` : null],
  );
}

/** The questions asked of one plan, each answered from the plan itself. */
function planAnswers(design: Design): BriefAnswer[] {
  const said = verdicts(design);
  const of = (key: Verdict["key"]) => {
    const when = said.find((v) => v.key === key)?.when;
    return when ? shortWhen(when) : [];
  };
  const yes = of("fits").map((when) => `${when}.`);
  const side = of("fits_side").map((when) => `Right direction only: ${when.charAt(0).toLowerCase()}${when.slice(1)}.`);
  return [
    { ask: "What will be tested?", says: [design.question.text || design.title] },
    ...(said.length > 0
      ? [
          {
            ask: "When is the answer yes?",
            says: [...(yes.length > 0 ? yes : [warn("No result of this plan can show it.")]), ...side],
            note: `Measured by ${readOn(design)}.`,
          },
        ]
      : []),
    { ask: "How far can we trust it?", says: [standing(design), ...testWeakness(design).map(warn)] },
    { ask: "What is still open?", says: openCounts(design) },
  ];
}

/** What the Project Manager reads before locking a plan. */
export function designBrief(design: Design): DecisionBrief & {
  /** Changes of the approved question the researcher accepted, with the reason given. */
  accepted: { text: string; reason: string; drafted: boolean }[];
  /** Points of the review nobody answered. */
  open: string[];
} {
  const items = design.protocol?.critique?.items ?? [];
  return {
    answers: planAnswers(design),
    after: "the plan is locked for good and Execution runs exactly this version. A later change needs a new approval.",
    accepted: items
      .filter((i) => i.id === PROMISE_ITEM && i.resolution === "limit")
      .map((i) => ({ text: pointText(i.text), reason: i.reason ?? "", drafted: answeredByAssistant(i) })),
    open: items
      .filter((i) => i.verdict !== "pass" && i.resolution === null)
      .sort((a, b) => Number(b.source === "critic") - Number(a.source === "critic"))
      .map((i) => pointText(i.text)),
  };
}

/** What is read of one locked design before it goes to Execution. */
export function handedBrief(design: Design): DecisionBrief {
  return {
    answers: planAnswers(design),
    after: "Execution can start. It asks again before it opens the rows kept aside, which works only once.",
  };
}
