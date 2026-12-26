import type { ExecutionDesign, ExecutionState, SandboxRun } from "@/lib/api/services/fetch-execution";

import { configName, metricOf, signed } from "./execution-model";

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

/** Why the test may miss what it looks for; empty when the plan found it strong enough. */
export function weakness(design: Pick<ExecutionDesign, "diagnosis" | "sample_size">): string[] {
  const said: string[] = [];
  const { diagnosis, sample_size: size } = design;
  if (diagnosis?.adequate === false)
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
  against: { label: "Speaks against it", tone: "rose" },
  not_settled: { label: "Settles nothing", tone: "amber" },
} as const;

/** What each result would mean for the hypothesis, as fixed before any result. */
export const outcomes = (design: ExecutionDesign) =>
  (design.readings ?? []).flatMap((r) => {
    const side = OUTCOMES[r.hypothesis as keyof typeof OUTCOMES];
    return side ? [{ id: r.id, name: r.conclusion.replace(/:.*$/, ""), say: capital(r.say), ...side }] : [];
  });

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
      text: `Compared ${name(item.compared)} with ${name(item.reference)}`,
      value: `${signed(item.evidence.estimate)} ${metricOf(item.metric).short}`,
      mark: "done",
    });
  lines.push({ key: "fixed", text: "Recorded the results. They cannot change any more.", mark: "done" });
  return lines;
}

/** What a run that has not reported yet is working through, from the locked plan. */
export const workAhead = (design: ExecutionDesign | undefined) =>
  design?.configs.map((c) => ({ id: c.id, name: configName(c, design.configs) })) ?? [];

/** What a reader must know before relying on an answer, worst first. */
export function caveats(state: ExecutionState, designs: readonly ExecutionDesign[]): string[] {
  const said = designs.flatMap((d) => {
    const same = sameInputs(d);
    return [...(same ? [same] : []), ...weakness(d)];
  });
  if (state.seal?.opened_before)
    said.push("The rows kept aside had been opened before, so this is not new confirmation.");
  const points = state.reviews.flatMap((r) => r.points).filter((p) => !p.taken_up_by.length).length;
  if (points)
    said.push(
      points === 1
        ? "1 point from the reviewer is still open: see Look closer below."
        : `${points} points from the reviewer are still open: see Look closer below.`,
    );
  return [...new Set(said)];
}
