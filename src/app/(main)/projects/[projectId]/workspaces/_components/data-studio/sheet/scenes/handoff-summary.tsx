import { Check, TriangleAlert } from "lucide-react";

import { SceneSectionBox } from "./scene-shared";

export interface HandoffSummaryInput {
  level: string | null;
  /** Rows open for exploration and rows kept aside, when the table was split; `opened`: a test read them already. */
  split: { exploration: number; confirmation: number; opened?: boolean } | null;
  totalRows: number;
  outcome: string | null;
  inputs: readonly string[];
  /** Columns that already show a link with the outcome, strongest first. */
  linked: readonly string[];
  rules: readonly { kind: string; label: string; columns: readonly string[]; rule: string }[];
  /** What is missing for the readiness checks that did not pass, each as one line. */
  notPassed: readonly string[];
  limitations: readonly string[];
}

const rowsText = (n: number) => `${n.toLocaleString("en-US")} rows`;
const list = (names: readonly string[]) =>
  names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}` : (names[0] ?? "");
const few = (names: readonly string[]) =>
  names.length > 5 ? `${names.slice(0, 4).join(", ")} and ${names.length - 4} more` : list(names);

/** The first statement of a limitation written at length: the rest stands under Limitations. */
function shortly(text: string): string {
  const [first] = text.replace(/\s*\([^()]{40,}\)/g, "").split(/[.;]\s+(?=\S)/);
  return first.trim().replace(/[.;]$/, "");
}

/** The two things a reader wants first: what this data is good for, and what would make a result from it wrong. */
export function handoffSummary(input: HandoffSummaryInput): { can: string[]; careful: string[] } {
  const { level, split, totalRows, outcome, inputs, linked, rules, notPassed, limitations } = input;
  const can: string[] = [];
  const careful: string[] = [];

  const open = split ? split.exploration : totalRows;
  if (open > 0) {
    if (level === "confirmation" && split?.opened) {
      can.push(`Look for patterns in ${rowsText(open)}. What you find is an idea to test, not a conclusion.`);
      careful.push(
        `The ${rowsText(split.confirmation)} kept aside were already looked at, so they cannot count as a fresh test. To confirm something new, bring new rows.`,
      );
    } else if (level === "confirmation" && split) {
      can.push(
        `Look for patterns in ${rowsText(open)}, then test a hypothesis once on the ${rowsText(split.confirmation)} kept aside.`,
      );
    } else if (level === "analysis") {
      can.push(`Analyse ${rowsText(open)}. Report what you find as exploratory, not as confirmed.`);
    } else if (level === "exploration") {
      can.push(`Look for patterns in ${rowsText(open)}. What you find is an idea to test, not a conclusion.`);
    }
  }
  if (outcome && inputs.length > 0) can.push(`Explain or predict ${outcome} from ${few(inputs)}.`);
  if (outcome && linked.length > 0) {
    can.push(`Start from ${few(linked)}: ${linked.length === 1 ? "it shows" : "they show"} a link with ${outcome}.`);
  }

  const timeKinds = ["keep_row_order", "time_order", "no_shuffle"];
  for (const { kind, label, columns, rule } of rules) {
    if (kind === "outcome" || kind === "sealed_part" || kind === "exploratory_only" || kind === "time_index") continue;
    const names = few(columns);
    if (timeKinds.includes(kind)) {
      const text = "Keep the rows in time order, and check a result on later rows only.";
      if (!careful.includes(text)) careful.push(text);
    } else if ((kind === "split_by_group" || kind === "group_unit") && names) {
      careful.push(`When you split the data, keep all rows with the same ${names} together.`);
    } else if ((kind === "forbidden_column" || kind === "forbidden_predictor") && names) {
      const why =
        label === "Identifier" ? (columns.length === 1 ? "it only names a record" : "they only name a record") : "";
      careful.push(`Leave ${names} out of any prediction${why ? `: ${why}` : ""}.`);
    } else {
      careful.push(names ? `${names}: ${rule}` : rule);
    }
  }
  for (const gap of notPassed) careful.push(`${gap}.`);
  const rest = limitations.filter((text) => !notPassed.includes(text));
  if (rest.length > 0) {
    const other = rest.length < limitations.length ? "other " : "";
    careful.push(
      rest.length === 1
        ? `One ${other}limitation was recorded: ${shortly(rest[0])}.`
        : `${rest.length} ${other}limitations were recorded, among them: ${shortly(rest[0])}.`,
    );
  }
  return { can, careful };
}

export function HandoffSummary({
  can,
  careful,
  titles = ["What you can do with this data", "What to be careful with"],
}: {
  can: readonly string[];
  careful: readonly string[];
  titles?: readonly [string, string];
}) {
  if (can.length === 0) return null;
  const sides = [
    { title: titles[0], lines: can, Icon: Check, tone: "text-teal-700 dark:text-teal-400" },
    {
      title: titles[1],
      lines: careful,
      Icon: TriangleAlert,
      tone: "text-amber-700 dark:text-amber-300",
    },
  ].filter(({ lines }) => lines.length > 0);
  return (
    <SceneSectionBox ariaLabel={titles[0]}>
      <div className="grid grid-cols-1 gap-x-8 gap-y-5 @2xl:grid-cols-2">
        {sides.map(({ title, lines, Icon, tone }) => (
          <div key={title} className="flex min-w-0 flex-col gap-2.5">
            <h3 className="font-heading font-semibold text-foreground text-sm">{title}</h3>
            <ul className="flex flex-col gap-2">
              {lines.map((line) => (
                <li key={line} className="flex items-start gap-2 text-[13px] text-foreground/90 leading-relaxed">
                  <Icon className={`mt-1 size-3.5 shrink-0 ${tone}`} aria-hidden />
                  <span className="min-w-0 [overflow-wrap:anywhere]">{line}</span>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </SceneSectionBox>
  );
}
