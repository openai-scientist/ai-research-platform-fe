import type {
  ExecutionContents,
  ExecutionDesign,
  ExecutionState,
  HypothesisAnswer,
} from "@/lib/api/services/fetch-execution";

import { findingWords } from "../finding-words";
import { type LimitGroup, limitGroups } from "./evidence";
import { itemText } from "./execution-model";
import { caveats } from "./plan-words";
import { firstSentences } from "./short-text";
import { besideSize, deniesSize } from "./size-claim";

/* What to know before relying on the answers: the few that touch them on the page, all of them one click away. */

/** How many stand on the page. */
const SHOWN = 5;

const LEAD = "The design was locked as an exploration: its results are leads.";

/** Reasons that speak for a result, and limits the plan's own weakness already says. */
const NO_LIMIT = /^Confirmed once\b/;
const WEAK_AGAIN = /^(The test is (too )?weak\b|Too few rows:)/;

export interface AnsweredAs {
  tag: string | null;
  answer: HypothesisAnswer;
  statement: string | null;
}

/** The plan tested which is better and no size: said when a hypothesis has an answer that rests on it. */
function sizeLine(answers: readonly AnsweredAs[], designs: readonly ExecutionDesign[]): string[] {
  const open = answers.filter(
    ({ answer }) =>
      answer.answer === "more_unclear_size" &&
      designs.find((d) => d.design === answer.design)?.rule.smallest_difference == null,
  );
  if (!open.length) return [];
  const sized = open.some(({ answer, statement }) => besideSize(answer, statement) ?? deniesSize(statement));
  return [
    sized
      ? "The plan tested which model is better, not the size the hypotheses name."
      : "The plan tested which is better, not whether the difference is big enough to matter.",
  ];
}

export function limitsOf(
  state: Pick<ExecutionState, "seal" | "answers">,
  contents: ExecutionContents | undefined,
  answers: readonly AnsweredAs[],
): { shown: string[]; more: number; groups: LimitGroup[] } {
  const designs = contents?.designs ?? [];
  // what is true of every hypothesis is said once, with no tag
  const reasons = new Map<string, string[]>();
  for (const { answer, tag } of answers)
    for (const text of new Set([...(answer.reasons ?? []), ...(answer.conditions ?? [])]))
      if (!NO_LIMIT.test(text)) reasons.set(text, [...(reasons.get(text) ?? []), tag ?? answer.member]);
  const groups = limitGroups(contents?.limitations ?? [], designs);
  const lines = [
    ...caveats(state, designs),
    ...[...reasons].map(([text, tags]) => {
      const said =
        text === LEAD
          ? "This is a lead, not proof: the design was locked as an exploration."
          : itemText(findingWords(text), designs).replace(/^[a-z](?=[a-z]* )/, (c) => c.toUpperCase());
      return tags.length === answers.length ? said : `${tags.join(", ")}: ${said}`;
    }),
    ...sizeLine(answers, designs),
    ...groups
      .filter((g) => g.key !== "question")
      .flatMap((g) => g.items.filter((text) => text !== LEAD && !WEAK_AGAIN.test(text))),
  ].map((text) => firstSentences(text));
  const opened = (text: string) => /kept aside .*\bopened\b/.test(text);
  const said = lines.filter(
    (text, i) => lines.indexOf(text) === i && !(opened(text) && lines.slice(0, i).some(opened)),
  );
  const all = said.length + groups.filter((g) => g.key === "question").reduce((n, g) => n + g.items.length, 0);
  const shown = said.slice(0, SHOWN);
  return { shown, more: all - shown.length, groups };
}
