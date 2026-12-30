import type { SchemaColumn } from "@/lib/api/services/fetch-data-ask";
import type {
  ExploreReportProgressItem,
  ExploreSession,
  ExploreSessionDataTable,
  ExploreSource,
  ExploreSourceResource,
  ExploreSourceSeal,
  ExploreStep,
} from "@/lib/api/services/fetch-explore";
import type { ExploreAskScope } from "@/lib/api/services/fetch-papers";
import { workspaceLabel } from "@/lib/projects/stage-name";
import { ApiError } from "@/types/api";

import {
  type ComposerReason,
  formatColumnTypeMark,
  isNumericType,
} from "../../workspaces/_components/data-studio/studio-model";
import { axesInWords, encodedField } from "./ask-chart-spec";
import { DEFAULT_SESSION_TITLE, formatDatasetNamesTitle, resolveSessionDatasetNames } from "./explore-session-history";
import { buildStepTree, type ColumnMark, goalText, type StepNode } from "./thread-tree";

export const MIN_EXPLORE_SOURCES = 1;
export const MAX_EXPLORE_TABLES = 10;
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
  /** Number of papers submitted with this request, when known. */
  paperCount?: number;
  mode?: ExploreComposerMode;
  scope?: ExploreAskScope;
  /** Real progress events received via `POST .../ask/stream` SSE (never fabricated). */
  progress?: readonly ExploreReportProgressItem[];
  /** True once `start` or `progress` has been received from `/ask/stream`. */
  streaming?: boolean;
  /** True once the model began writing the answer over the ask stream (its text is in the draft stream). */
  drafting?: boolean;
  /** True once the analysis model began writing its code over the ask stream (in the code stream). */
  coding?: boolean;
  /** True once the detailed explanation began streaming as part of the ask (in the explanation stream). */
  explaining?: boolean;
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

export interface SessionDataTableEntry {
  key: string;
  table: ExploreSessionDataTable;
  /** Table label shown in the Data tab switcher (resource/table name inside packages, dataset name for single files). */
  label: string;
  /** Matched package resource role (`primary`, `lookup`, `stack`, `aside`) when available. */
  role: string | null;
}

export interface SessionDataGroup {
  versionId: string;
  datasetName: string;
  isPackage: boolean;
  source: ExploreSource | null;
  entries: SessionDataTableEntry[];
}

/** True when an Explore source represents a multi-resource Data Package (`layout === "package"`). */
export function isPackageExploreSource(
  source: Partial<Pick<ExploreSource, "layout" | "resources">> | null | undefined,
): boolean {
  if (!source) return false;
  return source.layout === "package";
}

/** The file preview endpoint only accepts raw files. Project permissions are checked separately. */
export function canPreviewSourceRows(
  source: Pick<ExploreSource, "source_kind" | "layout" | "readable" | "sealed_in">,
): boolean {
  return (
    source.source_kind === "raw" && source.readable && !isPackageExploreSource(source) && source.sealed_in.length === 0
  );
}

/** Returns the package's tabular resources list, or an empty array for single-file sources. */
export function getExploreSourceResources(
  source: Partial<Pick<ExploreSource, "layout" | "resources">> | null | undefined,
): readonly ExploreSourceResource[] {
  if (!isPackageExploreSource(source)) return [];
  return Array.isArray(source?.resources) ? source.resources : [];
}

/**
 * True when an Explore source is an uncombined dataset collection (including single-table collections
 * created by the new collection-first upload flow) that requires explicit `dataset_resources` selection.
 * Preserves legacy/confirmed packages whose resources have confirmed combination roles (`primary`/`lookup`/`stack`).
 */
export function isUncombinedCollectionSource(
  source:
    | Partial<Pick<ExploreSource, "layout" | "resources" | "combination_confirmed" | "combine_status">>
    | null
    | undefined,
): boolean {
  if (!isPackageExploreSource(source)) return false;
  const resources = getExploreSourceResources(source);
  if (resources.length === 0) return false;
  if (source?.combination_confirmed === false || source?.combine_status === "unconfigured") {
    return true;
  }
  if (source?.combination_confirmed === true) {
    return false;
  }
  return resources.every((res) => !res.role || res.role === "aside");
}

/**
 * Returns the sole resource name for a 1-table uncombined collection so FE can auto-select it
 * explicitly in `dataset_resources`, avoiding `409 PACKAGE_RESOURCE_REQUIRED`.
 */
export function resolveAutoSelectedCollectionResource(
  source:
    | Partial<Pick<ExploreSource, "layout" | "resources" | "combination_confirmed" | "combine_status">>
    | null
    | undefined,
): string | null {
  if (!isUncombinedCollectionSource(source)) return null;
  const resources = getExploreSourceResources(source);
  return resources.length === 1 ? (resources[0]?.name ?? null) : null;
}

/**
 * Builds the canonical `dataset_resources` map for `POST`/`PATCH /explore/sessions`:
 * - Retains existing resource selections for versions still present in `nextVersionIds`
 * - Drops selections for removed or swapped versions
 * - Applies explicit per-version overrides (`null` or empty array clears that version's entry)
 */
export function buildNextDatasetResources(
  nextVersionIds: readonly string[],
  currentResources: Readonly<Record<string, readonly string[]>> | null | undefined,
  updates?: Readonly<Record<string, readonly string[] | null>>,
): Record<string, string[]> {
  const next: Record<string, string[]> = {};
  for (const versionId of nextVersionIds) {
    if (updates && Object.hasOwn(updates, versionId)) {
      const override = updates[versionId];
      if (override && override.length > 0) {
        next[versionId] = [...override];
      }
      continue;
    }
    const existing = currentResources?.[versionId];
    if (existing && existing.length > 0) {
      next[versionId] = [...existing];
    }
  }
  return next;
}

/** True when `dataset_resources` should be included in a session POST/PATCH payload (including clearing to `{}`). */
export function shouldSendDatasetResources(
  currentResources: Readonly<Record<string, readonly string[]>> | null | undefined,
  nextResources: Readonly<Record<string, readonly string[]>>,
): boolean {
  if (Object.keys(nextResources).length > 0) return true;
  return Boolean(currentResources && Object.keys(currentResources).length > 0);
}

/**
 * Number of tables one dataset version loads into a session:
 * - Explicit `selectedResourceNames` -> selected count (typically 1 for collection resource picks)
 * - Uncombined collection (1 table per collection supported) -> 1
 * - Confirmed package -> its resource count
 * - Single-file dataset -> 1
 */
export function getExploreSourceTableCount(
  source:
    | Partial<
        Pick<ExploreSource, "layout" | "resource_count" | "resources" | "combination_confirmed" | "combine_status">
      >
    | null
    | undefined,
  selectedResourceNames?: readonly string[] | null,
): number {
  if (selectedResourceNames && selectedResourceNames.length > 0) {
    return selectedResourceNames.length;
  }
  if (isUncombinedCollectionSource(source)) {
    return 1;
  }
  const resources = getExploreSourceResources(source);
  if (resources.length > 0) return resources.length;
  if (isPackageExploreSource(source) && typeof source?.resource_count === "number" && source.resource_count > 0) {
    return source.resource_count;
  }
  return 1;
}

/** Counts total loaded tables across `versionIds`, respecting explicit `dataset_resources` and uncombined collections. */
export function countLoadedTables(
  versionIds: readonly string[],
  sources: readonly ExploreSource[] | ReadonlyMap<string, ExploreSource> = [],
  datasetResources?: Readonly<Record<string, readonly string[]>> | null,
): number {
  const byId: ReadonlyMap<string, ExploreSource> = Array.isArray(sources)
    ? new Map(sources.map((source) => [source.version_id, source]))
    : (sources as ReadonlyMap<string, ExploreSource>);
  let total = 0;
  for (const id of versionIds) {
    total += getExploreSourceTableCount(byId.get(id), datasetResources?.[id]);
  }
  return total;
}

/** Formats `"Package · N files"` (or `"Package"` when count is 0) for package source badges and labels. */
export function formatPackageFilesLabel(count: number | null | undefined): string {
  if (typeof count === "number" && Number.isFinite(count) && count > 0) {
    return `Package · ${numberFormat.format(count)} ${count === 1 ? "file" : "files"}`;
  }
  return "Package";
}

/** Formats a backend unreadable `reason` code into plain English copy. */
export function formatSourceUnreadableReason(reason: string | null | undefined): string {
  switch (reason) {
    case "DATASET_FILE_MISSING":
      return "Dataset file is missing from storage. Upload it again.";
    case "PACKAGE_FILE_MISSING":
    case "RESOURCE_FILE_MISSING":
      return "One or more files in this Data Package are missing from storage. Upload it again.";
    case "PLATFORM_STORAGE_REQUIRED":
      return "Only platform-stored dataset versions can be explored.";
    case "PARENT_UNREADABLE":
      return "Source version could not be read.";
    case "PACKAGE_SEALED_UNSUPPORTED":
      return "Sealed Data Packages cannot be explored yet. Choose an unsealed version or a single-table dataset.";
    case "TOO_MANY_TABLES":
      return `A session can hold at most ${MAX_EXPLORE_TABLES} tables. Remove a dataset or package to add this one.`;
    case "PACKAGE_NO_TABLE":
      return "This Data Package has no readable tables.";
    default: {
      const trimmed = reason?.trim();
      return trimmed && trimmed.length > 0 ? trimmed : "This dataset version cannot be read.";
    }
  }
}

/** True when the backend marked a source unreadable via `readable: false` or a non-empty `reason`. */
export function isSourceUnreadable(
  source: Pick<ExploreSource, "readable"> & Partial<Pick<ExploreSource, "reason">>,
): boolean {
  if (!source.readable) return true;
  return Boolean(source.reason?.trim());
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
      badge: `Sealed in ${workspaceLabel("data", workspace.workspace_name)}`,
      explanation: `Only its exploration rows are read, and each answer is recorded as a look in ${workspaceLabel("data", workspace.workspace_name)}.`,
    };
  }
  const names = seals.map((item) => workspaceLabel("data", item.workspace_name)).join(", ");
  return {
    kind: "sealed_several",
    workspaces: seals,
    badge: `Sealed in ${seals.length} workspaces`,
    explanation: `Sealed in ${names}. Explore inside one of them or pick another version.`,
  };
}

/** Returns why a source cannot be explored regardless of session capacity (unreadable, reason, or multi-sealed). */
export function getSourceUnavailableReason(
  source: Pick<ExploreSource, "readable" | "sealed_in"> & Partial<Pick<ExploreSource, "reason">>,
): string | null {
  if (isSourceUnreadable(source)) {
    return formatSourceUnreadableReason(source.reason);
  }
  const sealInfo = getSourceSealInfo(source);
  if (sealInfo.kind === "sealed_several") {
    return sealInfo.explanation;
  }
  return null;
}

/** True when a version can legally be chosen in an Explore thread (respects `readable`, `reason`, and seal count). */
export function isSourceSelectable(
  source: Pick<ExploreSource, "readable" | "sealed_in"> & Partial<Pick<ExploreSource, "reason">>,
): boolean {
  return getSourceUnavailableReason(source) === null;
}

/**
 * Returns the reason a source cannot be checked right now, or `null` when it can be toggled.
 * Already-selected items can always be unchecked so the user can swap them out.
 */
export function getSourceDisabledReason(
  source: Pick<ExploreSource, "version_id" | "readable" | "reason" | "sealed_in"> &
    Partial<Pick<ExploreSource, "layout" | "resources" | "combination_confirmed" | "combine_status">>,
  selectedVersionIds: readonly string[],
  sources: readonly ExploreSource[] | ReadonlyMap<string, ExploreSource> = [],
  datasetResources?: Readonly<Record<string, readonly string[]>> | null,
): string | null {
  const isSelected = selectedVersionIds.includes(source.version_id);
  if (isSelected) return null;
  const unavailable = getSourceUnavailableReason(source);
  if (unavailable) {
    return unavailable;
  }
  if (!isSelected) {
    if (selectedVersionIds.length >= MAX_EXPLORE_SOURCES) {
      return `You can explore up to ${MAX_EXPLORE_SOURCES} dataset versions per session.`;
    }
    const currentTables = countLoadedTables(selectedVersionIds, sources, datasetResources);
    const sourceTables = getExploreSourceTableCount(source, datasetResources?.[source.version_id]);
    if (currentTables >= MAX_EXPLORE_TABLES) {
      return `You can explore up to ${MAX_EXPLORE_TABLES} tables per session.`;
    }
    if (currentTables + sourceTables > MAX_EXPLORE_TABLES) {
      const remaining = MAX_EXPLORE_TABLES - currentTables;
      return `Adding ${sourceTables} tables exceeds the limit of ${MAX_EXPLORE_TABLES} tables per session (${remaining} ${remaining === 1 ? "slot" : "slots"} left).`;
    }
  }
  return null;
}

/** Pure toggle for source version selection, enforcing unreadability, reason, multi-seal, and 10-table cap. */
export function toggleSourceSelection(
  selectedVersionIds: readonly string[],
  source: Pick<ExploreSource, "version_id" | "readable" | "reason" | "sealed_in"> &
    Partial<Pick<ExploreSource, "layout" | "resources" | "combination_confirmed" | "combine_status">>,
  sources: readonly ExploreSource[] | ReadonlyMap<string, ExploreSource> = [],
  datasetResources?: Readonly<Record<string, readonly string[]>> | null,
): string[] {
  if (selectedVersionIds.includes(source.version_id)) {
    return selectedVersionIds.filter((id) => id !== source.version_id);
  }
  if (getSourceDisabledReason(source, selectedVersionIds, sources, datasetResources) !== null) {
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

function sourceResourcesMatchNeedle(source: ExploreSource, needle: string): boolean {
  if (!isPackageExploreSource(source)) return false;
  if ("package".includes(needle)) return true;
  return getExploreSourceResources(source).some(
    (resource) =>
      resource.name.toLowerCase().includes(needle) ||
      (typeof resource.role === "string" && resource.role.toLowerCase().includes(needle)),
  );
}

function sourceMatchesNeedle(source: ExploreSource, needle: string): boolean {
  if (source.dataset_name.toLowerCase().includes(needle)) return true;
  if (source.version_label.toLowerCase().includes(needle)) return true;
  if (source.source_kind.toLowerCase().includes(needle)) return true;
  if (sourceResourcesMatchNeedle(source, needle)) return true;
  return source.sealed_in.some((seal) => seal.workspace_name.toLowerCase().includes(needle));
}

function sourceDetailMatchesNeedle(source: ExploreSource, needle: string): boolean {
  if (source.version_label.toLowerCase().includes(needle)) return true;
  if (source.source_kind.toLowerCase().includes(needle)) return true;
  if (sourceResourcesMatchNeedle(source, needle)) return true;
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
    const selectableIndex = versions.findIndex((item) => isSourceSelectable(item));
    const readableIndex =
      selectableIndex >= 0 ? selectableIndex : versions.findIndex((item) => !isSourceUnreadable(item));
    const chosenIndex = readableIndex >= 0 ? readableIndex : 0;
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

/** Validates whether a chosen set of version IDs can be saved on a thread (1–10 tables across selectable versions). */
export function canSaveSourceSelection(
  selectedVersionIds: readonly string[],
  sources: readonly ExploreSource[],
): { ok: boolean; reason: string | null } {
  if (selectedVersionIds.length < MIN_EXPLORE_SOURCES) {
    return { ok: false, reason: "Select at least 1 dataset version." };
  }
  if (selectedVersionIds.length > MAX_EXPLORE_SOURCES) {
    return { ok: false, reason: `Select at most ${MAX_EXPLORE_SOURCES} dataset versions per session.` };
  }
  const byId = new Map(sources.map((source) => [source.version_id, source]));
  for (const id of selectedVersionIds) {
    const source = byId.get(id);
    if (!source) {
      return { ok: false, reason: "One of the selected versions is no longer available." };
    }
    const unavailable = getSourceUnavailableReason(source);
    if (unavailable) {
      return { ok: false, reason: unavailable };
    }
  }
  if (countLoadedTables(selectedVersionIds, byId) > MAX_EXPLORE_TABLES) {
    return { ok: false, reason: `Select at most ${MAX_EXPLORE_TABLES} tables per session.` };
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
  sources: readonly (Pick<ExploreSource, "dataset_name"> & Partial<Pick<ExploreSource, "layout" | "resources">>)[],
  selectedStepTitle: string | null,
): string {
  if (selectedStepTitle) return selectedStepTitle;
  if (sources.length === 0) return "No datasets selected";
  if (sources.length === 1) {
    const first = sources[0];
    const name = first.dataset_name.trim() || "1 dataset";
    if (isPackageExploreSource(first)) {
      const count = getExploreSourceTableCount(first);
      return `${name} · ${count} ${count === 1 ? "table" : "tables"}`;
    }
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
        "Summarize all columns and row counts",
        "Check which columns have missing values",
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
            text: "Explore key patterns and distributions across columns",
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

const UNITS = new Set(["ms", "kg", "mg", "cm", "mm", "km", "usd", "bpm", "hz"]);

/**
 * A title with the columns in it as a reader says them: the name the answer gave the column, else its words
 * ("reaction_ms by office" is "Reaction (ms) by office").
 */
export function readableTitle(title: string, goal?: unknown): string {
  const given = goal && typeof goal === "object" ? (goal as Record<string, unknown>).field_display_names : null;
  const names: Record<string, unknown> = given && typeof given === "object" ? { ...given } : {};
  // a unit in the middle of a question breaks its sentence: the axis and the table say it
  const question = title.trim().endsWith("?");
  const said = title.replace(/\b[A-Za-z][A-Za-z0-9]*(?:_[A-Za-z0-9]+)+\b/g, (code) => {
    const name = names[code];
    if (typeof name === "string" && name.trim()) {
      // "Reaction time" inside a sentence; "BMI" keeps its capitals
      const plain = question ? name.replace(/\s*\([^)]*\)/g, "").trim() || name : name.replace(/;[^)]*\)/, ")");
      return /^[A-Z][a-z]/.test(plain) ? plain.charAt(0).toLowerCase() + plain.slice(1) : plain;
    }
    const words = code.split("_");
    const unit = words.length > 1 && UNITS.has(words[words.length - 1].toLowerCase()) ? words.pop() : null;
    return `${words.join(" ")}${unit && !question ? ` (${unit})` : ""}`;
  });
  return said === title ? title : said.charAt(0).toUpperCase() + said.slice(1);
}

const MAX_TITLE = 52;
const clip = (text: string): string => (text.length > MAX_TITLE ? `${text.slice(0, MAX_TITLE - 1)}…` : text);

/**
 * The result's own name for tabs, rail nodes and the composer chip: a title from the refined goal or the chart, else
 * what the chart shows ("avg by cls"), else the table's columns.
 */
export function stepTitle(
  step: Pick<ExploreStep, "refined_goal" | "chart" | "columns"> &
    Partial<Pick<ExploreStep, "kind" | "report" | "question" | "rows">>,
): string {
  if (step.kind === "paper_answer") {
    if (step.question?.trim()) return clip(step.question.trim());
    return "Paper answer";
  }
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
      if (typeof value === "string" && value.trim()) return clip(readableTitle(value.trim(), goal));
    }
  }
  const chartTitle = step.chart?.config?.title;
  if (typeof chartTitle === "string" && chartTitle.trim()) return clip(readableTitle(chartTitle.trim(), goal));
  const x = encodedField(step.chart?.encodings?.x);
  // A box plot summed up by the server names its middle values on y; what it measures is in its config.
  const measure = step.chart?.config?.measure;
  const y = typeof measure === "string" ? measure : encodedField(step.chart?.encodings?.y);
  if (x && y) return clip(readableTitle(axesInWords(x, y, step.rows), goal));
  if (step.columns.length > 0) {
    const shown = step.columns.slice(0, 3).join(", ");
    return clip(readableTitle(`Table · ${shown}${step.columns.length > 3 ? "…" : ""}`, goal));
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
  scope?: ExploreAskScope;
  selectedPaperCount?: number;
  readyPaperCount?: number;
  papersUnavailable?: boolean;
}): ComposerReason | null {
  if (!input.canAsk) {
    return { text: "You have read-only access and cannot ask questions.", tone: "muted" };
  }
  if (input.scope === "auto") {
    const hasData = input.selectedCount > 0;
    const hasReadyPapers = (input.readyPaperCount ?? 0) > 0 && !input.papersUnavailable;
    if (!hasData && (input.selectedPaperCount ?? 0) === 0) {
      return { text: "Add a dataset or document first, then ask your question.", tone: "muted" };
    }
    if (!hasData && !hasReadyPapers) {
      if (input.papersUnavailable) {
        return { text: "Document search is not available on this server.", tone: "error" };
      }
      return { text: "Wait for a selected document to finish indexing before asking.", tone: "muted" };
    }
    if (hasData && !hasReadyPapers) {
      if (input.formulatorUnavailable) {
        return { text: "Data Formulator is not available on this server.", tone: "error" };
      }
      if (input.hasMultiSealedSelected) {
        return { text: "Remove versions sealed in several workspaces to ask.", tone: "error" };
      }
      if (input.hasUnreadableSelected) {
        return { text: "Remove or re-upload unreadable dataset versions to ask.", tone: "error" };
      }
    }
    if (input.formulatorUnavailable && input.papersUnavailable) {
      return { text: "Explore is not available on this server right now.", tone: "error" };
    }
    return null;
  }
  if (input.scope === "papers") {
    if (input.papersUnavailable) {
      return { text: "Document search is not available on this server.", tone: "error" };
    }
    if ((input.selectedPaperCount ?? 0) === 0) {
      return { text: "Add a document with “Sources”, then ask about it.", tone: "muted" };
    }
    if ((input.readyPaperCount ?? 0) === 0) {
      return { text: "Wait for a selected document to finish indexing before asking.", tone: "muted" };
    }
    return null;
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

/**
 * Display title for a session: its server title as-is (including legacy titles if present),
 * else its first question (defensive fallback when title is empty), else attached dataset name(s),
 * else `"New analysis"`. Never synthesizes `"Session N"`.
 */
export function sessionLabel(
  session:
    | (Pick<ExploreSession, "title" | "first_question"> &
        Partial<Pick<ExploreSession, "dataset_names" | "dataset_version_ids">>)
    | null
    | undefined,
  fallbackFirstQuestion?: string | null,
  fallbackDatasetNames?: readonly string[] | null,
): string {
  const title = session?.title.trim();
  if (title) return title;
  const firstQuestion = session?.first_question?.trim() || fallbackFirstQuestion?.trim();
  if (firstQuestion) return firstQuestion;
  const datasetTitle = formatDatasetNamesTitle(
    session?.dataset_names && session.dataset_names.length > 0 ? session.dataset_names : fallbackDatasetNames,
  );
  if (datasetTitle) return datasetTitle;
  return DEFAULT_SESSION_TITLE;
}

/**
 * Tooltip / summary text pairing session title and its compact 24-hour timestamp:
 * `"New analysis · 17:19 9 Dec"` (or `"<title> · 17:19 9 Dec"`).
 */
export function formatSessionHeaderLabel(
  session:
    | (Pick<ExploreSession, "title" | "first_question" | "created_at"> &
        Partial<Pick<ExploreSession, "dataset_names" | "dataset_version_ids">>)
    | null
    | undefined,
  fallbackCreatedAt?: string | null,
  timeZone?: string,
  fallbackFirstQuestion?: string | null,
  fallbackDatasetNames?: readonly string[] | null,
): string {
  const title = sessionLabel(session, fallbackFirstQuestion, fallbackDatasetNames);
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

type SessionUse = Pick<ExploreSession, "id" | "step_count">;

/** The analysis Explore opens on: the one open last time, else the latest that has a question, else the latest. */
export function openingSession(sessions: readonly SessionUse[], last: string | null): string | null {
  const found = sessions.find((s) => s.id === last) ?? sessions.find((s) => s.step_count > 0) ?? sessions[0];
  return found?.id ?? null;
}

/** The analyses worth going back to: one nothing was asked in is listed only while it is open. */
export function usedSessions<T extends SessionUse>(sessions: readonly T[], openId: string | null): T[] {
  return sessions.filter((s) => s.step_count > 0 || s.id === openId);
}

/**
 * An analysis this person started and never used, opened again rather than making one more: one without sources, or
 * the one that holds only the given document.
 */
export function blankSession(
  sessions: readonly ExploreSession[],
  userId: string,
  paperId?: string,
): ExploreSession | undefined {
  return sessions.find((s) => {
    const papers = s.paper_file_ids ?? [];
    return (
      s.created_by === userId &&
      s.step_count === 0 &&
      s.dataset_version_ids.length === 0 &&
      (paperId ? papers.length === 1 && papers[0] === paperId : papers.length === 0)
    );
  });
}

/** Filters sessions by title, first question, or dataset names (including lookup via `sourcesByVersion`). */
export function filterExploreSessions<
  T extends Pick<ExploreSession, "title" | "first_question"> &
    Partial<Pick<ExploreSession, "dataset_names" | "dataset_version_ids">>,
>(
  sessions: readonly T[],
  query: string,
  sourcesByVersion?: ReadonlyMap<string, Pick<ExploreSource, "dataset_name">>,
): T[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return [...sessions];
  return sessions.filter((session) => {
    const datasetNames = resolveSessionDatasetNames(session, sourcesByVersion);
    const label = sessionLabel(session, null, datasetNames).toLowerCase();
    if (label.includes(needle)) return true;
    const firstQ = session.first_question?.trim().toLowerCase();
    if (firstQ?.includes(needle)) return true;
    return datasetNames.some((name) => name.toLowerCase().includes(needle));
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

/** One-line assistant confirmation after loading a table or package. */
export function formatLoadedConfirmation(
  source: Pick<ExploreSource, "dataset_name" | "rows" | "columns"> &
    Partial<Pick<ExploreSource, "layout" | "resources">>,
): string {
  const name = source.dataset_name.trim() || "dataset";
  if (isPackageExploreSource(source)) {
    const count = getExploreSourceResources(source).length;
    return `Loaded ${name} · ${formatPackageFilesLabel(count)}`;
  }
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

/** True when the session has already reached the 10-table limit. */
export function isTableLimitReached(
  loadedVersionIds: readonly string[],
  sources: readonly ExploreSource[] | ReadonlyMap<string, ExploreSource> = [],
): boolean {
  return countLoadedTables(loadedVersionIds, sources) >= MAX_EXPLORE_TABLES;
}

/** Stable selection key for a table returned by `GET /sessions/{id}/data` (unique even when a package has multiple tables). */
export function sessionDataTableKey(
  table: Pick<ExploreSessionDataTable, "dataset_version_id" | "table" | "resource_name">,
  indexWithinVersion = 0,
): string {
  const sub = table.resource_name?.trim() || table.table.trim();
  return sub ? `${table.dataset_version_id}::${sub}` : `${table.dataset_version_id}::${indexWithinVersion}`;
}

function findResourceRoleForTable(
  table: Pick<ExploreSessionDataTable, "resource_name" | "table" | "role">,
  source: ExploreSource | null,
): string | null {
  if (typeof table.role === "string" && table.role.trim()) {
    return table.role.trim();
  }
  const resources = getExploreSourceResources(source);
  if (resources.length === 0) return null;
  const candidates = [table.resource_name?.trim(), table.table.trim()].filter((v): v is string => Boolean(v));
  for (const candidate of candidates) {
    const exact = resources.find((res) => res.name === candidate);
    if (exact?.role) return exact.role;
    const lower = candidate.toLowerCase();
    const ci = resources.find(
      (res) => res.name.toLowerCase() === lower || res.name.toLowerCase().replace(/\.[^.]+$/, "") === lower,
    );
    if (ci?.role) return ci.role;
    const suffix = resources.find((res) => {
      const stem = res.name.toLowerCase().replace(/\.[^.]+$/, "");
      return lower.endsWith(`_${stem}`) || lower.endsWith(`__${stem}`);
    });
    if (suffix?.role) return suffix.role;
  }
  return null;
}

/**
 * Groups `GET /sessions/{id}/data` tables by `dataset_version_id` in appearance order so
 * Data Package versions render their resource tables together under the package heading.
 */
export function groupSessionDataTables(
  tables: readonly ExploreSessionDataTable[],
  sourcesByVersion: ReadonlyMap<string, ExploreSource>,
): SessionDataGroup[] {
  const byVersion = new Map<string, ExploreSessionDataTable[]>();
  for (const table of tables) {
    const list = byVersion.get(table.dataset_version_id);
    if (list) list.push(table);
    else byVersion.set(table.dataset_version_id, [table]);
  }

  const groups: SessionDataGroup[] = [];
  for (const [versionId, groupTables] of byVersion) {
    const source = sourcesByVersion.get(versionId) ?? null;
    const isPackage = isPackageExploreSource(source) || groupTables.length > 1;
    const first = groupTables[0];
    const datasetName = source?.dataset_name?.trim() || first.dataset_name?.trim() || first.table?.trim() || "Dataset";
    const usedKeys = new Set<string>();

    const entries: SessionDataTableEntry[] = groupTables.map((table, idx) => {
      let key = sessionDataTableKey(table, idx);
      if (usedKeys.has(key)) {
        key = `${key}::${idx}`;
      }
      usedKeys.add(key);

      const label = isPackage
        ? table.resource_name?.trim() || table.table?.trim() || table.dataset_name?.trim() || `Table ${idx + 1}`
        : table.dataset_name?.trim() || source?.dataset_name?.trim() || table.table?.trim() || "Table";

      return {
        key,
        table,
        label,
        role: isPackage ? findResourceRoleForTable(table, source) : null,
      };
    });

    groups.push({
      versionId,
      datasetName,
      isPackage,
      source,
      entries,
    });
  }

  return groups;
}

/** Resolves the active Data tab table entry from a selection key (either an entry key or a raw `dataset_version_id`). */
export function findActiveSessionDataEntry(
  groups: readonly SessionDataGroup[],
  selectedKey: string | null,
): { group: SessionDataGroup; entry: SessionDataTableEntry } | null {
  if (groups.length === 0) return null;
  if (selectedKey) {
    for (const group of groups) {
      const exact = group.entries.find((entry) => entry.key === selectedKey);
      if (exact) return { group, entry: exact };
    }
    for (const group of groups) {
      if (group.versionId === selectedKey && group.entries.length > 0) {
        return { group, entry: group.entries[0] };
      }
    }
  }
  const firstGroup = groups.find((group) => group.entries.length > 0);
  return firstGroup ? { group: firstGroup, entry: firstGroup.entries[0] } : null;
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

const MAX_LOAD_CONFIRMATIONS = 2;

/** Deduplicates a transient load confirmation by key/text so repeated toggles never stack duplicate lines. */
export function upsertLoadConfirmation<T extends { id: string; text: string }>(prev: readonly T[], next: T): T[] {
  const filtered = prev.filter((item) => item.id !== next.id && item.text !== next.text);
  return [...filtered, next].slice(-MAX_LOAD_CONFIRMATIONS);
}

/** Removes a source's transient load confirmation immediately when the source is deselected. */
export function removeLoadConfirmation<T extends { id: string; text: string }>(prev: readonly T[], id: string): T[] {
  return prev.filter((item) => item.id !== id);
}
