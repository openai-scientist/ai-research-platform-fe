import type { ExploreStep } from "@/lib/api/services/fetch-explore";

import { parseExplanation } from "./explore-format";
import { stepTakeaway, stepTitle, summarizeStepTables } from "./explore-model";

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

export function findingOf(step: ExploreStep): Finding {
  const said = stepTakeaway(step);
  const lead = said && parseExplanation(said).lead.trim();
  return {
    title: stepTitle(step),
    text: (lead ? lead : stepTitle(step)).replace(/\*\*|`/g, "").trim(),
    question: step.question.trim(),
    dataset: step.tables?.[0]?.name ?? null,
    sawEveryRow: !summarizeStepTables(step).anyExploration,
  };
}

/** The goal a run started from the finding opens with; the researcher edits it before the run starts. */
export function findingGoal(finding: Finding, stage: "data" | "question"): string {
  const start =
    stage === "data"
      ? "Prepare this data to test something seen in Explore"
      : "Test whether this holds, seen in Explore";
  return `${start}: ${finding.text}\n\nQuestion asked there: ${finding.question}`.slice(0, 2000);
}
