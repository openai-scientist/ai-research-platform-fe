import type { Design } from "@/lib/api/services/fetch-design";

import { metricOf } from "../execution/execution-model";
import { DetailsDialog } from "../execution/steps/details-dialog";

/** One thing the assistant settled in the plan with nobody asked. */
export type ChosenPart = { what: string; choice: string; why: string };

/** What the assistant chose with nobody asked, as the plan's one-page summary lists it: the person may change each. */
export function chosenAlone(design: Pick<Design, "brief">): ChosenPart[] {
  const section = design.brief?.sections.find((s) => s.id === "chosen");
  const rows = section?.blocks.flatMap((b) => (Array.isArray(b.rows) ? b.rows : [])) ?? [];
  return rows.flatMap(([what, choice, asked, why]) => (asked === "no" ? [{ what, choice, why: why ?? "" }] : []));
}

const MEASURED = "What is measured";

/** The names of the plan's summary in a word or two; a name not listed here stays as it is. */
const SHORT_NAMES: Record<string, string> = {
  "How sure the answer can be": "Certainty",
  [MEASURED]: "Measure",
  "Smallest difference that matters": "Size that matters",
  "Where that size comes from": "Source of that size",
  "The groups compared": "Groups",
  "The amount asked about": "Amount",
  "What is known about the other columns": "Other columns",
  "Columns the models read": "Columns read",
  "Methods compared": "Methods",
  "Extra checks left out": "Checks left out",
  "Method written for this study": "Own method",
  "How rows came to be in their group": "Grouping",
  "Events that change the outcome's meaning": "Events",
  "What causes what": "Causes",
  "What published studies found": "Earlier studies",
  "How other explanations are checked": "Other explanations",
  "Who the result speaks for": "Population",
  "What is looked at": "Outcome",
  "What was known before this plan": "Known before",
  "How far ahead it looks": "Time ahead",
  "How precise the answer must be": "Precision",
  "How likely you think it is": "Expected chance",
  "Why values are missing": "Missing values",
  "Parts of the rows read on their own": "Parts of the rows",
  "How the difference is tested": "Test",
  "How several questions are allowed for": "Several questions",
  "The simple method the others must beat": "Baseline",
  "How the methods are tried on rows they did not learn from": "Validation",
};

export const shortName = (what: string) => SHORT_NAMES[what] ?? what;

/** About as many letters as one line of the gate holds. */
const LINE = 60;

/** A sentence starts with a capital; a column keeps its name as written. */
const asSentence = (text: string) =>
  text.replace(/^(the|a|an|by) /, (word) => word.charAt(0).toUpperCase() + word.slice(1));

/** A choice in one line: a long one ends at its first pause, and the whole of it is in the details. */
export function shortChoice(choice: string): string {
  const text = choice.trim();
  return asSentence(text.length > LINE ? text.split(/[;:]\s|\.\s+(?=[A-Z])/)[0] : text);
}

/** The list a person reads before they sign or lock the plan: one line each, the reasons in the details. */
export function ChosenByAssistant({ design }: { design: Pick<Design, "brief" | "protocol"> }) {
  // "mean difference" is a change with each step when the plan asks about an amount
  const contrast = design.protocol?.estimand?.contrast;
  const chosen = chosenAlone(design).map((part) =>
    part.what === MEASURED
      ? { ...part, choice: metricOf(part.choice.trim().toLowerCase().replaceAll(" ", "_"), contrast).short }
      : part,
  );
  if (!chosen.length) return null;
  return (
    <section className="flex flex-col gap-2 border-t pt-3 text-[13px]">
      <div className="flex items-center justify-between gap-2">
        <h4 className="font-medium">Chosen by the assistant</h4>
        <DetailsDialog
          title="Chosen by the assistant"
          description={`${chosen.length === 1 ? "1 part" : `${chosen.length} parts`} of the plan it chose without asking, and why`}
        >
          <dl className="flex flex-col gap-4">
            {chosen.map((part) => (
              <div key={`${part.what}:${part.choice}`} className="flex flex-col gap-0.5">
                <dt className="font-medium">{part.what}</dt>
                <dd className="[overflow-wrap:anywhere]">{asSentence(part.choice)}</dd>
                {part.why && <dd className="text-muted-foreground [overflow-wrap:anywhere]">{part.why}</dd>}
              </div>
            ))}
          </dl>
        </DetailsDialog>
      </div>
      <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1.5 leading-snug">
        {chosen.map((part) => (
          <div key={`${part.what}:${part.choice}`} className="col-span-2 grid grid-cols-subgrid">
            <dt className="text-muted-foreground">{shortName(part.what)}</dt>
            <dd className="[overflow-wrap:anywhere]">{shortChoice(part.choice)}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
