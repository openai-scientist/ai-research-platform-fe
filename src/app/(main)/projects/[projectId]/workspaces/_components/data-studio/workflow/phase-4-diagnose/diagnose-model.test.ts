import { describe, expect, it } from "vitest";

import type {
  CoverageCard,
  CritiquePoint,
  CritiqueResponse,
  DataProgressResponse,
  FindingItem,
  ProgressPhaseItem,
} from "@/lib/api/services/dsw";
import { ApiError } from "@/types/api";

import {
  buildDiagnoseEntries,
  deriveCleanConditions,
  deriveFindingSeverity,
  describeDiagnoseError,
  formatCoverageKind,
  formatCoverageReason,
  groupFindingsByCheck,
  groupFindingsByStatus,
  isProblemFinding,
  isUnanswered,
  mergeFindingsWithHistory,
  readCoverageNotConsidered,
  readDisagreementReplays,
  summarizeCoverage,
  summarizeCritique,
} from "./diagnose-model";

const point = (over: Partial<CritiquePoint>): CritiquePoint => ({
  id: 0,
  where: "",
  harm: "",
  level: "minor",
  answer: null,
  reason: "",
  by: "the assistant",
  closed: null,
  why: "",
  ...over,
});

function makeFinding(overrides: Partial<FindingItem>): FindingItem {
  return {
    type: "Finding",
    id: "finding-1",
    version: 1,
    based_on: ["dv-1"],
    check: "missing_words",
    check_version: "1",
    kind: "missing_word",
    params: {},
    seed: null,
    columns: ["job"],
    counts: {},
    statistics: {},
    status: "unknown",
    part: "all",
    reads_outcome: false,
    source: "library",
    reason: null,
    attempts: {},
    ...overrides,
  };
}

function makeProgress(overrides: Partial<DataProgressResponse> = {}): DataProgressResponse {
  const phases: ProgressPhaseItem[] = [
    {
      phase: 4,
      key: "diagnose",
      name: "Chẩn đoán",
      goal: "Classify findings.",
      state: "in_progress",
      current: true,
      exit: [{ key: "classified", text: "all classified", met: false }],
      problems: 2,
      unclassified: 1,
    },
    {
      phase: 5,
      key: "treat",
      name: "Xử lý",
      goal: "Clean data.",
      state: "not_started",
      current: false,
      exit: [],
      steps: 1,
      pending: 1,
      clean_versions: 1,
    },
  ];
  return {
    phases,
    critique: null,
    critique_limitations: [],
    constraints: [],
    readiness: null,
    verification: null,
    label: null,
    coverage: null,
    clean_version: "cv-1",
    ...overrides,
  };
}

describe("diagnose-model", () => {
  it("classifies severity and filters non-problem findings correctly", () => {
    const dupes = makeFinding({ id: "f1", check: "exact_duplicates", kind: "exact_duplicates" });
    const missing = makeFinding({ id: "f2", check: "missing_words", kind: "missing_word" });
    const rounding = makeFinding({ id: "f3", check: "rounding", kind: "rounding" });
    const clear = makeFinding({ id: "f4", check: "rounding", kind: "clear" });
    const outcomeAssoc = makeFinding({ id: "f5", check: "outcome_relation", kind: "outcome_association" });

    expect(deriveFindingSeverity(dupes)).toBe("high");
    expect(deriveFindingSeverity(missing)).toBe("medium");
    expect(deriveFindingSeverity(rounding)).toBe("low");

    expect(isProblemFinding(dupes)).toBe(true);
    expect(isProblemFinding(clear)).toBe(false);
    expect(isProblemFinding(outcomeAssoc)).toBe(false);
  });

  it("groups findings by status (unknown -> error -> signal) and by check", () => {
    const findings: FindingItem[] = [
      makeFinding({ id: "f-sig", check: "rounding", kind: "rounding", status: "signal" }),
      makeFinding({ id: "f-err", check: "exact_duplicates", kind: "exact_duplicates", status: "error" }),
      makeFinding({ id: "f-unk-low", check: "rounding", kind: "rounding", status: "unknown" }),
      makeFinding({ id: "f-unk-high", check: "end_codes", kind: "end_code", status: "unknown" }),
    ];

    const entries = buildDiagnoseEntries(findings, undefined);
    const byStatus = groupFindingsByStatus(entries);
    expect(byStatus.map((g) => g.key)).toEqual(["unknown", "error", "signal"]);
    expect(byStatus[0]?.entries.map((e) => e.finding.id)).toEqual(["f-unk-high", "f-unk-low"]);

    const byCheck = groupFindingsByCheck(entries);
    expect(byCheck[0]?.key).toBe("rounding");
    expect(byCheck[0]?.entries[0]?.finding.id).toBe("f-unk-low");
  });

  it("merges history from source-filtered queries without losing existing fields", () => {
    const v1 = makeFinding({ id: "f-rej", version: 1, source: "library" });
    const v2 = makeFinding({ id: "f-rej", version: 2, source: "rejected", reason: "false positive" });
    const merged = mergeFindingsWithHistory([v2], undefined, [{ ...v2, history: [v1, v2] }]);

    expect(merged[0]?.history).toHaveLength(2);
    expect(merged[0]?.history?.[0]?.version).toBe(1);
  });

  it("maps coverage kinds, reasons, not_considered, and summary counts", () => {
    expect(formatCoverageKind("disguised_missing", "Mã thiếu trá hình")).toBe("Disguised missing codes");
    expect(formatCoverageReason("no_check_in_suite")).toContain("No automated check");

    const card: CoverageCard = {
      type: "Coverage",
      id: null,
      version: 1,
      based_on: [],
      target: "dv-1",
      suite_version: "1.1",
      entries: [
        { kind: "missing", name: "Thiếu", checks: ["co_missing"], state: "checked", reasons: [] },
        {
          kind: "leakage",
          name: "Rò rỉ",
          checks: ["leakage"],
          state: "checked",
          reasons: [],
          ...({ not_considered: { n: 1, columns: ["notes (text)"] } } as object),
        },
        { kind: "unit_errors", name: "Sai đơn vị", checks: [], state: "unchecked", reasons: ["no_check_in_suite"] },
        { kind: "time_gaps", name: "Khoảng trống", checks: [], state: "not_applicable", reasons: ["no_role_time"] },
      ],
      see_also: [{ id: "f-aside", check: "rounding", columns: ["unused"] }],
    };

    expect(summarizeCoverage(card)).toEqual({
      total: 4,
      checked: 2,
      notApplicable: 1,
      unchecked: 1,
      seeAlsoCount: 1,
    });
    expect(readCoverageNotConsidered(card.entries[1]!)).toEqual({ n: 1, columns: ["notes (text)"] });
  });

  it("derives the 5 clean-data conditions honestly from progress, findings, and coverage", () => {
    const progress = makeProgress();
    const findings: FindingItem[] = [
      makeFinding({ id: "f1", status: "unknown" }),
      makeFinding({ id: "f2", status: "error" }),
    ];
    const coverage: CoverageCard = {
      type: "Coverage",
      id: null,
      version: 1,
      based_on: [],
      target: "dv-1",
      suite_version: "1.1",
      entries: [
        { kind: "missing", name: "Thiếu", checks: ["co_missing"], state: "checked", reasons: [] },
        { kind: "unit_errors", name: "Sai đơn vị", checks: [], state: "unchecked", reasons: ["no_check_in_suite"] },
      ],
      see_also: [],
    };

    const conditions = deriveCleanConditions({ progress, findings, coverage, handoff: undefined });
    expect(conditions).toHaveLength(5);
    expect(conditions[0]).toMatchObject({ key: "findings", status: "needs_action" });
    expect(conditions[1]).toMatchObject({ key: "steps", status: "needs_action" });
    expect(conditions[2]).toMatchObject({ key: "rebuild", status: "pending_verify" });
    expect(conditions[3]).toMatchObject({ key: "rerun", status: "pending_verify" });
    expect(conditions[4]).toMatchObject({ key: "coverage", status: "met" });
  });

  it("summarizes independent critique states, disagreements, and replay statuses", () => {
    expect(summarizeCritique(null).state).toBe("none");
    expect(summarizeCritique({ state: "running" }).state).toBe("running");

    const done: CritiqueResponse = {
      object_id: "crit-1",
      version: 2,
      state: "done",
      dataset_version: "dv-1",
      limitations: [],
      critique: {
        state: "done",
        model: "critic-model",
        disagreements: [
          {
            kind: "missed",
            text: "Missed sentinel code 999",
            critic_evidence: ["run-1"],
            assistant_evidence: ["f-1"],
            status: "open",
            point: point({ level: "important" }),
            ...({ replays: { "run-1": "reproduced" } } as object),
          },
          {
            kind: "step",
            text: "Clip vs drop",
            critic_evidence: ["run-2"],
            assistant_evidence: ["run-3"],
            status: "open",
            point: point({ answer: "disagree", reason: "Domain bound" }),
          },
          {
            kind: "conclusion",
            text: "Unreproduced claim",
            critic_evidence: ["run-4"],
            assistant_evidence: ["run-5"],
            status: "unreproduced",
          },
        ],
      },
    };

    expect(summarizeCritique(done)).toEqual({
      state: "done",
      openUndecided: 1,
      resolvedCount: 1,
      unreproducedCount: 1,
      rejectedCount: 0,
      totalDisagreements: 3,
    });
    expect(readDisagreementReplays(done.critique!.disagreements![0]!)).toEqual({ "run-1": "reproduced" });
  });

  it("asks again about a repair the reviewer did not find, and nothing about a minor point", () => {
    const item = (over: Partial<CritiquePoint>) => ({
      text: "t",
      critic_evidence: [],
      assistant_evidence: [],
      status: "open" as const,
      point: point(over),
    });
    expect(isUnanswered(item({ level: "blocks", answer: "fixed", closed: false }))).toBe(true);
    expect(isUnanswered(item({ level: "blocks", answer: "limit" }))).toBe(false);
    expect(isUnanswered(item({ level: "important", closed: true }))).toBe(false);
    expect(isUnanswered(item({ level: "minor" }))).toBe(false);
  });

  it("maps diagnose write & critique error codes to inline actionable alerts", () => {
    expect(
      describeDiagnoseError(new ApiError(409, "CRITIQUE_RUNNING", "Already running"), {
        area: "critique",
        projectId: "p-1",
      }),
    ).toMatchObject({ code: "CRITIQUE_RUNNING", title: "Independent critique already running" });

    expect(
      describeDiagnoseError(new ApiError(409, "POINT_NOT_OPEN", "no standing point 3"), {
        area: "decision",
        projectId: "p-1",
      }),
    ).toMatchObject({ code: "POINT_NOT_OPEN", title: "This point takes no answer" });

    expect(
      describeDiagnoseError(new ApiError(409, "DATA_REFUSED", "finding not rejected"), {
        area: "restore",
        projectId: "p-1",
      }),
    ).toMatchObject({ code: "DATA_REFUSED", title: "Could not restore finding" });
  });
});
