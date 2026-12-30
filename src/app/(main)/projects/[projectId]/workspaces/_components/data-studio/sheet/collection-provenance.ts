import {
  cleanResourceStem,
  isDocumentationLikeResource,
  isPackageVersion,
  isTabularFormat,
  type PackageResource,
  type PackageResourceRole,
  type PackageVersionDetail,
  STACK_SOURCE_COLUMN,
} from "@/lib/api/services/dataset-package-schemas";
import type { RunDataset } from "@/lib/api/services/stage-runs";

export interface RunPlanCombinationPart {
  role: "stack" | "lookup";
  label: string;
  rows: number | null;
  key: string | null;
  matched_rows: number | null;
  unmatched_rows: number | null;
  columns_added: string[];
}

export interface RunPlanCombination {
  primary: { label: string; rows: number | null } | null;
  parts: RunPlanCombinationPart[];
  rows: number | null;
  columns: string[];
  layout: string | null;
  package_sha256: string | null;
}

export interface DswCollectionPart {
  id: string;
  resourceName: string;
  label: string;
  role: PackageResourceRole;
  roleLabel: string;
  format: string;
  bytes: number | null;
  rows: number | null;
  columnCount: number | null;
  columnNames: string[];
  key: string | null;
  matchedRows: number | null;
  unmatchedRows: number | null;
  matchRatePct: number | null;
  lowMatchRate: boolean;
  columnsAdded: string[];
  referenceNote: string | null;
  isTabular: boolean;
}

export interface DswColumnOrigin {
  partLabel: string;
  resourceName: string;
  key: string | null;
  matchedRows: number | null;
  unmatchedRows: number | null;
  matchRatePct: number | null;
  tooltip: string;
}

export interface DswHeaderProvenanceGroup {
  key: string;
  kind: "main" | "lookup";
  span: number;
  label: string | null;
  tooltip: string | null;
}

export interface DswCollectionProvenance {
  collectionName: string;
  datasetId: string | null;
  versionId: string | null;
  totalRows: number | null;
  totalColumns: number | null;
  parts: DswCollectionPart[];
  hasStackParts: boolean;
  hasLookupParts: boolean;
  stackLabels: string[];
  columnProvenance: Map<string, DswColumnOrigin>;
}

export interface StackFileComparisonRow {
  label: string;
  resourceName: string;
  isMain: boolean;
  totalRows: number | null;
  previewRowCount: number;
  missingSharePct: number | null;
  columnsWithMissing: number;
  standsOut: boolean;
}

const ROLE_LABELS: Record<PackageResourceRole, string> = {
  primary: "Main table",
  stack: "More rows",
  lookup: "Added columns",
  aside: "Reference only",
};

const LOW_MATCH_RATE_THRESHOLD = 80;

function asPositiveIntOrNull(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? Math.round(value) : null;
}

function asNonEmptyString(value: unknown): string | null {
  return typeof value === "string" && value.trim().length > 0 ? value.trim() : null;
}

function asStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === "string" && item.trim().length > 0);
}

/** Parses `run.plan.combination` (written from `logos_dataset.combine` on run start) defensively. */
export function parseRunPlanCombination(plan: Record<string, unknown> | null | undefined): RunPlanCombination | null {
  if (!plan || typeof plan !== "object") return null;
  const raw = plan.combination;
  if (!raw || typeof raw !== "object") return null;
  const rec = raw as Record<string, unknown>;

  const rawPrimary = rec.primary && typeof rec.primary === "object" ? (rec.primary as Record<string, unknown>) : null;
  const primaryLabel = asNonEmptyString(rawPrimary?.label);
  const primary = primaryLabel ? { label: primaryLabel, rows: asPositiveIntOrNull(rawPrimary?.rows) } : null;

  const parts: RunPlanCombinationPart[] = [];
  if (Array.isArray(rec.parts)) {
    for (const item of rec.parts) {
      if (!item || typeof item !== "object") continue;
      const partRec = item as Record<string, unknown>;
      const role = partRec.role === "stack" || partRec.role === "lookup" ? partRec.role : null;
      const label = asNonEmptyString(partRec.label);
      if (!role || !label) continue;
      parts.push({
        role,
        label,
        rows: asPositiveIntOrNull(partRec.rows),
        key: asNonEmptyString(partRec.key),
        matched_rows: asPositiveIntOrNull(partRec.matched_rows),
        unmatched_rows: asPositiveIntOrNull(partRec.unmatched_rows),
        columns_added: asStringArray(partRec.columns_added),
      });
    }
  }

  const layout = asNonEmptyString(rec.layout);
  const packageSha = asNonEmptyString(rec.package_sha256);
  const rows = asPositiveIntOrNull(rec.rows);
  const columns = asStringArray(rec.columns);

  if (!primary && parts.length === 0 && layout !== "package") return null;

  return {
    primary,
    parts,
    rows,
    columns,
    layout,
    package_sha256: packageSha,
  };
}

function cleanDisplayPartLabel(resource: Pick<PackageResource, "name" | "original_filename" | "path">): string {
  const raw = resource.original_filename ?? resource.path ?? resource.name;
  return raw.split(/[\\/]/).pop() ?? raw;
}

function computeMatchRatePct(matched: number | null, unmatched: number | null): number | null {
  if (matched === null || unmatched === null) return null;
  const total = matched + unmatched;
  if (total <= 0) return null;
  return Math.max(0, Math.min(100, Math.round((matched / total) * 100)));
}

function formatLookupTooltip(label: string, key: string | null, unmatchedRows: number | null): string {
  const keyPhrase = key ? ` by ${key}` : "";
  if (unmatchedRows === null) {
    return `Added from ${label}${keyPhrase}.`;
  }
  if (unmatchedRows === 0) {
    return `Added from ${label}${keyPhrase}; all rows matched.`;
  }
  const rowWord = unmatchedRows === 1 ? "row has" : "rows have";
  return `Added from ${label}${keyPhrase}; ${unmatchedRows.toLocaleString("en-US")} ${rowWord} no match.`;
}

function shortReferenceNote(
  resource: Pick<PackageResource, "name" | "original_filename" | "path" | "format" | "column_names">,
): string {
  const hint = isDocumentationLikeResource({
    name: resource.name,
    filename: resource.original_filename ?? resource.path,
    format: resource.format,
    column_names: resource.column_names,
  });
  if (hint.kind === "dictionary") return "Data dictionary — kept as reference";
  if (hint.kind === "notes") return "Notes & documentation — kept as reference";
  if (hint.kind === "non_tabular") return "Reference document — not a table";
  return "Kept alongside as reference, not combined";
}

function matchResourceForLabel(resources: readonly PackageResource[], label: string): PackageResource | undefined {
  const lower = label.toLowerCase();
  const cleanLower = cleanResourceStem(label).toLowerCase();
  return (
    resources.find((r) => r.name === label) ??
    resources.find((r) => r.name.toLowerCase() === lower) ??
    resources.find((r) => cleanDisplayPartLabel(r).toLowerCase() === lower) ??
    resources.find((r) => cleanResourceStem(r.original_filename ?? r.path ?? r.name).toLowerCase() === cleanLower)
  );
}

/**
 * Builds collection provenance for a Data Studio run from `run.datasets`, `run.plan.combination`,
 * and the fetched `PackageVersionDetail`. Returns `null` for plain single-file datasets.
 */
export function buildDswCollectionProvenance(input: {
  runDatasets?: readonly RunDataset[] | null;
  runPlan?: Record<string, unknown> | null;
  packageDetail?: PackageVersionDetail | null;
  datasetNameFallback?: string | null;
  datasetIdFallback?: string | null;
  versionIdFallback?: string | null;
  totalRowsFallback?: number | null;
  totalColumnsFallback?: number | null;
}): DswCollectionProvenance | null {
  const combination = parseRunPlanCombination(input.runPlan);
  const runPrimary =
    input.runDatasets?.find((d) => d.layout === "package") ??
    input.runDatasets?.find((d) => d.role === "primary") ??
    input.runDatasets?.[0] ??
    null;

  const isCollection =
    combination?.layout === "package" ||
    Boolean(combination?.primary) ||
    (combination?.parts.length ?? 0) > 0 ||
    runPrimary?.layout === "package" ||
    isPackageVersion(input.packageDetail);
  if (!isCollection) return null;

  const pkg = input.packageDetail ?? null;
  const resources = pkg?.resources ?? [];
  const datasetId = runPrimary?.dataset_id ?? pkg?.dataset_id ?? input.datasetIdFallback ?? null;
  const versionId = runPrimary?.version_id ?? pkg?.id ?? input.versionIdFallback ?? null;

  const rawName =
    runPrimary?.dataset_name?.trim() ||
    (input.datasetNameFallback && input.datasetNameFallback !== "datapackage.json"
      ? input.datasetNameFallback.trim()
      : null) ||
    pkg?.descriptor?.title?.trim() ||
    "Dataset collection";

  const parts: DswCollectionPart[] = [];
  const usedResourceNames = new Set<string>();

  // 1. Primary table
  const primaryLabelFromPlan = combination?.primary?.label ?? null;
  const primaryRes =
    (primaryLabelFromPlan ? matchResourceForLabel(resources, primaryLabelFromPlan) : undefined) ??
    resources.find((r) => r.role === "primary");
  if (primaryRes) usedResourceNames.add(primaryRes.name);

  if (primaryRes || primaryLabelFromPlan) {
    const label = primaryRes ? cleanDisplayPartLabel(primaryRes) : (primaryLabelFromPlan ?? "main");
    parts.push({
      id: `primary:${primaryRes?.name ?? label}`,
      resourceName: primaryRes?.name ?? primaryLabelFromPlan ?? label,
      label,
      role: "primary",
      roleLabel: ROLE_LABELS.primary,
      format: primaryRes?.format ?? "csv",
      bytes: primaryRes ? primaryRes.bytes : null,
      rows: combination?.primary?.rows ?? primaryRes?.row_count ?? null,
      columnCount: primaryRes && primaryRes.column_names.length > 0 ? primaryRes.column_names.length : null,
      columnNames: primaryRes?.column_names ?? [],
      key: null,
      matchedRows: null,
      unmatchedRows: null,
      matchRatePct: null,
      lowMatchRate: false,
      columnsAdded: [],
      referenceNote: null,
      isTabular: true,
    });
  }

  // 2. Stack and lookup parts (prefer run.plan.combination, fall back to packageDetail.combine / resources)
  const planParts = combination?.parts ?? [];
  const combineContributions = pkg?.combine?.contributions ?? [];

  if (planParts.length > 0) {
    for (const part of planParts) {
      const matchedRes = matchResourceForLabel(resources, part.label);
      if (matchedRes) usedResourceNames.add(matchedRes.name);
      const label = matchedRes ? cleanDisplayPartLabel(matchedRes) : part.label;
      const matchRatePct = part.role === "lookup" ? computeMatchRatePct(part.matched_rows, part.unmatched_rows) : null;
      parts.push({
        id: `${part.role}:${matchedRes?.name ?? part.label}`,
        resourceName: matchedRes?.name ?? part.label,
        label,
        role: part.role,
        roleLabel: ROLE_LABELS[part.role],
        format: matchedRes?.format ?? "csv",
        bytes: matchedRes ? matchedRes.bytes : null,
        rows: part.rows ?? matchedRes?.row_count ?? null,
        columnCount: matchedRes && matchedRes.column_names.length > 0 ? matchedRes.column_names.length : null,
        columnNames: matchedRes?.column_names ?? [],
        key: part.key,
        matchedRows: part.matched_rows,
        unmatchedRows: part.unmatched_rows,
        matchRatePct,
        lowMatchRate: matchRatePct !== null && matchRatePct < LOW_MATCH_RATE_THRESHOLD,
        columnsAdded: part.columns_added,
        referenceNote: null,
        isTabular: matchedRes ? isTabularFormat(matchedRes.format) : true,
      });
    }
  } else {
    for (const res of resources) {
      if (usedResourceNames.has(res.name)) continue;
      if (res.role !== "stack" && res.role !== "lookup") continue;
      usedResourceNames.add(res.name);
      const contrib = combineContributions.find((c) => c.resource === res.name);
      const matchedRows = contrib?.matched_rows ?? null;
      const unmatchedRows = contrib?.missed_rows ?? null;
      const matchRatePct = res.role === "lookup" ? computeMatchRatePct(matchedRows, unmatchedRows) : null;
      const key = res.key ?? contrib?.key ?? null;
      let columnsAdded: string[] = [];
      if (contrib?.columns_added_names && contrib.columns_added_names.length > 0) {
        columnsAdded = contrib.columns_added_names;
      } else if (res.role === "lookup" && key) {
        columnsAdded = res.column_names.filter((col) => col !== key);
      }
      parts.push({
        id: `${res.role}:${res.name}`,
        resourceName: res.name,
        label: cleanDisplayPartLabel(res),
        role: res.role,
        roleLabel: ROLE_LABELS[res.role],
        format: res.format,
        bytes: res.bytes,
        rows: res.row_count ?? (contrib?.rows_added || null),
        columnCount: res.column_names.length > 0 ? res.column_names.length : null,
        columnNames: res.column_names,
        key,
        matchedRows,
        unmatchedRows,
        matchRatePct,
        lowMatchRate: matchRatePct !== null && matchRatePct < LOW_MATCH_RATE_THRESHOLD,
        columnsAdded,
        referenceNote: null,
        isTabular: isTabularFormat(res.format),
      });
    }
  }

  // 3. Remaining resources (reference-only / aside files)
  for (const res of resources) {
    if (usedResourceNames.has(res.name)) continue;
    usedResourceNames.add(res.name);
    parts.push({
      id: `aside:${res.name}`,
      resourceName: res.name,
      label: cleanDisplayPartLabel(res),
      role: "aside",
      roleLabel: ROLE_LABELS.aside,
      format: res.format,
      bytes: res.bytes,
      rows: res.row_count,
      columnCount: res.column_names.length > 0 ? res.column_names.length : null,
      columnNames: res.column_names,
      key: null,
      matchedRows: null,
      unmatchedRows: null,
      matchRatePct: null,
      lowMatchRate: false,
      columnsAdded: [],
      referenceNote: shortReferenceNote(res),
      isTabular: isTabularFormat(res.format),
    });
  }

  // Sort strictly: primary -> stack -> lookup -> aside
  const roleRank: Record<PackageResourceRole, number> = { primary: 0, stack: 1, lookup: 2, aside: 3 };
  parts.sort((a, b) => roleRank[a.role] - roleRank[b.role]);

  // Build column provenance map for lookup-added columns only (main-table columns stay unmarked)
  const columnProvenance = new Map<string, DswColumnOrigin>();
  for (const part of parts) {
    if (part.role !== "lookup") continue;
    const tooltip = formatLookupTooltip(part.label, part.key, part.unmatchedRows);
    for (const col of part.columnsAdded) {
      if (!columnProvenance.has(col)) {
        columnProvenance.set(col, {
          partLabel: part.label,
          resourceName: part.resourceName,
          key: part.key,
          matchedRows: part.matchedRows,
          unmatchedRows: part.unmatchedRows,
          matchRatePct: part.matchRatePct,
          tooltip,
        });
      }
    }
  }

  const hasStackParts = parts.some((p) => p.role === "stack");
  const hasLookupParts = parts.some((p) => p.role === "lookup");
  const stackLabels = hasStackParts
    ? parts.filter((p) => p.role === "primary" || p.role === "stack").map((p) => p.resourceName)
    : [];

  const totalRows =
    combination?.rows ?? pkg?.combine?.total_rows ?? runPrimary?.rows ?? input.totalRowsFallback ?? null;
  const totalColumns =
    (combination && combination.columns.length > 0 ? combination.columns.length : null) ??
    pkg?.combine?.total_columns ??
    input.totalColumnsFallback ??
    null;

  return {
    collectionName: rawName,
    datasetId,
    versionId,
    totalRows,
    totalColumns,
    parts,
    hasStackParts,
    hasLookupParts,
    stackLabels,
    columnProvenance,
  };
}

/**
 * Groups consecutive header columns into provenance bands for the DSW table header:
 * main-table columns stay unlabelled (`kind: "main"`), while lookup-added columns get a
 * subtle labelled band (`"from labs.csv"`) with a tooltip explaining blanks.
 */
/** A source file named without its extension or a trailing `_dataset`: `order_items_dataset.csv` → `order_items`. */
export function shortPartName(label: string): string {
  return cleanResourceStem(label).replace(/[_-]dataset$/i, "");
}

export function buildHeaderProvenanceGroups(
  columnNames: readonly string[],
  columnProvenance: ReadonlyMap<string, DswColumnOrigin>,
): DswHeaderProvenanceGroup[] {
  const groups: DswHeaderProvenanceGroup[] = [];
  for (let i = 0; i < columnNames.length; i++) {
    const col = columnNames[i];
    const origin = columnProvenance.get(col);
    const kind = origin ? "lookup" : "main";
    const label = origin ? origin.partLabel : null;
    const tooltip = origin ? origin.tooltip : null;
    const prev = groups[groups.length - 1];
    if (prev && prev.kind === kind && prev.label === label) {
      prev.span += 1;
    } else {
      groups.push({
        key: `${kind}:${label ?? "main"}:${i}`,
        kind,
        span: 1,
        label,
        tooltip,
      });
    }
  }
  return groups;
}

const MASKED_CELLS = new Set(["[REDACTED]", "...", "\u2026"]);

function isBlankPreviewCell(value: unknown): boolean {
  if (value === null || value === undefined) return true;
  const text = String(value).trim();
  if (text.length === 0) return true;
  const lower = text.toLowerCase();
  return lower === "na" || lower === "nan" || lower === "null" || lower === "none";
}

/**
 * Computes a per-file comparison for stacked tables in Survey using `source_file` in the preview rows
 * and exact total row counts from the combination report.
 */
export function computeStackFileComparison(
  provenance: DswCollectionProvenance | null | undefined,
  columns: readonly string[],
  previewRows: readonly (readonly unknown[])[],
): StackFileComparisonRow[] {
  if (!provenance?.hasStackParts) return [];
  const sourceColIdx = columns.indexOf(STACK_SOURCE_COLUMN);
  const stackSources = provenance.parts.filter((p) => p.role === "primary" || p.role === "stack");

  const rowsBySource = new Map<string, (readonly unknown[])[]>();
  if (sourceColIdx >= 0) {
    for (const row of previewRows) {
      const val = String(row[sourceColIdx] ?? "").trim();
      if (!val) continue;
      const list = rowsBySource.get(val) ?? [];
      list.push(row);
      rowsBySource.set(val, list);
    }
  }

  const nonSourceIndices = columns
    .map((col, idx) => (col === STACK_SOURCE_COLUMN ? -1 : idx))
    .filter((idx) => idx >= 0);

  const items: StackFileComparisonRow[] = stackSources.map((part) => {
    const matchedRows =
      rowsBySource.get(part.resourceName) ??
      rowsBySource.get(part.label) ??
      rowsBySource.get(cleanResourceStem(part.label)) ??
      [];
    let totalCells = 0;
    let missingCells = 0;
    let columnsWithMissing = 0;
    if (matchedRows.length > 0 && nonSourceIndices.length > 0) {
      for (const colIdx of nonSourceIndices) {
        let colMissing = 0;
        for (const row of matchedRows) {
          const cell = row[colIdx];
          if (MASKED_CELLS.has(String(cell ?? "").trim())) continue;
          totalCells += 1;
          if (isBlankPreviewCell(cell)) {
            missingCells += 1;
            colMissing += 1;
          }
        }
        if (colMissing > 0) columnsWithMissing += 1;
      }
    }
    const missingSharePct = totalCells > 0 ? Math.round((missingCells / totalCells) * 1000) / 10 : null;
    return {
      label: part.label,
      resourceName: part.resourceName,
      isMain: part.role === "primary",
      totalRows: part.rows,
      previewRowCount: matchedRows.length,
      missingSharePct,
      columnsWithMissing,
      standsOut: false,
    };
  });

  // Flag any file whose preview missingness stands out (>= 10 percentage points above the cleanest file).
  const observedMissing = items.map((item) => item.missingSharePct).filter((val): val is number => val !== null);
  if (observedMissing.length >= 2) {
    const minMissing = Math.min(...observedMissing);
    for (const item of items) {
      if (item.missingSharePct !== null && item.missingSharePct - minMissing >= 10) {
        item.standsOut = true;
      }
    }
  }

  return items;
}
