import type {
  CardsResponse,
  ColumnMeaningItem,
  CoverageCard,
  DictionaryResponse,
  FindingCard,
  FindingItem,
  HandedConstraint,
  VersionSchema,
} from "@/lib/api/services/dsw";
import { ApiError } from "@/types/api";

import {
  datasetDetailHref,
  datasetsListHref,
  describeStudioError,
  type StudioInlineError,
} from "../../data-studio-errors";

export const EXCLUDED_SURVEY_KINDS = new Set([
  "clear",
  "skipped",
  "outcome_profile",
  "noise_reference",
  "outcome_association",
  "leakage_signal",
  "leakage_reference",
]);

export const RELATION_FINDING_KINDS = new Set([
  "linear_combination",
  "co_missing",
  "little_mcar",
  "cluster_icc",
  "cross_rules",
  "repeated_configuration",
]);

export const STRUCTURAL_FINDING_KINDS = new Set([
  "key_candidate",
  "unit_candidate",
  "repeated_configuration",
  "exact_duplicates",
  "drift",
  "change_points",
  "time_grid",
  "unit_time_order",
  "attrition",
  "unit_attributes",
  "mcd",
  "isolation_forest",
  "careless",
  "invalid_weights",
  "weights",
  "scale_spread",
]);

export const STRUCTURAL_CONSTRAINT_KINDS = new Set([
  "keep_row_order",
  "split_by_group",
  "time_index",
  "weights",
  "survey_design",
]);

export interface SurveyFindingEntry {
  finding: FindingItem;
  card: FindingCard | null;
  kindLabel: string;
  keyMetric: string | null;
}

export interface ColumnProfileRow {
  name: string;
  schemaType: string | null;
  isOutcome: boolean;
  role: string | null;
  roleConfirmed: boolean;
  meaning: ColumnMeaningItem | null;
  /** Observed distinct/unit count when reported by a check (never fabricated). */
  distinctReported: string | null;
  /** Observed missing / disguised-missing / zero-share signal when reported by a check. */
  missingSignal: string | null;
  flags: SurveyFindingEntry[];
  clearCount: number;
  skippedCount: number;
}

export interface SurveySummary {
  totalColumns: number;
  flaggedColumns: number;
  preOutcomeFindings: number;
  structuralCount: number;
  relationCount: number;
  clearChecks: number;
  skippedChecks: number;
  outcomeFindingsWithheld: number;
  coverageChecked: number;
  coverageTotal: number;
  coverageUnchecked: number;
}

const FINDING_KIND_LABELS: Record<string, string> = {
  missing_word: "Disguised missing text",
  end_code: "Sentinel end code",
  zero_at_end: "Boundary zero code",
  zero_inflation: "Zero inflation",
  floor_ceiling: "Floor / ceiling spike",
  rounding: "Digit rounding",
  rare_event: "Rare binary level",
  sparse_levels: "Sparse categories",
  mixed_types: "Mixed types",
  extreme_values: "Extreme values",
  structured_text_candidate: "Structured text",
  key_candidate: "Unique key candidate",
  unit_candidate: "Repeated unit candidate",
  repeated_configuration: "Repeated configuration",
  exact_duplicates: "Exact duplicate rows",
  drift: "Row-order drift",
  change_points: "Change points",
  linear_combination: "Collinearity",
  cluster_icc: "Group clustering (ICC)",
  co_missing: "Co-missing columns",
  little_mcar: "Non-random missingness (MCAR)",
  cross_rules: "Cross-column rule violation",
  mcd: "Multivariate outliers (MCD)",
  isolation_forest: "Multivariate outliers (IForest)",
  careless: "Careless responding",
  time_grid: "Time grid / gaps",
  unit_time_order: "Unit time ordering",
  attrition: "Unit attrition",
  unit_attribute_varies: "Varying unit attribute",
  invalid_weights: "Invalid survey weights",
  weights: "Survey weights",
  scale_spread: "Scale spread",
  out_of_range: "Out of range",
};

const numFmt = new Intl.NumberFormat("en-US");

export function formatFindingKind(kind: string): string {
  if (kind in FINDING_KIND_LABELS) return FINDING_KIND_LABELS[kind];
  return kind.replace(/_/g, " ").replace(/^\w/, (ch) => ch.toUpperCase());
}

export function formatPercent(value: unknown): string | null {
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  return `${(value * 100).toFixed(1)}%`;
}

export function formatMetricNumber(value: unknown, digits = 2): string | null {
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  if (Number.isInteger(value)) return numFmt.format(value);
  return value.toFixed(digits);
}

function asNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

/** Extracts a concise numeric summary from a finding's counts & statistics (column/table level only). */
export function extractFindingKeyMetric(finding: FindingItem): string | null {
  const { kind, counts, statistics } = finding;

  if (kind === "missing_word") {
    const levels = counts.levels;
    if (levels && typeof levels === "object" && !Array.isArray(levels)) {
      const entries = Object.entries(levels as Record<string, unknown>);
      const total = entries.reduce((sum, [, v]) => sum + (asNumber(v) ?? 0), 0);
      if (total > 0) {
        return `${numFmt.format(total)} cells across ${entries.length} token${entries.length === 1 ? "" : "s"}`;
      }
    }
  }

  if (kind === "end_code" || kind === "zero_at_end") {
    const nRows = asNumber(counts.n_rows);
    const val = statistics.value;
    if (nRows !== null) {
      return val !== undefined ? `value ${String(val)} · ${numFmt.format(nRows)} rows` : `${numFmt.format(nRows)} rows`;
    }
  }

  if (kind === "zero_inflation") {
    const share = formatPercent(statistics.value);
    const nZero = asNumber(counts.n_zero);
    if (share && nZero !== null) return `${share} zero (${numFmt.format(nZero)} rows)`;
    if (share) return `${share} zero`;
  }

  if (kind === "floor_ceiling") {
    const share = formatPercent(statistics.value);
    const nEnd = asNumber(counts.n_at_end);
    if (share && nEnd !== null) return `${share} at bound (${numFmt.format(nEnd)} rows)`;
    if (share) return `${share} at bound`;
  }

  if (kind === "sparse_levels") {
    const nSparse = asNumber(counts.n_sparse);
    const nLevels = asNumber(counts.n_levels);
    if (nSparse !== null && nLevels !== null) {
      return `${numFmt.format(nSparse)} / ${numFmt.format(nLevels)} levels sparse`;
    }
  }

  if (kind === "rare_event") {
    const share = formatPercent(statistics.value);
    const nMinor = asNumber(counts.n_minor);
    if (share && nMinor !== null) return `${share} minority (${numFmt.format(nMinor)} rows)`;
  }

  if (kind === "mixed_types") {
    const share = formatPercent(statistics.value);
    const nMinor = asNumber(counts.n_minority);
    if (share && nMinor !== null) return `${share} mixed (${numFmt.format(nMinor)} rows)`;
  }

  if (kind === "extreme_values") {
    const nBeyond = asNumber(counts.n_beyond);
    if (nBeyond !== null) return `${numFmt.format(nBeyond)} beyond bounds`;
  }

  if (kind === "rounding") {
    const whipple = formatMetricNumber(statistics.value, 2);
    if (whipple) return `Whipple ${whipple}`;
  }

  if (kind === "drift") {
    const ks = formatMetricNumber(statistics.value, 2);
    if (ks) return `KS ${ks}`;
  }

  if (kind === "linear_combination") {
    const vif = formatMetricNumber(statistics.value, 1);
    if (vif) return `VIF ${vif}`;
  }

  if (kind === "cluster_icc") {
    const icc = formatMetricNumber(statistics.value, 2);
    const units = asNumber(counts.n_units);
    if (icc && units !== null) return `ICC ${icc} · ${numFmt.format(units)} groups`;
    if (icc) return `ICC ${icc}`;
  }

  if (kind === "little_mcar") {
    const p = asNumber(statistics.p_value ?? statistics.value);
    if (p !== null) return p < 0.001 ? "p < 0.001" : `p = ${p.toFixed(3)}`;
  }

  if (kind === "cross_rules") {
    const violations = asNumber(counts.n_violations);
    const rows = asNumber(counts.n_rows);
    if (violations !== null && rows !== null) {
      return `${numFmt.format(violations)} / ${numFmt.format(rows)} violations`;
    }
  }

  if (kind === "exact_duplicates") {
    const dupes = asNumber(counts.n_duplicates);
    if (dupes !== null) return `${numFmt.format(dupes)} duplicate rows`;
  }

  if (kind === "unit_candidate") {
    const nUnits = asNumber(counts.n_units);
    const nRows = asNumber(counts.n_rows);
    const icc = formatMetricNumber(statistics.icc_median, 2);
    if (nUnits !== null && nRows !== null) {
      return `${numFmt.format(nUnits)} units / ${numFmt.format(nRows)} rows${icc ? ` · ICC ${icc}` : ""}`;
    }
  }

  if (kind === "key_candidate") {
    const nRows = asNumber(counts.n_rows);
    if (nRows !== null) return `Unique on all ${numFmt.format(nRows)} rows`;
  }

  if (kind === "repeated_configuration") {
    const configs = asNumber(counts.n_configurations);
    const repeatedRows = asNumber(counts.n_rows_in_repeated);
    if (configs !== null && repeatedRows !== null) {
      return `${numFmt.format(configs)} configs · ${numFmt.format(repeatedRows)} rows repeated`;
    }
  }

  const genericRows = asNumber(counts.n_rows ?? counts.n ?? counts.n_flagged);
  if (genericRows !== null && genericRows > 0) return `${numFmt.format(genericRows)} rows`;
  const genericVal = formatMetricNumber(statistics.value, 2);
  if (genericVal) return `stat ${genericVal}`;
  return null;
}

export function isSurveyActiveFinding(finding: FindingItem): boolean {
  return !finding.reads_outcome && finding.source !== "rejected" && !EXCLUDED_SURVEY_KINDS.has(finding.kind);
}

function toSurveyEntry(finding: FindingItem, cardById: Map<string, FindingCard>): SurveyFindingEntry {
  return {
    finding,
    card: cardById.get(finding.id) ?? null,
    kindLabel: formatFindingKind(finding.kind),
    keyMetric: extractFindingKeyMetric(finding),
  };
}

/**
 * Extracts distinct-count information for a column only when explicitly reported by a finding
 * (e.g. `sparse_levels.counts.n_levels`, `unit_candidate.counts.n_units`, `key_candidate.counts.n_rows`).
 */
function deriveDistinctSignal(flags: SurveyFindingEntry[]): string | null {
  for (const { finding } of flags) {
    if (finding.kind === "key_candidate") {
      const nRows = asNumber(finding.counts.n_rows);
      return nRows !== null ? `${numFmt.format(nRows)} (100% unique)` : "100% unique";
    }
    if (finding.kind === "unit_candidate") {
      const nUnits = asNumber(finding.counts.n_units);
      if (nUnits !== null) return `${numFmt.format(nUnits)} units`;
    }
    if (finding.kind === "sparse_levels") {
      const nLevels = asNumber(finding.counts.n_levels);
      if (nLevels !== null) return `${numFmt.format(nLevels)} levels`;
    }
    if (finding.kind === "rare_event") {
      return "2 levels (binary)";
    }
  }
  return null;
}

/**
 * Extracts missingness / sentinel / zero-share signal for a column from backend findings
 * (never fabricates a percentage when not reported).
 */
function deriveMissingSignal(flags: SurveyFindingEntry[]): string | null {
  const parts: string[] = [];
  for (const { finding } of flags) {
    if (finding.kind === "missing_word") {
      const levels = finding.counts.levels;
      if (levels && typeof levels === "object" && !Array.isArray(levels)) {
        const total = Object.values(levels as Record<string, unknown>).reduce<number>(
          (sum, v) => sum + (asNumber(v) ?? 0),
          0,
        );
        parts.push(`${numFmt.format(total)} disguised`);
      } else {
        parts.push("Disguised missing");
      }
    } else if (finding.kind === "co_missing") {
      parts.push("Co-missing");
    } else if (finding.kind === "little_mcar") {
      parts.push("Non-MCAR");
    } else if (finding.kind === "end_code" || finding.kind === "zero_at_end") {
      const nRows = asNumber(finding.counts.n_rows);
      parts.push(nRows !== null ? `${numFmt.format(nRows)} coded` : "End code");
    } else if (finding.kind === "zero_inflation") {
      const share = formatPercent(finding.statistics.value);
      if (share) parts.push(`${share} zero`);
    }
  }
  return parts.length > 0 ? parts.slice(0, 2).join(" · ") : null;
}

export function buildColumnProfiles(params: {
  schema: VersionSchema | undefined;
  dictionary: DictionaryResponse | undefined;
  findings: FindingItem[];
  cards: CardsResponse | undefined;
  declaredOutcome: string | null;
}): ColumnProfileRow[] {
  const { schema, dictionary, findings, cards, declaredOutcome } = params;
  const meaningByCol = new Map((dictionary?.columns ?? []).map((item) => [item.column, item]));
  const cardById = new Map((cards?.findings ?? []).map((card) => [card.id, card]));

  const colNames: string[] = [];
  const schemaTypeByCol = new Map<string, string | null>();
  const seen = new Set<string>();

  for (const col of schema?.columns ?? []) {
    seen.add(col.name);
    colNames.push(col.name);
    schemaTypeByCol.set(col.name, col.type);
  }
  for (const item of dictionary?.columns ?? []) {
    if (!seen.has(item.column)) {
      seen.add(item.column);
      colNames.push(item.column);
      schemaTypeByCol.set(item.column, null);
    }
  }
  for (const finding of findings) {
    if (!isSurveyActiveFinding(finding)) continue;
    for (const col of finding.columns) {
      if (!seen.has(col)) {
        seen.add(col);
        colNames.push(col);
        schemaTypeByCol.set(col, null);
      }
    }
  }

  return colNames.map((name) => {
    const meaning = meaningByCol.get(name) ?? null;
    const isOutcome = declaredOutcome === name || meaning?.role === "outcome";
    const touching = findings.filter((f) => !f.reads_outcome && f.columns.includes(name));
    const activeFlags = touching.filter((f) => isSurveyActiveFinding(f)).map((f) => toSurveyEntry(f, cardById));
    const clearCount = touching.filter((f) => f.kind === "clear").length;
    const skippedCount = touching.filter((f) => f.kind === "skipped").length;

    return {
      name,
      schemaType: schemaTypeByCol.get(name) ?? null,
      isOutcome,
      role: meaning?.role ?? (isOutcome ? "outcome" : null),
      roleConfirmed: Boolean(meaning?.confirmed_by),
      meaning,
      distinctReported: deriveDistinctSignal(activeFlags),
      missingSignal: deriveMissingSignal(activeFlags),
      flags: activeFlags,
      clearCount,
      skippedCount,
    };
  });
}

export function selectStructuralFindings(
  findings: FindingItem[],
  cards: CardsResponse | undefined,
): SurveyFindingEntry[] {
  const cardById = new Map((cards?.findings ?? []).map((card) => [card.id, card]));
  return findings
    .filter((f) => isSurveyActiveFinding(f) && (STRUCTURAL_FINDING_KINDS.has(f.kind) || f.columns.length === 0))
    .map((f) => toSurveyEntry(f, cardById));
}

export function selectFeatureRelationFindings(
  findings: FindingItem[],
  cards: CardsResponse | undefined,
): SurveyFindingEntry[] {
  const cardById = new Map((cards?.findings ?? []).map((card) => [card.id, card]));
  return findings
    .filter(
      (f) =>
        isSurveyActiveFinding(f) &&
        (RELATION_FINDING_KINDS.has(f.kind) || (f.columns.length >= 2 && !STRUCTURAL_FINDING_KINDS.has(f.kind))),
    )
    .map((f) => toSurveyEntry(f, cardById));
}

export function selectStructuralConstraints(constraints: HandedConstraint[]): HandedConstraint[] {
  return constraints.filter((c) => STRUCTURAL_CONSTRAINT_KINDS.has(c.kind));
}

export function summarizeSurvey(params: {
  columns: ColumnProfileRow[];
  findings: FindingItem[];
  structural: SurveyFindingEntry[];
  relations: SurveyFindingEntry[];
  coverage: CoverageCard | undefined;
}): SurveySummary {
  const { columns, findings, structural, relations, coverage } = params;
  const active = findings.filter(isSurveyActiveFinding);
  const clearChecks = findings.filter((f) => f.kind === "clear" && !f.reads_outcome).length;
  const skippedChecks = findings.filter((f) => f.kind === "skipped").length;
  const outcomeFindingsWithheld = findings.filter(
    (f) => f.reads_outcome && f.source !== "rejected" && f.kind !== "clear" && f.kind !== "skipped",
  ).length;
  const entries = coverage?.entries ?? [];

  return {
    totalColumns: columns.length,
    flaggedColumns: columns.filter((col) => col.flags.length > 0).length,
    preOutcomeFindings: active.length,
    structuralCount: structural.length,
    relationCount: relations.length,
    clearChecks,
    skippedChecks,
    outcomeFindingsWithheld,
    coverageChecked: entries.filter((e) => e.state === "checked").length,
    coverageTotal: entries.length,
    coverageUnchecked: entries.filter((e) => e.state === "unchecked").length,
  };
}

export function describeSurveyError(
  error: unknown,
  context: {
    area: "checks" | "findings" | "cards" | "coverage" | "dictionary";
    projectId: string;
    datasetId?: string | null;
  },
): StudioInlineError {
  if (context.area === "checks") {
    return describeStudioError(error, {
      phase: "checks",
      projectId: context.projectId,
      datasetId: context.datasetId,
    });
  }

  const code = error instanceof ApiError ? error.code : null;
  const message =
    error instanceof Error && error.message.trim()
      ? error.message.trim()
      : "Could not load survey details. Try refreshing.";
  const datasetHref = context.datasetId
    ? datasetDetailHref(context.projectId, context.datasetId)
    : datasetsListHref(context.projectId);

  if (code === "DATASET_FILE_MISSING") {
    return {
      code,
      title: "Dataset file missing",
      message,
      actions: [
        { kind: "upload_dataset", label: "Upload dataset again", href: datasetHref },
        { kind: "choose_data", label: "Switch dataset version" },
      ],
    };
  }

  if (code === "DATA_REFUSED") {
    return {
      code,
      title: "Survey data unavailable",
      message,
      actions: [{ kind: "choose_data", label: "Load or re-run checks" }],
    };
  }

  return {
    code,
    title: "Could not load survey data",
    message,
    actions: [{ kind: "retry", label: "Try again" }],
  };
}
