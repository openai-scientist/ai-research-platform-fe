import {
  type ColumnDistribution,
  type ColumnSummary,
  type FindingRef,
  formatNumber,
  type ImpactSummary,
} from "./treat-model";

export type DeltaDirection = "up" | "down" | "flat";

export interface NumericDelta {
  before: number | null;
  after: number | null;
  delta: number | null;
  text: string | null;
  direction: DeltaDirection;
}

export interface DistributionHighlight {
  key: string;
  label: string;
  tone: "attention" | "complete" | "neutral";
}

export interface DistributionChangeSummary {
  column: string;
  status: "added" | "removed" | "changed" | "unchanged";
  rows: NumericDelta;
  missing: NumericDelta & {
    beforePct: string | null;
    afterPct: string | null;
  };
  mean: NumericDelta;
  sd: NumericDelta;
  median: NumericDelta;
  distinct: NumericDelta;
  topChanged: boolean;
  highlights: DistributionHighlight[];
}

export interface ImpactEvidenceRef {
  id?: string;
  label?: string;
  summary: string;
  source?: string;
  evidenceType?: "documented" | "observed" | "inferred" | "user_provided" | string;
  quote?: string;
  ref?: string;
}

export interface ImpactProvenance {
  stepClass?: string;
  mode?: "guided" | "together" | "auto" | string;
  actor?: string | null;
  reversible?: boolean | null;
  beforeHash?: string | null;
  afterHash?: string | null;
  recipeVersion?: string | null;
  limitation?: string | null;
  assumptionBased?: boolean;
}

export interface FindingChangesSummary {
  gone: FindingRef[];
  predictedNew: FindingRef[];
  resolvedCount: number;
  predictedNewCount: number;
  hasAny: boolean;
}

const EPSILON = 1e-9;

export function formatSignedDelta(before: number | null | undefined, after: number | null | undefined): NumericDelta {
  const b = typeof before === "number" && Number.isFinite(before) ? before : null;
  const a = typeof after === "number" && Number.isFinite(after) ? after : null;
  if (b === null || a === null) {
    return { before: b, after: a, delta: null, text: null, direction: "flat" };
  }
  const diff = a - b;
  if (Math.abs(diff) <= EPSILON) {
    return { before: b, after: a, delta: 0, text: "0", direction: "flat" };
  }
  const sign = diff > 0 ? "+" : "−";
  return {
    before: b,
    after: a,
    delta: diff,
    text: `${sign}${formatNumber(Math.abs(diff))}`,
    direction: diff > 0 ? "up" : "down",
  };
}

export function formatPercent(part: number | null | undefined, total: number | null | undefined): string | null {
  if (
    typeof part !== "number" ||
    !Number.isFinite(part) ||
    typeof total !== "number" ||
    !Number.isFinite(total) ||
    total <= 0 ||
    part < 0
  ) {
    return null;
  }
  if (part === 0) return "0%";
  const pct = (part / total) * 100;
  if (pct > 0 && pct < 0.1) return "<0.1%";
  if (Math.abs(pct - 100) <= EPSILON) return "100%";
  return `${pct.toFixed(1)}%`;
}

export function formatFindingKindLabel(kind: string): string {
  return kind.replaceAll("_", " ").trim();
}

export function formatCheckLabel(check: string): string {
  return check.replaceAll("_", " ").trim();
}

function readMedian(summary: ColumnSummary | null): number | null {
  if (!summary?.quantiles || summary.quantiles.length < 3) return null;
  const midIdx = Math.floor(summary.quantiles.length / 2);
  const val = summary.quantiles[midIdx];
  return typeof val === "number" && Number.isFinite(val) ? val : null;
}

function topSignature(summary: ColumnSummary | null): string {
  if (!summary || summary.top.length === 0) return "";
  return summary.top.map((item) => `${item.level}:${item.count}`).join("|");
}

function quantilesEqual(a: number[] | null | undefined, b: number[] | null | undefined): boolean {
  if (!a && !b) return true;
  if (!a || !b || a.length !== b.length) return false;
  return a.every((val, idx) => Math.abs(val - b[idx]) <= EPSILON);
}

/** Computes truthful Before/After deltas and scan-friendly change highlights for a single column summary pair. */
export function summarizeDistributionChange(dist: ColumnDistribution): DistributionChangeSummary {
  const { column, before, after } = dist;
  const rows = formatSignedDelta(before?.n, after?.n);
  const missingBase = formatSignedDelta(before?.missing, after?.missing);
  const missing = {
    ...missingBase,
    beforePct: formatPercent(before?.missing, before?.n),
    afterPct: formatPercent(after?.missing, after?.n),
  };
  const mean = formatSignedDelta(before?.mean, after?.mean);
  const sd = formatSignedDelta(before?.sd, after?.sd);
  const median = formatSignedDelta(readMedian(before), readMedian(after));
  const distinct = formatSignedDelta(before?.distinct, after?.distinct);
  const topChanged = topSignature(before) !== topSignature(after);

  let status: DistributionChangeSummary["status"] = "unchanged";
  if (!before && after) {
    status = "added";
  } else if (before && !after) {
    status = "removed";
  } else if (
    rows.direction !== "flat" ||
    missing.direction !== "flat" ||
    mean.direction !== "flat" ||
    sd.direction !== "flat" ||
    median.direction !== "flat" ||
    distinct.direction !== "flat" ||
    topChanged ||
    !quantilesEqual(before?.quantiles, after?.quantiles)
  ) {
    status = "changed";
  }

  const highlights: DistributionHighlight[] = [];
  if (status === "added") {
    highlights.push({ key: "added", label: "new column", tone: "complete" });
  } else if (status === "removed") {
    highlights.push({ key: "removed", label: "removed", tone: "attention" });
  } else {
    if (missing.direction !== "flat" && missing.text) {
      highlights.push({
        key: "missing",
        label: `missing ${missing.text}`,
        tone: missing.direction === "up" ? "attention" : "complete",
      });
    }
    if (rows.direction !== "flat" && rows.text) {
      highlights.push({
        key: "n",
        label: `n ${rows.text}`,
        tone: rows.direction === "down" ? "attention" : "neutral",
      });
    }
    if (mean.direction !== "flat" && mean.text) {
      highlights.push({ key: "mean", label: `mean ${mean.text}`, tone: "neutral" });
    } else if (median.direction !== "flat" && median.text) {
      highlights.push({ key: "median", label: `median ${median.text}`, tone: "neutral" });
    }
    if (distinct.direction !== "flat" && distinct.text) {
      highlights.push({ key: "distinct", label: `distinct ${distinct.text}`, tone: "neutral" });
    }
    if (highlights.length === 0 && topChanged) {
      highlights.push({ key: "top", label: "top values shifted", tone: "neutral" });
    }
    if (highlights.length === 0 && sd.direction !== "flat" && sd.text) {
      highlights.push({ key: "sd", label: `sd ${sd.text}`, tone: "neutral" });
    }
  }

  return {
    column,
    status,
    rows,
    missing,
    mean,
    sd,
    median,
    distinct,
    topChanged,
    highlights,
  };
}

/** Builds a stable identity key for a finding reference without collapsing distinct checks/columns. */
export function findingRefKey(ref: FindingRef): string {
  return `${ref.check}::${ref.kind}::${ref.columns.join(",")}`;
}

export function summarizeFindingChanges(
  gone: readonly FindingRef[],
  added: readonly FindingRef[],
): FindingChangesSummary {
  const dedupe = (items: readonly FindingRef[]): FindingRef[] => {
    const seen = new Set<string>();
    const out: FindingRef[] = [];
    for (const item of items) {
      const key = findingRefKey(item);
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(item);
    }
    return out;
  };
  const uniqueGone = dedupe(gone);
  const uniqueNew = dedupe(added);
  return {
    gone: uniqueGone,
    predictedNew: uniqueNew,
    resolvedCount: uniqueGone.length,
    predictedNewCount: uniqueNew.length,
    hasAny: uniqueGone.length > 0 || uniqueNew.length > 0,
  };
}

export function formatEvidenceType(type?: string): string | null {
  if (!type) return null;
  const normalized = type.trim().toLowerCase();
  if (!normalized) return null;
  const labels: Record<string, string> = {
    documented: "Documented",
    observed: "Observed",
    inferred: "Inferred",
    user_provided: "User-provided",
    "user-provided": "User-provided",
    assumption: "Assumption",
  };
  return labels[normalized] ?? normalized.replaceAll("_", " ");
}

export function formatStepTier(stepClass?: string): string | null {
  if (!stepClass) return null;
  const normalized = stepClass.trim().toLowerCase();
  if (!normalized) return null;
  const labels: Record<string, string> = {
    format: "Format",
    value: "Value",
    rows: "Row / entity",
    outcome: "Outcome",
  };
  return labels[normalized] ?? normalized.replaceAll("_", " ");
}

export function formatExecutionMode(mode?: string): string | null {
  if (!mode) return null;
  const normalized = mode.trim().toLowerCase();
  if (!normalized) return null;
  const labels: Record<string, string> = {
    guided: "Guided",
    together: "Together",
    auto: "Auto",
  };
  return labels[normalized] ?? normalized;
}

/** Counts total measured columns affected across distributions, cells_by_column, added, and removed columns. */
export function countAffectedColumns(impact: ImpactSummary): number {
  const cols = new Set<string>();
  for (const entry of impact.cellsByColumn) cols.add(entry.column);
  for (const dist of impact.distributions) cols.add(dist.column);
  for (const col of impact.columnsAdded) cols.add(col);
  for (const col of impact.columnsRemoved) cols.add(col);
  return cols.size;
}
