import type { SchemaColumn } from "@/lib/api/services/fetch-data-ask";
import type { ExploreSession, ExploreSource, ExploreSourceSeal, ExploreStep } from "@/lib/api/services/fetch-explore";
import { ApiError } from "@/types/api";

import {
  type ComposerReason,
  formatColumnTypeMark,
  isNumericType,
} from "../../workspaces/_components/data-studio/studio-model";
import { encodedField } from "./ask-chart-spec";
import { buildStepTree, type ColumnMark, goalText, type StepNode } from "./thread-tree";

export const MIN_EXPLORE_SOURCES = 1;
export const MAX_EXPLORE_SOURCES = 5;

const numberFormat = new Intl.NumberFormat("en-US");

export type SourceSealInfo =
  | { kind: "unsealed" }
  | { kind: "sealed_one"; workspace: ExploreSourceSeal; badge: string; explanation: string }
  | { kind: "sealed_several"; workspaces: readonly ExploreSourceSeal[]; badge: string; explanation: string };

export interface ResolvedThreadSource {
  versionId: string;
  source: ExploreSource | null;
}

export type ExploreComposerMode = "answer" | "report";

export interface ExploreStarterPrompt {
  text: string;
  mode: ExploreComposerMode;
}

export interface PendingExploreStep {
  parentId: string | null;
  question: string;
  requestId: string;
  startedAtMs: number;
  stopping?: boolean;
  mode?: ExploreComposerMode;
}

export interface ExploreLoadConfirmation {
  id: string;
  text: string;
}

export interface ExploreSourceGroup {
  datasetId: string;
  datasetName: string;
  /** Latest readable version of this dataset (or the latest version when none are readable). */
  primary: ExploreSource;
  /** Remaining versions of this dataset (e.g. raw + intake sibling or older versions), latest first. */
  others: ExploreSource[];
}

export interface FilteredExploreSourceGroup {
  datasetId: string;
  datasetName: string;
  primary: ExploreSource;
  others: ExploreSource[];
  /** True when search matched one of `others` so the picker opens "Other versions" automatically. */
  autoExpandOthers: boolean;
}

export interface StarterDatasetInput {
  datasetName: string;
  columns: readonly string[];
}

export interface ThreadChainItem {
  step: ExploreStep;
  number: string;
  parentNumber: string | null;
  title: string;
  /** Extra one-liner under the question; null when it would only repeat the question or a generic default. */
  narration: string | null;
  takeaway: string | null;
}

export interface StepTablesSummary {
  part: "all" | "exploration";
  anyExploration: boolean;
  totalRowsRead: number;
  tableCount: number;
}

/** Formats a backend unreadable `reason` code into plain English copy. */
export function formatSourceUnreadableReason(reason: string | null | undefined): string {
  switch (reason) {
    case "DATASET_FILE_MISSING":
      return "Dataset file is missing from storage. Upload it again.";
    case "PLATFORM_STORAGE_REQUIRED":
      return "Only platform-stored dataset versions can be explored.";
    case "PARENT_UNREADABLE":
      return "Source version could not be read.";
    default: {
      const trimmed = reason?.trim();
      return trimmed && trimmed.length > 0 ? trimmed : "This dataset version cannot be read.";
    }
  }
}

/** Derives seal badge and explanation copy for an Explore source version. */
export function getSourceSealInfo(source: Pick<ExploreSource, "sealed_in">): SourceSealInfo {
  const seals = source.sealed_in;
  if (seals.length === 0) {
    return { kind: "unsealed" };
  }
  if (seals.length === 1) {
    const workspace = seals[0];
    return {
      kind: "sealed_one",
      workspace,
      badge: `Sealed in ${workspace.workspace_name}`,
      explanation: `Only its exploration rows are read, and each answer is recorded as a look in ${workspace.workspace_name}.`,
    };
  }
  const names = seals.map((item) => item.workspace_name).join(", ");
  return {
    kind: "sealed_several",
    workspaces: seals,
    badge: `Sealed in ${seals.length} workspaces`,
    explanation: `Sealed in ${names}. Explore inside one of them or pick another version.`,
  };
}

/** True when a version can legally be chosen in an Explore thread. */
export function isSourceSelectable(source: Pick<ExploreSource, "readable" | "sealed_in">): boolean {
  return source.readable && source.sealed_in.length <= 1;
}

/**
 * Returns the reason a source cannot be checked right now, or `null` when it can be toggled.
 * Already-selected items can always be unchecked so the user can swap them out.
 */
export function getSourceDisabledReason(
  source: Pick<ExploreSource, "version_id" | "readable" | "reason" | "sealed_in">,
  selectedVersionIds: readonly string[],
): string | null {
  const isSelected = selectedVersionIds.includes(source.version_id);
  if (!source.readable) {
    return formatSourceUnreadableReason(source.reason);
  }
  const sealInfo = getSourceSealInfo(source);
  if (sealInfo.kind === "sealed_several") {
    return sealInfo.explanation;
  }
  if (!isSelected && selectedVersionIds.length >= MAX_EXPLORE_SOURCES) {
    return `You can explore up to ${MAX_EXPLORE_SOURCES} dataset versions per session.`;
  }
  return null;
}

/** Pure toggle for source version selection, enforcing unreadability, multi-seal, and 5-version cap. */
export function toggleSourceSelection(
  selectedVersionIds: readonly string[],
  source: Pick<ExploreSource, "version_id" | "readable" | "reason" | "sealed_in">,
): string[] {
  if (selectedVersionIds.includes(source.version_id)) {
    return selectedVersionIds.filter((id) => id !== source.version_id);
  }
  if (getSourceDisabledReason(source, selectedVersionIds) !== null) {
    return [...selectedVersionIds];
  }
  return [...selectedVersionIds, source.version_id];
}

/** True when the signed-in member does not have dataset-reader access (403 DATASET_ACCESS_DENIED / FORBIDDEN). */
export function isExploreAccessDenied(input: { canReadRawDatasets?: boolean; errors?: readonly unknown[] }): boolean {
  if (input.canReadRawDatasets === false) return true;
  for (const error of input.errors ?? []) {
    if (error instanceof ApiError) {
      if (error.status === 403 || error.code === "DATASET_ACCESS_DENIED" || error.code === "FORBIDDEN") {
        return true;
      }
    }
  }
  return false;
}

function sourceMatchesNeedle(source: ExploreSource, needle: string): boolean {
  if (source.dataset_name.toLowerCase().includes(needle)) return true;
  if (source.version_label.toLowerCase().includes(needle)) return true;
  if (source.source_kind.toLowerCase().includes(needle)) return true;
  return source.sealed_in.some((seal) => seal.workspace_name.toLowerCase().includes(needle));
}

function sourceDetailMatchesNeedle(source: ExploreSource, needle: string): boolean {
  if (source.version_label.toLowerCase().includes(needle)) return true;
  if (source.source_kind.toLowerCase().includes(needle)) return true;
  return source.sealed_in.some((seal) => seal.workspace_name.toLowerCase().includes(needle));
}

/** Filters Explore sources by dataset name, version label, source kind, or sealed workspace name. */
export function filterExploreSources(sources: readonly ExploreSource[], query: string): ExploreSource[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return [...sources];
  return sources.filter((source) => sourceMatchesNeedle(source, needle));
}

/**
 * Groups `GET /explore/sources` by dataset (preserving backend dataset and latest-first version ordering).
 * Each group surfaces its latest readable version first (`primary`), with the remaining versions
 * (such as the raw/intake sibling or older uploads) placed under `others` ("Other versions").
 */
export function groupExploreSources(sources: readonly ExploreSource[]): ExploreSourceGroup[] {
  const byDataset = new Map<string, ExploreSource[]>();
  for (const source of sources) {
    const existing = byDataset.get(source.dataset_id);
    if (existing) existing.push(source);
    else byDataset.set(source.dataset_id, [source]);
  }

  const groups: ExploreSourceGroup[] = [];
  for (const [datasetId, versions] of byDataset) {
    const primaryIndex = versions.findIndex((item) => item.readable);
    const chosenIndex = primaryIndex >= 0 ? primaryIndex : 0;
    const primary = versions[chosenIndex];
    const others = versions.filter((_item, idx) => idx !== chosenIndex);
    groups.push({
      datasetId,
      datasetName: primary.dataset_name,
      primary,
      others,
    });
  }
  return groups;
}

/** Filters grouped Explore sources by search query, auto-expanding "Other versions" when a sibling matches. */
export function filterExploreSourceGroups(
  groups: readonly ExploreSourceGroup[],
  query: string,
): FilteredExploreSourceGroup[] {
  const needle = query.trim().toLowerCase();
  if (!needle) {
    return groups.map((group) => ({ ...group, autoExpandOthers: false }));
  }

  const out: FilteredExploreSourceGroup[] = [];
  for (const group of groups) {
    const nameMatches = group.datasetName.toLowerCase().includes(needle);
    if (nameMatches) {
      out.push({ ...group, autoExpandOthers: false });
      continue;
    }

    const primaryDetailMatches = sourceDetailMatchesNeedle(group.primary, needle);
    const matchingOthers = group.others.filter((other) => sourceDetailMatchesNeedle(other, needle));
    if (primaryDetailMatches || matchingOthers.length > 0) {
      out.push({
        datasetId: group.datasetId,
        datasetName: group.datasetName,
        primary: group.primary,
        others: matchingOthers.length > 0 ? matchingOthers : group.others,
        autoExpandOthers: matchingOthers.length > 0,
      });
    }
  }
  return out;
}

/** Validates whether a chosen set of version IDs can be saved on a thread (1–5 selectable versions). */
export function canSaveSourceSelection(
  selectedVersionIds: readonly string[],
  sources: readonly ExploreSource[],
): { ok: boolean; reason: string | null } {
  if (selectedVersionIds.length < MIN_EXPLORE_SOURCES) {
    return { ok: false, reason: "Select at least 1 dataset version." };
  }
  if (selectedVersionIds.length > MAX_EXPLORE_SOURCES) {
    return { ok: false, reason: `Select at most ${MAX_EXPLORE_SOURCES} dataset versions.` };
  }
  const byId = new Map(sources.map((source) => [source.version_id, source]));
  for (const id of selectedVersionIds) {
    const source = byId.get(id);
    if (!source) {
      return { ok: false, reason: "One of the selected versions is no longer available." };
    }
    if (!source.readable) {
      return { ok: false, reason: formatSourceUnreadableReason(source.reason) };
    }
    const sealInfo = getSourceSealInfo(source);
    if (sealInfo.kind === "sealed_several") {
      return { ok: false, reason: sealInfo.explanation };
    }
  }
  return { ok: true, reason: null };
}

/** Resolves a thread's `dataset_version_ids` against the project's `/explore/sources` list in order. */
export function resolveThreadSources(
  versionIds: readonly string[],
  sources: readonly ExploreSource[],
): ResolvedThreadSource[] {
  const byId = new Map(sources.map((source) => [source.version_id, source]));
  return versionIds.map((versionId) => ({
    versionId,
    source: byId.get(versionId) ?? null,
  }));
}

/** Formats `"1,200 × 8"` (or row/col subset) for source picker rows. */
export function formatSourceDimensions(source: { rows: number | null; columns: number | null }): string | null {
  const hasRows = typeof source.rows === "number" && Number.isFinite(source.rows);
  const hasCols = typeof source.columns === "number" && Number.isFinite(source.columns);
  if (hasRows && hasCols) {
    return `${numberFormat.format(source.rows as number)} × ${numberFormat.format(source.columns as number)}`;
  }
  if (hasRows) {
    return `${numberFormat.format(source.rows as number)} ${source.rows === 1 ? "row" : "rows"}`;
  }
  if (hasCols) {
    return `${numberFormat.format(source.columns as number)} ${source.columns === 1 ? "col" : "cols"}`;
  }
  return null;
}

/** Formats the compact metadata line shown for each dataset in the rail's source node. */
export function formatThreadSourceMeta(source: Pick<ExploreSource, "version_label" | "rows" | "sealed_in">): string {
  const parts: string[] = [];
  if (source.version_label.trim()) parts.push(source.version_label.trim());
  if (typeof source.rows === "number" && Number.isFinite(source.rows)) {
    parts.push(`${numberFormat.format(source.rows)} ${source.rows === 1 ? "row" : "rows"}`);
  }
  if (source.sealed_in.length === 1) {
    parts.push("exploration part");
  }
  return parts.join(" · ");
}

/**
 * Formats the Explore composer context chip:
 * - selected result's title when following up on a step
 * - `<dataset> · whole table` for 1 dataset
 * - `<n> datasets · whole tables` for 2+ datasets
 */
export function formatExploreContextLabel(
  sources: readonly Pick<ExploreSource, "dataset_name">[],
  selectedStepTitle: string | null,
): string {
  if (selectedStepTitle) return selectedStepTitle;
  if (sources.length === 0) return "No datasets selected";
  if (sources.length === 1) {
    const name = sources[0].dataset_name.trim() || "1 dataset";
    return `${name} · whole table`;
  }
  return `${sources.length} datasets · whole tables`;
}

const ID_LIKE_COLUMN = /^(id|uuid|row_id|record_id|index|unnamed:\s*0)$/i;
const METRIC_HINT_COLUMN =
  /(amount|price|cost|score|rate|ratio|value|total|sum|avg|mean|count|age|income|revenue|profit|sales|duration|length|weight|height|temp|pct|percent|qty|quantity|balance|salary|spend)/i;

function cleanColumnNames(columns: readonly string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const col of columns) {
    const trimmed = col.trim();
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(trimmed);
  }
  return out;
}

function pickGroupingColumn(columns: readonly string[]): string | null {
  const nonId = columns.filter((col) => !ID_LIKE_COLUMN.test(col));
  const nonMetric = nonId.find((col) => !METRIC_HINT_COLUMN.test(col));
  return nonMetric ?? nonId[0] ?? columns[0] ?? null;
}

function pickMetricColumn(columns: readonly string[], exclude: string | null): string | null {
  const candidates = columns.filter((col) => col !== exclude && !ID_LIKE_COLUMN.test(col));
  const metric = candidates.find((col) => METRIC_HINT_COLUMN.test(col));
  return metric ?? candidates[0] ?? columns.find((col) => col !== exclude) ?? null;
}

/**
 * Generates 3 starter questions from the chosen datasets' column names.
 * Works for 1 dataset (grouping + comparison + distribution) and 2–5 datasets (join / cross-table comparison).
 */
export function buildExploreStarterQuestions(chosen: readonly StarterDatasetInput[]): string[] {
  const normalized = chosen.map((item) => ({
    datasetName: item.datasetName.trim() || "dataset",
    columns: cleanColumnNames(item.columns),
  }));

  if (normalized.length === 0) {
    return [
      "Summarize the main columns and row counts",
      "Check which columns have missing values",
      "Plot the distribution of the primary grouping column",
    ];
  }

  if (normalized.length === 1) {
    const [{ datasetName, columns }] = normalized;
    if (columns.length === 0) {
      return [
        `Summarize all columns and row counts in ${datasetName}`,
        `Check which columns have missing values in ${datasetName}`,
        `Show the top categories and summary statistics in ${datasetName}`,
      ];
    }

    const groupCol = pickGroupingColumn(columns);
    const metric1 = pickMetricColumn(columns, groupCol);
    const metric2 = pickMetricColumn(
      columns.filter((col) => col !== metric1),
      groupCol,
    );

    const questions: string[] = [];
    if (groupCol) {
      questions.push(`How many rows are in each ${groupCol}?`);
    }
    if (groupCol && metric1) {
      questions.push(`Compare ${metric1} across ${groupCol}`);
    } else if (groupCol) {
      questions.push(`Show the top 10 values of ${groupCol}`);
    }
    if (metric2 && groupCol) {
      questions.push(`Plot the distribution of ${metric2} by ${groupCol}`);
    } else if (metric1) {
      questions.push(`Show the distribution of ${metric1} and check for missing values`);
    } else if (groupCol) {
      questions.push(`Check for missing or unusual values in ${groupCol}`);
    }
    return questions.slice(0, 3);
  }

  // Multiple datasets (2..5)
  const first = normalized[0];
  const second = normalized[1];
  const secondKeys = new Map(second.columns.map((col) => [col.toLowerCase(), col]));
  const sharedColumns = first.columns.filter((col) => secondKeys.has(col.toLowerCase()));
  const sharedKey = sharedColumns.find((col) => ID_LIKE_COLUMN.test(col) || /_id$/i.test(col)) ?? sharedColumns[0];

  const firstCol = pickMetricColumn(first.columns, sharedKey ?? null) ?? pickGroupingColumn(first.columns);
  const secondCol = pickMetricColumn(second.columns, sharedKey ?? null) ?? pickGroupingColumn(second.columns);

  if (sharedKey) {
    const q1 = `Compare ${first.datasetName} and ${second.datasetName} joined on ${sharedKey}`;
    const q2 = firstCol
      ? `Summarize ${firstCol} by ${sharedKey} across tables`
      : `Count matching and unmatched ${sharedKey} values across tables`;
    const q3 = secondCol
      ? `Check missing values and compare ${secondCol} across ${sharedKey}`
      : `Compare row counts and missing values across all ${normalized.length} datasets`;
    return [q1, q2, q3];
  }

  const q1 =
    firstCol && secondCol
      ? `Compare ${firstCol} in ${first.datasetName} with ${secondCol} in ${second.datasetName}`
      : `Compare row counts and key columns across ${first.datasetName} and ${second.datasetName}`;
  const q2 = firstCol
    ? `Show the distribution of ${firstCol} in ${first.datasetName}`
    : `Summarize the main columns in ${first.datasetName}`;
  const q3 = secondCol
    ? `Summarize ${secondCol} in ${second.datasetName} and check for missing values`
    : `Check which columns have missing values across all ${normalized.length} datasets`;
  return [q1, q2, q3];
}

/**
 * Generates empty-session starter prompts combining 1–2 Report prompts (when reports are enabled)
 * with column-aware Answer questions.
 */
export function buildExploreStarterPrompts(
  chosen: readonly StarterDatasetInput[],
  options: { includeReports?: boolean } = {},
): ExploreStarterPrompt[] {
  const includeReports = options.includeReports !== false;
  const answerPrompts: ExploreStarterPrompt[] = buildExploreStarterQuestions(chosen).map((text) => ({
    text,
    mode: "answer",
  }));
  if (!includeReports) return answerPrompts;

  const normalized = chosen.map((item) => ({
    datasetName: item.datasetName.trim() || "dataset",
    columns: cleanColumnNames(item.columns),
  }));

  const reportPrompts: ExploreStarterPrompt[] =
    normalized.length > 1
      ? [
          { text: "Give me an overview of these datasets", mode: "report" },
          {
            text: `Compare key patterns across ${normalized[0].datasetName} and ${normalized[1].datasetName}`,
            mode: "report",
          },
        ]
      : [
          { text: "Give me an overview of this dataset", mode: "report" },
          {
            text:
              normalized.length === 1 && normalized[0].datasetName !== "dataset"
                ? `Explore key patterns and distributions in ${normalized[0].datasetName}`
                : "Explore key patterns and distributions across columns",
            mode: "report",
          },
        ];

  return [...reportPrompts, ...answerPrompts.slice(0, 2)];
}

/** Normalised explanation text from a step, treating missing or blank strings as null. */
export function stepExplanation(step: Pick<ExploreStep, "explanation">): string | null {
  if (typeof step.explanation !== "string") return null;
  const trimmed = step.explanation.trim();
  return trimmed.length > 0 ? trimmed : null;
}

/** Extracts an optional one-line takeaway from a step: prefers `explanation`, then `refined_goal`. */
export function stepTakeaway(step: Pick<ExploreStep, "explanation" | "refined_goal">): string | null {
  const explanation = stepExplanation(step);
  if (explanation) return explanation;
  const goal = step.refined_goal;
  if (!goal || typeof goal !== "object") return null;
  for (const key of ["takeaway", "summary", "insight", "answer", "conclusion"]) {
    const value = goal[key];
    if (typeof value === "string" && value.trim()) return value.trim();
  }
  return null;
}

const MAX_TITLE = 52;
const clip = (text: string): string => (text.length > MAX_TITLE ? `${text.slice(0, MAX_TITLE - 1)}…` : text);

/**
 * The result's own name for tabs, rail nodes and the composer chip: a title from the refined goal or the chart, else
 * what the chart shows ("avg by cls"), else the table's columns.
 */
export function stepTitle(
  step: Pick<ExploreStep, "refined_goal" | "chart" | "columns"> &
    Partial<Pick<ExploreStep, "kind" | "report" | "question">>,
): string {
  if (step.kind === "report") {
    const reportTitle = step.report?.title?.trim();
    if (reportTitle) return clip(reportTitle);
    if (step.question?.trim()) return clip(step.question.trim());
    return "Report";
  }
  const goal = step.refined_goal;
  if (goal && typeof goal === "object") {
    for (const key of ["title", "short_title", "display_title"]) {
      const value = goal[key];
      if (typeof value === "string" && value.trim()) return clip(value.trim());
    }
  }
  const chartTitle = step.chart?.config?.title;
  if (typeof chartTitle === "string" && chartTitle.trim()) return clip(chartTitle.trim());
  const x = encodedField(step.chart?.encodings?.x);
  const y = encodedField(step.chart?.encodings?.y);
  if (x && y) return clip(`${y} by ${x}`);
  if (step.columns.length > 0) {
    const shown = step.columns.slice(0, 3).join(", ");
    return clip(`Table · ${shown}${step.columns.length > 3 ? "…" : ""}`);
  }
  return "Result table";
}

const GENERIC_NARRATION = /^(ran python on the table|trying to answer with python on the table)\.?$/i;

const normalizeText = (value: string): string =>
  value
    .trim()
    .replace(/[?.!\s]+$/, "")
    .toLowerCase();

function stepNarration(
  step: Pick<ExploreStep, "question" | "refined_goal" | "chart" | "columns" | "explanation">,
): string | null {
  if (stepExplanation(step)) return null;
  const goal = goalText(step.refined_goal)?.trim();
  if (!goal || GENERIC_NARRATION.test(goal)) return null;
  const key = normalizeText(goal);
  if (key === normalizeText(step.question) || key === normalizeText(stepTitle(step))) return null;
  return goal;
}

/** Turns a thread's chronological steps into a depth-first chain with `Q1`..`Qn` numbering and parent refs. */
export function buildThreadChain(steps: readonly ExploreStep[]): ThreadChainItem[] {
  const numberById = new Map<string, string>();
  steps.forEach((step, index) => {
    numberById.set(step.id, `Q${index + 1}`);
  });

  const roots = buildStepTree(steps);
  const chain: ThreadChainItem[] = [];

  const visit = (nodes: readonly StepNode[], parentNumber: string | null) => {
    nodes.forEach((node) => {
      const number = numberById.get(node.step.id) ?? `Q${chain.length + 1}`;
      chain.push({
        step: node.step,
        number,
        parentNumber,
        title: stepTitle(node.step),
        narration: stepNarration(node.step),
        takeaway: stepTakeaway(node.step),
      });
      visit(node.children, number);
    });
  };

  visit(roots, null);
  return chain;
}

/** Summarises what rows/parts a step read across `step.tables` (or legacy top-level fields). */
export function summarizeStepTables(
  step: Pick<ExploreStep, "tables" | "part" | "rows_read" | "with_outcome">,
): StepTablesSummary {
  const tables = step.tables ?? [];
  if (tables.length > 0) {
    const anyExploration = tables.some((table) => table.part === "exploration" || table.with_outcome);
    const totalRowsRead = tables.reduce(
      (sum, table) => sum + (Number.isFinite(table.rows_read) ? table.rows_read : 0),
      0,
    );
    return {
      part: anyExploration ? "exploration" : "all",
      anyExploration,
      totalRowsRead,
      tableCount: tables.length,
    };
  }
  const part = step.part === "exploration" ? "exploration" : "all";
  const anyExploration = part === "exploration" || step.with_outcome === true;
  return {
    part,
    anyExploration,
    totalRowsRead: step.rows_read ?? 0,
    tableCount: 1,
  };
}

/** Formats the chart card subtitle from a step's `part`, `rowsRead`, and `tableCount`. */
export function formatStepSubtitle(input: {
  stepNumber: string;
  parentNumber: string | null;
  part: "all" | "exploration";
  rowsRead: number;
  tableCount?: number;
}): string {
  const tablesSuffix = input.tableCount && input.tableCount > 1 ? ` across ${input.tableCount} tables` : "";
  let partText: string;
  if (input.part === "exploration") {
    partText =
      input.rowsRead > 0
        ? `exploration part · ${numberFormat.format(input.rowsRead)} rows read${tablesSuffix}`
        : `exploration part${tablesSuffix}`;
  } else {
    partText =
      input.rowsRead > 0
        ? `all ${numberFormat.format(input.rowsRead)} rows read${tablesSuffix}`
        : `all rows${tablesSuffix}`;
  }
  return [input.stepNumber, input.parentNumber ? `follows up ${input.parentNumber}` : null, partText]
    .filter(Boolean)
    .join(" · ");
}

/** Summary line rendered inside a result node in the thread rail. */
export function formatStepRailSummary(
  step: Pick<ExploreStep, "row_count" | "rows" | "rows_hidden" | "columns">,
): string {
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

/** Generates contextual follow-up suggestions for a selected `ok` step. */
export function buildFollowUpSuggestions(step: ExploreStep, columns: readonly SchemaColumn[]): string[] {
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

/** Returns at most one blocking reason for the Explore composer, or `null` when ready to ask. */
export function deriveExploreComposerReason(input: {
  canAsk: boolean;
  selectedCount: number;
  hasUnreadableSelected: boolean;
  hasMultiSealedSelected: boolean;
  formulatorUnavailable: boolean;
}): ComposerReason | null {
  if (!input.canAsk) {
    return { text: "You have read-only access and cannot ask questions.", tone: "muted" };
  }
  if (input.formulatorUnavailable) {
    return { text: "Data Formulator is not available on this server.", tone: "error" };
  }
  if (input.selectedCount === 0) {
    return { text: "Choose at least one dataset version to start asking.", tone: "muted" };
  }
  if (input.hasMultiSealedSelected) {
    return { text: "Remove versions sealed in several workspaces to ask.", tone: "error" };
  }
  if (input.hasUnreadableSelected) {
    return { text: "Remove or re-upload unreadable dataset versions to ask.", tone: "error" };
  }
  return null;
}

const MONTH_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"] as const;

/**
 * Formats an ISO timestamp into Data Formulator's compact 24-hour session stamp: `"17:19 9 Dec"`.
 * Accepts an optional IANA `timeZone` (e.g. `"UTC"`) for deterministic formatting in tests.
 */
export function formatSessionTime(iso: string | null | undefined, timeZone?: string): string {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";

  if (timeZone) {
    const parts = new Intl.DateTimeFormat("en-GB", {
      timeZone,
      hour: "2-digit",
      minute: "2-digit",
      day: "numeric",
      month: "short",
      hour12: false,
    }).formatToParts(date);
    const get = (type: Intl.DateTimeFormatPartTypes) => parts.find((p) => p.type === type)?.value ?? "";
    const rawHour = get("hour");
    const hour = rawHour === "24" ? "00" : rawHour;
    const minute = get("minute");
    const day = get("day");
    const month = get("month");
    if (hour && minute && day && month) {
      return `${hour}:${minute} ${day} ${month}`;
    }
  }

  const hh = String(date.getHours()).padStart(2, "0");
  const mm = String(date.getMinutes()).padStart(2, "0");
  const day = date.getDate();
  const month = MONTH_SHORT[date.getMonth()];
  return `${hh}:${mm} ${day} ${month}`;
}

/** Display title for a session: its custom title, else its first question, else `"Analysis session"`. */
export function sessionLabel(
  session: Pick<ExploreSession, "title" | "first_question"> | null | undefined,
  fallbackFirstQuestion?: string | null,
): string {
  return (
    session?.title.trim() || session?.first_question?.trim() || fallbackFirstQuestion?.trim() || "Analysis session"
  );
}

/**
 * Tooltip / summary text pairing session title and its compact 24-hour timestamp:
 * `"Analysis session · 17:19 9 Dec"` (or `"<custom title> · 17:19 9 Dec"` when renamed).
 */
export function formatSessionHeaderLabel(
  session: Pick<ExploreSession, "title" | "first_question" | "created_at"> | null | undefined,
  fallbackCreatedAt?: string | null,
  timeZone?: string,
  fallbackFirstQuestion?: string | null,
): string {
  const title = sessionLabel(session, fallbackFirstQuestion);
  const stamp = formatSessionTime(session?.created_at ?? fallbackCreatedAt ?? null, timeZone);
  return stamp ? `${title} · ${stamp}` : title;
}

/** Secondary metadata line under a session row in the session switcher. */
export function sessionMeta(
  session: Pick<ExploreSession, "created_at" | "dataset_version_ids" | "step_count">,
  timeZone?: string,
): string {
  const parts: string[] = [];
  const time = formatSessionTime(session.created_at, timeZone);
  if (time) parts.push(time);
  const dataCount = session.dataset_version_ids.length;
  if (dataCount > 0) parts.push(`${dataCount} ${dataCount === 1 ? "table" : "tables"}`);
  if (session.step_count > 0) {
    parts.push(`${session.step_count} ${session.step_count === 1 ? "question" : "questions"}`);
  }
  return parts.join(" · ");
}

/** Show the search input in the Sessions popover only when there are more than 8 sessions. */
export const SESSION_SEARCH_THRESHOLD = 8;

export function shouldShowSessionSearch(sessionCount: number): boolean {
  return sessionCount > SESSION_SEARCH_THRESHOLD;
}

/** Filters sessions in the Sessions popover by title or first question. */
export function filterExploreSessions<T extends Pick<ExploreSession, "title" | "first_question">>(
  sessions: readonly T[],
  query: string,
): T[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return [...sessions];
  return sessions.filter((session) => {
    const label = sessionLabel(session).toLowerCase();
    if (label.includes(needle)) return true;
    const firstQ = session.first_question?.trim().toLowerCase();
    return Boolean(firstQ?.includes(needle));
  });
}

const RELATIVE = new Intl.RelativeTimeFormat("en", { numeric: "auto" });
const RELATIVE_UNITS: [Intl.RelativeTimeFormatUnit, number][] = [
  ["year", 31_536_000],
  ["month", 2_592_000],
  ["week", 604_800],
  ["day", 86_400],
  ["hour", 3_600],
  ["minute", 60],
];

/** "5 minutes ago", "yesterday", "just now"; empty when the date cannot be read. */
export function relativeTime(iso: string, now: number = Date.now()): string {
  const seconds = (new Date(iso).getTime() - now) / 1000;
  if (Number.isNaN(seconds)) return "";
  for (const [unit, size] of RELATIVE_UNITS) {
    if (Math.abs(seconds) >= size) return RELATIVE.format(Math.round(seconds / size), unit);
  }
  return "just now";
}

/** Compact metadata line for each row in the Sessions popover: relative time + `n questions`. */
export function sessionPopoverMeta(
  session: Pick<ExploreSession, "created_at" | "last_activity_at" | "step_count">,
  now?: number,
): string {
  const rel = relativeTime(session.last_activity_at ?? session.created_at, now);
  const count = `${session.step_count} ${session.step_count === 1 ? "question" : "questions"}`;
  return rel ? `${rel} · ${count}` : count;
}

export type ExploreLayoutState = "entry" | "loaded";

/** Entry state when no dataset versions are loaded in the session; loaded state once at least one is attached. */
export function resolveExploreLayoutState(activeVersionIds: readonly string[]): ExploreLayoutState {
  return activeVersionIds.length > 0 ? "loaded" : "entry";
}

export interface ComposerSourceMention {
  trigger: "@" | "name";
  query: string;
  startIndex: number;
  matches: ExploreSource[];
}

/**
 * Detects whether the composer draft should offer inline project dataset suggestions:
 * - Always when typing `@` (with optional filter query after `@`, e.g. `@`, `@wine`, `@credit risk`)
 * - Also when typing a dataset name (>= 2 characters matching a project source's `dataset_name`)
 *   while in entry state or referencing a dataset not yet loaded in the session.
 */
export function detectComposerSourceMention(
  draft: string,
  sources: readonly ExploreSource[],
  loadedVersionIds: readonly string[] = [],
): ComposerSourceMention | null {
  if (sources.length === 0) return null;

  // 1. Explicit `@` trigger near the end of the draft (supports spaces in dataset names up to 32 chars)
  const atMatch: RegExpExecArray | null = /(^|\s)@([^\n@]{0,32})$/.exec(draft);
  if (atMatch !== null) {
    const query = atMatch[2].trim();
    const startIndex = atMatch.index + atMatch[1].length;
    const grouped = groupExploreSources(sources);
    const filteredGroups = filterExploreSourceGroups(grouped, query);
    const matches = filteredGroups.map((group) => group.primary);
    return { trigger: "@", query, startIndex, matches };
  }

  // 2. Implicit dataset-name match on the trailing token/phrase (>= 2 chars)
  const trimmed = draft.trim();
  if (trimmed.length < 2) return null;

  const tailMatch: RegExpExecArray | null = /(?:^|\s)([a-zA-Z0-9_-]{2,32})$/.exec(draft);
  if (tailMatch === null) return null;
  const query = tailMatch[1].toLowerCase();
  const startIndex = draft.length - tailMatch[1].length;
  const loadedSet = new Set(loadedVersionIds);
  const grouped = groupExploreSources(sources);

  const matches = grouped
    .map((group) => group.primary)
    .filter((source) => {
      if (!source.dataset_name.toLowerCase().includes(query)) return false;
      // In entry state (nothing loaded), offer any matching dataset; once loaded, only suggest unloaded datasets.
      return loadedSet.size === 0 || !loadedSet.has(source.version_id);
    });

  if (matches.length === 0) return null;
  return { trigger: "name", query, startIndex, matches };
}

/** Replaces or strips the active `@query` / dataset-name token after picking a source from the inline popover. */
export function applySourceMentionToDraft(
  draft: string,
  mention: Pick<ComposerSourceMention, "trigger" | "startIndex">,
  datasetName: string,
): string {
  const before = draft.slice(0, mention.startIndex);
  if (before.trim().length === 0) {
    // User only typed `@wine` or `wine` to load a dataset; clear the draft so they can ask fresh.
    return "";
  }
  return `${before}${datasetName} `;
}

/** Formats `"6,607 rows · 20 cols"` for inline table preview headers and load confirmations. */
export function formatTableDimensionsLine(source: { rows: number | null; columns: number | null }): string | null {
  const parts: string[] = [];
  if (typeof source.rows === "number" && Number.isFinite(source.rows)) {
    parts.push(`${numberFormat.format(source.rows)} ${source.rows === 1 ? "row" : "rows"}`);
  }
  if (typeof source.columns === "number" && Number.isFinite(source.columns)) {
    parts.push(`${numberFormat.format(source.columns)} ${source.columns === 1 ? "col" : "cols"}`);
  }
  return parts.length > 0 ? parts.join(" · ") : null;
}

/** One-line assistant confirmation after loading a table: `"Loaded StudentPerformanceFactors · 6,607 rows · 20 cols"`. */
export function formatLoadedConfirmation(source: Pick<ExploreSource, "dataset_name" | "rows" | "columns">): string {
  const name = source.dataset_name.trim() || "dataset";
  const dims = formatTableDimensionsLine(source);
  return dims ? `Loaded ${name} · ${dims}` : `Loaded ${name}`;
}

/** Returns all versions of a grouped dataset with the primary (latest readable) version first. */
export function allGroupVersions(group: ExploreSourceGroup): ExploreSource[] {
  return [group.primary, ...group.others];
}

/** Picks the initially selected version for a dataset row: an already-loaded version if present, else `group.primary`. */
export function resolveInitialGroupVersionId(group: ExploreSourceGroup, loadedVersionIds: readonly string[]): string {
  const loadedSet = new Set(loadedVersionIds);
  const loaded = allGroupVersions(group).find((version) => loadedSet.has(version.version_id));
  return loaded ? loaded.version_id : group.primary.version_id;
}

/** True when the session has already reached the 5-table limit. */
export function isTableLimitReached(loadedVersionIds: readonly string[]): boolean {
  return loadedVersionIds.length >= MAX_EXPLORE_SOURCES;
}

const PREVIEW_REDACTED = "[REDACTED]";
const PREVIEW_INT = /^-?\d+$/;
const PREVIEW_FLOAT = /^-?\d+(\.\d+)?$/;
const PREVIEW_BOOL = /^(true|false)$/i;
const PREVIEW_ISO_DATE = /^\d{4}-\d{2}-\d{2}(?:[T\s]\d{2}:\d{2}(?::\d{2})?)?/;

/** Infers a compact column type mark (`#`, `1.2`, `T/F`, `date`, `Abc`) from masked CSV preview cell strings. */
export function inferPreviewColumnMark(rows: readonly (readonly string[])[], colIndex: number): ColumnMark {
  const values: string[] = [];
  for (const row of rows) {
    const raw = row[colIndex];
    if (raw === undefined || raw === null) continue;
    const trimmed = raw.trim();
    if (!trimmed || trimmed === PREVIEW_REDACTED) continue;
    const lower = trimmed.toLowerCase();
    if (lower === "na" || lower === "n/a" || lower === "nan" || lower === "null" || lower === "none") continue;
    values.push(trimmed);
  }
  if (values.length === 0) return "Abc";
  if (values.every((v) => PREVIEW_BOOL.test(v))) return "T/F";
  if (values.every((v) => PREVIEW_INT.test(v))) return "#";
  if (values.every((v) => PREVIEW_FLOAT.test(v))) return "1.2";
  if (values.every((v) => PREVIEW_ISO_DATE.test(v) && !Number.isNaN(Date.parse(v)))) return "date";
  return "Abc";
}
