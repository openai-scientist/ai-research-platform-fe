/**
 * MOCK. Everything in this file stands in for backend endpoints that do not exist yet. Names, types and missing
 * shares come from the real schema and dictionary; the rest is derived here, deterministically, so a column always
 * looks the same. None of it reads row values.
 *
 * Gaps: per-column distinct counts and distributions, outcome balance per split strategy, leakage checks, and
 * Steward's notes about the dataset.
 */
import type { SealMethod } from "@/lib/api/services/fetch-data-ask";

import { formatCount } from "./workspace-model";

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

export interface LeakageCheck {
  label: string;
  /** "ok" passes, "risk" needs attention. */
  state: "ok" | "risk";
  detail: string;
}
export interface SplitOption {
  method: SealMethod;
  column: string;
  title: string;
  /** Share of the positive outcome on each side (placeholder), 0 to 1. */
  working: number;
  sealed: number;
  /** "412 patients" or "Jan 2023 – Mar 2023". */
  coverage: string;
  checks: LeakageCheck[];
  recommended: boolean;
}

/** Compares up to three split strategies for the dataset. Placeholder balance and leakage checks. */
export function compareSplits(columns: readonly ColumnLike[], outcome: string, rows: number | null, holdout: number) {
  const ids = idColumns(columns);
  const times = timeColumns(columns);
  const late = postOutcomeColumns(columns, outcome);
  const base = 0.08 + rand(outcome || "y")() * 0.12;
  const sealedRows = rows ? Math.round(rows * holdout) : null;
  const dupRisk = rand((outcome || "y") + "dup")() > 0.6;
  const leakCols: LeakageCheck = late.length
    ? {
        label: "Known only after the outcome",
        state: "risk",
        detail: `${late.join(", ")} look known only after the call. Lock them.`,
      }
    : {
        label: "Known only after the outcome",
        state: "ok",
        detail: "No column looks like a consequence of the outcome.",
      };
  const dup: LeakageCheck = dupRisk
    ? { label: "Duplicate rows", state: "risk", detail: "Some rows repeat and could land on both sides." }
    : { label: "Duplicate rows", state: "ok", detail: "No duplicate rows found." };
  const options: SplitOption[] = [];
  options.push({
    method: "random",
    column: "",
    title: "Random, stratified",
    working: base,
    sealed: base + (rand("r")() - 0.5) * 0.01,
    coverage: sealedRows === null ? "All rows" : `${formatCount(sealedRows)} rows sealed`,
    checks: [
      ids.length
        ? {
            label: "Same ID on both sides",
            state: "risk",
            detail: `${ids[0]} repeats, so the same unit can sit on both sides.`,
          }
        : { label: "Same ID on both sides", state: "ok", detail: "No ID-like column found." },
      dup,
      leakCols,
    ],
    recommended: false,
  });
  if (ids.length) {
    options.push({
      method: "by_group",
      column: ids[0],
      title: `By group (${ids[0]})`,
      working: base + 0.004,
      sealed: base - 0.012,
      coverage: `${formatCount(Math.round((rows ?? 1000) * 0.4 * holdout || 1))} ${ids[0].replace(/_id$/, "")} groups sealed`,
      checks: [
        { label: "Same ID on both sides", state: "ok", detail: `Every ${ids[0]} stays on one side.` },
        dup,
        leakCols,
      ],
      recommended: false,
    });
  }
  if (times.length) {
    options.push({
      method: "by_time",
      column: times[0],
      title: `By time (${times[0]})`,
      working: base - 0.006,
      sealed: base + 0.021,
      coverage: `Latest ${Math.round(holdout * 100)}% of ${times[0]}`,
      checks: [
        ids.length
          ? { label: "Same ID on both sides", state: "risk", detail: `${ids[0]} can appear before and after the cut.` }
          : { label: "Same ID on both sides", state: "ok", detail: "No ID-like column found." },
        dup,
        leakCols,
      ],
      recommended: false,
    });
  }
  const pick =
    options.find((o) => o.method === "by_group") ?? options.find((o) => o.method === "by_time") ?? options[0];
  pick.recommended = true;
  return options;
}

// ---- Steward notes -----------------------------------------------------------------------------------------------

export type SetupStep = 0 | 1 | 2;
export interface StewardNoteInput {
  step: SetupStep;
  columns: readonly ColumnLike[];
  outcome: string;
  rows: number | null;
  sealedBy: string | null;
  datasetName: string | null;
}
export interface StewardNote {
  id: string;
  text: string;
  /** What "Apply" does, or null when the note is advice only. */
  apply: { kind: "outcome" | "split" | "lock" | "stratify"; value: string; column?: string } | null;
}

/** Steward's notes for the current step. Derived from column names and types, not from the agent. */
export function stewardNotes(input: StewardNoteInput): StewardNote[] {
  const notes: StewardNote[] = [];
  const { columns, outcome } = input;
  if (input.step === 0) {
    if (input.sealedBy) {
      notes.push({
        id: "inherit",
        text: `${input.datasetName ?? "This dataset"} is already sealed by ${input.sealedBy}. You will inherit that seal, so no new holdout is made.`,
        apply: null,
      });
    } else if (input.datasetName) {
      notes.push({
        id: "fresh",
        text: `${input.datasetName} has no seal yet. You will decide the holdout at the Seal step.`,
        apply: null,
      });
    } else {
      notes.push({
        id: "pick",
        text: "Pick the dataset your goal needs. Only versions of one dataset are used by a workspace.",
        apply: null,
      });
    }
    return notes;
  }
  const cands = outcomeCandidates(columns);
  if (input.step === 1) {
    for (const c of columns
      .filter((col) => AMBIGUOUS_CODE.test(col.name) && (col.type === "integer" || col.type === "number"))
      .slice(0, 2)) {
      notes.push({
        id: `code-${c.name}`,
        text: `${c.name} may use 999 as "not applicable". Confirm it before it is read as a number.`,
        apply: null,
      });
    }
    if (cands.length)
      notes.push({
        id: "outcome",
        text: `${cands[0]} looks like the outcome. Set it at the Seal step.`,
        apply: { kind: "outcome", value: cands[0] },
      });
    return notes;
  }
  const ids = idColumns(columns);
  const late = postOutcomeColumns(columns, outcome);
  if (!outcome && cands.length)
    notes.push({
      id: "outcome",
      text: `${cands[0]} looks like the outcome.`,
      apply: { kind: "outcome", value: cands[0] },
    });
  if (ids.length)
    notes.push({
      id: "group",
      text: `${ids[0]} repeats, so split by group to keep each unit on one side.`,
      apply: { kind: "split", value: "by_group", column: ids[0] },
    });
  for (const name of late.slice(0, 2))
    notes.push({
      id: `lock-${name}`,
      text: `${name} looks known only after the outcome. Lock it so no run uses it as a predictor.`,
      apply: { kind: "lock", value: `${name}: not a predictor` },
    });
  if (outcome) {
    const rate = Math.round((0.08 + rand(outcome)() * 0.12) * 100);
    notes.push({
      id: "stratify",
      text: `The outcome is imbalanced (${rate}% positive). Stratify the split so both sides keep that share.`,
      apply: { kind: "stratify", value: "random" },
    });
  }
  return notes;
}

export const QUICK_PROMPTS = [
  "Which dataset fits my goal?",
  "Compare split strategies",
  "What will runs inherit?",
] as const;
