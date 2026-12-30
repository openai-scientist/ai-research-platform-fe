import { describe, expect, it } from "vitest";

import {
  type PackageVersionDetail,
  packageResourceSchema,
  packageVersionDetailSchema,
} from "@/lib/api/services/dataset-package-schemas";
import type { RunDataset } from "@/lib/api/services/stage-runs";

import {
  buildDswCollectionProvenance,
  buildHeaderProvenanceGroups,
  computeStackFileComparison,
  parseRunPlanCombination,
} from "./collection-provenance";

function makePackageDetail(overrides: Partial<PackageVersionDetail> = {}): PackageVersionDetail {
  return {
    ...packageVersionDetailSchema.parse({
      id: "ver-1",
      dataset_id: "ds-1",
      version_number: 1,
      original_filename: "datapackage.json",
      size_bytes: 2048,
      row_count: 5000,
      layout: "package",
      package_sha256: "abc123",
      descriptor: {
        name: "diabetes-cohort",
        title: "QA diabetes collection 2026-12-20",
      },
      resources: [
        {
          name: "diabetes-clinic-cohort",
          path: "resources/diabetes_clinic_cohort.csv",
          original_filename: "diabetes_clinic_cohort.csv",
          role: "primary",
          format: "csv",
          bytes: 860000,
          row_count: 5000,
          column_names: ["patient_id", "age", "hba1c"],
          sha256: "sha-1",
        },
        {
          name: "data-dictionary",
          path: "resources/data_dictionary.csv",
          original_filename: "data_dictionary.csv",
          role: "aside",
          format: "csv",
          bytes: 12400,
          row_count: 81,
          column_names: ["file", "column", "type", "description"],
          sha256: "sha-2",
        },
      ],
      combine: null,
    }),
    ...overrides,
  };
}

describe("parseRunPlanCombination", () => {
  it("returns null for plain single-file plans without combination", () => {
    expect(parseRunPlanCombination(null)).toBeNull();
    expect(parseRunPlanCombination({ target: "outcome" })).toBeNull();
  });

  it("parses primary, stack, and lookup parts from run.plan.combination", () => {
    const parsed = parseRunPlanCombination({
      combination: {
        layout: "package",
        package_sha256: "deadbeef",
        primary: { label: "cohort_2024", rows: 1200 },
        parts: [
          { role: "stack", label: "cohort_2025", rows: 800 },
          {
            role: "lookup",
            label: "labs",
            key: "patient_id",
            rows: 1900,
            matched_rows: 1920,
            unmatched_rows: 80,
            columns_added: ["hba1c", "egfr"],
          },
        ],
        rows: 2000,
        columns: ["patient_id", "age", "hba1c", "egfr", "source_file"],
      },
    });

    expect(parsed).not.toBeNull();
    expect(parsed?.primary).toEqual({ label: "cohort_2024", rows: 1200 });
    expect(parsed?.parts).toHaveLength(2);
    expect(parsed?.parts[0]).toMatchObject({ role: "stack", label: "cohort_2025", rows: 800 });
    expect(parsed?.parts[1]).toMatchObject({
      role: "lookup",
      label: "labs",
      key: "patient_id",
      matched_rows: 1920,
      unmatched_rows: 80,
      columns_added: ["hba1c", "egfr"],
    });
  });
});

describe("buildDswCollectionProvenance", () => {
  it("returns null for a plain single-file dataset", () => {
    const runDatasets: RunDataset[] = [
      {
        dataset_id: "ds-plain",
        dataset_name: "patients.csv",
        version_id: "v-1",
        number: 1,
        kind: "published",
        role: "primary",
        rows: 500,
        layout: "single",
      },
    ];
    const result = buildDswCollectionProvenance({
      runDatasets,
      runPlan: {},
      packageDetail: null,
      datasetNameFallback: "patients.csv",
    });
    expect(result).toBeNull();
  });

  it("replaces datapackage.json with the collection name and labels reference-only files", () => {
    const runDatasets: RunDataset[] = [
      {
        dataset_id: "ds-1",
        dataset_name: "QA diabetes collection 2026-12-20",
        version_id: "ver-1",
        number: 1,
        kind: "published",
        role: "primary",
        rows: 5000,
        layout: "package",
      },
    ];
    const result = buildDswCollectionProvenance({
      runDatasets,
      runPlan: {
        combination: {
          layout: "package",
          primary: { label: "diabetes-clinic-cohort", rows: 5000 },
          parts: [],
          rows: 5000,
          columns: ["patient_id", "age", "hba1c"],
        },
      },
      packageDetail: makePackageDetail(),
      datasetNameFallback: "datapackage.json",
    });

    expect(result).not.toBeNull();
    expect(result?.collectionName).toBe("QA diabetes collection 2026-12-20");
    expect(result?.hasStackParts).toBe(false);
    expect(result?.hasLookupParts).toBe(false);
    expect(result?.parts).toHaveLength(2);
    expect(result?.parts[0]).toMatchObject({
      label: "diabetes_clinic_cohort.csv",
      role: "primary",
      roleLabel: "Main table",
      rows: 5000,
    });
    expect(result?.parts[1]).toMatchObject({
      label: "data_dictionary.csv",
      role: "aside",
      roleLabel: "Reference only",
      referenceNote: "Data dictionary — kept as reference",
    });
  });

  it("computes lookup match rate, warning threshold, and column provenance tooltips", () => {
    const pkg = makePackageDetail({
      resources: [
        packageResourceSchema.parse({
          name: "patients",
          path: "resources/patients.csv",
          original_filename: "patients.csv",
          role: "primary",
          format: "csv",
          bytes: 10000,
          row_count: 1000,
          column_names: ["patient_id", "age"],
          sha256: "s1",
        }),
        packageResourceSchema.parse({
          name: "labs",
          path: "resources/labs.csv",
          original_filename: "labs.csv",
          role: "lookup",
          key: "patient_id",
          format: "csv",
          bytes: 8000,
          row_count: 960,
          column_names: ["patient_id", "hba1c", "egfr"],
          sha256: "s2",
        }),
        packageResourceSchema.parse({
          name: "genetics",
          path: "resources/genetics.csv",
          original_filename: "genetics.csv",
          role: "lookup",
          key: "patient_id",
          format: "csv",
          bytes: 6000,
          row_count: 620,
          column_names: ["patient_id", "prs_score"],
          sha256: "s3",
        }),
      ],
    });

    const result = buildDswCollectionProvenance({
      runPlan: {
        combination: {
          layout: "package",
          primary: { label: "patients", rows: 1000 },
          parts: [
            {
              role: "lookup",
              label: "labs",
              key: "patient_id",
              rows: 960,
              matched_rows: 960,
              unmatched_rows: 40,
              columns_added: ["hba1c", "egfr"],
            },
            {
              role: "lookup",
              label: "genetics",
              key: "patient_id",
              rows: 620,
              matched_rows: 620,
              unmatched_rows: 380,
              columns_added: ["prs_score"],
            },
          ],
          rows: 1000,
          columns: ["patient_id", "age", "hba1c", "egfr", "prs_score"],
        },
      },
      packageDetail: pkg,
    });

    expect(result?.hasLookupParts).toBe(true);
    const labsPart = result?.parts.find((p) => p.resourceName === "labs");
    const geneticsPart = result?.parts.find((p) => p.resourceName === "genetics");
    expect(labsPart?.matchRatePct).toBe(96);
    expect(labsPart?.lowMatchRate).toBe(false);
    expect(geneticsPart?.matchRatePct).toBe(62);
    expect(geneticsPart?.lowMatchRate).toBe(true);

    expect(result?.columnProvenance.has("patient_id")).toBe(false);
    expect(result?.columnProvenance.has("age")).toBe(false);
    expect(result?.columnProvenance.get("hba1c")?.tooltip).toBe(
      "Added from labs.csv by patient_id; 40 rows have no match.",
    );

    expect(result).not.toBeNull();
    if (!result) throw new Error("Expected provenance result");
    const groups = buildHeaderProvenanceGroups(
      ["patient_id", "age", "hba1c", "egfr", "prs_score"],
      result.columnProvenance,
    );
    expect(groups).toEqual([
      { key: "main:main:0", kind: "main", span: 2, label: null, tooltip: null },
      {
        key: "lookup:labs.csv:2",
        kind: "lookup",
        span: 2,
        label: "labs.csv",
        tooltip: "Added from labs.csv by patient_id; 40 rows have no match.",
      },
      {
        key: "lookup:genetics.csv:4",
        kind: "lookup",
        span: 1,
        label: "genetics.csv",
        tooltip: "Added from genetics.csv by patient_id; 380 rows have no match.",
      },
    ]);
  });
});

describe("computeStackFileComparison", () => {
  it("returns an empty array when there are no stacked parts", () => {
    const provenance = buildDswCollectionProvenance({
      runPlan: {
        combination: {
          layout: "package",
          primary: { label: "diabetes-clinic-cohort", rows: 5000 },
          parts: [],
          rows: 5000,
          columns: ["patient_id", "age"],
        },
      },
      packageDetail: makePackageDetail(),
    });
    expect(computeStackFileComparison(provenance, ["patient_id", "age"], [["1", "45"]])).toEqual([]);
  });

  it("compares stacked files and flags a file with notably higher preview missingness", () => {
    const pkg = makePackageDetail({
      resources: [
        packageResourceSchema.parse({
          name: "site-a",
          path: "resources/site_a.csv",
          original_filename: "site_a.csv",
          role: "primary",
          format: "csv",
          bytes: 5000,
          row_count: 300,
          column_names: ["patient_id", "age", "hba1c"],
          sha256: "a",
        }),
        packageResourceSchema.parse({
          name: "site-b",
          path: "resources/site_b.csv",
          original_filename: "site_b.csv",
          role: "stack",
          format: "csv",
          bytes: 4000,
          row_count: 250,
          column_names: ["patient_id", "age", "hba1c"],
          sha256: "b",
        }),
      ],
    });
    const provenance = buildDswCollectionProvenance({
      runPlan: {
        combination: {
          layout: "package",
          primary: { label: "site-a", rows: 300 },
          parts: [{ role: "stack", label: "site-b", rows: 250 }],
          rows: 550,
          columns: ["patient_id", "age", "hba1c", "source_file"],
        },
      },
      packageDetail: pkg,
    });

    const columns = ["patient_id", "age", "hba1c", "source_file"];
    const previewRows = [
      ["P1", "54", "7.1", "site-a"],
      ["P2", "61", "6.8", "site-a"],
      ["P3", "", "", "site-b"],
      ["P4", "49", "", "site-b"],
    ];

    const comparison = computeStackFileComparison(provenance, columns, previewRows);
    expect(comparison).toHaveLength(2);
    expect(comparison[0]).toMatchObject({
      label: "site_a.csv",
      isMain: true,
      totalRows: 300,
      previewRowCount: 2,
      missingSharePct: 0,
      standsOut: false,
    });
    expect(comparison[1]).toMatchObject({
      label: "site_b.csv",
      isMain: false,
      totalRows: 250,
      previewRowCount: 2,
      missingSharePct: 50,
      columnsWithMissing: 2,
      standsOut: true,
    });
  });
});
