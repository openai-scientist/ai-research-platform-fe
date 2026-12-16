import type {
  CleanVersionItem,
  CoverageCard,
  CritiqueState,
  DictionaryResponse,
  FindingItem,
  HandedVerification,
  Readiness,
  StepItem,
  VerificationResult,
} from "@/lib/api/services/dsw";

import { deriveReadinessView, type ReadinessView } from "../readiness-model";
import { extractFindingKeyMetric, isSurveyActiveFinding } from "../workflow/phase-3-survey/survey-model";
import { formatFindingKind, isProblemFinding, summarizeCoverage } from "../workflow/phase-4-diagnose/diagnose-model";
import {
  buildVersionTree,
  currentVersionId,
  type VersionNode,
  versionLabel,
} from "../workflow/phase-5-treat/treat-model";
import {
  type ConditionFact,
  englishVerdict,
  type VerificationView,
  viewLimitations,
} from "../workflow/phase-7-verify/verify-model";
import type { DiagnosisVerdictKey } from "./eda-visuals";

const ACTOR_PREFIX_RE =
  /^(?:(?:agent|user|system):[a-z_-]+:|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}:)\s*/i;

const EVIDENCE_PREFIX_RE = /^(?:measured|inferred|observed):\s*/i;

export function stripAgentPrefix(reason: string | null | undefined): string {
  if (!reason) return "";
  return reason.replace(ACTOR_PREFIX_RE, "").replace(EVIDENCE_PREFIX_RE, "").trim();
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

function asNonEmptyString(value: unknown): string | null {
  return typeof value === "string" && value.trim().length > 0 ? value.trim() : null;
}

function asNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

/* ============================================================================
 * 1. Unified Disposition & Open-Issues Contract (Spec §8 & §10.4)
 * ========================================================================== */

export type FindingDispositionKind = "open" | "error_unfixed" | "treated_by" | "signal" | "rejected" | "undecidable";

export interface ResolvedFindingDisposition {
  kind: FindingDispositionKind;
  /** Spec §8.4: true only when the issue still needs diagnosis or treatment. */
  isOpenIssue: boolean;
  /** True only when the finding has not been reviewed/classified in Diagnose yet. */
  needsReview: boolean;
  /** Approved or in-fold step ID that treats this finding. */
  stepId: string | null;
  /** Proposed (unapproved) step ID targeting this finding, if any. */
  proposedStepId: string | null;
  /** Linked limitation ID from verification limitations, if any. */
  limitationId: string | null;
  /** Normalized rationale/evidence text. */
  reason: string | null;
  /** Bucket for DiagnosisBreakdownChart (null for rejected findings). */
  chartVerdict: DiagnosisVerdictKey | null;
  /** Human-readable disposition label. */
  label: string;
}

export interface FindingDispositionContext {
  steps?: readonly StepItem[];
  limitations?: readonly Record<string, unknown>[];
}

function findLimitationIdForFinding(
  findingId: string,
  limitations: readonly Record<string, unknown>[] | undefined,
): string | null {
  if (!limitations || limitations.length === 0) return null;
  for (const rec of limitations) {
    if (asNonEmptyString(rec.kind) === "finding" && asNonEmptyString(rec.id) === findingId) {
      return findingId;
    }
  }
  return null;
}

function hasReviewedUnknownEvidence(finding: FindingItem): boolean {
  const rawReason = finding.reason?.trim() ?? "";
  if (!rawReason) return false;
  return ACTOR_PREFIX_RE.test(rawReason) && (finding.version > 1 || Boolean(finding.history?.length));
}

/**
 * Resolves a finding's disposition using only typed DSW API contract fields:
 * `source`, `status`, `version`, `history`, `reason`, `Step.findings`, and `limitations`.
 */
export function resolveFindingDisposition(
  finding: FindingItem,
  context: FindingDispositionContext = {},
): ResolvedFindingDisposition {
  const steps = context.steps ?? [];
  const treatingStep =
    steps.find(
      (step) => (step.state === "approved" || step.state === "in_fold") && step.findings.includes(finding.id),
    ) ?? null;
  const proposedStep = steps.find((step) => step.state === "proposed" && step.findings.includes(finding.id)) ?? null;
  const limitationId = findLimitationIdForFinding(finding.id, context.limitations);
  const cleanReason = stripAgentPrefix(finding.reason) || null;

  if (finding.source === "rejected") {
    return {
      kind: "rejected",
      isOpenIssue: false,
      needsReview: false,
      stepId: null,
      proposedStepId: null,
      limitationId: null,
      reason: cleanReason,
      chartVerdict: null,
      label: "Rejected",
    };
  }

  if (treatingStep) {
    return {
      kind: "treated_by",
      isOpenIssue: false,
      needsReview: false,
      stepId: treatingStep.id,
      proposedStepId: null,
      limitationId,
      reason: cleanReason ?? (stripAgentPrefix(treatingStep.reason) || null),
      chartVerdict: "error",
      label: "Treated by step",
    };
  }

  if (finding.status === "signal") {
    return {
      kind: "signal",
      isOpenIssue: false,
      needsReview: false,
      stepId: null,
      proposedStepId: null,
      limitationId: null,
      reason: cleanReason,
      chartVerdict: "signal",
      label: "Signal · Keep",
    };
  }

  if (finding.status === "error") {
    return {
      kind: "error_unfixed",
      isOpenIssue: true,
      needsReview: false,
      stepId: null,
      proposedStepId: proposedStep?.id ?? null,
      limitationId,
      reason: cleanReason,
      chartVerdict: "error",
      label: proposedStep ? "Error · Step proposed" : "Error · Needs treatment",
    };
  }

  // status === "unknown": distinguish reviewed undecidable/limitation vs truly open (Spec §8.1, §10.4)
  if (limitationId !== null || hasReviewedUnknownEvidence(finding)) {
    return {
      kind: "undecidable",
      isOpenIssue: false,
      needsReview: false,
      stepId: null,
      proposedStepId: null,
      limitationId,
      reason: cleanReason,
      chartVerdict: "limitation",
      label: "Undecidable · Limitation",
    };
  }

  return {
    kind: "open",
    isOpenIssue: true,
    needsReview: true,
    stepId: null,
    proposedStepId: proposedStep?.id ?? null,
    limitationId: null,
    reason: cleanReason,
    chartVerdict: "remaining",
    label: "Open · Needs decision",
  };
}

/** Spec §8.3 stable issue identity across revisions using real FindingItem fields. */
export function findingIdentityKey(finding: FindingItem): string {
  const cols = [...finding.columns].sort().join(",");
  const discriminatorParts: string[] = [];

  if (finding.statistics?.value !== undefined && finding.statistics.value !== null) {
    discriminatorParts.push(`val=${String(finding.statistics.value)}`);
  }
  const levels = asRecord(finding.counts?.levels);
  if (levels) {
    const tokens = Object.keys(levels).sort().slice(0, 4).join("|");
    if (tokens) discriminatorParts.push(`tokens=${tokens}`);
  }
  const paramKeys = Object.keys(finding.params ?? {}).sort();
  if (paramKeys.length > 0 && discriminatorParts.length === 0) {
    discriminatorParts.push(
      paramKeys
        .slice(0, 3)
        .map((k) => `${k}=${String(finding.params[k])}`)
        .join("&"),
    );
  }

  const base = `${finding.check}::${finding.kind}::${cols || "__table__"}`;
  return discriminatorParts.length > 0 ? `${base}::${discriminatorParts.join(";")}` : base;
}

export interface EvaluatedFinding {
  finding: FindingItem;
  identityKey: string;
  kindLabel: string;
  keyMetric: string | null;
  disposition: ResolvedFindingDisposition;
  stale: boolean;
  staleReason: string | null;
  staleColumns: string[];
}

/* ============================================================================
 * 2. Stale Dependency Contract (Spec §10.2 & VR-02)
 * ========================================================================== */

export interface FindingStaleContext {
  approvedSteps: readonly StepItem[];
  headVersionId: string | null;
  verificationCleanForCurrent: boolean;
}

/**
 * Flags a finding as stale only when an approved step modifies columns it reads (or table rows for
 * table-wide findings), and the finding is not already treated, rejected, built on the current head
 * clean version, or verified clean on the current version.
 */
export function resolveFindingStaleState(
  finding: FindingItem,
  disposition: ResolvedFindingDisposition,
  context: FindingStaleContext,
): { stale: boolean; reason: string | null; affectedColumns: string[] } {
  if (
    context.approvedSteps.length === 0 ||
    context.verificationCleanForCurrent ||
    disposition.kind === "treated_by" ||
    disposition.kind === "rejected"
  ) {
    return { stale: false, reason: null, affectedColumns: [] };
  }

  if (context.headVersionId && finding.based_on.includes(context.headVersionId)) {
    return { stale: false, reason: null, affectedColumns: [] };
  }

  const modifiedCols = new Set<string>();
  let hasTableWideMutation = false;
  for (const step of context.approvedSteps) {
    if (step.columns.length === 0 || step.step_class === "rows") {
      hasTableWideMutation = true;
    }
    for (const col of step.columns) {
      modifiedCols.add(col);
    }
  }

  if (finding.columns.length === 0) {
    if (!hasTableWideMutation) return { stale: false, reason: null, affectedColumns: [] };
    return {
      stale: true,
      reason: "Table rows changed by an approved step; re-check needed.",
      affectedColumns: [],
    };
  }

  const intersection = finding.columns.filter((col) => modifiedCols.has(col));
  if (intersection.length === 0) {
    return { stale: false, reason: null, affectedColumns: [] };
  }

  return {
    stale: true,
    reason: `Depends on modified column${intersection.length === 1 ? "" : "s"} (${intersection.join(", ")}); re-check needed.`,
    affectedColumns: intersection,
  };
}

/** Spec §8.4 unified evaluation and `openIssues` predicate across Survey, Diagnose, Treat, and Verify. */
export function evaluateFindings(params: {
  findings: readonly FindingItem[];
  steps: readonly StepItem[];
  limitations?: readonly Record<string, unknown>[];
  headVersionId: string | null;
  verificationCleanForCurrent: boolean;
}): EvaluatedFinding[] {
  const approvedSteps = params.steps.filter((s) => s.state === "approved");
  return params.findings.filter(isProblemFinding).map((finding) => {
    const disposition = resolveFindingDisposition(finding, {
      steps: params.steps,
      limitations: params.limitations,
    });
    const staleState = resolveFindingStaleState(finding, disposition, {
      approvedSteps,
      headVersionId: params.headVersionId,
      verificationCleanForCurrent: params.verificationCleanForCurrent,
    });
    return {
      finding,
      identityKey: findingIdentityKey(finding),
      kindLabel: formatFindingKind(finding.kind),
      keyMetric: extractFindingKeyMetric(finding),
      disposition,
      stale: staleState.stale,
      staleReason: staleState.reason,
      staleColumns: staleState.affectedColumns,
    };
  });
}

export function openIssues(evaluated: readonly EvaluatedFinding[]): EvaluatedFinding[] {
  return evaluated.filter((item) => item.disposition.isOpenIssue);
}

/* ============================================================================
 * 3. Survey Data Health Dashboard Model (Sample vs Full Dataset)
 * ========================================================================== */

export interface SurveyStructuralSignal {
  id: string;
  kindLabel: string;
  metric: string | null;
  columns: string[];
  part: "all" | "exploration";
  dispositionKind: FindingDispositionKind;
  stale: boolean;
}

export interface SurveyHealthSummary {
  datasetScope: {
    totalRows: number;
    totalColumns: number;
    cleanVersionLabel: string | null;
    suiteVersion: string | null;
    checkScopeLabel: string;
    coverageAvailable: boolean;
    coverageChecked: number;
    coverageTotal: number;
    coverageUnchecked: number;
    coverageNotApplicable: number;
    coverageCheckedPct: number | null;
    activeFindings: number;
    openIssuesCount: number;
    needsReviewCount: number;
    treatedCount: number;
    resolvedNonErrorCount: number;
    rejectedCount: number;
    staleFindingsCount: number;
    flaggedColumns: number;
    tableWideFindings: number;
    outcomeWithheldCount: number;
    missingnessFindingsCount: number;
    duplicateMetric: string | null;
    describedColumns: number;
    confirmedRoles: number;
    forbiddenColumnsCount: number;
    structuralSignals: SurveyStructuralSignal[];
  };
  sampleScope: {
    previewRowCount: number;
    totalRows: number;
    isFullTableInPreview: boolean;
    sampleCoveragePct: number | null;
    maskingApplied: boolean;
    maskedColumnsCount: number;
    columnsWithPreviewBlanks: number;
    numericColumnsWithPreviewOutliers: number;
  };
}

const MISSINGNESS_KINDS = new Set([
  "missing_word",
  "end_code",
  "zero_at_end",
  "co_missing",
  "little_mcar",
  "zero_inflation",
]);

const STRUCTURAL_HIGHLIGHT_KINDS = new Set([
  "exact_duplicates",
  "missing_word",
  "end_code",
  "zero_at_end",
  "little_mcar",
  "drift",
  "change_points",
  "key_candidate",
  "unit_candidate",
  "repeated_configuration",
  "linear_combination",
  "cross_rules",
  "mixed_types",
]);

export function buildSurveyHealthSummary(params: {
  totalRows: number;
  totalColumns: number;
  previewRowCount: number;
  previewMaskingApplied: boolean;
  maskedColumnsCount: number;
  columnsWithPreviewBlanks: number;
  numericColumnsWithPreviewOutliers: number;
  allFindings: readonly FindingItem[];
  evaluatedFindings: readonly EvaluatedFinding[];
  coverage: CoverageCard | undefined;
  dictionary: DictionaryResponse | undefined;
  forbiddenColumnsCount: number;
  headVersion: CleanVersionItem | undefined;
  sealed: boolean;
  exploratoryOnly: boolean;
}): SurveyHealthSummary {
  const {
    totalRows,
    totalColumns,
    previewRowCount,
    previewMaskingApplied,
    maskedColumnsCount,
    columnsWithPreviewBlanks,
    numericColumnsWithPreviewOutliers,
    allFindings,
    evaluatedFindings,
    coverage,
    dictionary,
    forbiddenColumnsCount,
    headVersion,
    sealed,
    exploratoryOnly,
  } = params;

  const covSummary = summarizeCoverage(coverage);
  const coverageAvailable = covSummary.total > 0;
  const coverageCheckedPct = coverageAvailable ? Math.round((covSummary.checked / covSummary.total) * 100) : null;

  const activeEvaluated = evaluatedFindings.filter((item) => item.disposition.kind !== "rejected");
  const rejectedCount = evaluatedFindings.length - activeEvaluated.length;
  const openCount = activeEvaluated.filter((item) => item.disposition.isOpenIssue).length;
  const needsReviewCount = activeEvaluated.filter((item) => item.disposition.needsReview).length;
  const treatedCount = activeEvaluated.filter((item) => item.disposition.kind === "treated_by").length;
  const resolvedNonErrorCount = activeEvaluated.filter(
    (item) => item.disposition.kind === "signal" || item.disposition.kind === "undecidable",
  ).length;
  const staleFindingsCount = activeEvaluated.filter((item) => item.stale).length;

  const flaggedColSet = new Set<string>();
  let tableWideFindings = 0;
  for (const item of activeEvaluated) {
    if (item.finding.columns.length === 0 || item.finding.columns.length > Math.max(4, totalColumns * 0.5)) {
      tableWideFindings += 1;
    }
    for (const col of item.finding.columns) {
      flaggedColSet.add(col);
    }
  }

  const outcomeWithheldCount = allFindings.filter(
    (f) => f.reads_outcome && f.source !== "rejected" && f.kind !== "clear" && f.kind !== "skipped",
  ).length;

  const missingnessFindingsCount = activeEvaluated.filter((item) => MISSINGNESS_KINDS.has(item.finding.kind)).length;

  const duplicateFinding = activeEvaluated.find((item) => item.finding.kind === "exact_duplicates");
  let duplicateMetric: string | null = null;
  if (duplicateFinding) {
    const dupes = asNumber(duplicateFinding.finding.counts?.n_duplicates);
    duplicateMetric =
      dupes !== null
        ? `${dupes.toLocaleString("en-US")} duplicate row${dupes === 1 ? "" : "s"}`
        : (duplicateFinding.keyMetric ?? "Duplicate rows flagged");
  }

  const structuralSignals: SurveyStructuralSignal[] = activeEvaluated
    .filter(
      (item) =>
        isSurveyActiveFinding(item.finding) &&
        (STRUCTURAL_HIGHLIGHT_KINDS.has(item.finding.kind) || item.finding.columns.length === 0),
    )
    .slice(0, 6)
    .map((item) => ({
      id: item.finding.id,
      kindLabel: item.kindLabel,
      metric: item.keyMetric,
      columns: item.finding.columns,
      part: item.finding.part,
      dispositionKind: item.disposition.kind,
      stale: item.stale,
    }));

  const partsSeen = new Set(allFindings.filter((f) => f.source !== "rejected").map((f) => f.part));
  const checkScopeLabel =
    partsSeen.has("exploration") && partsSeen.has("all")
      ? "Full table & exploration split"
      : partsSeen.has("exploration")
        ? "Exploration split"
        : sealed && !exploratoryOnly
          ? "Holdout sealed · exploration split"
          : "Full dataset";

  const isFullTableInPreview = totalRows > 0 && previewRowCount >= totalRows;
  const sampleCoveragePct =
    totalRows > 0 && previewRowCount > 0 ? Math.min(100, Math.round((previewRowCount / totalRows) * 100)) : null;

  return {
    datasetScope: {
      totalRows,
      totalColumns,
      cleanVersionLabel: headVersion ? versionLabel(headVersion) : null,
      suiteVersion: coverage?.suite_version ?? null,
      checkScopeLabel,
      coverageAvailable,
      coverageChecked: covSummary.checked,
      coverageTotal: covSummary.total,
      coverageUnchecked: covSummary.unchecked,
      coverageNotApplicable: covSummary.notApplicable,
      coverageCheckedPct,
      activeFindings: activeEvaluated.length,
      openIssuesCount: openCount,
      needsReviewCount,
      treatedCount,
      resolvedNonErrorCount,
      rejectedCount,
      staleFindingsCount,
      flaggedColumns: flaggedColSet.size,
      tableWideFindings,
      outcomeWithheldCount,
      missingnessFindingsCount,
      duplicateMetric,
      describedColumns: dictionary?.columns.length ?? 0,
      confirmedRoles: (dictionary?.columns ?? []).filter((c) => Boolean(c.confirmed_by)).length,
      forbiddenColumnsCount,
      structuralSignals,
    },
    sampleScope: {
      previewRowCount,
      totalRows,
      isFullTableInPreview,
      sampleCoveragePct,
      maskingApplied: previewMaskingApplied,
      maskedColumnsCount,
      columnsWithPreviewBlanks,
      numericColumnsWithPreviewOutliers,
    },
  };
}

/* ============================================================================
 * 4. Verify Checks vs Readiness Model (Reuses shared deriveReadinessView)
 * ========================================================================== */

export type VerifyCheckTileState = "passed" | "failed" | "stale_passed" | "unverified_detail" | "not_run";

export interface VerifyCheckTile {
  name: string;
  label: string;
  hint: string;
  state: VerifyCheckTileState;
  facts: ConditionFact[];
  problems: string[];
}

export type VerifyChecksOverallStatus = "passed" | "failed" | "stale" | "summary_only" | "not_run";

export interface VerifySceneState {
  checks: {
    status: VerifyChecksOverallStatus;
    hasDetailedConditions: boolean;
    passedCount: number | null;
    totalCount: number | null;
    passRatio: number;
    tiles: VerifyCheckTile[];
    summaryText: string | null;
    staleReasons: string[];
  };
  readiness: ReadinessView & {
    limitationsCount: number;
    critiqueState: CritiqueState | "none";
    critiqueNote: string | null;
  };
  limitations: ReturnType<typeof viewLimitations>;
  staleVersions: VersionNode[];
}

export const VERIFY_GATE_COPY: Record<string, { label: string; hint: string }> = {
  findings: { label: "Findings handled", hint: "Every open issue classified, treated, or carried as a limitation" },
  steps: { label: "Recipe valid", hint: "Cleaning steps approved, row-local, and outcome-blind" },
  rebuild: { label: "Reproducible", hint: "Clean-process rebuild from Original + recipe matches hash" },
  rerun: { label: "Re-check clean", hint: "Re-running affected checks finds no unhandled issues" },
};

const DEFAULT_GATE_ORDER = ["findings", "steps", "rebuild", "rerun"] as const;

export function deriveVerifySceneState(params: {
  verifyView: VerificationView | null;
  verifyResult: VerificationResult | null;
  verifyEarlier: HandedVerification | null;
  readiness: Readiness | null | undefined;
  critiqueState: CritiqueState | null | undefined;
  progressCleanVersion: string | null;
  versionsList: readonly CleanVersionItem[];
  sortedSteps: readonly StepItem[];
}): VerifySceneState {
  const {
    verifyView,
    verifyResult,
    verifyEarlier,
    readiness,
    critiqueState,
    progressCleanVersion,
    versionsList,
    sortedSteps,
  } = params;

  const activeVersionId = currentVersionId(versionsList, progressCleanVersion);
  const versionTree = buildVersionTree(versionsList, sortedSteps, activeVersionId);
  const staleVersions = versionTree.filter((node) => node.stale);
  const currentVersionNode = versionTree.find((node) => node.isCurrent) ?? null;
  const approvedStepsCount = sortedSteps.filter((step) => step.state === "approved").length;

  const staleReasons: string[] = [];
  if (verifyResult?.clean_version && progressCleanVersion && verifyResult.clean_version !== progressCleanVersion) {
    staleReasons.push("A newer clean version was created after this verification ran.");
  }
  if (currentVersionNode?.stale) {
    staleReasons.push("The current clean version includes steps no longer approved in the Working Revision.");
  }
  if (
    currentVersionNode &&
    sortedSteps.length > 0 &&
    approvedStepsCount > currentVersionNode.stepIds.length &&
    (verifyView !== null || verifyEarlier !== null)
  ) {
    staleReasons.push("Approved recipe steps changed since the last clean version was built.");
  }

  const isVerificationStale = staleReasons.length > 0;
  const hasDetailedConditions = Boolean(verifyView && verifyView.conditions.length > 0);

  let checksStatus: VerifyChecksOverallStatus = "not_run";
  let passedCount: number | null = null;
  let totalCount: number | null = null;
  let passRatio = 0;
  let tiles: VerifyCheckTile[] = [];
  let summaryText: string | null = null;

  if (hasDetailedConditions && verifyView) {
    totalCount = verifyView.conditions.length;
    passedCount = verifyView.conditions.filter((c) => c.holds).length;
    passRatio = passedCount / totalCount;

    const allHold = verifyView.clean && passedCount === totalCount;
    checksStatus = isVerificationStale ? "stale" : allHold ? "passed" : "failed";

    tiles = verifyView.conditions.map((cond) => {
      const meta = VERIFY_GATE_COPY[cond.name.toLowerCase()] ?? {
        label: cond.title || cond.name,
        hint: cond.question,
      };
      const tileState: VerifyCheckTileState = cond.holds ? (isVerificationStale ? "stale_passed" : "passed") : "failed";
      return {
        name: cond.name,
        label: meta.label,
        hint: meta.hint,
        state: tileState,
        facts: cond.facts,
        problems: cond.problems,
      };
    });

    summaryText = englishVerdict(verifyView.label, verifyView.failing) ?? (verifyView.label || null);
  } else if (verifyEarlier || verifyView) {
    // Summary-only (no per-condition items): NEVER render 0/0 or claim individual checks passed.
    const summarySource = verifyView ?? verifyEarlier;
    checksStatus = isVerificationStale ? "stale" : "summary_only";
    tiles = DEFAULT_GATE_ORDER.map((name) => ({
      name,
      ...VERIFY_GATE_COPY[name],
      state: "unverified_detail",
      facts: [],
      problems: [],
    }));
    const labelText = summarySource?.label ?? "";
    summaryText =
      (labelText ? englishVerdict(labelText) : null) ??
      (labelText ||
        (summarySource?.clean
          ? "Prior verification reported a clean summary; run validation to load per-check details."
          : "Prior verification reported unmet conditions; run validation to inspect failing checks."));
  } else {
    checksStatus = "not_run";
    tiles = DEFAULT_GATE_ORDER.map((name) => ({
      name,
      ...VERIFY_GATE_COPY[name],
      state: "not_run",
      facts: [],
      problems: [],
    }));
  }

  const limitations = verifyView
    ? verifyView.limitations
    : verifyEarlier
      ? viewLimitations(verifyEarlier.limitations ?? [])
      : [];

  const readinessView = deriveReadinessView(readiness);
  const resolvedCritiqueState: CritiqueState | "none" = critiqueState ?? "none";
  const critiqueNote =
    resolvedCritiqueState === "stale"
      ? "Independent critique is stale after upstream changes; re-run before claiming confirmation."
      : resolvedCritiqueState === "not_independent"
        ? "Critique was not independent; confirmation claims require independent review."
        : resolvedCritiqueState === "running"
          ? "Independent critique is currently running."
          : null;

  return {
    checks: {
      status: checksStatus,
      hasDetailedConditions,
      passedCount,
      totalCount,
      passRatio,
      tiles,
      summaryText,
      staleReasons,
    },
    readiness: {
      ...readinessView,
      limitationsCount: limitations.length,
      critiqueState: resolvedCritiqueState,
      critiqueNote,
    },
    limitations,
    staleVersions,
  };
}
