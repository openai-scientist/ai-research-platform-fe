import { describe, expect, it } from "vitest";

import type {
  CleanVersionItem,
  FindingItem,
  HandedVerification,
  Readiness,
  StepItem,
  VerificationResult,
} from "@/lib/api/services/dsw";

import { viewVerification } from "../workflow/phase-7-verify/verify-model";
import {
  buildSurveyHealthSummary,
  deriveVerifySceneState,
  evaluateFindings,
  findingIdentityKey,
  openIssues,
  resolveFindingDisposition,
} from "./phase-scene-model";

const makeFinding = (overrides: Partial<FindingItem> = {}): FindingItem => ({
  type: "Finding",
  id: "f-1",
  version: 1,
  based_on: ["v-raw"],
  check: "sentinel_check",
  check_version: "1",
  kind: "end_code",
  params: {},
  seed: null,
  columns: ["pdays"],
  counts: { n_rows: 120 },
  statistics: { value: 999 },
  status: "unknown",
  part: "exploration",
  reads_outcome: false,
  source: "library",
  reason: null,
  attempts: {},
  ...overrides,
});

const makeStep = (overrides: Partial<StepItem> = {}): StepItem => ({
  id: "step-1",
  kind: "to_missing",
  step_class: "value",
  columns: ["pdays"],
  params: { values: [999] },
  derived_from: [],
  findings: ["f-1"],
  reason: "999 encodes not previously contacted",
  proposed_by: "agent",
  state: "approved",
  reviewer: "researcher",
  review_reason: null,
  learns: null,
  learned_from: null,
  locality: { local: true },
  looks: 0,
  label: null,
  ...overrides,
});

const makeCleanVersion = (overrides: Partial<CleanVersionItem> = {}): CleanVersionItem => ({
  type: "CleanVersion",
  id: "cv-2",
  version: 2,
  based_on: ["v-raw"],
  dataset_version: "v-raw",
  tier1_sha256: "abc123",
  recipe: [{ step: "step-1" }],
  recipe_sha256: "def456",
  suite_version: "1.0",
  tier2_sha256: "ghi789",
  number: 2,
  branch: "main",
  outcome: "y",
  rows: 4521,
  columns: 17,
  ...overrides,
});

describe("resolveFindingDisposition and openIssues", () => {
  it("resolves open, error_unfixed, treated_by, signal, undecidable, and rejected without falsely reopening resolved issues", () => {
    const fOpen = makeFinding({ id: "f-open", status: "unknown", reason: null });
    const fError = makeFinding({ id: "f-err", status: "error", reason: "user:1: Fix sentinel" });
    const fTreated = makeFinding({ id: "f-treated", status: "error", reason: "agent:dsw: Fix sentinel" });
    const fSignal = makeFinding({ id: "f-sig", status: "signal", reason: "Domain signal" });
    const fUndecidable = makeFinding({
      id: "f-undec",
      status: "unknown",
      version: 2,
      reason: "agent:dsw: Source documentation unavailable",
    });
    const fLimitation = makeFinding({ id: "f-lim", status: "unknown", reason: null });
    const fRejected = makeFinding({ id: "f-rej", source: "rejected", status: "unknown", reason: "False positive" });

    const steps = [
      makeStep({ id: "step-approved", state: "approved", findings: ["f-treated"] }),
      makeStep({ id: "step-proposed", state: "proposed", findings: ["f-err"] }),
    ];
    const limitations = [{ kind: "finding", id: "f-lim", finding: "end_code" }];

    expect(resolveFindingDisposition(fOpen, { steps, limitations }).kind).toBe("open");
    expect(resolveFindingDisposition(fError, { steps, limitations })).toMatchObject({
      kind: "error_unfixed",
      isOpenIssue: true,
      needsReview: false,
      proposedStepId: "step-proposed",
    });
    expect(resolveFindingDisposition(fTreated, { steps, limitations })).toMatchObject({
      kind: "treated_by",
      isOpenIssue: false,
      stepId: "step-approved",
    });
    expect(resolveFindingDisposition(fSignal, { steps, limitations }).isOpenIssue).toBe(false);
    expect(resolveFindingDisposition(fUndecidable, { steps, limitations })).toMatchObject({
      kind: "undecidable",
      isOpenIssue: false,
      chartVerdict: "limitation",
    });
    expect(resolveFindingDisposition(fLimitation, { steps, limitations })).toMatchObject({
      kind: "undecidable",
      isOpenIssue: false,
      limitationId: "f-lim",
    });
    expect(resolveFindingDisposition(fRejected, { steps, limitations }).isOpenIssue).toBe(false);

    const evaluated = evaluateFindings({
      findings: [fOpen, fError, fTreated, fSignal, fUndecidable, fLimitation, fRejected],
      steps,
      limitations,
      headVersionId: "cv-2",
      verificationCleanForCurrent: false,
    });
    expect(openIssues(evaluated).map((item) => item.finding.id)).toEqual(["f-open", "f-err"]);
  });

  it("keeps unresolved findings open after an automated rerun", () => {
    const finding = makeFinding({ status: "unknown", version: 2, reason: "New values found on rerun" });
    expect(resolveFindingDisposition(finding)).toMatchObject({ needsReview: true, isOpenIssue: true });
  });
  it("distinguishes two different issues on the same column via findingIdentityKey", () => {
    const sentinel = makeFinding({
      id: "f-a",
      check: "codes",
      kind: "end_code",
      columns: ["pdays"],
      statistics: { value: 999 },
    });
    const drift = makeFinding({
      id: "f-b",
      check: "codes",
      kind: "drift",
      columns: ["pdays"],
      statistics: { value: 0.42 },
    });
    expect(findingIdentityKey(sentinel)).not.toBe(findingIdentityKey(drift));
  });
});

describe("stale dependency tracking (Spec §10.2)", () => {
  it("marks only findings touching modified columns stale while leaving untouched columns fresh", () => {
    const touchedFinding = makeFinding({ id: "f-touched", columns: ["pdays"], status: "signal" });
    const untouchedFinding = makeFinding({ id: "f-clean", columns: ["age"], status: "signal" });
    const stepOnPdays = makeStep({ id: "step-1", columns: ["pdays"], findings: ["f-other"], state: "approved" });

    const evaluated = evaluateFindings({
      findings: [touchedFinding, untouchedFinding],
      steps: [stepOnPdays],
      headVersionId: "cv-2",
      verificationCleanForCurrent: false,
    });

    expect(evaluated.find((item) => item.finding.id === "f-touched")?.stale).toBe(true);
    expect(evaluated.find((item) => item.finding.id === "f-clean")?.stale).toBe(false);
  });
});

describe("buildSurveyHealthSummary", () => {
  it("separates full-dataset metrics from preview sample coverage and does not fabricate coverage when missing", () => {
    const findings = [
      makeFinding({ id: "f-dup", kind: "exact_duplicates", columns: [], counts: { n_duplicates: 14 }, statistics: {} }),
    ];
    const evaluated = evaluateFindings({
      findings,
      steps: [],
      headVersionId: null,
      verificationCleanForCurrent: false,
    });

    const summary = buildSurveyHealthSummary({
      totalRows: 4521,
      totalColumns: 17,
      previewRowCount: 40,
      previewMaskingApplied: true,
      maskedColumnsCount: 2,
      columnsWithPreviewBlanks: 3,
      numericColumnsWithPreviewOutliers: 4,
      allFindings: findings,
      evaluatedFindings: evaluated,
      coverage: undefined,
      dictionary: undefined,
      forbiddenColumnsCount: 1,
      headVersion: undefined,
      sealed: true,
      exploratoryOnly: false,
    });

    expect(summary.datasetScope.coverageAvailable).toBe(false);
    expect(summary.datasetScope.coverageCheckedPct).toBeNull();
    expect(summary.datasetScope.duplicateMetric).toBe("14 duplicate rows");
    expect(summary.sampleScope.isFullTableInPreview).toBe(false);
    expect(summary.sampleScope.previewRowCount).toBe(40);
    expect(summary.sampleScope.sampleCoveragePct).toBe(1);
    expect(summary.sampleScope.maskingApplied).toBe(true);
  });
});

describe("deriveVerifySceneState", () => {
  it("never reports passed or 0/0 when verification has not run or only a summary exists", () => {
    const notRun = deriveVerifySceneState({
      verifyView: null,
      verifyResult: null,
      verifyEarlier: null,
      readiness: null,
      critiqueState: null,
      progressCleanVersion: null,
      versionsList: [],
      sortedSteps: [],
    });
    expect(notRun.checks.status).toBe("not_run");
    expect(notRun.checks.passedCount).toBeNull();
    expect(notRun.checks.totalCount).toBeNull();
    expect(notRun.readiness.status).toBe("not_assessed");

    const earlierClean: HandedVerification = {
      id: "ver-1",
      clean: true,
      label: "Sạch v2 theo bộ kiểm tra 1.0, còn 1 giới hạn",
      limitations: [],
    };
    const summaryOnly = deriveVerifySceneState({
      verifyView: null,
      verifyResult: null,
      verifyEarlier: earlierClean,
      readiness: null,
      critiqueState: null,
      progressCleanVersion: "cv-2",
      versionsList: [makeCleanVersion()],
      sortedSteps: [makeStep()],
    });
    expect(summaryOnly.checks.status).toBe("summary_only");
    expect(summaryOnly.checks.passedCount).toBeNull();
    expect(summaryOnly.checks.totalCount).toBeNull();
    expect(summaryOnly.checks.tiles.every((t) => t.state === "unverified_detail")).toBe(true);
  });

  it("separates passed verification checks from exploration-only readiness and flags stale verification", () => {
    const rawResult: VerificationResult = {
      type: "Verification",
      id: "ver-2",
      version: 1,
      based_on: ["cv-2"],
      clean_version: "cv-2",
      conditions: [
        { name: "findings", holds: true, fixed: 1 },
        { name: "steps", holds: true, steps: 1 },
        { name: "rebuild", holds: true, recorded_sha256: "abc", rebuilt_sha256: "abc" },
        { name: "rerun", holds: true, findings_tier2: 0 },
      ],
      rebuilt_sha256: "abc",
      limitations: [{ kind: "coverage", name: "Label errors", error: "label_errors" }],
      clean: true,
      label: "Sạch v2 theo bộ kiểm tra 1.0, còn 1 giới hạn",
    };
    const readiness: Readiness = {
      level: "exploration",
      levels: [
        { level: "exploration", reached: true, conditions: [{ name: "checked", holds: true, why: "Checks ran" }] },
        { level: "analysis", reached: false, conditions: [{ name: "timing", holds: false, why: "Timing open" }] },
        { level: "confirmation", reached: false, conditions: [{ name: "seal", holds: false, why: "Not sealed" }] },
      ],
      scoped: [],
    };

    const fresh = deriveVerifySceneState({
      verifyView: viewVerification(rawResult),
      verifyResult: rawResult,
      verifyEarlier: null,
      readiness,
      critiqueState: "done",
      progressCleanVersion: "cv-2",
      versionsList: [makeCleanVersion()],
      sortedSteps: [makeStep()],
    });
    expect(fresh.checks.status).toBe("passed");
    expect(fresh.checks.passedCount).toBe(4);
    expect(fresh.checks.totalCount).toBe(4);
    expect(fresh.readiness.status).toBe("exploration");
    expect(fresh.readiness.limitationsCount).toBe(1);

    const stale = deriveVerifySceneState({
      verifyView: viewVerification(rawResult),
      verifyResult: rawResult,
      verifyEarlier: null,
      readiness,
      critiqueState: "stale",
      progressCleanVersion: "cv-3",
      versionsList: [makeCleanVersion({ id: "cv-3", number: 3 })],
      sortedSteps: [makeStep()],
    });
    expect(stale.checks.status).toBe("stale");
    expect(stale.readiness.critiqueNote).toContain("stale");
  });
});
