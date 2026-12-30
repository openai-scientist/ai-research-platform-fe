import type { ExploreStep } from "@/lib/api/services/fetch-explore";

import { parseExplanation } from "./explore-format";
import { stepTakeaway, summarizeStepTables } from "./explore-model";

/** The address part that carries an answer of Explore into a new run: `<session>.<step>`. */
export const findingParam = (step: Pick<ExploreStep, "id" | "session_id">) => `${step.session_id}.${step.id}`;

export function parseFinding(value: string | null | undefined): { sessionId: string; stepId: string } | null {
  const [sessionId, stepId, ...rest] = (value ?? "").split(".");
  return sessionId && stepId && rest.length === 0 ? { sessionId, stepId } : null;
}

export interface Finding {
  title: string;
  /** What was seen, in one sentence. */
  text: string;
  question: string;
  dataset: string | null;
  /** The answer read every row, so no row of this data is new to whoever tests it. */
  sawEveryRow: boolean;
}

const MAX_NAME = 90;

/** A run is named by the question that was asked: a chart's or a table's own title says little outside Explore. */
function nameOf(question: string): string {
  const name = question
    .replace(/\s+/g, " ")
    .replace(/[?.!\s]+$/, "")
    .trim();
  if (name.length <= MAX_NAME) return name;
  return `${name.slice(0, MAX_NAME).replace(/\s+\S*$/, "")}…`;
}

/** What was seen, as something that can be read without the question: "Yes." alone goes on to its next sentence. */
function seen(said: string | null): string {
  if (!said) return "";
  const { lead, bullets } = parseExplanation(said);
  const parts = [lead, ...bullets].map((part) => part.replace(/\*\*|`/g, "").trim()).filter(Boolean);
  let text = parts.shift() ?? "";
  while (parts.length > 0 && text.split(/\s+/).length < 6) text = `${text} ${parts.shift()}`;
  return text;
}

export function findingOf(step: ExploreStep): Finding {
  return {
    title: nameOf(step.question),
    text: seen(stepTakeaway(step)),
    question: step.question.trim(),
    dataset: step.tables?.[0]?.name ?? null,
    sawEveryRow: !summarizeStepTables(step).anyExploration,
  };
}

/** The goal a run started from the finding opens with; the researcher edits it before the run starts. */
export function findingGoal(finding: Finding, stage: "data" | "question"): string {
  const start =
    stage === "data"
      ? "Prepare this data to test an answer found in Explore."
      : "Test whether an answer found in Explore holds.";
  const answer = finding.text ? `\nAnswer found: ${finding.text}` : "";
  return `${start}\n\nQuestion: ${finding.question}${answer}`.slice(0, 2000);
}
