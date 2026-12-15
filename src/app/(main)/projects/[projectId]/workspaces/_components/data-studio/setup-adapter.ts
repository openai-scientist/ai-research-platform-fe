function hash(text: string) {
  let h = 2166136261;
  for (const char of text) h = Math.imul(h ^ char.charCodeAt(0), 16777619);
  return h >>> 0;
}
function rand(seed: string) {
  let s = hash(seed) || 1;
  return () => {
    s = Math.imul(s ^ (s >>> 15), 2246822507) >>> 0;
    return s / 4294967296;
  };
}

const ID_LIKE = /(^|_)(id|uuid|patient|customer|user|subject)(_|$)|_id$/i;
const TIME_LIKE = /(date|time|day|month|year|timestamp|_at)$/i;
const POST_OUTCOME = /(duration|outcome_|result|resolution|closed|after|post_)/i;
const AMBIGUOUS_CODE = /(pdays|days_since|code|unknown)/i;
const OUTCOME_LIKE = /^(y|target|label|outcome|churn|converted|default|class)$/i;

export interface ColumnLike {
  name: string;
  type: string | null;
  /** Share of empty cells, 0 to 1, when the dictionary reports it. */
  missing?: number | null;
}

export interface ColumnSketch {
  name: string;
  type: string;
  missing: number | null;
  /** True when the missing share is measured by the dictionary, false when it is a placeholder. */
  measured: boolean;
  distinct: number;
  bars: number[];
  /** Why the person should confirm this column, or null. */
  ambiguous: string | null;
}

export function sketchColumn(column: ColumnLike, rows: number | null): ColumnSketch {
  const next = rand(column.name);
  const numeric = column.type === "integer" || column.type === "number";
  const bars = Array.from({ length: 10 }, (_, i) => {
    const hump = 1 - Math.abs(i - 3 - next() * 4) / 6;
    return Math.max(0.08, numeric ? hump : next());
  });
  const base = rows ?? 1000;
  const distinct = ID_LIKE.test(column.name)
    ? Math.round(base * (0.3 + next() * 0.4))
    : column.type === "boolean"
      ? 2
      : numeric
        ? Math.max(3, Math.round(next() * Math.min(base, 400)))
        : Math.max(2, Math.round(next() * 40));
  const measured = column.missing !== null && column.missing !== undefined;
  return {
    name: column.name,
    type: column.type ?? "unknown",
    missing: measured ? (column.missing as number) : Math.round(next() * next() * 18) / 100,
    measured,
    distinct,
    bars,
    ambiguous: numeric && AMBIGUOUS_CODE.test(column.name) ? "999 may mean not applicable, not a real value." : null,
  };
}

/** Columns that could be the outcome: a yes/no type, or a name people use for one. */
export function outcomeCandidates(columns: readonly ColumnLike[]) {
  return columns.filter((c) => c.type === "boolean" || OUTCOME_LIKE.test(c.name)).map((c) => c.name);
}
export const idColumns = (columns: readonly ColumnLike[]) =>
  columns.filter((c) => ID_LIKE.test(c.name)).map((c) => c.name);
export const timeColumns = (columns: readonly ColumnLike[]) =>
  columns.filter((c) => c.type === "datetime" || TIME_LIKE.test(c.name)).map((c) => c.name);
export const postOutcomeColumns = (columns: readonly ColumnLike[], outcome: string) =>
  columns.filter((c) => c.name !== outcome && POST_OUTCOME.test(c.name)).map((c) => c.name);

// ---- Split strategies --------------------------------------------------------------------------------------------

export type Strategy = "random" | "stratified" | "group" | "time";
export interface StrategyOption {
  strategy: Strategy;
  label: string;
  /** One line on what the strategy means. */
  meaning: string;
  /** The one check that differs for this dataset, or null. */
  check: { state: "ok" | "risk"; text: string } | null;
  /** Why the option cannot apply, or null. */
  disabled: string | null;
  /** Which column the option asks for. */
  needs: "key" | "date" | null;
  /** Columns the person can pick for that. */
  columns: string[];
}
export interface SplitPlan {
  options: StrategyOption[];
  recommended: { strategy: Strategy; column: string; text: string };
}

/** The split strategies for this dataset, what differs between them, and Steward's recommendation. Placeholder checks. */
export function planSplit(columns: readonly ColumnLike[], outcome: string, rows: number | null): SplitPlan {
  const ids = idColumns(columns);
  const times = timeColumns(columns);
  const repeats = ids.length ? Math.max(1, Math.round((rows ?? 1000) * (0.1 + rand(ids[0])() * 0.2))) : 0;
  const idName = ids[0]?.replace(/_id$/, "") ?? "unit";
  const options: StrategyOption[] = [
    {
      strategy: "random",
      label: "Random",
      meaning: "Holds back a random share of rows.",
      check: ids.length ? { state: "risk", text: `The same ${idName} can land on both sides.` } : null,
      disabled: null,
      needs: null,
      columns: [],
    },
    {
      strategy: "stratified",
      label: "Stratified on the outcome",
      meaning: "Random, but both sides keep the same outcome share.",
      check: ids.length ? { state: "risk", text: `The same ${idName} can land on both sides.` } : null,
      disabled: outcome ? null : "Choose an outcome first.",
      needs: null,
      columns: [],
    },
    {
      strategy: "group",
      label: "Grouped by a key",
      meaning: "Keeps every unit on one side of the split.",
      check: { state: "ok", text: `Every ${idName} stays on one side.` },
      disabled: ids.length ? null : "No ID-like column found.",
      needs: "key",
      columns: ids.length ? ids : columns.map((c) => c.name),
    },
    {
      strategy: "time",
      label: "By time",
      meaning: "Holds back the latest rows, as a real forecast would.",
      check: { state: "ok", text: "Nothing from the future leaks into the working side." },
      disabled: times.length ? null : "No date column found.",
      needs: "date",
      columns: times,
    },
  ];
  let recommended: SplitPlan["recommended"];
  if (ids.length) {
    recommended = {
      strategy: "group",
      column: ids[0],
      text: `Steward recommends grouping by ${ids[0]}: ${repeats.toLocaleString("en-US")} ${idName}s appear in more than one row.`,
    };
  } else if (times.length) {
    recommended = {
      strategy: "time",
      column: times[0],
      text: `Steward recommends splitting by ${times[0]}, so the sealed rows are the latest.`,
    };
  } else if (outcome) {
    recommended = {
      strategy: "stratified",
      column: "",
      text: "Steward recommends a stratified split so both sides keep the outcome share.",
    };
  } else {
    recommended = {
      strategy: "random",
      column: "",
      text: "Steward recommends a random split: no key or date column was found.",
    };
  }
  return { options, recommended };
}

/** Outcome share on each side for a strategy (placeholder). */
export function outcomeBalance(strategy: Strategy, outcome: string) {
  const base = 0.08 + rand(outcome || "y")() * 0.12;
  const drift = { random: [0, -0.006], stratified: [0, 0.0], group: [0.004, -0.012], time: [-0.006, 0.021] }[strategy];
  return { working: base + drift[0], sealed: base + drift[1] };
}

/** Checks that matter for the chosen split: failures and what differs. Placeholder. */
export function splitChecks(option: StrategyOption, columns: readonly ColumnLike[]): LeakageCheck[] {
  const checks: LeakageCheck[] = [];
  if (option.check)
    checks.push({ label: "Same unit on both sides", state: option.check.state, detail: option.check.text });
  if (rand(columns.map((c) => c.name).join())() > 0.6) {
    checks.push({ label: "Duplicate rows", state: "risk", detail: "Some rows repeat and could land on both sides." });
  }
  return checks;
}

export interface LeakageCheck {
  label: string;
  state: "ok" | "risk";
  detail: string;
}

/** A column the person should answer a question about before it is read. */
export interface Ambiguity {
  column: string;
  question: string;
  choices: { value: string; label: string }[];
}
export function ambiguities(columns: readonly ColumnLike[]): Ambiguity[] {
  return columns
    .filter((c) => (c.type === "integer" || c.type === "number") && AMBIGUOUS_CODE.test(c.name))
    .map((c) => ({
      column: c.name,
      question: `${c.name} contains 999. Does it mean "not applicable"?`,
      choices: [
        { value: "na", label: "Yes, not applicable" },
        { value: "value", label: "No, a real value" },
      ],
    }));
}

/** Locks Steward recommends: columns that look known only after the outcome. */
export function recommendedLocks(columns: readonly ColumnLike[], outcome: string) {
  return postOutcomeColumns(columns, outcome).map((name) => ({
    column: name,
    rule: `${name}: not a predictor`,
    reason: `${name} looks known only after the call, so a run that predicts the outcome would cheat.`,
  }));
}

export const QUICK_PROMPTS = [
  "Which dataset fits my goal?",
  "Compare split strategies",
  "What will runs inherit?",
] as const;
export const MOCK_CAPTION =
  "Estimates, recommendations and checks are placeholders until the backend profiles the data.";

/** One line on why a column could be the outcome (placeholder share). */
export function outcomeHint(name: string) {
  const share = 8 + rand(name)() * 12;
  return `${name} · binary, ${share.toFixed(1)}% yes`;
}
