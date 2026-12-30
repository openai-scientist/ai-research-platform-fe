import type {
  ColumnMeaningItem,
  ColumnRole,
  FindingCard,
  FindingItem,
  FindingStatus,
  HandedConstraint,
  OutcomeViewResponse,
  SealMethod,
  StepItem,
} from "@/lib/api/services/dsw";
import { NON_PROBLEM_KINDS } from "@/lib/api/services/dsw/studio-summary";

import { cellKey, isBlankCell, MAX_PREVIEW_ROWS } from "../../../../_components/dataset-sheet-utils";
import { formatFindingKind } from "../workflow/phase-4-diagnose/diagnose-model";
import type { ImpactSummary } from "../workflow/phase-5-treat/treat-model";
import type { WorkflowPhaseKey } from "../workflow/types";
import { isExploratoryLook } from "./outcome-intent";

/** What was decided about a column: the verdict of Diagnose, or that Treat already fixed the error. */
export type ColumnAnswer = FindingStatus | "cleaned";

const COLUMN_ANSWERS: Record<ColumnAnswer, string> = {
  error: "error · fix in Treat",
  cleaned: "cleaned",
  signal: "checked · not an error",
  unknown: "limitation",
};

export type SheetHeaderBandKind =
  | "status"
  | "dictionary"
  | "sparkline"
  | "diagnose"
  | "treat_diff"
  | "outcome_gate"
  | "verify_diff"
  | "handoff_roles";

export type SheetColumnClickAction =
  | "none"
  | "pick_outcome_or_role"
  | "inspect_column"
  | "focus_finding"
  | "predict_or_chart";

export interface SheetModeConfig {
  mode: WorkflowPhaseKey | "reading";
  eyebrowPrefix: string;
  headerBand: SheetHeaderBandKind;
  columnClickAction: SheetColumnClickAction;
  showVersionToggle: boolean;
  showOutcomeRelation: boolean;
  showForbiddenStripes: boolean;
}

/** Pure mapping from workflow phase (+ checking state) to how the shared Data Sheet renders. */
export function deriveSheetMode(phase: WorkflowPhaseKey, options: { checking?: boolean } = {}): SheetModeConfig {
  if (options.checking) {
    return {
      mode: "reading",
      eyebrowPrefix: "02 · TAKING IN",
      headerBand: "status",
      columnClickAction: "none",
      showVersionToggle: false,
      showOutcomeRelation: false,
      showForbiddenStripes: false,
    };
  }

  switch (phase) {
    case "choose":
      return {
        mode: "choose",
        eyebrowPrefix: "01 · CHOOSE",
        headerBand: "status",
        columnClickAction: "none",
        showVersionToggle: false,
        showOutcomeRelation: false,
        showForbiddenStripes: false,
      };
    case "intake":
      return {
        mode: "intake",
        eyebrowPrefix: "02 · INTAKE",
        headerBand: "status",
        columnClickAction: "none",
        showVersionToggle: false,
        showOutcomeRelation: false,
        showForbiddenStripes: false,
      };
    case "understand":
      return {
        mode: "understand",
        eyebrowPrefix: "03 · UNDERSTAND",
        headerBand: "dictionary",
        columnClickAction: "pick_outcome_or_role",
        showVersionToggle: false,
        showOutcomeRelation: false,
        showForbiddenStripes: false,
      };
    case "survey":
      return {
        mode: "survey",
        eyebrowPrefix: "04 · SURVEY",
        headerBand: "sparkline",
        columnClickAction: "inspect_column",
        showVersionToggle: false,
        showOutcomeRelation: false,
        showForbiddenStripes: false,
      };
    case "diagnose":
      return {
        mode: "diagnose",
        eyebrowPrefix: "05 · DIAGNOSE",
        headerBand: "diagnose",
        columnClickAction: "focus_finding",
        showVersionToggle: false,
        showOutcomeRelation: false,
        showForbiddenStripes: false,
      };
    case "treat":
      return {
        mode: "treat",
        eyebrowPrefix: "06 · TREAT",
        headerBand: "treat_diff",
        columnClickAction: "inspect_column",
        showVersionToggle: false,
        showOutcomeRelation: false,
        showForbiddenStripes: false,
      };
    case "explore":
      return {
        mode: "explore",
        eyebrowPrefix: "07 · EXPLORE",
        headerBand: "outcome_gate",
        columnClickAction: "predict_or_chart",
        showVersionToggle: false,
        showOutcomeRelation: true,
        showForbiddenStripes: false,
      };
    case "verify":
      return {
        mode: "verify",
        eyebrowPrefix: "08 · VALIDATE",
        headerBand: "verify_diff",
        columnClickAction: "inspect_column",
        showVersionToggle: true,
        showOutcomeRelation: false,
        showForbiddenStripes: false,
      };
    case "handoff":
      return {
        mode: "handoff",
        eyebrowPrefix: "09 · HANDOFF",
        headerBand: "handoff_roles",
        columnClickAction: "inspect_column",
        showVersionToggle: false,
        showOutcomeRelation: false,
        showForbiddenStripes: true,
      };
  }
}

export type SheetHoverPreview =
  | {
      kind: "seal";
      method: SealMethod;
      fraction: number;
      explorationRows: number | null;
      confirmationRows: number | null;
    }
  | {
      kind: "diagnose";
      column: string;
      classification: FindingStatus;
      cellPreviewText: "fix" | "Missing" | null;
    }
  | {
      kind: "role";
      column: string;
      role: ColumnRole | string;
    }
  | {
      kind: "treat";
      stepId: string;
      action: "approve" | "reject";
    }
  | {
      kind: "timing";
      column: string;
      knownBefore: boolean;
    };

/** Computes exact seal row counts for previewing a seal choice without inventing per-row marks. */
export function deriveSealHoverPreview(
  totalRows: number | null,
  method: SealMethod,
  fraction: number,
): Extract<SheetHoverPreview, { kind: "seal" }> {
  const safeFrac = method === "none" ? 0 : Math.max(0, Math.min(0.95, fraction));
  if (totalRows === null || !Number.isFinite(totalRows) || totalRows <= 0) {
    return { kind: "seal", method, fraction: safeFrac, explorationRows: null, confirmationRows: null };
  }
  const confirmationRows = method === "none" ? 0 : Math.round(totalRows * safeFrac);
  const explorationRows = Math.max(0, totalRows - confirmationRows);
  return { kind: "seal", method, fraction: safeFrac, explorationRows, confirmationRows };
}

const MISSING_FINDING_KINDS = new Set(["missing", "missing_word", "co_missing", "little_mcar"]);
const PILEUP_FINDING_KINDS = new Set(["floor_ceiling", "zero_inflation", "zero_at_end", "end_code"]);
const OUTLIER_FINDING_KINDS = new Set(["out_of_range", "extreme_values", "mcd", "isolation_forest"]);
const DUPLICATE_FINDING_KINDS = new Set(["exact_duplicates", "repeated_configuration"]);
const SPARSE_FINDING_KINDS = new Set(["sparse_levels", "rare_event"]);

function normalizeSentence(text: string): string {
  return text
    .trim()
    .replace(/\s+/g, " ")
    .replace(/[.?!]+$/, "")
    .toLowerCase();
}

/**
 * Picks the first non-empty context/explanation line that is meaningfully different from the question,
 * preventing the Decision Card from repeating the exact same sentence as both question and context.
 */
export function dedupeDecisionContext(
  question: string | null | undefined,
  ...candidates: (string | null | undefined)[]
): string | null {
  const normalizedQ = question ? normalizeSentence(question) : "";
  for (const raw of candidates) {
    const trimmed = raw?.trim();
    if (!trimmed) continue;
    const normalizedC = normalizeSentence(trimmed);
    if (!normalizedC) continue;
    if (normalizedQ && (normalizedC === normalizedQ || normalizedQ.includes(normalizedC))) {
      continue;
    }
    return trimmed;
  }
  return null;
}

function extractBoundaryValue(
  finding: FindingItem,
  card: FindingCard | null,
  previewColumnValues?: readonly (string | undefined)[],
): { value: string | null; side: "lowest" | "highest" | "sentinel" } {
  const stats = finding.statistics ?? {};
  const numbers = card?.numbers ?? {};
  const params = finding.params ?? {};
  const observed = (card?.observed ?? "").toLowerCase();

  const rawSide = String(stats.side ?? stats.end ?? numbers.side ?? "").toLowerCase();
  const isHighest =
    rawSide === "ceiling" ||
    rawSide === "high" ||
    rawSide === "max" ||
    rawSide === "upper" ||
    observed.includes("highest value") ||
    observed.includes("ceiling");

  const directCandidates = [
    stats.value,
    stats.boundary,
    stats.end_value,
    isHighest ? stats.max : stats.min,
    isHighest ? stats.ceiling : stats.floor,
    numbers.value,
    numbers.boundary,
    isHighest ? numbers.max : numbers.min,
    isHighest ? numbers.ceiling : numbers.floor,
    isHighest ? numbers.highest : numbers.lowest,
    params.value,
  ];
  for (const candidate of directCandidates) {
    if (typeof candidate === "number" && Number.isFinite(candidate)) {
      return {
        value: String(candidate),
        side: finding.kind === "end_code" ? "sentinel" : isHighest ? "highest" : "lowest",
      };
    }
    if (typeof candidate === "string" && candidate.trim()) {
      return {
        value: candidate.trim(),
        side: finding.kind === "end_code" ? "sentinel" : isHighest ? "highest" : "lowest",
      };
    }
  }

  if (finding.kind === "zero_inflation" || finding.kind === "zero_at_end") {
    return { value: "0", side: "lowest" };
  }

  if (finding.kind === "floor_ceiling" && previewColumnValues && previewColumnValues.length > 0) {
    const nums = previewColumnValues
      .filter((v): v is string => !isBlankCell(v))
      .map((v) => Number(v))
      .filter((n) => Number.isFinite(n));
    if (nums.length > 0) {
      const val = isHighest ? Math.max(...nums) : Math.min(...nums);
      return { value: String(val), side: isHighest ? "highest" : "lowest" };
    }
  }

  return {
    value: null,
    side: finding.kind === "end_code" ? "sentinel" : isHighest ? "highest" : "lowest",
  };
}

export interface FindingClassificationOptionCopy {
  status: FindingStatus;
  label: string;
  consequence: string;
  reason: string;
}

export interface FindingDecisionCopy {
  question: string;
  context: string | null;
  options: [FindingClassificationOptionCopy, FindingClassificationOptionCopy, FindingClassificationOptionCopy];
}

/**
 * Derives non-duplicated question, context, and finding-kind-appropriate classification options
 * for Phase 05 Diagnose cards when a finding has no explicit backend question string.
 */
export function deriveFindingDecisionCopy(input: {
  finding: FindingItem;
  card: FindingCard | null;
  previewColumnValues?: readonly (string | undefined)[];
}): FindingDecisionCopy {
  const { finding, card, previewColumnValues } = input;
  const col = finding.columns[0] ?? null;
  const kind = finding.kind;
  const kindLabel = formatFindingKind(kind);

  const observedTrimmed = card?.observed?.trim() ?? "";
  const explicitQuestion = observedTrimmed.endsWith("?") ? observedTrimmed : null;

  let question = explicitQuestion ?? "";
  if (!question) {
    if (PILEUP_FINDING_KINDS.has(kind)) {
      const { value, side } = extractBoundaryValue(finding, card, previewColumnValues);
      if (col && value !== null) {
        question = `Is a value of ${value} in ${col} real, or a placeholder?`;
      } else if (col && side === "highest") {
        question = `Are the values piled up at the highest end of ${col} real, or a cap?`;
      } else if (col) {
        question = `Are the values piled up at the lowest end of ${col} real, or a placeholder?`;
      } else {
        question = "Are these repeated boundary values real, or placeholders?";
      }
    } else if (kind === "missing_word") {
      question = col
        ? `Are the placeholder words in ${col} missing values, or real categories?`
        : "Are these placeholder words missing values, or real categories?";
    } else if (MISSING_FINDING_KINDS.has(kind)) {
      question = col
        ? `Why are values missing in ${col}?`
        : "Are these missing values data errors, or meaningful gaps?";
    } else if (OUTLIER_FINDING_KINDS.has(kind)) {
      question = col
        ? `Are the extreme values in ${col} data errors, or real observations?`
        : "Are these extreme rows data errors, or real observations?";
    } else if (DUPLICATE_FINDING_KINDS.has(kind)) {
      question = "Are these duplicate rows recording errors, or valid repeated entries?";
    } else if (kind === "mixed_types") {
      question = col
        ? `Should mixed values in ${col} be standardized, or kept as recorded?`
        : "Should these mixed values be standardized, or kept as recorded?";
    } else if (kind === "rounding") {
      question = col
        ? `Is the digit rounding in ${col} a recording artifact, or expected?`
        : "Is this digit rounding a recording artifact, or expected?";
    } else if (SPARSE_FINDING_KINDS.has(kind)) {
      question = col
        ? `Are the rare values in ${col} errors, or real categories?`
        : "Are these rare values errors, or real categories?";
    } else {
      question = col
        ? `Is the ${kindLabel.toLowerCase()} in ${col} a data error, or a real pattern?`
        : `Is this ${kindLabel.toLowerCase()} a data error, or a real pattern?`;
    }
  }

  const context = dedupeDecisionContext(
    question,
    explicitQuestion ? null : card?.observed,
    card?.explanation.short,
    "Only you know how the data was collected. Your answer decides what Treat does.",
  );

  let options: [FindingClassificationOptionCopy, FindingClassificationOptionCopy, FindingClassificationOptionCopy];
  if (MISSING_FINDING_KINDS.has(kind)) {
    options = [
      {
        status: "error",
        label: "An error",
        consequence: "fix it in Treat",
        reason: "Classified as data error from the sheet review.",
      },
      {
        status: "signal",
        label: "It means something",
        consequence: "keep the gap as a signal",
        reason: "Classified as meaningful missingness from the sheet review.",
      },
      {
        status: "unknown",
        label: "Not sure",
        consequence: "record a limitation",
        reason: "Origin unknown; keep on record as a limitation.",
      },
    ];
  } else if (PILEUP_FINDING_KINDS.has(kind)) {
    options = [
      {
        status: "error",
        label: "An error",
        consequence: "fix it in Treat",
        reason: "Classified boundary pile-up as placeholder/error from the sheet review.",
      },
      {
        status: "signal",
        label: "Real values",
        consequence: "keep them",
        reason: "Classified boundary values as real observations from the sheet review.",
      },
      {
        status: "unknown",
        label: "Not sure",
        consequence: "record a limitation",
        reason: "Origin unknown; keep on record as a limitation.",
      },
    ];
  } else if (OUTLIER_FINDING_KINDS.has(kind)) {
    options = [
      {
        status: "error",
        label: "An error",
        consequence: "fix or clip in Treat",
        reason: "Classified extreme values as data errors from the sheet review.",
      },
      {
        status: "signal",
        label: "Real values",
        consequence: "keep them",
        reason: "Classified extreme values as real observations from the sheet review.",
      },
      {
        status: "unknown",
        label: "Not sure",
        consequence: "record a limitation",
        reason: "Origin unknown; keep on record as a limitation.",
      },
    ];
  } else if (DUPLICATE_FINDING_KINDS.has(kind)) {
    options = [
      {
        status: "error",
        label: "An error",
        consequence: "deduplicate in Treat",
        reason: "Classified duplicates as recording errors from the sheet review.",
      },
      {
        status: "signal",
        label: "Real repeats",
        consequence: "keep all rows",
        reason: "Classified repeated rows as valid entries from the sheet review.",
      },
      {
        status: "unknown",
        label: "Not sure",
        consequence: "record a limitation",
        reason: "Origin unknown; keep on record as a limitation.",
      },
    ];
  } else if (SPARSE_FINDING_KINDS.has(kind)) {
    options = [
      {
        status: "error",
        label: "An error",
        consequence: "fix it in Treat",
        reason: "Classified rare values as errors from the sheet review.",
      },
      {
        status: "signal",
        label: "Real categories",
        consequence: "keep them",
        reason: "Classified rare categories as real from the sheet review.",
      },
      {
        status: "unknown",
        label: "Not sure",
        consequence: "record a limitation",
        reason: "Origin unknown; keep on record as a limitation.",
      },
    ];
  } else {
    options = [
      {
        status: "error",
        label: "An error",
        consequence: "fix it in Treat",
        reason: "Classified as data error from the sheet review.",
      },
      {
        status: "signal",
        label: "Real pattern",
        consequence: "keep as is",
        reason: "Classified as real signal from the sheet review.",
      },
      {
        status: "unknown",
        label: "Not sure",
        consequence: "record a limitation",
        reason: "Origin unknown; keep on record as a limitation.",
      },
    ];
  }

  return { question, context, options };
}

/** Derives a Diagnose hover preview for a column & classification choice. */
export function deriveDiagnoseHoverPreview(
  column: string,
  classification: FindingStatus,
  findingKind?: string | null,
): Extract<SheetHoverPreview, { kind: "diagnose" }> {
  const isMissingKind = !findingKind || MISSING_FINDING_KINDS.has(findingKind);
  const cellPreviewText =
    classification === "error" ? "fix" : classification === "signal" && isMissingKind ? "Missing" : null;
  return { kind: "diagnose", column, classification, cellPreviewText };
}

/** Infers a sheet hover preview when hovering a generic agent `ask_researcher` option. */
export function deriveHoverPreviewFromAskOption(input: {
  optionLabel: string;
  optionConsequence?: string;
  targetColumn: string | null;
  phase: WorkflowPhaseKey;
  totalRows: number | null;
}): SheetHoverPreview | null {
  const text = `${input.optionLabel} ${input.optionConsequence ?? ""}`.toLowerCase();

  // Seal options
  if (input.phase === "intake" || /\bseal\b|holdout|explore only|exploratory/.test(text)) {
    if (/explore only|no seal|no holdout|all rows/.test(text)) {
      return deriveSealHoverPreview(input.totalRows, "none", 0);
    }
    const pctMatch = /(\d{1,2})\s*%/.exec(text);
    const fraction = pctMatch ? Number(pctMatch[1]) / 100 : 0.3;
    if (/time|latest|recent/.test(text)) {
      return deriveSealHoverPreview(input.totalRows, "by_time", fraction);
    }
    if (/group|unit|entity/.test(text)) {
      return deriveSealHoverPreview(input.totalRows, "by_group", fraction);
    }
    if (/\bseal\b|random|holdout/.test(text)) {
      return deriveSealHoverPreview(input.totalRows, "random", fraction);
    }
  }

  // Diagnose options on a target column
  if (
    input.targetColumn &&
    (input.phase === "diagnose" ||
      /error|signal|limitation|fix it|not sure|placeholder|real value|keep them/.test(text))
  ) {
    if (/\berror\b|fix in treat|fix it|placeholder/.test(text)) {
      return deriveDiagnoseHoverPreview(input.targetColumn, "error");
    }
    if (/real value|real observation|real pattern|keep them|keep as is|keep all/.test(text)) {
      return deriveDiagnoseHoverPreview(input.targetColumn, "signal", "floor_ceiling");
    }
    if (/\bsignal\b|means something|keep.*gap|keep.*category|keep as/.test(text)) {
      return deriveDiagnoseHoverPreview(input.targetColumn, "signal");
    }
    if (/unknown|not sure|limitation/.test(text)) {
      return deriveDiagnoseHoverPreview(input.targetColumn, "unknown");
    }
  }

  // Handoff timing options on a target column
  if (input.targetColumn && input.phase === "handoff") {
    if (/after|post-outcome|forbid|not known/.test(text)) {
      return { kind: "timing", column: input.targetColumn, knownBefore: false };
    }
    if (/before|known/.test(text)) {
      return { kind: "timing", column: input.targetColumn, knownBefore: true };
    }
  }

  // Understand role options on a target column
  if (input.targetColumn && input.phase === "understand") {
    for (const role of ["outcome", "measure", "unit", "time", "weight", "stratum", "cluster", "identifier"] as const) {
      if (new RegExp(`\\b${role}\\b`).test(text)) {
        return { kind: "role", column: input.targetColumn, role };
      }
    }
  }

  return null;
}

/** Detects which dataset column a question or approval card refers to, preferring the longest exact match. */
export function detectQuestionColumn(
  question: string | null | undefined,
  context: string | null | undefined,
  columns: readonly string[],
): string | null {
  const hay = `${question ?? ""} ${context ?? ""}`;
  if (!hay.trim() || columns.length === 0) return null;
  const sorted = [...columns].sort((a, b) => b.length - a.length);
  for (const col of sorted) {
    if (!col.trim()) continue;
    const escaped = col.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const re = new RegExp(`(^|[^A-Za-z0-9_])${escaped}([^A-Za-z0-9_]|$)`);
    if (re.test(hay)) return col;
  }
  return null;
}

export interface ColumnTypeTag {
  tag: "#" | "%" | "Abc" | "T/F" | "⏱";
  numeric: boolean;
}

export function inferColumnTypeTag(
  schemaType: string | null | undefined,
  columnName: string,
  sampleValues: readonly (string | undefined)[],
): ColumnTypeTag {
  const lowerType = (schemaType ?? "").toLowerCase();
  const lowerName = columnName.toLowerCase();

  if (lowerType === "boolean" || lowerType === "bool") {
    return { tag: "T/F", numeric: false };
  }
  if (lowerType === "datetime" || lowerType === "date" || lowerType === "timestamp") {
    return { tag: "⏱", numeric: false };
  }
  if (lowerType === "integer" || lowerType === "number" || lowerType === "float" || lowerType === "numeric") {
    const isPct =
      lowerName.includes("pct") ||
      lowerName.includes("percent") ||
      lowerName.includes("rate") ||
      lowerName.includes("attendance");
    return { tag: isPct ? "%" : "#", numeric: true };
  }
  if (lowerType === "text" || lowerType === "string" || lowerType === "categorical") {
    // Check if boolean-like Yes/No values
    const nonBlank = sampleValues.filter((v): v is string => !isBlankCell(v));
    if (nonBlank.length > 0 && nonBlank.every((v) => /^(yes|no|true|false|y|n)$/i.test(v.trim()))) {
      return { tag: "T/F", numeric: false };
    }
    return { tag: "Abc", numeric: false };
  }

  // Fallback inference from sample values
  const nonBlank = sampleValues.filter((v): v is string => !isBlankCell(v));
  if (nonBlank.length > 0 && nonBlank.every((v) => /^(yes|no|true|false)$/i.test(v.trim()))) {
    return { tag: "T/F", numeric: false };
  }
  if (nonBlank.length > 0 && nonBlank.every((v) => Number.isFinite(Number(v)))) {
    return { tag: "#", numeric: true };
  }
  return { tag: "Abc", numeric: false };
}

export interface ColumnSparkline {
  bars: number[];
  kind: "hist" | "freq";
}

/** Computes tiny normalized distribution bars (0.1..1) from preview values for 04 Survey headers. */
export function computeColumnSparkline(values: readonly (string | undefined)[], numeric: boolean): ColumnSparkline {
  const nonBlank = values.filter((v): v is string => !isBlankCell(v)).map((v) => v.trim());
  if (nonBlank.length === 0) return { bars: [], kind: numeric ? "hist" : "freq" };

  if (numeric) {
    const nums = nonBlank.map(Number).filter((n) => Number.isFinite(n));
    if (nums.length === 0) return { bars: [], kind: "hist" };
    const min = Math.min(...nums);
    const max = Math.max(...nums);
    const bins = 7;
    if (min === max) {
      return { bars: [0.1, 0.1, 0.1, 1, 0.1, 0.1, 0.1], kind: "hist" };
    }
    const counts = Array<number>(bins).fill(0);
    for (const n of nums) {
      const idx = Math.min(bins - 1, Math.floor(((n - min) / (max - min)) * bins));
      counts[idx] += 1;
    }
    const peak = Math.max(...counts, 1);
    return {
      bars: counts.map((c) => (c === 0 ? 0.08 : Math.max(0.18, c / peak))),
      kind: "hist",
    };
  }

  const freq = new Map<string, number>();
  for (const v of nonBlank) {
    freq.set(v, (freq.get(v) ?? 0) + 1);
  }
  const top = [...freq.values()].sort((a, b) => b - a).slice(0, 6);
  const peak = Math.max(...top, 1);
  return {
    bars: top.map((c) => Math.max(0.18, c / peak)),
    kind: "freq",
  };
}

export interface TreatDiffPreview {
  changedCells: Map<string, { oldVal: string; newVal: string }>;
  droppedRows: Set<number>;
  addedColumns: string[];
  removedColumns: Set<string>;
  affectedColumns: Map<string, number>;
  hasSimulatedDiff: boolean;
}

function asNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function asStringArray(value: unknown): string[] {
  return Array.isArray(value) ? value.map((v) => String(v)) : [];
}

/**
 * Pure simulation of deterministic row-local cleaning steps on masked preview rows for 06 Treat
 * and 08 Verify (`v1 | v2` toggle). Never mutates input rows. For steps whose transformation cannot
 * be computed locally, records column-level impact counts from the backend preview without fabricating values.
 */
export function computeTreatDiff(
  columns: readonly string[],
  rows: readonly (readonly string[])[],
  steps: readonly StepItem[],
  impact?: ImpactSummary | null,
): TreatDiffPreview {
  const changedCells = new Map<string, { oldVal: string; newVal: string }>();
  const droppedRows = new Set<number>();
  const addedColumnsSet = new Set<string>(impact?.columnsAdded ?? []);
  const removedColumns = new Set<string>(impact?.columnsRemoved ?? []);
  const affectedColumns = new Map<string, number>();

  for (const entry of impact?.cellsByColumn ?? []) {
    affectedColumns.set(entry.column, entry.cells);
  }

  const colIndex = new Map(columns.map((c, idx) => [c, idx] as const));
  // Work on a shallow copy of preview cell values so multi-step recipes compose cleanly
  const current: string[][] = rows.slice(0, MAX_PREVIEW_ROWS).map((r) => [...r]);

  for (const step of steps) {
    if (step.state === "rejected" || step.state === "in_fold") continue;
    const params = step.params ?? {};

    if (step.kind === "drop_duplicates") {
      const seen = new Set<string>();
      const subsetIdx =
        step.columns.length > 0
          ? step.columns.map((c) => colIndex.get(c)).filter((i): i is number => i !== undefined)
          : columns.map((_, i) => i);
      for (let r = 0; r < current.length; r++) {
        if (droppedRows.has(r)) continue;
        const sig = subsetIdx.map((i) => current[r]?.[i] ?? "").join("\u001f");
        if (seen.has(sig)) {
          droppedRows.add(r);
        } else {
          seen.add(sig);
        }
      }
      continue;
    }

    if (step.kind === "flag_value" && typeof params.flag_column === "string" && params.flag_column.trim()) {
      addedColumnsSet.add(params.flag_column.trim());
    }

    for (const colName of step.columns) {
      const idx = colIndex.get(colName);
      if (idx === undefined) continue;
      if (!affectedColumns.has(colName)) affectedColumns.set(colName, 0);

      for (let r = 0; r < current.length; r++) {
        if (droppedRows.has(r)) continue;
        const raw = current[r]?.[idx] ?? "";
        let nextVal: string | null = null;

        if (step.kind === "to_missing") {
          const targets = new Set(asStringArray(params.values).map((v) => v.trim().toLowerCase()));
          if (targets.size > 0 && targets.has(raw.trim().toLowerCase())) {
            nextVal = "—";
          }
        } else if (step.kind === "clip") {
          const num = Number(raw);
          const lo = asNumber(params.lower ?? params.min);
          const hi = asNumber(params.upper ?? params.max);
          if (!isBlankCell(raw) && Number.isFinite(num)) {
            if (lo !== null && num < lo) nextVal = String(lo);
            else if (hi !== null && num > hi) nextVal = String(hi);
          }
        } else if (step.kind === "map_values" && params.mapping && typeof params.mapping === "object") {
          const mapping = params.mapping as Record<string, unknown>;
          if (Object.hasOwn(mapping, raw)) {
            nextVal = String(mapping[raw] ?? "—");
          }
        } else if (step.kind === "normalize_text") {
          if (!isBlankCell(raw)) {
            let transformed = raw.trim().replace(/\s+/g, " ");
            if (params.case === "lower") transformed = transformed.toLowerCase();
            else if (params.case === "upper") transformed = transformed.toUpperCase();
            if (transformed !== raw) nextVal = transformed;
          }
        }

        if (nextVal !== null && nextVal !== raw) {
          const k = cellKey(r, colName);
          const existing = changedCells.get(k);
          changedCells.set(k, { oldVal: existing ? existing.oldVal : raw, newVal: nextVal });
          current[r][idx] = nextVal;
          affectedColumns.set(colName, Math.max(affectedColumns.get(colName) ?? 0, 1));
        }
      }
    }
  }

  return {
    changedCells,
    droppedRows,
    addedColumns: [...addedColumnsSet].filter((col) => !colIndex.has(col)),
    removedColumns,
    affectedColumns,
    hasSimulatedDiff:
      changedCells.size > 0 || droppedRows.size > 0 || addedColumnsSet.size > 0 || removedColumns.size > 0,
  };
}

export type SheetCellTone =
  | "normal"
  | "empty"
  | "odd"
  | "scanning"
  | "locked"
  | "focus"
  | "focus_empty"
  | "diff_changed"
  | "added"
  | "forbidden";

export interface SheetCellModel {
  column: string;
  displayValue: string;
  oldValue?: string;
  tone: SheetCellTone;
  outlined: boolean;
  numeric: boolean;
  title?: string;
}

export interface SheetRowModel {
  rowIndex: number;
  rowNumber: number;
  dropped: boolean;
  cells: SheetCellModel[];
}

export type SheetHeaderHighlight = "none" | "scanning" | "focus" | "added" | "removed" | "forbidden" | "predicted";

export interface OutcomeRelationHeaderInfo {
  aboveNoise: boolean;
  predicted: boolean;
  unexpected: boolean;
  pValueLabel: string | null;
}

export interface SheetHeaderModel {
  name: string;
  typeTag: ColumnTypeTag["tag"];
  numeric: boolean;
  locked: boolean;
  subtext: string;
  subTone: "muted" | "sky" | "amber" | "rose" | "emerald";
  highlight: SheetHeaderHighlight;
  meaning: ColumnMeaningItem | null;
  sparkline: ColumnSparkline | null;
  outcomeRelation: OutcomeRelationHeaderInfo | null;
  isForbidden: boolean;
  isTimeIndex: boolean;
  isPredicted: boolean;
  isAdded: boolean;
  isRemoved: boolean;
  findingCount: number;
}

export interface DeriveSheetInput {
  columns: readonly string[];
  schemaTypes?: ReadonlyMap<string, string | null>;
  rows: readonly (readonly string[])[];
  mode: SheetModeConfig;
  declaredOutcome: string | null;
  outcomeUnlocked: boolean;
  findings: readonly FindingItem[];
  dictionary: readonly ColumnMeaningItem[];
  constraints: readonly HandedConstraint[];
  /** Number of columns already scanned during the reading/checking animation. */
  scannedColumns: number;
  /** Index of the column actively being scanned right now, or null. */
  scanningColumnIndex: number | null;
  /** Number of preview rows landed so far (<= MAX_PREVIEW_ROWS). */
  landedRows: number;
  /** Column currently focused by an open decision or user selection. */
  focusedColumn: string | null;
  /** Active hover preview from the docked decision panel. */
  hoverPreview: SheetHoverPreview | null;
  /** Diagnosed column answers recorded during this session or from backend findings. */
  columnAnswers?: ReadonlyMap<string, ColumnAnswer>;
  /** Treat diff preview (for 06 Treat and 08 Verify v2 mode). */
  treatDiff?: TreatDiffPreview | null;
  /** Selected expected predictor columns in 07 Explore before opening the outcome gate. */
  predictedColumns?: ReadonlySet<string>;
  /** Recorded outcome view in 07 Explore after unlocking the gate. */
  outcomeView?: OutcomeViewResponse | null;
}

/** Identifies preview cells flagged as odd/anomalous by backend findings. */
function findOddCellsFromFindings(
  columns: readonly string[],
  rows: readonly (readonly string[])[],
  findings: readonly FindingItem[],
): { oddCells: Map<string, string>; columnFindingCounts: Map<string, number> } {
  const oddCells = new Map<string, string>();
  const columnFindingCounts = new Map<string, number>();
  const colIdx = new Map(columns.map((c, i) => [c, i] as const));

  for (const finding of findings) {
    if (finding.source === "rejected" || NON_PROBLEM_KINDS.has(finding.kind)) continue;

    for (const col of finding.columns) {
      columnFindingCounts.set(col, (columnFindingCounts.get(col) ?? 0) + 1);
      const cIdx = colIdx.get(col);
      if (cIdx === undefined) continue;

      if (
        finding.kind === "missing_word" ||
        finding.kind === "label_variant" ||
        finding.kind === "sparse_category" ||
        finding.kind === "sparse_categories" ||
        finding.kind === "rare_category"
      ) {
        const levelsObj = finding.counts?.levels;
        const tokens =
          levelsObj && typeof levelsObj === "object" && !Array.isArray(levelsObj)
            ? new Set(Object.keys(levelsObj as Record<string, unknown>).map((t) => t.trim().toLowerCase()))
            : null;
        if (tokens && tokens.size > 0) {
          const reasonPrefix =
            finding.kind === "missing_word"
              ? "Disguised missing"
              : finding.kind === "label_variant"
                ? "Label variant"
                : "Sparse category";
          for (let r = 0; r < rows.length; r++) {
            const val = rows[r]?.[cIdx]?.trim().toLowerCase() ?? "";
            if (tokens.has(val)) oddCells.set(cellKey(r, col), `${reasonPrefix} (${finding.check})`);
          }
        }
      } else if (finding.kind === "end_code" || finding.kind === "zero_at_end") {
        const targetVal = finding.statistics?.value;
        if (targetVal !== undefined && targetVal !== null) {
          const targetNum = Number(targetVal);
          for (let r = 0; r < rows.length; r++) {
            const raw = rows[r]?.[cIdx];
            if (
              !isBlankCell(raw) &&
              (raw === String(targetVal) || (Number.isFinite(targetNum) && Number(raw) === targetNum))
            ) {
              oddCells.set(cellKey(r, col), `Sentinel value ${String(targetVal)}`);
            }
          }
        }
      } else if (finding.kind === "out_of_range" || finding.kind === "extreme_values") {
        const lo = asNumber(finding.params?.min ?? finding.statistics?.lower ?? finding.statistics?.min_allowed);
        const hi = asNumber(finding.params?.max ?? finding.statistics?.upper ?? finding.statistics?.max_allowed);
        if (lo !== null || hi !== null) {
          for (let r = 0; r < rows.length; r++) {
            const raw = rows[r]?.[cIdx];
            const num = Number(raw);
            if (!isBlankCell(raw) && Number.isFinite(num)) {
              if ((lo !== null && num < lo) || (hi !== null && num > hi)) {
                oddCells.set(cellKey(r, col), `Out of range (${raw})`);
              }
            }
          }
        }
      } else if (finding.kind === "zero_inflation") {
        for (let r = 0; r < rows.length; r++) {
          const raw = rows[r]?.[cIdx];
          if (!isBlankCell(raw) && Number(raw) === 0) {
            oddCells.set(cellKey(r, col), "Zero inflation");
          }
        }
      } else if (finding.kind === "floor_ceiling") {
        const colValues = rows.map((r) => r[cIdx]);
        const { value: boundaryVal, side } = extractBoundaryValue(finding, null, colValues);
        if (boundaryVal !== null) {
          const boundaryNum = Number(boundaryVal);
          for (let r = 0; r < rows.length; r++) {
            const raw = rows[r]?.[cIdx];
            if (
              !isBlankCell(raw) &&
              (raw === boundaryVal || (Number.isFinite(boundaryNum) && Number(raw) === boundaryNum))
            ) {
              oddCells.set(
                cellKey(r, col),
                side === "highest"
                  ? `Piled up at highest value (${boundaryVal})`
                  : `Piled up at lowest value (${boundaryVal})`,
              );
            }
          }
        }
      }
    }
  }

  return { oddCells, columnFindingCounts };
}

function buildOutcomeRelationMap(
  outcomeView: OutcomeViewResponse | null | undefined,
): Map<string, OutcomeRelationHeaderInfo> {
  const map = new Map<string, OutcomeRelationHeaderInfo>();
  if (!outcomeView) return map;

  const comparison = isExploratoryLook(outcomeView.prediction) ? null : outcomeView.against_prediction;
  const beatSet = new Set(comparison?.beat_the_bar);
  const unexpectedSet = new Set(comparison?.not_expected);
  const didNotSet = new Set(comparison?.did_not);
  for (const row of outcomeView.above_noise) {
    const col = typeof row.column === "string" ? row.column : null;
    if (!col) continue;
    const pVal = asNumber(row.p_value);
    const pValueLabel = pVal !== null ? (pVal < 0.001 ? "p < 0.001" : `p = ${pVal.toFixed(3)}`) : null;
    map.set(col, {
      aboveNoise: true,
      predicted: beatSet.has(col),
      unexpected: unexpectedSet.has(col),
      pValueLabel,
    });
  }

  for (const col of didNotSet) {
    if (!map.has(col)) {
      map.set(col, {
        aboveNoise: false,
        predicted: true,
        unexpected: false,
        pValueLabel: null,
      });
    }
  }

  return map;
}

/**
 * Pure derivation of every header and cell displayed on the Data Studio Sheet.
 * Guarantees masked preview cap (`MAX_PREVIEW_ROWS`), locked outcome masking (`•••`),
 * no fabricated per-row seal marks, and phase-specific overlays (dictionary, sparklines,
 * diagnose focus + hover preview, treat before/after diff, explore outcome gate, handoff roles).
 */
export function deriveSheetCells(input: DeriveSheetInput): {
  headers: SheetHeaderModel[];
  rows: SheetRowModel[];
  emptyColumnsCount: number;
} {
  const cappedRows = input.rows.slice(0, Math.min(MAX_PREVIEW_ROWS, Math.max(0, input.landedRows)));
  const allRowsForStats = input.rows.slice(0, MAX_PREVIEW_ROWS);
  const meaningByCol = new Map(input.dictionary.map((m) => [m.column, m] as const));
  const forbiddenCols = new Set<string>();
  const timeIndexCols = new Set<string>();

  for (const constraint of input.constraints) {
    if (constraint.kind === "forbidden_column") {
      for (const col of constraint.columns) forbiddenCols.add(col);
    }
    if (constraint.kind === "time_index" || constraint.kind === "keep_row_order") {
      for (const col of constraint.columns) timeIndexCols.add(col);
    }
  }
  if (input.hoverPreview?.kind === "timing" && !input.hoverPreview.knownBefore) {
    forbiddenCols.add(input.hoverPreview.column);
  }

  const { oddCells, columnFindingCounts } = findOddCellsFromFindings(input.columns, allRowsForStats, input.findings);
  const outcomeRelations = buildOutcomeRelationMap(input.outcomeView);

  const addedColumns = input.treatDiff?.addedColumns ?? [];
  const allColumns = [...input.columns, ...addedColumns];

  const effectiveFocusCol =
    input.hoverPreview?.kind === "diagnose" ||
    input.hoverPreview?.kind === "role" ||
    input.hoverPreview?.kind === "timing"
      ? input.hoverPreview.column
      : input.focusedColumn;

  const emptyCountByCol = new Map<string, number>();
  for (let c = 0; c < input.columns.length; c++) {
    const colName = input.columns[c];
    let empties = 0;
    for (let r = 0; r < allRowsForStats.length; r++) {
      if (isBlankCell(allRowsForStats[r]?.[c])) empties += 1;
    }
    emptyCountByCol.set(colName, empties);
  }

  const typeTags = new Map<string, ColumnTypeTag>();
  const headers: SheetHeaderModel[] = allColumns.map((colName, cIdx) => {
    const isAdded = cIdx >= input.columns.length;
    const isRemoved = input.treatDiff?.removedColumns.has(colName) ?? false;
    const sampleVals = isAdded ? [] : allRowsForStats.map((r) => r[cIdx]);
    const typeInfo = isAdded
      ? { tag: "#" as const, numeric: true }
      : inferColumnTypeTag(input.schemaTypes?.get(colName), colName, sampleVals);
    typeTags.set(colName, typeInfo);

    const isOutcome = input.declaredOutcome === colName || meaningByCol.get(colName)?.role === "outcome";
    const locked = isOutcome && !input.outcomeUnlocked;
    const isScanning = input.scanningColumnIndex === cIdx;
    const isScanned = cIdx < input.scannedColumns;
    const isFocused = effectiveFocusCol === colName;
    const isForbidden =
      (input.mode.showForbiddenStripes || input.hoverPreview?.kind === "timing") && forbiddenCols.has(colName);
    const isTimeIndex = timeIndexCols.has(colName) || meaningByCol.get(colName)?.role === "time";
    const isPredicted = Boolean(input.predictedColumns?.has(colName));
    const emptyCount = emptyCountByCol.get(colName) ?? 0;
    const findingCount = columnFindingCounts.get(colName) ?? 0;
    const answer = input.columnAnswers?.get(colName);
    const diffCount = input.treatDiff?.affectedColumns.get(colName) ?? 0;
    const relation =
      input.mode.showOutcomeRelation && input.outcomeUnlocked ? (outcomeRelations.get(colName) ?? null) : null;

    let subtext = "\u00A0";
    let subTone: SheetHeaderModel["subTone"] = "muted";

    if (isAdded) {
      subtext = "added column";
      subTone = "emerald";
    } else if (isRemoved) {
      subtext = "dropped column";
      subTone = "rose";
    } else if (isScanning) {
      subtext = "scanning…";
      subTone = "sky";
    } else if (isFocused && input.mode.mode === "diagnose") {
      subtext = "in question ↓";
      subTone = "amber";
    } else if (isForbidden) {
      subtext = "forbidden · post-outcome";
      subTone = "rose";
    } else if (answer) {
      subtext = COLUMN_ANSWERS[answer];
      subTone = answer === "error" ? "rose" : answer === "signal" || answer === "cleaned" ? "emerald" : "muted";
    } else if (diffCount > 0 && (input.mode.headerBand === "treat_diff" || input.mode.headerBand === "verify_diff")) {
      subtext = `diff · ${diffCount} ${diffCount === 1 ? "cell" : "cells"}`;
      subTone = "emerald";
    } else if (locked) {
      subtext =
        findingCount > 0
          ? `outcome · locked · ${findingCount} flag${findingCount === 1 ? "" : "s"}`
          : "outcome · locked";
      subTone = findingCount > 0 ? "amber" : "muted";
    } else if (isTimeIndex && input.mode.mode === "handoff") {
      subtext = "time-ordered index";
      subTone = "sky";
    } else if (input.mode.mode === "explore" && !input.outcomeUnlocked && isPredicted) {
      subtext = "predicted ✓";
      subTone = "sky";
    } else if (isScanned) {
      if (emptyCount > 0) {
        subtext = `${emptyCount} empty in preview`;
        subTone = "rose";
      } else if (findingCount > 0) {
        subtext = `${findingCount} ${findingCount === 1 ? "finding" : "findings"}`;
        subTone = "amber";
      } else {
        subtext = "clean";
        subTone = "muted";
      }
    } else if (input.mode.mode === "reading") {
      subtext = "queued";
      subTone = "muted";
    }

    let highlight: SheetHeaderHighlight = "none";
    if (isAdded) highlight = "added";
    else if (isRemoved) highlight = "removed";
    else if (isFocused) highlight = "focus";
    else if (isScanning) highlight = "scanning";
    else if (isForbidden) highlight = "forbidden";
    else if (isPredicted && input.mode.mode === "explore") highlight = "predicted";

    const sparkline =
      input.mode.headerBand === "sparkline" && !isAdded && !locked
        ? computeColumnSparkline(sampleVals, typeInfo.numeric)
        : null;

    const baseMeaning = meaningByCol.get(colName) ?? null;
    const effectiveMeaning =
      input.hoverPreview?.kind === "role" && input.hoverPreview.column === colName && baseMeaning
        ? { ...baseMeaning, role: input.hoverPreview.role as ColumnRole }
        : baseMeaning;

    return {
      name: colName,
      typeTag: typeInfo.tag,
      numeric: typeInfo.numeric,
      locked,
      subtext,
      subTone,
      highlight,
      meaning: effectiveMeaning,
      sparkline,
      outcomeRelation: relation,
      isForbidden,
      isTimeIndex,
      isPredicted,
      isAdded,
      isRemoved,
      findingCount,
    };
  });

  const rows: SheetRowModel[] = cappedRows.map((rowValues, rIdx) => {
    const dropped = input.treatDiff?.droppedRows.has(rIdx) ?? false;
    const cells: SheetCellModel[] = allColumns.map((colName, cIdx) => {
      const header = headers[cIdx];
      const typeInfo = typeTags.get(colName) ?? { tag: "Abc", numeric: false };
      const isAdded = cIdx >= input.columns.length;
      const isScanning = input.scanningColumnIndex === cIdx;
      const isScanned = cIdx < input.scannedColumns;
      const isFocused = effectiveFocusCol === colName;
      const k = cellKey(rIdx, colName);

      if (isAdded) {
        return {
          column: colName,
          displayValue: "new",
          tone: "added",
          outlined: false,
          numeric: false,
          title: `New column ${colName}`,
        };
      }

      if (header.locked) {
        const oddNote = isScanned ? oddCells.get(k) : undefined;
        return {
          column: colName,
          displayValue: "•••",
          tone: oddNote ? "odd" : "locked",
          outlined: false,
          numeric: typeInfo.numeric,
          title: oddNote ? `Outcome locked · ${oddNote}` : "Locked until the outcome gate",
        };
      }

      if (header.isForbidden) {
        return {
          column: colName,
          displayValue: isBlankCell(rowValues[cIdx]) ? "—" : (rowValues[cIdx] ?? ""),
          tone: "forbidden",
          outlined: false,
          numeric: typeInfo.numeric,
          title: "Forbidden post-outcome column",
        };
      }

      const raw = rowValues[cIdx];
      const diff = input.treatDiff?.changedCells.get(k);
      if (diff && (input.mode.headerBand === "treat_diff" || input.mode.headerBand === "verify_diff")) {
        return {
          column: colName,
          displayValue: diff.newVal,
          oldValue: diff.oldVal,
          tone: "diff_changed",
          outlined: false,
          numeric: typeInfo.numeric,
          title: `Changed: ${diff.oldVal} → ${diff.newVal}`,
        };
      }

      const blank = isBlankCell(raw);
      const oddNote = isScanned ? oddCells.get(k) : undefined;

      if (isScanning) {
        return {
          column: colName,
          displayValue: blank ? "—" : (raw ?? ""),
          tone: "scanning",
          outlined: false,
          numeric: typeInfo.numeric,
        };
      }

      if (blank && isScanned) {
        const hoverText =
          input.hoverPreview?.kind === "diagnose" && input.hoverPreview.column === colName
            ? input.hoverPreview.cellPreviewText
            : null;
        return {
          column: colName,
          displayValue: hoverText ?? "—",
          tone: isFocused ? "focus_empty" : "empty",
          outlined: isFocused,
          numeric: typeInfo.numeric,
          title: hoverText ? `Preview: ${hoverText}` : "Empty value",
        };
      }

      if (oddNote) {
        const hoverText =
          input.hoverPreview?.kind === "diagnose" && input.hoverPreview.column === colName
            ? input.hoverPreview.cellPreviewText
            : null;
        return {
          column: colName,
          displayValue: hoverText ?? raw ?? "—",
          tone: "odd",
          outlined: isFocused,
          numeric: typeInfo.numeric,
          title: hoverText ? `Preview: ${hoverText}` : oddNote,
        };
      }

      return {
        column: colName,
        displayValue: blank ? "—" : (raw ?? ""),
        tone: isFocused ? "focus" : "normal",
        outlined: false,
        numeric: typeInfo.numeric,
      };
    });

    return {
      rowIndex: rIdx,
      rowNumber: rIdx + 1,
      dropped,
      cells,
    };
  });

  const emptyColumnsCount = [...emptyCountByCol.values()].filter((n) => n > 0).length;
  return { headers, rows, emptyColumnsCount };
}

export interface DecisionKeyInput {
  key: string;
  metaKey?: boolean;
  ctrlKey?: boolean;
  altKey?: boolean;
  targetTagName?: string | null;
  isContentEditable?: boolean;
}

export type DecisionKeyAction = { type: "pick"; index: number } | { type: "clear_hover" } | null;

const TYPING_TAGS = new Set(["INPUT", "TEXTAREA", "SELECT"]);

/**
 * Pure keyboard handler for the docked decision panel (`1`–`3` pick an enabled option;
 * `Escape` clears hover preview; ignored while typing in form controls or with modifier keys).
 */
export function resolveDecisionKeyAction(
  event: DecisionKeyInput,
  optionCount: number,
  disabledIndices: ReadonlySet<number> = new Set(),
): DecisionKeyAction {
  if (event.metaKey || event.ctrlKey || event.altKey) return null;
  if (event.isContentEditable) return null;
  const tag = event.targetTagName?.toUpperCase() ?? "";
  if (TYPING_TAGS.has(tag)) return null;

  if (event.key === "Escape") {
    return { type: "clear_hover" };
  }

  if (/^[1-9]$/.test(event.key)) {
    const idx = Number(event.key) - 1;
    if (idx >= 0 && idx < optionCount && !disabledIndices.has(idx)) {
      return { type: "pick", index: idx };
    }
  }
  return null;
}
