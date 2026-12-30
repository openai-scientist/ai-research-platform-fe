import type { ExecutionDesign, ExecutionState, SandboxRun } from "@/lib/api/services/fetch-execution";

import { sideWords } from "../design/design-sign";
import { amount, configName, isEstimate, metricOf, signed } from "./execution-model";

/* The locked plan and what the sandbox did with it, in words a newcomer reads. */

const number = (n: number) => n.toLocaleString("en-US");

/** How the development rows are used to score a model on rows it did not learn from. */
export function splitText(design: ExecutionDesign): string | null {
  const v = design.validation;
  if (!v) return null;
  const folds = v.folds ?? 0;
  if (["kfold", "repeated_kfold", "group_kfold"].includes(v.scheme) && folds > 1) {
    const repeats =
      v.repeats && v.repeats > 1 ? ` This is repeated ${v.repeats} times with the rows cut differently.` : "";
    const unit = v.unit?.length ? ` Rows that share ${v.unit.join(" and ")} always stay in the same part.` : "";
    return `The development rows are cut into ${folds} parts. Each model learns from ${folds - 1} of them and is scored on the one left out, in turn.${repeats}${unit}`;
  }
  if (v.scheme.startsWith("rolling_origin"))
    return `Each model learns from earlier rows and is scored on the rows that come after them${v.origins ? `, from ${v.origins} starting points` : ""}.`;
  return null;
}

/** The models the standard gives settings to choose from; the others run as they are. */
const HAS_SETTINGS = /^(logistic_regression|random_forest|gradient_boosting(_lags)?|svm|knn)(:|$)/;

export function tuningText(design: ExecutionDesign): string | null {
  if (isEstimate(design)) return null;
  switch (design.validation?.tuning) {
    case "none":
      return "No model is tuned: each one runs with its default settings.";
    case "small_random_search":
      if (!design.configs.some((c) => HAS_SETTINGS.test(c.model)))
        return "The models compared here have no settings to pick, so nothing is tuned.";
      return "The settings of each model that has any are picked by a small random search, only on the rows it learns from.";
    default:
      return null;
  }
}

/** Every configuration reads the same columns: the test compares models, whatever the hypothesis says of a column. */
export function sameInputs(design: ExecutionDesign): string | null {
  const models = new Set(design.configs.map((c) => c.model));
  if (models.size < 2 || !design.features.length || design.configs.some((c) => c.arm || c.arm_label)) return null;
  const inputs = design.features.length === 1 ? "input" : `${design.features.length} inputs`;
  return `Every model gets the same ${inputs}, so this test compares models. It does not show what any one input adds.`;
}

/** The hypothesis speaks of an input, and the test only compares models: its answer may be about something else. */
export function besideTheHypothesis(design: ExecutionDesign): boolean {
  if (!sameInputs(design)) return false;
  const words = (text: string) => text.toLowerCase().replaceAll("_", " ");
  const said = words(design.question);
  return design.features.some((column) => said.includes(words(column)));
}

/** The chance a test is usually asked to have of finding what matters. */
export const ENOUGH_POWER = 0.8;

/** Whether the test may well miss a difference that matters. Older plans say so themselves; newer ones give the chance. */
export const tooWeak = (diagnosis: ExecutionDesign["diagnosis"]): boolean =>
  diagnosis?.adequate != null
    ? !diagnosis.adequate
    : diagnosis?.power_at_sesoi != null && diagnosis.power_at_sesoi < ENOUGH_POWER;

/** Why the test may miss what it looks for; empty when the plan found it strong enough. */
export function weakness(design: Pick<ExecutionDesign, "diagnosis" | "sample_size">): string[] {
  const said: string[] = [];
  const { diagnosis, sample_size: size } = design;
  if (diagnosis && tooWeak(diagnosis))
    said.push(
      diagnosis.power_at_sesoi == null
        ? "It is too weak to reliably find the smallest difference that matters."
        : `If a difference just big enough to matter exists, this test finds it only about ${Math.round(diagnosis.power_at_sesoi * 100)} times in 100.`,
    );
  if (size?.enough === false && size.required != null)
    said.push(`The plan asks for ${number(size.required)} rows and has ${number(size.n)}.`);
  return said;
}

const OUTCOMES = {
  fits: { label: "Supports it", tone: "emerald" },
  fits_side: { label: "Points the predicted way", tone: "sky" },
  against: { label: "Speaks against it", tone: "rose" },
  not_settled: { label: "Settles nothing", tone: "amber" },
} as const;

/** When each reading of the plan applies, by its id; "clearly" is explained by `clearly`. */
function whenRead(id: string, margin: string | null): string | null {
  switch (id) {
    case "better_meaningful":
      return margin && `The gain is clearly more than ${margin}.`;
    case "better_size_unclear":
      return margin
        ? `There is clearly a gain, but it may be smaller than ${margin}.`
        : "There is clearly a gain. The plan names no size it has to reach.";
    case "equivalent":
      return margin && `The difference is clearly smaller than ${margin}, either way.`;
    case "worse":
      return "The result is clearly worse.";
    case "inconclusive":
      return "The data cannot tell either way.";
    default:
      return null;
  }
}

/** What each result would mean for the hypothesis, as fixed before any result. */
export const outcomes = (design: ExecutionDesign, unit: string | null = null) => {
  // two groups or an amount: higher or lower, where a comparison of models is better or worse
  const sides = (design.readings ?? []).some((r) => r.id === "worse_meaningful");
  return (design.readings ?? []).flatMap((r) => {
    const side = OUTCOMES[r.hypothesis as keyof typeof OUTCOMES];
    const margin = design.rule?.smallest_difference;
    const size = margin ? amount(margin, unit) : null;
    const higher = sides ? sideWords(r.id, size) : null;
    const when = higher ? `${higher}.` : whenRead(r.id, size);
    return side ? [{ id: r.id, name: r.conclusion.replace(/:.*$/, ""), say: when ?? capital(r.say), ...side }] : [];
  });
};

/** What the plan calls clear. */
export const clearly = (design: ExecutionDesign) =>
  `“Clearly” means the whole ${design.rule.text.match(/\d+(\.\d+)?% interval/)?.[0] ?? "interval"} of the difference lies there.`;

/** Why a check of the plan compared nothing, by the words the platform records. */
const IDLE: [RegExp, string][] = [
  [
    /^Not a check of the standard's contract/i,
    "the test does not run this one by itself. The assistant can do it as an analysis of its own.",
  ],
  [
    /^Nothing checked: the change gives the same models/i,
    "it leads to the very same models on these rows, so there was nothing to compare.",
  ],
  [/^Nothing is tuned in the main analysis/i, "the main test already uses them, so there is nothing more to compare."],
  [/^The main interval already does not rely on equal spread/i, "the main test already allows for this."],
  [
    /^No value the plan reads was missing/i,
    "no value was missing when the plan was locked, so there is nothing to compare.",
  ],
];

export const idleReason = (why: string) => IDLE.find(([said]) => said.test(why))?.[1] ?? why;

const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/* ---- what one run did ---------------------------------------------------------------------------------------- */

export interface LogLine {
  key: string;
  text: string;
  /** The number it ends on. */
  value?: string;
  /** The scores on each test split, before their average. */
  splits?: string[];
  mark: "done" | "warn";
}

/** The checks for the outcome leaking into the models, each with how it went. */
export const leakChecks = (run: SandboxRun | undefined) =>
  (run?.check?.leakage ?? []).filter((c) => c.status !== "not_applicable");

/** Each check as a title and what it makes sure of. */
const CHECKS: Record<string, [title: string, means: string]> = {
  "L1.1": ["Scored on unseen rows", "Every score comes from rows the model did not learn from."],
  "L1.2": [
    "Prepared without the scored rows",
    "Filling gaps, scaling and coding were learned from the other rows only.",
  ],
  "L1.3": ["Columns fixed in advance", "No column was picked by looking at the scored rows."],
  "L1.4": ["No copied rows", "No scored row repeats a row the model learned from."],
  L2: ["The answer is not among the inputs", "No input is the outcome itself, or was measured after it."],
  "L3.1": ["Time runs forward", "Models learn from earlier rows than those they are scored on."],
  "L3.2": ["Rows of one unit stay together", "They are never split between learning and scoring."],
  "L3.3": ["The right rows are scored", "They come from the table the question is about."],
};
/** What is found when a check does not simply pass. */
const NOTED: Record<string, string> = { "L1.4": "Some scored rows look like rows learned from" };

export interface CheckLine {
  code: string;
  title: string;
  text: string;
  passed: boolean;
}

/** The checks in plain words, what is to note first. */
export function checkLines(run: SandboxRun | undefined): CheckLine[] {
  const lines = leakChecks(run).map(({ code, text, status, detail }) => {
    const [title, means] = CHECKS[code] ?? [text, ""];
    return status === "pass"
      ? { code, title, text: means, passed: true }
      : { code, title: NOTED[code] ?? text, text: detail ?? "", passed: false };
  });
  return [...lines.filter((l) => !l.passed), ...lines.filter((l) => l.passed)];
}

/** More splits than this do not fit on a line: only their range is given. */
const SPLITS_SHOWN = 6;

/** What a finished run did, line by line, from its recorded result: nothing here is an estimate of progress. */
export function runLog(run: SandboxRun, design: ExecutionDesign | undefined): LogLine[] {
  const result = run.result;
  if (!result) return [];
  const names = new Map(design?.configs.map((c) => [c.id, configName(c, design.configs)]));
  const name = (config: string) =>
    names.get(config) ?? result.arms.find((a) => a.config === config)?.name.replaceAll("_", " ") ?? config;
  const metric = design?.metric ?? result.items[0]?.metric ?? "";
  const unit = metricOf(metric).short;
  const checks = leakChecks(run);
  const noted = checks.filter((c) => c.status !== "pass").length;
  const lines: LogLine[] = [
    {
      key: "rows",
      // these models learn from the development rows and are scored on the others
      text: run.part === "sealed" ? "Read every row, the ones kept aside included" : "Read the development rows",
      value: `${number(result.rows)} rows`,
      mark: "done",
    },
  ];
  for (const arm of result.arms.filter((a) => a.metric === metric)) {
    const scores = arm.by_fold ?? [];
    let splits: string[] | undefined;
    if (scores.length > SPLITS_SHOWN)
      splits = [`${scores.length} splits, ${Math.min(...scores).toFixed(2)} to ${Math.max(...scores).toFixed(2)}`];
    else if (scores.length > 1) splits = scores.map((s) => s.toFixed(2));
    lines.push({
      key: `arm-${arm.config}`,
      text: `${scores.length > 1 ? "Trained and scored" : "Scored"} ${name(arm.config)}`,
      value: `${unit} ${arm.value.toFixed(2)}`,
      splits,
      mark: "done",
    });
  }
  if (checks.length)
    lines.push({
      key: "checks",
      text: "Checked that no answer leaked into the models",
      value: noted ? `${checks.length - noted} passed, ${noted} to note` : `${checks.length} passed`,
      mark: noted ? "warn" : "done",
    });
  for (const item of result.items)
    lines.push({
      key: `item-${item.key}`,
      text:
        item.compared && item.reference
          ? `Compared ${name(item.compared)} with ${name(item.reference)}`
          : `Worked out: ${item.label}`,
      value: [signed(item.evidence.estimate), item.reference && metricOf(item.metric).short].filter(Boolean).join(" "),
      mark: "done",
    });
  lines.push({ key: "fixed", text: "Recorded the results. They cannot change any more.", mark: "done" });
  return lines;
}

/** Everything that makes two designs one and the same test; the hypothesis they answer is not part of it. */
export const testKey = (design: ExecutionDesign | undefined) =>
  design &&
  JSON.stringify([
    design.metric,
    design.rule,
    design.configs,
    design.features,
    design.validation,
    design.estimand?.outcome,
    outcomes(design),
    weakness(design),
  ]);

/** Items put together when `keyOf` gives them the same key; one without a key stands alone. */
export function alike<T>(items: readonly T[], keyOf: (item: T) => string | undefined): T[][] {
  const groups = new Map<string, T[]>();
  for (const [i, item] of items.entries()) {
    const key = keyOf(item) ?? `alone:${i}`;
    const group = groups.get(key);
    if (group) group.push(item);
    else groups.set(key, [item]);
  }
  return [...groups.values()];
}

/** What a reader must know before relying on an answer, worst first. */
export function caveats(state: Pick<ExecutionState, "seal">, designs: readonly ExecutionDesign[]): string[] {
  const said = designs.flatMap((d) => {
    const same = sameInputs(d);
    return [...(same ? [same] : []), ...weakness(d)];
  });
  if (state.seal?.opened_before)
    said.push("The rows kept aside had been opened before, so this is not new confirmation.");
  return [...new Set(said)];
}
