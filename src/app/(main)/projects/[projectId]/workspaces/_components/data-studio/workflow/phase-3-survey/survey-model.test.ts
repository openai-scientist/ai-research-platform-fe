import { describe, expect, it } from "vitest";

import type {
  CardsResponse,
  CoverageCard,
  DictionaryResponse,
  FindingItem,
  VersionSchema,
} from "@/lib/api/services/dsw";
import { ApiError } from "@/types/api";

import {
  buildColumnProfiles,
  describeSurveyError,
  extractFindingKeyMetric,
  selectFeatureRelationFindings,
  selectStructuralFindings,
  summarizeSurvey,
} from "./survey-model";

function makeFinding(overrides: Partial<FindingItem>): FindingItem {
  return {
    type: "Finding",
    id: "finding-1",
    version: 1,
    based_on: ["datasetversion-1"],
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

describe("survey-model", () => {
  const schema: VersionSchema = {
    dataset_version_id: "ver-1",
    rows: 1000,
    column_count: 4,
    columns: [
      { name: "patient_id", type: "text" },
      { name: "age", type: "integer" },
      { name: "job", type: "text" },
      { name: "deposit", type: "boolean" },
    ],
  };

  const dictionary: DictionaryResponse = {
    columns: [
      {
        type: "ColumnMeaning",
        id: "cm-1",
        version: 1,
        based_on: [],
        column: "patient_id",
        meaning: "Hospital patient identifier",
        unit: null,
        role: "unit",
        document: null,
        quote: null,
        sourced: false,
        proposed_by: "agent",
        confirmed_by: "user-1",
        label: "chưa có nguồn",
      },
      {
        type: "ColumnMeaning",
        id: "cm-2",
        version: 1,
        based_on: [],
        column: "age",
        meaning: "Age at enrollment",
        unit: "years",
        role: "measure",
        document: "doc-1",
        quote: "Age in full years",
        sourced: true,
        proposed_by: "agent",
        confirmed_by: "user-1",
        label: "có nguồn",
      },
    ],
    documents: [],
    extracts: [],
  };

  const cards: CardsResponse = {
    findings: [
      {
        id: "f-missing",
        kind: "missing_word",
        columns: ["job"],
        observed: 'job writes a word for a missing value: "unknown" on 42 rows.',
        numbers: {},
        readings: ["a missing value", "a real answer"],
        status: "unknown",
        status_basis: "no document",
        explanation: {
          short: 'job writes "unknown" on 42 rows.',
          paragraph: "Counts as a real level unless treated.",
          technical: { text: "missing_words v1", sources: [] },
        },
        missing: {},
      },
    ],
    proposals: [],
    missing: null,
  };

  it("merges schema, dictionary, and non-outcome findings while excluding outcome, rejected, clear, and skipped findings", () => {
    const findings: FindingItem[] = [
      makeFinding({
        id: "f-missing",
        check: "missing_words",
        kind: "missing_word",
        columns: ["job"],
        counts: { levels: { unknown: 42 } },
      }),
      makeFinding({
        id: "f-unit",
        check: "unit_candidates",
        kind: "unit_candidate",
        columns: ["patient_id"],
        counts: { n_units: 350, n_rows: 1000 },
        statistics: { icc_median: 0.62 },
      }),
      makeFinding({
        id: "f-outcome-leak",
        check: "leakage",
        kind: "leakage_signal",
        columns: ["age"],
        reads_outcome: true,
      }),
      makeFinding({
        id: "f-rejected",
        check: "rounding",
        kind: "rounding",
        columns: ["age"],
        source: "rejected",
      }),
      makeFinding({
        id: "f-clear",
        check: "extreme_values",
        kind: "clear",
        columns: ["age"],
      }),
    ];

    const profiles = buildColumnProfiles({
      schema,
      dictionary,
      findings,
      cards,
      declaredOutcome: "deposit",
    });

    expect(profiles).toHaveLength(4);
    const patient = profiles.find((c) => c.name === "patient_id");
    expect(patient?.distinctReported).toBe("350 units");
    expect(patient?.role).toBe("unit");
    expect(patient?.roleConfirmed).toBe(true);
    expect(patient?.flags).toHaveLength(1);

    const job = profiles.find((c) => c.name === "job");
    expect(job?.missingSignal).toBe("42 disguised");
    expect(job?.flags[0]?.card?.id).toBe("f-missing");

    const age = profiles.find((c) => c.name === "age");
    expect(age?.flags).toHaveLength(0);
    expect(age?.clearCount).toBe(1);

    const outcomeCol = profiles.find((c) => c.name === "deposit");
    expect(outcomeCol?.isOutcome).toBe(true);
    expect(outcomeCol?.role).toBe("outcome");
  });

  it("separates structural findings and inter-feature relations and never leaks outcome findings", () => {
    const findings: FindingItem[] = [
      makeFinding({
        id: "f-dupes",
        check: "exact_duplicates",
        kind: "exact_duplicates",
        columns: [],
        counts: { n_duplicates: 12 },
      }),
      makeFinding({
        id: "f-vif",
        check: "linear_combination",
        kind: "linear_combination",
        columns: ["age", "job"],
        statistics: { value: 14.3 },
      }),
      makeFinding({
        id: "f-outcome-rel",
        check: "outcome_relation",
        kind: "outcome_association",
        columns: ["age", "deposit"],
        reads_outcome: true,
      }),
    ];

    const structural = selectStructuralFindings(findings, undefined);
    const relations = selectFeatureRelationFindings(findings, undefined);

    expect(structural.map((e) => e.finding.id)).toEqual(["f-dupes"]);
    expect(structural[0]?.keyMetric).toBe("12 duplicate rows");

    expect(relations.map((e) => e.finding.id)).toEqual(["f-vif"]);
    expect(relations[0]?.keyMetric).toBe("VIF 14.3");
  });

  it("extracts key metrics for sparse levels, zero inflation, and MCAR tests", () => {
    expect(
      extractFindingKeyMetric(
        makeFinding({
          kind: "sparse_levels",
          counts: { n_sparse: 3, n_levels: 14 },
        }),
      ),
    ).toBe("3 / 14 levels sparse");

    expect(
      extractFindingKeyMetric(
        makeFinding({
          kind: "zero_inflation",
          counts: { n_zero: 400 },
          statistics: { value: 0.4 },
        }),
      ),
    ).toBe("40.0% zero (400 rows)");

    expect(
      extractFindingKeyMetric(
        makeFinding({
          kind: "little_mcar",
          statistics: { p_value: 0.0002 },
        }),
      ),
    ).toBe("p < 0.001");
  });

  it("computes survey summary counts accurately including coverage and withheld outcome findings", () => {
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
        { kind: "time_gaps", name: "Khoảng trống", checks: [], state: "not_applicable", reasons: ["no_role_time"] },
      ],
      see_also: [],
    };
    const findings: FindingItem[] = [
      makeFinding({ id: "f1", kind: "missing_word", columns: ["job"] }),
      makeFinding({ id: "f2", kind: "clear", columns: ["age"] }),
      makeFinding({ id: "f3", kind: "skipped", columns: [] }),
      makeFinding({ id: "f4", kind: "leakage_signal", columns: ["age"], reads_outcome: true }),
    ];
    const columns = buildColumnProfiles({ schema, dictionary, findings, cards, declaredOutcome: "deposit" });
    const summary = summarizeSurvey({
      columns,
      findings,
      structural: [],
      relations: [],
      coverage,
    });

    expect(summary).toMatchObject({
      totalColumns: 4,
      flaggedColumns: 1,
      preOutcomeFindings: 1,
      clearChecks: 1,
      skippedChecks: 1,
      outcomeFindingsWithheld: 1,
      coverageChecked: 1,
      coverageTotal: 3,
      coverageUnchecked: 1,
    });
  });

  it("maps survey errors to inline actionable alerts", () => {
    const missing = describeSurveyError(new ApiError(409, "DATASET_FILE_MISSING", "File missing"), {
      area: "findings",
      projectId: "p-1",
      datasetId: "d-1",
    });
    expect(missing.code).toBe("DATASET_FILE_MISSING");
    expect(missing.actions.some((a) => a.kind === "upload_dataset")).toBe(true);

    const refused = describeSurveyError(new ApiError(409, "DATA_REFUSED", "No data version yet"), {
      area: "coverage",
      projectId: "p-1",
    });
    expect(refused.code).toBe("DATA_REFUSED");
    expect(refused.actions).toEqual([{ kind: "choose_data", label: "Load or re-run checks" }]);
  });
});
