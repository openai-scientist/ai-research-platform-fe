import type { SchemaColumn, SealStatus } from "@/lib/api/services/fetch-data-ask";
import type { DataStep } from "@/lib/api/services/fetch-data-threads";
import type { ProjectWorkspace } from "@/lib/api/services/fetch-workspaces";

import { encodedField } from "./ask-chart-spec";
import { buildStepTree, goalText, type StepNode } from "./thread-tree";

export type StudioPhase = "empty" | "checking" | "ready";

export type StudioStatusKind = "no_data" | "checking" | "ready" | "working" | "needs_you";

export interface StudioStatus {
  kind: StudioStatusKind;
  label: string;
  pulse: boolean;
}

export interface ComposerReason {
  text: string;
  tone: "muted" | "working" | "error";
}

export interface SealControlState {
  label: string;
  tooltip: string;
  clickable: boolean;
  tone: "sealed" | "exploratory" | "idle";
}

export interface MiniBarItem {
  label: string;
  heightPct: number;
}

export interface ThreadChainItem {
  step: DataStep;
  number: string;
  parentNumber: string | null;
  depth: number;
  /** True for the 2nd+ child under the same parent step. */
  isBranch: boolean;
  title: string;
  /** Extra one-liner under the question; null when it would only repeat the question or a generic default. */
  narration: string | null;
  /** True when the result title is just the question, so the rail shows "Answer" instead. */
  titleIsQuestion: boolean;
  takeaway: string | null;
  miniBars: MiniBarItem[];
}

export const FULL_SCREEN_STORAGE_KEY = "openai-scientist.data-studio.full-screen";

/** Reads the saved full-screen preference safely; returns false when unavailable or unset. */
export function readFullScreenPreference(storage?: Pick<Storage, "getItem"> | null): boolean {
  try {
    const target = storage ?? (typeof window !== "undefined" ? window.localStorage : null);
    return target?.getItem(FULL_SCREEN_STORAGE_KEY) === "1";
  } catch {
    return false;
  }
}

/** Persists the full-screen preference safely without throwing in restricted storage environments. */
export function writeFullScreenPreference(value: boolean, storage?: Pick<Storage, "setItem"> | null): void {
  try {
    const target = storage ?? (typeof window !== "undefined" ? window.localStorage : null);
    target?.setItem(FULL_SCREEN_STORAGE_KEY, value ? "1" : "0");
  } catch {
    // Ignore storage quota / privacy mode errors.
  }
}

/** Derives the header Seal button label, tone, interactivity, and tooltip. */
export function deriveSealControl(input: {
  phase: StudioPhase;
  broken: boolean;
  canWrite: boolean;
  sealStatus: SealStatus;
}): SealControlState {
  if (input.sealStatus === "sealed") {
    return {
      label: "Sealed",
      tooltip: "Confirmation rows are set aside. Answers read the exploration part only.",
      clickable: false,
      tone: "sealed",
    };
  }
  if (input.sealStatus === "exploratory") {
    return {
      label: "Exploratory",
      tooltip: "Exploratory only — no confirmation rows were set aside.",
      clickable: false,
      tone: "exploratory",
    };
  }
  if (input.phase === "empty") {
    return {
      label: "Not sealed",
      tooltip: "Load data first to seal confirmation rows.",
      clickable: false,
      tone: "idle",
    };
  }
  if (input.phase === "checking") {
    return {
      label: "Not sealed",
      tooltip: "Wait for checks to finish before sealing.",
      clickable: false,
      tone: "idle",
    };
  }
  if (input.broken) {
    return {
      label: "Not sealed",
      tooltip: "Upload the dataset file again before sealing.",
      clickable: false,
      tone: "idle",
    };
  }
  if (!input.canWrite) {
    return {
      label: "Not sealed",
      tooltip: "You have read-only access and cannot seal this workspace.",
      clickable: false,
      tone: "idle",
    };
  }
  return {
    label: "Not sealed",
    tooltip: "Seal… Optional. Set confirmation rows aside so later tests stay honest.",
    clickable: true,
    tone: "idle",
  };
}

const KIND_PREFIX: Record<string, string> = {
  data: "DATA",
  question: "QUESTION",
  design: "DESIGN",
  execution: "EXECUTION",
};

/** Mono prefix for a workspace kind (e.g. `data` -> `DATA`). */
export function workspaceKindPrefix(kind: string): string {
  const normalized = kind.trim().toLowerCase();
  return KIND_PREFIX[normalized] ?? (normalized.toUpperCase() || "WS");
}

/**
 * Computes `<KIND>-<n>` where `n` is the 1-based position of `workspace` among workspaces of the
 * same kind in the exact order returned by the list API.
 */
export function workspaceLabel(
  workspaces: readonly Pick<ProjectWorkspace, "id" | "kind">[],
  workspace: Pick<ProjectWorkspace, "id" | "kind">,
): string {
  const prefix = workspaceKindPrefix(workspace.kind);
  const sameKind = workspaces.filter((item) => item.kind === workspace.kind);
  const index = sameKind.findIndex((item) => item.id === workspace.id);
  const number = index >= 0 ? index + 1 : 1;
  return `${prefix}-${number}`;
}

/** Derives the coarse studio phase from workspace progress and an active checks job. */
export function deriveStudioPhase(input: { checked: boolean; checking: boolean }): StudioPhase {
  if (input.checking) return "checking";
  return input.checked ? "ready" : "empty";
}

/** Derives the header StatusPill from studio phase, running ask, and broken dataset state. */
export function deriveStudioStatus(input: { phase: StudioPhase; working: boolean; broken: boolean }): StudioStatus {
  if (input.broken) {
    return { kind: "needs_you", label: "Needs you", pulse: true };
  }
  if (input.phase === "checking") {
    return { kind: "checking", label: "Checking", pulse: true };
  }
  if (input.working) {
    return { kind: "working", label: "Working", pulse: true };
  }
  if (input.phase === "empty") {
    return { kind: "no_data", label: "No data", pulse: false };
  }
  return { kind: "ready", label: "Ready", pulse: false };
}

/**
 * Returns the single disabled reason shown in the composer when asking is blocked, or `null` when
 * the composer is open. Always yields at most one reason.
 */
export function deriveComposerReason(input: {
  phase: StudioPhase;
  broken: boolean;
  canWrite: boolean;
}): ComposerReason | null {
  if (input.phase === "empty") {
    return input.canWrite
      ? { text: "Add data first.", tone: "muted" }
      : { text: "No data yet. You have read-only access.", tone: "muted" };
  }
  if (input.phase === "checking") {
    return { text: "Checks are running · asking opens in a moment.", tone: "working" };
  }
  if (input.broken) {
    return { text: "The dataset file is missing. Upload it again to keep asking.", tone: "error" };
  }
  if (!input.canWrite) {
    return { text: "You have read-only access.", tone: "muted" };
  }
  return null;
}

/** Extracts an optional one-line takeaway from a step when the API provides one. */
export function stepTakeaway(step: Pick<DataStep, "refined_goal">): string | null {
  const goal = step.refined_goal;
  if (!goal || typeof goal !== "object") return null;
  for (const key of ["takeaway", "summary", "insight", "answer", "conclusion"]) {
    const value = goal[key];
    if (typeof value === "string" && value.trim()) return value.trim();
  }
  return null;
}

/** Short display title for a result step (tabs, rail node, composer context chip). */
export function stepTitle(step: Pick<DataStep, "question" | "refined_goal" | "chart">): string {
  const goal = step.refined_goal;
  if (goal && typeof goal === "object") {
    for (const key of ["title", "short_title", "display_title"]) {
      const value = goal[key];
      if (typeof value === "string" && value.trim()) return value.trim();
    }
  }
  if (step.chart?.config && typeof step.chart.config.title === "string" && step.chart.config.title.trim()) {
    return step.chart.config.title.trim();
  }
  const clean = step.question.replace(/[?]+$/, "").trim();
  return clean.length > 52 ? `${clean.slice(0, 51)}…` : clean || "Result";
}

const GENERIC_NARRATION = /^(ran python on the table|trying to answer with python on the table)\.?$/i;

const normalizeText = (value: string): string =>
  value
    .trim()
    .replace(/[?.!\s]+$/, "")
    .toLowerCase();

/** The refined goal, only when it adds something beyond the question, the title or a generic default. */
function stepNarration(step: Pick<DataStep, "question" | "refined_goal" | "chart">): string | null {
  const goal = goalText(step.refined_goal)?.trim();
  if (!goal || GENERIC_NARRATION.test(goal)) return null;
  const key = normalizeText(goal);
  if (key === normalizeText(step.question) || key === normalizeText(stepTitle(step))) return null;
  return goal;
}

/** True when the shown title is the question itself (no refined title or chart title). */
export function isQuestionTitle(step: Pick<DataStep, "question" | "refined_goal" | "chart">): boolean {
  const title = stepTitle(step);
  return title.endsWith("…") || normalizeText(title) === normalizeText(step.question);
}

function toFiniteNumber(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
}

/** Builds scaled mini-bar heights from a step's measure column; none for 0-1 rows or more than 12 rows. */
export function buildMiniBars(step: Pick<DataStep, "columns" | "rows" | "chart">): MiniBarItem[] {
  if (step.rows.length < 2 || step.rows.length > 12 || step.columns.length === 0) return [];
  const sample = step.rows;
  const encodedY = encodedField(step.chart?.encodings?.y);
  const encodedX = encodedField(step.chart?.encodings?.x);
  const isStrictNumber = (col: string) =>
    sample.every((row) => typeof row[col] === "number" && Number.isFinite(row[col]));
  const isParsableNumber = (col: string) => sample.every((row) => toFiniteNumber(row[col]) !== null);

  let numericCol: string | undefined;
  if (encodedY && step.columns.includes(encodedY) && isParsableNumber(encodedY)) {
    numericCol = encodedY;
  } else {
    numericCol = step.columns.find(isStrictNumber) ?? step.columns.find(isParsableNumber);
  }
  if (!numericCol) return [];

  const labelCol =
    (encodedX && encodedX !== numericCol && step.columns.includes(encodedX) ? encodedX : null) ??
    step.columns.find((col) => col !== numericCol) ??
    numericCol;
  const values = sample.map((row) => Math.abs(toFiniteNumber(row[numericCol]) ?? 0));
  const max = Math.max(...values, 0);
  if (max <= 0) return [];
  return sample.map((row, idx) => ({
    label: String(row[labelCol] ?? idx + 1),
    heightPct: Math.max(14, Math.round((values[idx] / max) * 100)),
  }));
}

/**
 * Turns a thread's chronological steps into a depth-first rail chain with `Q1`..`Qn` numbering,
 * parent references, indentation depth, and `isBranch` on the 2nd+ sibling under any parent.
 */
export function buildThreadChain(steps: readonly DataStep[]): ThreadChainItem[] {
  const numberById = new Map<string, string>();
  steps.forEach((step, index) => {
    numberById.set(step.id, `Q${index + 1}`);
  });

  const roots = buildStepTree(steps);
  const chain: ThreadChainItem[] = [];

  const visit = (nodes: readonly StepNode[], parentNumber: string | null) => {
    nodes.forEach((node, siblingIndex) => {
      const number = numberById.get(node.step.id) ?? `Q${chain.length + 1}`;
      chain.push({
        step: node.step,
        number,
        parentNumber,
        depth: node.depth,
        isBranch: node.depth > 0 && siblingIndex > 0,
        title: stepTitle(node.step),
        narration: stepNarration(node.step),
        titleIsQuestion: isQuestionTitle(node.step),
        takeaway: stepTakeaway(node.step),
        miniBars: node.step.status === "ok" && node.step.chart ? buildMiniBars(node.step) : [],
      });
      visit(node.children, number);
    });
  };

  visit(roots, null);
  return chain;
}

const numberFormat = new Intl.NumberFormat("en-US");

/** True for integer and decimal schema types. */
export function isNumericType(type: string | null | undefined): boolean {
  const mark = formatColumnTypeMark(type);
  return mark === "#" || mark === "1.2";
}

/**
 * Maps backend schema types (`integer | number | boolean | datetime | text`) or dictionary dtypes
 * to short monospace labels shown in the schema preview and aside COLUMNS list.
 */
export function formatColumnTypeMark(type: string | null | undefined): string {
  if (!type) return "col";
  const lower = type.trim().toLowerCase();
  if (lower === "integer" || /^u?int\d*$|bigint|smallint/.test(lower)) return "#";
  if (lower === "number" || /float|double|decimal|num|real/.test(lower)) return "1.2";
  if (lower === "boolean" || /bool/.test(lower)) return "T/F";
  if (lower === "datetime" || /date|time|timestamp/.test(lower)) return "date";
  if (lower === "text" || /str|char|text|cat|obj|enum|utf/.test(lower)) return "Abc";
  return type.slice(0, 4);
}

/**
 * Formats the chart card subtitle from a step's actual `part` and `rows_read` returned by the API.
 */
export function formatStepSubtitle(input: {
  stepNumber: string;
  parentNumber: string | null;
  part: DataStep["part"];
  rowsRead: number;
}): string {
  let partText: string;
  if (input.part === "exploration") {
    partText =
      input.rowsRead > 0 ? `exploration part · ${numberFormat.format(input.rowsRead)} rows read` : "exploration part";
  } else {
    partText = input.rowsRead > 0 ? `all ${numberFormat.format(input.rowsRead)} rows read` : "all rows";
  }
  return [input.stepNumber, input.parentNumber ? `follows up ${input.parentNumber}` : null, partText]
    .filter(Boolean)
    .join(" · ");
}

/**
 * Formats the source node read label in the thread rail using the latest answered step's `part` and
 * `rows_read` when available, falling back to the workspace's seal state and table row count.
 */
export function formatSourceReadLabel(input: {
  sealed: boolean;
  tableRows: number | null;
  latestStep: Pick<DataStep, "part" | "rows_read" | "with_outcome"> | null;
}): string {
  const { latestStep, sealed, tableRows } = input;
  if (latestStep) {
    if (latestStep.part === "exploration") {
      if (latestStep.rows_read <= 0) return "exploration part";
      const read = numberFormat.format(latestStep.rows_read);
      return tableRows !== null && tableRows > latestStep.rows_read
        ? `exploration · ${read} of ${numberFormat.format(tableRows)} rows`
        : `exploration · ${read} rows`;
    }
    if (latestStep.rows_read > 0) {
      return `${numberFormat.format(latestStep.rows_read)} rows`;
    }
  }
  if (sealed) return "exploration part";
  if (tableRows !== null) return `${numberFormat.format(tableRows)} rows`;
  return "whole table";
}

/** Summary line rendered inside a result node in the thread rail. */
export function formatStepRailSummary(step: Pick<DataStep, "row_count" | "rows" | "rows_hidden" | "columns">): string {
  const totalRows = step.row_count ?? step.rows.length;
  const rowsPart = `${numberFormat.format(totalRows)} ${totalRows === 1 ? "row" : "rows"}`;
  if (step.rows_hidden) return `${rowsPart} · table hidden`;
  return `${rowsPart} × ${step.columns.length} ${step.columns.length === 1 ? "col" : "cols"}`;
}

/** Follow-up suggestions shown in place of the table when `step.rows_hidden` is true. */
export function buildRowsHiddenSuggestions(columns: readonly SchemaColumn[], stepColumns: readonly string[]): string[] {
  const cat =
    columns.find((col) => formatColumnTypeMark(col.type) === "Abc") ??
    columns[0] ??
    (stepColumns[0] ? { name: stepColumns[0], type: null } : null);
  const num = columns.find((col) => col.name !== cat?.name && isNumericType(col.type));

  const list = ["Summarise each column"];
  if (cat) list.push(`Group by ${cat.name}`);
  if (num) list.push(`Plot the distribution of ${num.name}`);
  else if (cat) list.push(`Count rows per ${cat.name}`);
  return list;
}

/** Generates starter questions for the whole table based on known columns. */
export function buildTableSuggestions(columns: readonly SchemaColumn[]): string[] {
  if (columns.length === 0) {
    return [
      "Summarize the main columns and row counts",
      "Check which columns have missing values",
      "Show the distribution of the primary grouping column",
    ];
  }
  const cat = columns.find((col) => formatColumnTypeMark(col.type) === "Abc") ?? columns[0];
  const nums = columns.filter((col) => col.name !== cat.name && isNumericType(col.type));
  const num1 = nums[0] ?? columns[1] ?? columns[0];
  const num2 = nums[1] ?? columns[2];

  const list = [`How many rows are in each ${cat.name}?`];
  if (num1 && num1.name !== cat.name) {
    list.push(`Average ${num1.name} by ${cat.name}`);
  } else {
    list.push(`Show summary statistics across all columns`);
  }
  if (num2 && num2.name !== cat.name) {
    list.push(`Compare ${num2.name} across ${cat.name}`);
  } else {
    list.push(`Show the top 10 values of ${cat.name}`);
  }
  return list;
}

/** Generates contextual follow-up suggestions for a selected `ok` step. */
export function buildFollowUpSuggestions(step: DataStep, columns: readonly SchemaColumn[]): string[] {
  const goal = step.refined_goal;
  if (goal && typeof goal === "object" && Array.isArray(goal.follow_ups)) {
    const fromApi = goal.follow_ups.filter(
      (item): item is string => typeof item === "string" && item.trim().length > 0,
    );
    if (fromApi.length > 0) return fromApi.slice(0, 3);
  }
  const extraCol = columns.find((col) => !step.columns.includes(col.name));
  return [
    "Sort this from high to low",
    "Show it as a share of the total",
    extraCol ? `Break this down by ${extraCol.name}` : "Show the top 10 rows",
  ];
}
