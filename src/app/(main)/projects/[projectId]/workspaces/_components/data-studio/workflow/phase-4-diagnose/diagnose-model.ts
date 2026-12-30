import type {
  CardsResponse,
  CoverageCard,
  CoverageEntry,
  CritiqueDisagreement,
  CritiqueResponse,
  DataHandoffDocument,
  DataProgressResponse,
  FindingCard,
  FindingItem,
  FindingStatus,
} from "@/lib/api/services/dsw";
import { NON_PROBLEM_KINDS } from "@/lib/api/services/dsw/studio-summary";
import { ApiError } from "@/types/api";

import {
  datasetDetailHref,
  datasetsListHref,
  describeStudioError,
  type StudioInlineError,
} from "../../data-studio-errors";

export type FindingSeverity = "high" | "medium" | "low";

export type CleanConditionStatus = "met" | "needs_action" | "pending_verify";

export interface CleanConditionItem {
  key: "findings" | "steps" | "rebuild" | "rerun" | "coverage";
  number: 1 | 2 | 3 | 4 | 5;
  title: string;
  status: CleanConditionStatus;
  detail: string;
}

export interface DiagnoseFindingEntry {
  finding: FindingItem;
  card: FindingCard | null;
  severity: FindingSeverity;
  kindLabel: string;
  countChips: string[];
  evidenceText: string;
}

export interface FindingGroup {
  key: string;
  label: string;
  entries: DiagnoseFindingEntry[];
  unclassifiedCount: number;
}

export interface CoverageSummary {
  total: number;
  checked: number;
  notApplicable: number;
  unchecked: number;
  seeAlsoCount: number;
}

export interface CritiqueSummary {
  state: "none" | "running" | "done" | "not_independent" | "stale" | "failed" | "unavailable";
  openUndecided: number;
  resolvedCount: number;
  unreproducedCount: number;
  rejectedCount: number;
  totalDisagreements: number;
}

const HIGH_SEVERITY_KINDS = new Set([
  "leakage",
  "leakage_signal",
  "sorted_by_outcome",
  "exact_duplicates",
  "invalid_weights",
  "label_issues",
  "mixed_types",
  "cross_rules",
  "end_code",
  "out_of_range",
  "unit_time_order",
  "attrition",
]);

const MEDIUM_SEVERITY_KINDS = new Set([
  "missing_word",
  "zero_inflation",
  "zero_at_end",
  "drift",
  "change_points",
  "linear_combination",
  "cluster_icc",
  "repeated_configuration",
  "co_missing",
  "little_mcar",
  "extreme_values",
  "mcd",
  "isolation_forest",
  "careless",
  "unit_attribute_varies",
  "time_gaps",
]);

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
  sorted_by_outcome: "Sorted by outcome",
  leakage: "Target leakage",
  leakage_signal: "Leakage signal",
  label_issues: "Label issues",
  outcome_profile: "Outcome profile",
  outcome_association: "Outcome association",
  noise_reference: "Noise reference",
  leakage_reference: "Leakage reference",
};

const COVERAGE_KIND_LABELS: Record<string, string> = {
  missing: "Missingness & MCAR",
  disguised_missing: "Disguised missing codes",
  duplicates: "Exact duplicate rows",
  repeated_units: "Repeated units & keys",
  outliers: "Univariate & multivariate outliers",
  unit_errors: "Unit of measurement errors",
  label_errors: "Label errors",
  careless_responding: "Careless survey responding",
  leakage: "Target leakage",
  temporal_drift: "Temporal & row-order drift",
  sorted_by_outcome: "File sorted by outcome",
  inconsistency: "Cross-column inconsistencies",
  mixed_types: "Mixed types in a column",
  structured_text: "Structured text columns",
  rounding: "Digit rounding, floor & ceiling",
  zero_inflation: "Meaningful zeros",
  sparse_levels: "Sparse levels & rare events",
  collinearity: "Collinearity & linear combinations",
  clustering: "Group clustering (ICC)",
  class_imbalance: "Class imbalance",
  time_gaps: "Time gaps & irregular steps",
  unit_time: "Within-unit time order & attrition",
  unit_attributes: "Varying unit attributes",
  survey_weights: "Survey weights",
};

const COVERAGE_REASON_LABELS: Record<string, string> = {
  no_check_in_suite: "No automated check in current suite (manual / domain check needed)",
  not_run: "Check has not run on this dataset version",
  no_outcome: "No outcome column declared",
  numeric_outcome: "Applies only to categorical outcomes",
  no_item_block: "No multi-item survey block detected",
  too_few_columns: "Too few applicable columns",
  too_few_rows: "Too few rows for this test",
  no_noise: "No permutation noise baseline",
  rows_of_several_units: "Rows belong to multiple units (row-order drift skipped)",
  no_role_time: "No column confirmed with role 'time'",
  no_role_unit: "No column confirmed with role 'unit'",
  no_role_unit_time: "Requires both 'unit' and 'time' column roles",
  no_role_weight: "No column confirmed with role 'weight'",
  not_sealed: "Waiting for confirmation seal decision",
};

const numFmt = new Intl.NumberFormat("en-US");

export function isProblemFinding(finding: FindingItem): boolean {
  return !NON_PROBLEM_KINDS.has(finding.kind);
}

export function deriveFindingSeverity(finding: FindingItem): FindingSeverity {
  if (HIGH_SEVERITY_KINDS.has(finding.kind) || HIGH_SEVERITY_KINDS.has(finding.check)) {
    return "high";
  }
  if (MEDIUM_SEVERITY_KINDS.has(finding.kind) || MEDIUM_SEVERITY_KINDS.has(finding.check)) {
    return "medium";
  }
  return "low";
}

export function formatFindingKind(kind: string): string {
  if (kind in FINDING_KIND_LABELS) return FINDING_KIND_LABELS[kind];
  return kind.replace(/_/g, " ").replace(/^\w/, (ch) => ch.toUpperCase());
}

export function formatCoverageKind(kind: string, fallbackName?: string): string {
  if (kind in COVERAGE_KIND_LABELS) return COVERAGE_KIND_LABELS[kind];
  if (fallbackName?.trim()) return fallbackName;
  return kind.replace(/_/g, " ").replace(/^\w/, (ch) => ch.toUpperCase());
}

export function formatCoverageReason(reason: string): string {
  if (reason in COVERAGE_REASON_LABELS) return COVERAGE_REASON_LABELS[reason];
  return reason.replace(/_/g, " ");
}

/** A point somebody still has to answer; nothing is asked of a minor one. */
export function isUnanswered({ status, point }: CritiqueDisagreement): boolean {
  if (status !== "open" || !point || point.closed || point.level === "minor") return false;
  return point.answer === null || (point.answer === "fixed" && point.closed === false);
}

export function formatDisagreementKind(kind: CritiqueDisagreement["kind"]): string {
  switch (kind) {
    case "missed":
      return "Missed problem";
    case "step":
      return "Step disagreement";
    case "conclusion":
      return "Conclusion sensitivity";
    default:
      return "Point of the review";
  }
}

export function readDisagreementReplays(disagreement: CritiqueDisagreement): Record<string, string> {
  const candidate = (disagreement as CritiqueDisagreement & { replays?: unknown }).replays;
  if (!candidate || typeof candidate !== "object" || Array.isArray(candidate)) return {};
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(candidate as Record<string, unknown>)) {
    if (typeof v === "string") out[k] = v;
  }
  return out;
}

export function readCoverageNotConsidered(entry: CoverageEntry): { n: number; columns: string[] } | null {
  const candidate = (entry as CoverageEntry & { not_considered?: unknown }).not_considered;
  if (!candidate || typeof candidate !== "object" || Array.isArray(candidate)) return null;
  const obj = candidate as Record<string, unknown>;
  const columns = Array.isArray(obj.columns) ? obj.columns.filter((c): c is string => typeof c === "string") : [];
  const n = typeof obj.n === "number" ? obj.n : columns.length;
  return n > 0 || columns.length > 0 ? { n, columns } : null;
}

function formatCountChips(finding: FindingItem): string[] {
  const chips: string[] = [];
  for (const [key, value] of Object.entries(finding.counts ?? {})) {
    if (typeof value === "number" && Number.isFinite(value)) {
      const label = key.replace(/^n_/, "").replace(/_/g, " ");
      chips.push(`${label}: ${numFmt.format(value)}`);
    } else if (key === "levels" && value && typeof value === "object" && !Array.isArray(value)) {
      const entries = Object.entries(value as Record<string, unknown>);
      const total = entries.reduce((sum, [, v]) => sum + (typeof v === "number" ? v : 0), 0);
      if (total > 0) chips.push(`matched cells: ${numFmt.format(total)}`);
    }
  }
  for (const [key, value] of Object.entries(finding.statistics ?? {})) {
    if (key === "readings" || key === "skill" || key === "levels" || key === "configuration_columns") continue;
    if (typeof value === "number" && Number.isFinite(value)) {
      if (key === "p_value") {
        chips.push(value < 0.001 ? "p < 0.001" : `p = ${value.toFixed(3)}`);
      } else if (key === "value" && value >= 0 && value <= 1 && finding.kind.includes("share")) {
        chips.push(`${(value * 100).toFixed(1)}%`);
      } else {
        const label = key.replace(/_/g, " ");
        chips.push(`${label}: ${Number.isInteger(value) ? numFmt.format(value) : value.toFixed(3)}`);
      }
    }
  }
  return chips.slice(0, 5);
}

/** Merges detailed history from source-specific queries (`agent`, `rejected`) into the full findings list. */
export function mergeFindingsWithHistory(
  allFindings: FindingItem[],
  agentFindings: FindingItem[] | undefined,
  rejectedFindings: FindingItem[] | undefined,
): FindingItem[] {
  const historyById = new Map<string, FindingItem[]>();
  for (const list of [agentFindings, rejectedFindings]) {
    for (const item of list ?? []) {
      if (item.history && item.history.length > 0) {
        historyById.set(item.id, item.history);
      }
    }
  }
  if (historyById.size === 0) return allFindings;
  return allFindings.map((item) => {
    const history = historyById.get(item.id);
    if (!history || (item.history && item.history.length >= history.length)) return item;
    return { ...item, history };
  });
}

export function buildDiagnoseEntries(
  findings: FindingItem[],
  cards: CardsResponse | undefined,
): DiagnoseFindingEntry[] {
  const cardById = new Map((cards?.findings ?? []).map((c) => [c.id, c]));
  return findings.map((finding) => {
    const card = cardById.get(finding.id) ?? null;
    const kindLabel = formatFindingKind(finding.kind);
    const evidenceText =
      card?.observed ||
      card?.explanation.short ||
      finding.reason ||
      `${finding.check} flagged ${finding.columns.length > 0 ? finding.columns.join(", ") : "the table"}.`;

    return {
      finding,
      card,
      severity: deriveFindingSeverity(finding),
      kindLabel,
      countChips: formatCountChips(finding),
      evidenceText,
    };
  });
}

const STATUS_GROUP_ORDER: { status: FindingStatus; label: string }[] = [
  { status: "unknown", label: "Unclassified (needs decision)" },
  { status: "error", label: "Errors (needs treatment)" },
  { status: "signal", label: "Signals (real pattern — keep)" },
];

const SEVERITY_RANK: Record<FindingSeverity, number> = {
  high: 0,
  medium: 1,
  low: 2,
};

export function groupFindingsByStatus(entries: DiagnoseFindingEntry[]): FindingGroup[] {
  const groups: FindingGroup[] = [];
  for (const { status, label } of STATUS_GROUP_ORDER) {
    const matching = entries
      .filter((entry) => entry.finding.status === status)
      .sort((a, b) => SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity]);
    if (matching.length === 0) continue;
    groups.push({
      key: status,
      label,
      entries: matching,
      unclassifiedCount: status === "unknown" ? matching.length : 0,
    });
  }
  return groups;
}

export function groupFindingsByCheck(entries: DiagnoseFindingEntry[]): FindingGroup[] {
  const byCheck = new Map<string, DiagnoseFindingEntry[]>();
  for (const entry of entries) {
    const list = byCheck.get(entry.finding.check) ?? [];
    list.push(entry);
    byCheck.set(entry.finding.check, list);
  }
  return Array.from(byCheck.entries())
    .map(([check, list]) => {
      const sorted = [...list].sort((a, b) => {
        if (a.finding.status === "unknown" && b.finding.status !== "unknown") return -1;
        if (a.finding.status !== "unknown" && b.finding.status === "unknown") return 1;
        return SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity];
      });
      return {
        key: check,
        label: check,
        entries: sorted,
        unclassifiedCount: sorted.filter((e) => e.finding.status === "unknown" && e.finding.source !== "rejected")
          .length,
      };
    })
    .sort((a, b) => b.unclassifiedCount - a.unclassifiedCount || b.entries.length - a.entries.length);
}

export function summarizeCoverage(coverage: CoverageCard | undefined): CoverageSummary {
  const entries = coverage?.entries ?? [];
  return {
    total: entries.length,
    checked: entries.filter((e) => e.state === "checked").length,
    notApplicable: entries.filter((e) => e.state === "not_applicable").length,
    unchecked: entries.filter((e) => e.state === "unchecked").length,
    seeAlsoCount: coverage?.see_also?.length ?? 0,
  };
}

export function summarizeCritique(critique: CritiqueResponse | undefined): CritiqueSummary {
  if (!critique) {
    return {
      state: "none",
      openUndecided: 0,
      resolvedCount: 0,
      unreproducedCount: 0,
      rejectedCount: 0,
      totalDisagreements: 0,
    };
  }
  if (critique.state === "running") {
    return {
      state: "running",
      openUndecided: 0,
      resolvedCount: 0,
      unreproducedCount: 0,
      rejectedCount: 0,
      totalDisagreements: 0,
    };
  }
  const list = critique.critique?.disagreements ?? [];
  return {
    state: critique.state,
    openUndecided: list.filter(isUnanswered).length,
    resolvedCount: list.filter((d) => Boolean(d.point?.closed || d.point?.answer)).length,
    unreproducedCount: list.filter((d) => d.status === "unreproduced").length,
    rejectedCount: list.filter((d) => d.status === "rejected").length,
    totalDisagreements: list.length,
  };
}

/**
 * Computes proximity to the 5 clean-data conditions using only what the backend reports across
 * `progress`, `findings`, `coverage`, and `handoff` (never fabricates verification passes).
 */
export function deriveCleanConditions(params: {
  progress: DataProgressResponse;
  findings: FindingItem[];
  coverage: CoverageCard | undefined;
  handoff: DataHandoffDocument | undefined;
}): CleanConditionItem[] {
  const { progress, findings, coverage, handoff } = params;
  const activeProblems = findings.filter((f) => isProblemFinding(f) && f.source !== "rejected");
  const unclassifiedCount = activeProblems.filter((f) => f.status === "unknown").length;
  const errorCount = activeProblems.filter((f) => f.status === "error").length;
  const signalCount = activeProblems.filter((f) => f.status === "signal").length;

  const verification = progress.verification ?? handoff?.verification ?? null;
  const treatPhase = progress.phases?.find((p) => p.key === "treat");
  const pendingSteps = typeof treatPhase?.pending === "number" ? treatPhase.pending : 0;
  const totalSteps = typeof treatPhase?.steps === "number" ? treatPhase.steps : 0;
  const inFoldCount = (progress.constraints ?? []).filter((c) => c.kind === "learn_in_fold").length;
  const covSummary = summarizeCoverage(coverage);

  // Condition 1: Every finding has a status / treatment
  let c1Status: CleanConditionStatus = "met";
  let c1Detail = "No problem findings require classification.";
  if (unclassifiedCount > 0) {
    c1Status = "needs_action";
    c1Detail = `${unclassifiedCount} of ${activeProblems.length} active problem${activeProblems.length === 1 ? "" : "s"} still unclassified (${errorCount} error, ${signalCount} signal).`;
  } else if (errorCount > 0 && !verification?.clean) {
    c1Status = "needs_action";
    c1Detail = `All ${activeProblems.length} classified (${errorCount} error${errorCount === 1 ? "" : "s"} need treatment in Phase 5).`;
  } else if (activeProblems.length > 0) {
    c1Status = "met";
    c1Detail = `All ${activeProblems.length} active finding${activeProblems.length === 1 ? "" : "s"} accounted for (${signalCount} signal, ${errorCount} error).`;
  }

  // Condition 2: Layer 2 steps pass row-locality & outcome rules
  let c2Status: CleanConditionStatus = "pending_verify";
  let c2Detail = "No recipe steps verified yet (checked in Phase 5 & Phase 7).";
  if (verification?.clean) {
    c2Status = "met";
    c2Detail = `Verified clean (${totalSteps} step${totalSteps === 1 ? "" : "s"}${inFoldCount > 0 ? `, ${inFoldCount} handed to fold` : ""}).`;
  } else if (pendingSteps > 0) {
    c2Status = "needs_action";
    c2Detail = `${pendingSteps} proposed step${pendingSteps === 1 ? "" : "s"} awaiting preview & approval in Phase 5.`;
  } else if (totalSteps > 0) {
    c2Status = "pending_verify";
    c2Detail = `${totalSteps} recipe step${totalSteps === 1 ? "" : "s"} recorded; run Phase 7 Verify to confirm locality & outcome rules.`;
  }

  // Condition 3: Reproducible rebuild from raw + recipe
  const hasHashes = Boolean(handoff?.clean_version?.tier2_sha256 && handoff?.clean_version?.recipe_sha256);
  let c3Status: CleanConditionStatus = "pending_verify";
  let c3Detail = hasHashes
    ? `Tier 2 v${handoff?.clean_version.number ?? 1} hashes recorded; clean-process rebuild runs in Phase 7.`
    : "Clean-process rebuild from Layer 0 + recipe is checked in Phase 7 Verify.";
  if (verification) {
    c3Status = verification.clean ? "met" : "needs_action";
    c3Detail = verification.clean
      ? "Clean-process rebuild matched recorded Layer 2 & recipe hashes."
      : "Latest verification did not pass all conditions — inspect in Phase 7.";
  }

  // Condition 4: Re-run of checks yields no new unhandled findings
  let c4Status: CleanConditionStatus = "pending_verify";
  let c4Detail = "Suite re-run on Layer 2 runs during Phase 7 Verify.";
  if (verification) {
    c4Status = verification.clean ? "met" : "needs_action";
    c4Detail = verification.clean
      ? "Layer 2 re-check found no unhandled findings."
      : "Re-verify after addressing remaining errors or new findings.";
  }

  // Condition 5: Coverage card explicitly records unchecked error kinds
  let c5Status: CleanConditionStatus = "pending_verify";
  let c5Detail = "Coverage card not computed yet.";
  if (covSummary.total > 0) {
    c5Status = "met";
    c5Detail =
      covSummary.unchecked > 0
        ? `${covSummary.checked}/${covSummary.total} checked · ${covSummary.unchecked} unchecked explicitly logged as limitations.`
        : `${covSummary.checked}/${covSummary.total} checked · ${covSummary.notApplicable} not applicable · 0 unchecked gaps.`;
  }

  return [
    {
      key: "findings",
      number: 1,
      title: "Findings classified & treated",
      status: c1Status,
      detail: c1Detail,
    },
    {
      key: "steps",
      number: 2,
      title: "Row-local & outcome-blind steps",
      status: c2Status,
      detail: c2Detail,
    },
    {
      key: "rebuild",
      number: 3,
      title: "Reproducible from raw + recipe",
      status: c3Status,
      detail: c3Detail,
    },
    {
      key: "rerun",
      number: 4,
      title: "Re-check clean on Layer 2",
      status: c4Status,
      detail: c4Detail,
    },
    {
      key: "coverage",
      number: 5,
      title: "Coverage gaps explicitly logged",
      status: c5Status,
      detail: c5Detail,
    },
  ];
}

export type DiagnoseErrorArea = "checks" | "findings" | "classify" | "restore" | "coverage" | "critique" | "decision";

export function describeDiagnoseError(
  error: unknown,
  context: {
    area: DiagnoseErrorArea;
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
      : "The request could not be completed. Review the details and try again.";
  const datasetHref = context.datasetId
    ? datasetDetailHref(context.projectId, context.datasetId)
    : datasetsListHref(context.projectId);

  switch (code) {
    case "DATASET_FILE_MISSING":
      return {
        code,
        title: "Dataset file missing",
        message,
        actions: [
          { kind: "upload_dataset", label: "Upload dataset again", href: datasetHref },
          { kind: "choose_data", label: "Switch dataset version" },
        ],
      };

    case "FORBIDDEN":
    case "PROJECT_NOT_WRITABLE":
      return {
        code,
        title: "Write access required",
        message,
        actions: [],
      };

    case "VALIDATION_ERROR":
      return {
        code,
        title: "Check the form inputs",
        message,
        actions: [],
      };

    case "CRITIQUE_RUNNING":
      return {
        code,
        title: "Independent critique already running",
        message,
        actions: [{ kind: "retry", label: "Refresh status" }],
      };

    case "NO_CRITIQUE":
      return {
        code,
        title: "No active critique to decide on",
        message,
        actions: [{ kind: "retry", label: "Refresh critique" }],
      };

    case "POINT_NOT_OPEN":
      return {
        code,
        title: "This point takes no answer",
        message,
        actions: [{ kind: "retry", label: "Refresh critique" }],
      };

    case "NOT_FOUND":
      return {
        code,
        title: context.area === "decision" ? "Disagreement not found" : "Resource not found",
        message,
        actions: [{ kind: "retry", label: "Refresh" }],
      };

    case "DATA_REFUSED": {
      const titles: Record<Exclude<DiagnoseErrorArea, "checks">, string> = {
        findings: "Findings unavailable",
        classify: "Classification refused",
        restore: "Could not restore finding",
        coverage: "Coverage card unavailable",
        critique: "Critique request refused",
        decision: "Decision refused",
      };
      return {
        code,
        title: titles[context.area],
        message,
        actions:
          context.area === "findings" || context.area === "coverage"
            ? [{ kind: "choose_data", label: "Run checks" }]
            : [],
      };
    }

    default: {
      const titles: Record<Exclude<DiagnoseErrorArea, "checks">, string> = {
        findings: "Could not load findings",
        classify: "Could not save classification",
        restore: "Could not restore finding",
        coverage: "Could not load coverage card",
        critique: "Could not load or start critique",
        decision: "Could not record decision",
      };
      return {
        code,
        title: titles[context.area],
        message,
        actions: [{ kind: "retry", label: "Try again" }],
      };
    }
  }
}
