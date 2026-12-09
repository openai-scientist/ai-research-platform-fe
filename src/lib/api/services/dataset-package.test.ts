import { createElement } from "react";

import type { InternalAxiosRequestConfig } from "axios";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  isZipFile,
  packageNameFor,
  resourceSlugFor,
} from "@/app/(main)/projects/[projectId]/_components/dataset-package-inspect";
import { PackageResourcePreviewTable } from "@/app/(main)/projects/[projectId]/_components/dataset-package-view";
import { ApiError } from "@/types/api";

import apiService from "../core";
import { respond, success } from "../test-utils";
import {
  buildLocalCombinePreview,
  formatCombineRefusal,
  formatPackageError,
  formatPackageVersionLabel,
  formatVersionSourceLabel,
  getPackageFileCount,
  hasExplicitVersionLayout,
  isPackageRouteUnavailable,
  isPackageVersion,
  MAX_PACKAGE_RESOURCES,
  mergeVersionDetail,
  metadataFormFromDescriptor,
  metadataPayloadFromForm,
  needsVersionLayoutFallback,
  PACKAGE_ERROR_MESSAGES,
  parsePackageVersionDetail,
  parseResourcePreviewData,
  partitionBulkDownloadItems,
  resolveVersionPreviewFlow,
  sharedColumnsForLookup,
  validatePackageRoles,
} from "./dataset-package-schemas";
import { type DatasetVersionItem, fetchDatasets } from "./fetch-datasets";

describe("validatePackageRoles", () => {
  it("accepts a valid package with one primary, stacks, lookups with shared keys, and aside files", () => {
    const result = validatePackageRoles([
      { name: "orders_2024", role: "primary", format: "csv", column_names: ["order_id", "store_id", "amount"] },
      { name: "orders_2025", role: "stack", format: "csv", column_names: ["order_id", "store_id", "amount"] },
      { name: "stores", role: "lookup", key: "store_id", format: "csv", column_names: ["store_id", "region"] },
      { name: "codebook", role: "aside", format: "pdf", column_names: [] },
    ]);
    expect(result.valid).toBe(true);
    expect(result.issues).toEqual([]);
  });

  it("rejects when there is no primary resource", () => {
    const result = validatePackageRoles([
      { name: "orders", role: "aside", format: "csv", column_names: ["id"] },
      { name: "stores", role: "lookup", key: "id", format: "csv", column_names: ["id"] },
    ]);
    expect(result.valid).toBe(false);
    expect(result.issues.some((issue) => issue.code === "PACKAGE_NO_PRIMARY")).toBe(true);
  });

  it("rejects when more than one resource is marked primary", () => {
    const result = validatePackageRoles([
      { name: "orders_2024", role: "primary", format: "csv", column_names: ["id"] },
      { name: "orders_2025", role: "primary", format: "csv", column_names: ["id"] },
    ]);
    expect(result.valid).toBe(false);
    expect(result.issues.some((issue) => issue.code === "PACKAGE_TWO_PRIMARY")).toBe(true);
  });

  it("requires every lookup resource to have a join key present in both tables", () => {
    const missingKey = validatePackageRoles([
      { name: "orders", role: "primary", format: "csv", column_names: ["order_id", "store_id"] },
      { name: "stores", role: "lookup", key: null, format: "csv", column_names: ["store_id", "region"] },
    ]);
    expect(missingKey.valid).toBe(false);
    expect(missingKey.issues[0]?.code).toBe("LOOKUP_KEY_REQUIRED");

    const unsharedKey = validatePackageRoles([
      { name: "orders", role: "primary", format: "csv", column_names: ["order_id", "store_id"] },
      { name: "stores", role: "lookup", key: "branch_id", format: "csv", column_names: ["branch_id", "region"] },
    ]);
    expect(unsharedKey.valid).toBe(false);
    expect(unsharedKey.issues[0]?.code).toBe("LOOKUP_KEY_MISSING");
  });

  it("rejects non-tabular files assigned to a combined role", () => {
    const result = validatePackageRoles([
      { name: "orders", role: "primary", format: "csv", column_names: ["id"] },
      { name: "readme", role: "stack", format: "pdf", column_names: [] },
    ]);
    expect(result.valid).toBe(false);
    expect(result.issues.some((issue) => issue.code === "NON_TABULAR_COMBINED")).toBe(true);
  });

  it("rejects packages with no tabular resources or more than 19 resources", () => {
    const noTable = validatePackageRoles([{ name: "notes", role: "aside", format: "pdf", column_names: [] }]);
    expect(noTable.valid).toBe(false);
    expect(noTable.issues.some((issue) => issue.code === "PACKAGE_NO_TABLE")).toBe(true);

    const tooMany = validatePackageRoles(
      Array.from({ length: MAX_PACKAGE_RESOURCES + 1 }, (_, idx) => ({
        name: `file_${idx}`,
        role: idx === 0 ? ("primary" as const) : ("aside" as const),
        format: "csv",
        column_names: ["id"],
      })),
    );
    expect(tooMany.valid).toBe(false);
    expect(tooMany.issues.some((issue) => issue.code === "PACKAGE_TOO_MANY_RESOURCES")).toBe(true);
  });
});

describe("formatCombineRefusal and formatPackageError", () => {
  it("explains duplicate lookup keys in plain words", () => {
    const text = formatCombineRefusal({
      reason: "lookup_key_not_unique",
      resource: "stores.csv",
      column: "store_id",
      columns: ["store_id"],
      message: null,
      details: null,
    });
    expect(text).toBe("store_id repeats in stores.csv, so the join would copy rows.");
  });

  it("explains missing lookup keys, stack column/type mismatches, reserved source column, and column clashes", () => {
    expect(
      formatCombineRefusal({
        reason: "lookup_key_missing",
        resource: "stores.csv",
        column: "store_id",
        columns: ["store_id"],
        message: null,
        details: null,
      }),
    ).toContain("store_id is missing from stores.csv");

    expect(
      formatCombineRefusal({
        reason: "stack_columns_differ",
        resource: "orders_2025.csv",
        column: "discount",
        columns: ["discount"],
        message: null,
        details: null,
      }),
    ).toContain("orders_2025.csv has different columns from the primary table (discount)");

    expect(
      formatCombineRefusal({
        reason: "stack_types_differ",
        resource: "orders_2025.csv",
        column: "amount",
        columns: ["amount"],
        message: null,
        details: null,
      }),
    ).toContain("amount in orders_2025.csv has a different data type");

    expect(
      formatCombineRefusal({
        reason: "source_column_taken",
        resource: "orders.csv",
        column: "_source",
        columns: ["_source"],
        message: null,
        details: null,
      }),
    ).toContain('"_source"');

    expect(
      formatCombineRefusal({
        reason: "column_clash",
        resource: "stores.csv",
        column: "region",
        columns: ["region"],
        message: null,
        details: null,
      }),
    ).toContain("region appears in both stores.csv and another combined table");
  });

  it("maps BE-1 PACKAGE_* error codes and ApiError.reason to plain-words messages", () => {
    expect(formatPackageError(new ApiError(409, "PACKAGE_IN_USE", "raw"))).toBe(PACKAGE_ERROR_MESSAGES.PACKAGE_IN_USE);
    expect(formatPackageError(new ApiError(409, "PACKAGE_INTEGRITY_ERROR", "raw"))).toBe(
      PACKAGE_ERROR_MESSAGES.PACKAGE_INTEGRITY_ERROR,
    );
    expect(formatPackageError(new ApiError(400, "PACKAGE_TWO_PRIMARY", "raw"))).toBe(
      PACKAGE_ERROR_MESSAGES.PACKAGE_TWO_PRIMARY,
    );
    expect(formatPackageError(new ApiError(400, "PACKAGE_NO_TABLE", "raw"))).toBe(
      PACKAGE_ERROR_MESSAGES.PACKAGE_NO_TABLE,
    );
    expect(formatPackageError(new ApiError(409, "RESOURCE_NAME_TAKEN", "raw"))).toBe(
      PACKAGE_ERROR_MESSAGES.RESOURCE_NAME_TAKEN,
    );
    expect(formatPackageError(new ApiError(409, "USE_PACKAGE_EXPORT", "raw"))).toBe(
      PACKAGE_ERROR_MESSAGES.USE_PACKAGE_EXPORT,
    );
    expect(formatPackageError(new ApiError(409, "PACKAGE_NOT_SUPPORTED", "raw"))).toBe(
      PACKAGE_ERROR_MESSAGES.PACKAGE_NOT_SUPPORTED,
    );
    expect(formatPackageError(new ApiError(409, "DATASET_FILE_MISSING", "raw"))).toBe(
      PACKAGE_ERROR_MESSAGES.DATASET_FILE_MISSING,
    );
    expect(formatPackageError(new ApiError(404, "NOT_FOUND", "Not found"))).toBe(
      "Data Packages are not available on this server yet.",
    );
    expect(
      formatPackageError(new ApiError(422, "COMBINE_REFUSED", "raw", [], null, null, "stack_types_differ")),
    ).toContain("column types that differ from the primary table");
  });

  it("falls back to backend message for unknown refusal reasons", () => {
    expect(
      formatCombineRefusal({
        reason: "custom_refusal",
        resource: "extra.csv",
        column: null,
        columns: [],
        message: "Custom backend explanation.",
        details: null,
      }),
    ).toBe("Custom backend explanation.");
  });
});

describe("buildLocalCombinePreview", () => {
  it("computes combined rows, stack additions, and lookup matches/misses", () => {
    const report = buildLocalCombinePreview([
      {
        name: "orders_2024",
        filename: "orders_2024.csv",
        format: "csv",
        role: "primary",
        key: null,
        row_count: 3,
        column_names: ["order_id", "store_id", "amount"],
        sample_rows: [
          ["1", "S1", "10"],
          ["2", "S2", "20"],
          ["3", "S9", "30"],
        ],
      },
      {
        name: "orders_2025",
        filename: "orders_2025.csv",
        format: "csv",
        role: "stack",
        key: null,
        row_count: 2,
        column_names: ["order_id", "store_id", "amount"],
      },
      {
        name: "stores",
        filename: "stores.csv",
        format: "csv",
        role: "lookup",
        key: "store_id",
        row_count: 2,
        column_names: ["store_id", "region"],
        sample_rows: [
          ["S1", "North"],
          ["S2", "South"],
        ],
      },
      {
        name: "codebook",
        filename: "codebook.pdf",
        format: "pdf",
        role: "aside",
        key: null,
        row_count: null,
        column_names: [],
      },
    ]);

    expect(report.status).toBe("ok");
    expect(report.total_rows).toBe(5);
    expect(report.total_columns).toBe(4);
    expect(report.refusals).toEqual([]);
    const lookupContribution = report.contributions.find((item) => item.resource === "stores");
    expect(lookupContribution).toMatchObject({
      role: "lookup",
      key: "store_id",
      matched_rows: 2,
      missed_rows: 1,
      columns_added: 1,
      columns_added_names: ["region"],
    });
  });

  it("flags duplicate lookup keys and column clashes as refusals", () => {
    const report = buildLocalCombinePreview([
      {
        name: "orders",
        filename: "orders.csv",
        format: "csv",
        role: "primary",
        key: null,
        row_count: 2,
        column_names: ["order_id", "store_id", "region"],
        sample_rows: [
          ["1", "S1", "West"],
          ["2", "S2", "East"],
        ],
      },
      {
        name: "stores",
        filename: "stores.csv",
        format: "csv",
        role: "lookup",
        key: "store_id",
        row_count: 2,
        column_names: ["store_id", "region"],
        sample_rows: [
          ["S1", "North"],
          ["S1", "South"],
        ],
      },
    ]);

    expect(report.status).toBe("refused");
    const reasons = report.refusals.map((item) => item.reason);
    expect(reasons).toContain("lookup_key_not_unique");
    expect(reasons).toContain("column_clash");
  });
});

describe("schema parsing & BE-1 handoff shapes", () => {
  it("parses exact BE-1 GET /versions/{id} OK shape with primary, parts, rows, and columns", () => {
    const detail = parsePackageVersionDetail({
      id: "ver-ok",
      dataset_id: "ds-1",
      version_number: 2,
      original_filename: "retail-package.zip",
      size_bytes: 20480,
      sha256: "a".repeat(64),
      package_sha256: "b".repeat(64),
      descriptor_key: `projects/p1/datasets/ds-1/2/descriptors/${"b".repeat(64)}.json`,
      row_count: 1650,
      column_names: ["order_id", "store_id", "amount", "region", "city"],
      created_by_user_id: "u-1",
      created_at: "2026-06-01T00:00:00Z",
      layout: "package",
      descriptor: {
        title: "Retail Panel",
        description: "Multi-year orders with store lookup.",
        licenses: [{ name: "CC-BY-4.0" }],
        contributors: [{ title: "Ada Lovelace", roles: ["author"] }],
        keywords: ["retail", "panel"],
        doi: "10.5281/zenodo.99999",
      },
      resources: [
        {
          name: "orders_2024",
          path: "resources/orders_2024.csv",
          format: "csv",
          mediatype: "text/csv",
          bytes: 12000,
          sha256: "c".repeat(64),
          md5: null,
          row_count: 1200,
          column_names: ["order_id", "store_id", "amount"],
          schema: { fields: [{ name: "order_id", type: "integer" }] },
          role: "primary",
          key: null,
          position: 0,
        },
        {
          name: "orders_2025",
          path: "resources/orders_2025.csv",
          format: "csv",
          mediatype: "text/csv",
          bytes: 4500,
          sha256: "d".repeat(64),
          md5: null,
          row_count: 450,
          column_names: ["order_id", "store_id", "amount"],
          schema: null,
          role: "stack",
          key: null,
          position: 1,
        },
        {
          name: "stores",
          path: "resources/stores.csv",
          format: "csv",
          mediatype: "text/csv",
          bytes: 2048,
          sha256: "e".repeat(64),
          md5: "f".repeat(32),
          row_count: 42,
          column_names: ["store_id", "region", "city"],
          schema: null,
          role: "lookup",
          key: "store_id",
          position: 2,
        },
        {
          name: "codebook",
          path: "resources/codebook.pdf",
          format: "pdf",
          mediatype: "application/pdf",
          bytes: 1932,
          sha256: "1".repeat(64),
          md5: null,
          row_count: null,
          column_names: null,
          schema: null,
          role: "aside",
          key: null,
          position: 3,
        },
      ],
      combine: {
        status: "ok",
        primary: { label: "orders_2024", rows: 1200 },
        parts: [
          { role: "stack", label: "orders_2025", rows: 450 },
          {
            role: "lookup",
            label: "stores",
            rows: 42,
            key: "store_id",
            matched_rows: 1620,
            unmatched_rows: 30,
            columns_added: ["region", "city"],
          },
        ],
        rows: 1650,
        columns: ["order_id", "store_id", "amount", "region", "city"],
      },
    });

    expect(detail).not.toBeNull();
    expect(detail?.package_sha256).toBe("b".repeat(64));
    expect(detail?.descriptor_key).toContain("/descriptors/");
    expect(detail?.resource_count).toBe(4);
    expect(detail?.resources[3]?.row_count).toBeNull();
    expect(detail?.resources[3]?.column_names).toEqual([]);
    expect(detail?.combine?.status).toBe("ok");
    expect(detail?.combine?.total_rows).toBe(1650);
    expect(detail?.combine?.total_columns).toBe(5);
    expect(detail?.combine?.primary_resource).toBe("orders_2024");
    expect(detail?.combine?.contributions).toEqual([
      {
        resource: "orders_2024",
        role: "primary",
        rows_added: 1200,
        key: null,
        matched_rows: null,
        missed_rows: null,
        columns_added: null,
        columns_added_names: [],
      },
      {
        resource: "orders_2025",
        role: "stack",
        rows_added: 450,
        key: null,
        matched_rows: null,
        missed_rows: null,
        columns_added: null,
        columns_added_names: [],
      },
      {
        resource: "stores",
        role: "lookup",
        rows_added: 42,
        key: "store_id",
        matched_rows: 1620,
        missed_rows: 30,
        columns_added: 2,
        columns_added_names: ["region", "city"],
      },
    ]);

    const form = metadataFormFromDescriptor(detail?.descriptor);
    expect(form.license).toBe("CC-BY-4.0");
    expect(form.creators).toBe("Ada Lovelace");
    expect(metadataPayloadFromForm(form)).toEqual({
      title: "Retail Panel",
      description: "Multi-year orders with store lookup.",
      licenses: [{ name: "CC-BY-4.0" }],
      contributors: [{ title: "Ada Lovelace", roles: ["author"] }],
      keywords: ["retail", "panel"],
      doi: "10.5281/zenodo.99999",
    });
  });

  it("parses exact BE-1 GET /versions/{id} REFUSED combine shape with reason, message, and details", () => {
    const detail = parsePackageVersionDetail({
      id: "ver-refused",
      dataset_id: "ds-1",
      version_number: 3,
      layout: "package",
      package_sha256: "f".repeat(64),
      descriptor: { title: "Bad Join" },
      resources: [
        {
          name: "orders",
          path: "resources/orders.csv",
          format: "csv",
          bytes: 100,
          sha256: "a".repeat(64),
          role: "primary",
          position: 0,
        },
        {
          name: "stores",
          path: "resources/stores.csv",
          format: "csv",
          bytes: 50,
          sha256: "b".repeat(64),
          role: "lookup",
          key: "store_id",
          position: 1,
        },
      ],
      combine: {
        status: "refused",
        reason: "lookup_key_not_unique",
        message: "Duplicate key in lookup table",
        details: { label: "stores.csv", key: "store_id", duplicate_count: 3 },
      },
    });

    expect(detail?.combine?.status).toBe("refused");
    expect(detail?.combine?.refusals).toHaveLength(1);
    const refusal = detail?.combine?.refusals[0];
    expect(refusal).toBeDefined();
    if (refusal) {
      expect(formatCombineRefusal(refusal)).toBe("store_id repeats in stores.csv, so the join would copy rows.");
    }
  });

  it("parses POST /versions/package 201 shape without resources or combine", () => {
    const created = parsePackageVersionDetail({
      id: "ver-201",
      dataset_id: "ds-1",
      version_number: 2,
      original_filename: "bundle.zip",
      size_bytes: 4096,
      sha256: "a".repeat(64),
      row_count: 100,
      column_names: ["id"],
      created_by_user_id: "u-1",
      created_at: "2026-06-01T00:00:00Z",
      layout: "package",
      descriptor: { title: "Uploaded Bundle", resources: [{ name: "orders" }, { name: "stores" }] },
      package_sha256: "b".repeat(64),
    });

    expect(created).not.toBeNull();
    expect(created?.resources).toEqual([]);
    expect(created?.combine).toBeNull();
    expect(created?.resource_count).toBe(2);
  });

  it("returns null on malformed version detail or preview payloads", () => {
    expect(parsePackageVersionDetail({ nope: true })).toBeNull();
    expect(parseResourcePreviewData("not-an-object")).toBeNull();
    expect(parseResourcePreviewData({})).toBeNull();
  });

  it("parses exact backend resource preview response (with resource: null and array rows) and renders cells by column index", () => {
    const exactLookupPayload = {
      resource: null,
      dataset_id: "ds-1",
      version_id: "ver-2",
      columns: ["code", "label"],
      rows: [
        ["a", "Alpha"],
        ["b", "Beta"],
      ],
      truncated: false,
      masking_applied: true,
      masked_cells: 0,
      masking_available: true,
      detection_status: "ready",
      classification_stored: false,
    };

    const parsed = parseResourcePreviewData(exactLookupPayload);
    expect(parsed).not.toBeNull();
    expect(parsed).toMatchObject({
      resource: null,
      dataset_id: "ds-1",
      version_id: "ver-2",
      columns: ["code", "label"],
      rows: [
        ["a", "Alpha"],
        ["b", "Beta"],
      ],
      truncated: false,
      masking_applied: true,
      masked_cells: 0,
      masking_available: true,
      detection_status: "ready",
      classification_stored: false,
    });

    const primaryWithName = parseResourcePreviewData({
      ...exactLookupPayload,
      resource: "qa-main",
    });
    expect(primaryWithName?.resource).toBe("qa-main");

    if (parsed) {
      const html = renderToStaticMarkup(
        createElement(PackageResourcePreviewTable, {
          resourceName: "qa-lookup",
          preview: parsed,
        }),
      );
      expect(html).toContain(">code<");
      expect(html).toContain(">label<");
      expect(html).toContain(">a<");
      expect(html).toContain(">Alpha<");
      expect(html).toContain(">b<");
      expect(html).toContain(">Beta<");
    }
  });

  it("detects package versions, file counts, shared columns, and 404/405 feature availability", () => {
    expect(isPackageVersion({ layout: "package" })).toBe(true);
    expect(isPackageVersion({ layout: "package", resource_count: 1 })).toBe(true);
    expect(isPackageVersion({ layout: "file" })).toBe(false);
    expect(isPackageVersion({ layout: "file", resource_count: 1 })).toBe(false);
    expect(isPackageVersion({ layout: "file", resource_count: 4, package_sha256: "a".repeat(64) })).toBe(false);
    expect(isPackageVersion({ resource_count: 1 })).toBe(false);
    expect(isPackageVersion({ resource_count: 2 })).toBe(true);
    expect(isPackageVersion({ package_sha256: "a".repeat(64) })).toBe(true);
    expect(isPackageVersion({})).toBe(false);
    expect(isPackageVersion(null)).toBe(false);

    expect(hasExplicitVersionLayout({ layout: "package" })).toBe(true);
    expect(hasExplicitVersionLayout({ layout: "file" })).toBe(true);
    expect(hasExplicitVersionLayout({ layout: null })).toBe(false);
    expect(hasExplicitVersionLayout({})).toBe(false);

    expect(needsVersionLayoutFallback({ layout: "file", resource_count: 1 })).toBe(false);
    expect(needsVersionLayoutFallback({ layout: "package", resource_count: 2 })).toBe(false);
    expect(needsVersionLayoutFallback({ resource_count: 2 })).toBe(false);
    expect(needsVersionLayoutFallback({ resource_count: 1 })).toBe(true);
    expect(needsVersionLayoutFallback({})).toBe(true);
    expect(needsVersionLayoutFallback({ layout: null })).toBe(true);
    expect(needsVersionLayoutFallback(null)).toBe(false);

    expect(getPackageFileCount({ layout: "package", resource_count: 4 })).toBe(4);
    expect(getPackageFileCount({ layout: "package", resources: [{}, {}] })).toBe(2);
    expect(getPackageFileCount({ layout: "file", resource_count: 1 })).toBeNull();
    expect(getPackageFileCount({ layout: "file", resource_count: 4 })).toBeNull();

    const partitioned = partitionBulkDownloadItems([
      { id: "d1", latest_version: { layout: "file", resource_count: 1 } },
      { id: "d2", latest_version: { layout: "package", resource_count: 2 } },
      { id: "d3", latest_version: { layout: "file", resource_count: 1 } },
      { id: "d4", latest_version: null },
    ]);
    expect(partitioned.files.map((item) => item.id)).toEqual(["d1", "d3"]);
    expect(partitioned.packages.map((item) => item.id)).toEqual(["d2"]);

    expect(sharedColumnsForLookup(["a", "b", "c"], ["c", "d", "a"])).toEqual(["a", "c"]);

    expect(isPackageRouteUnavailable(new ApiError(404, "NOT_FOUND", "Not found"))).toBe(true);
    expect(isPackageRouteUnavailable(new ApiError(405, "METHOD_NOT_ALLOWED", "Method not allowed"))).toBe(true);
    expect(isPackageRouteUnavailable(new ApiError(409, "PACKAGE_IN_USE", "In use"))).toBe(false);
    expect(isPackageRouteUnavailable(new Error("boom"))).toBe(false);
  });

  it("parses GET /versions/{id} payloads for ordinary file versions without falsely marking them as packages", () => {
    const explicitFile = parsePackageVersionDetail({
      id: "ver-file-1",
      dataset_id: "ds-1",
      version_number: 1,
      original_filename: "qa-base.csv",
      size_bytes: 68,
      sha256: "a".repeat(64),
      row_count: 3,
      column_names: ["id", "value"],
      created_by_user_id: "u-1",
      created_at: "2026-12-10T00:00:00Z",
      layout: "file",
    });
    expect(explicitFile).not.toBeNull();
    expect(explicitFile?.layout).toBe("file");
    expect(explicitFile?.resource_count).toBeNull();
    expect(explicitFile?.package_sha256).toBeNull();
    expect(isPackageVersion(explicitFile)).toBe(false);

    const legacyFileWithoutLayout = parsePackageVersionDetail({
      id: "ver-file-2",
      dataset_id: "ds-1",
      version_number: 1,
      original_filename: "legacy.csv",
      size_bytes: 128,
      sha256: "b".repeat(64),
      row_count: 5,
      column_names: ["id"],
      layout: null,
    });
    expect(legacyFileWithoutLayout).not.toBeNull();
    expect(legacyFileWithoutLayout?.layout).toBe("file");
    expect(isPackageVersion(legacyFileWithoutLayout)).toBe(false);
  });

  it("formats version source labels for file, connection, public, and package versions", () => {
    expect(formatPackageVersionLabel(2)).toBe("Data package · 2 files");
    expect(formatPackageVersionLabel(1)).toBe("Data package · 1 file");
    expect(formatPackageVersionLabel(null)).toBe("Data package");
    expect(formatPackageVersionLabel(0)).toBe("Data package");

    expect(
      formatVersionSourceLabel({
        layout: "package",
        resource_count: 2,
        source_type: "upload",
      }),
    ).toBe("Data package · 2 files");
    expect(
      formatVersionSourceLabel({
        layout: "package",
        resources: [{ name: "qa_main" }, { name: "qa_lookup" }, { name: "notes" }],
        source_type: "upload",
      }),
    ).toBe("Data package · 3 files");
    expect(
      formatVersionSourceLabel({
        layout: "package",
        resource_count: null,
        source_type: "upload",
      }),
    ).toBe("Data package");
    expect(
      formatVersionSourceLabel({
        layout: "file",
        source_type: "upload",
      }),
    ).toBe("CSV upload");
    expect(
      formatVersionSourceLabel({
        layout: "file",
        source_type: "public",
      }),
    ).toBe("Public data");
    expect(
      formatVersionSourceLabel(
        {
          layout: "file",
          source_type: "connection",
          source: { connection_kind: "postgres" },
        },
        (kind) => (kind === "postgres" ? "PostgreSQL" : undefined),
      ),
    ).toBe("PostgreSQL");
  });

  it("routes file vs package preview flows and uses GET /versions/{id} fallback when layout is absent", () => {
    const baseVersion: DatasetVersionItem = {
      id: "ver-3",
      dataset_id: "ds-1",
      version_number: 3,
      original_filename: "datapackage.json",
      size_bytes: 968,
      sha256: "3".repeat(64),
      row_count: 3,
      column_names: ["id", "x", "y", "z"],
      created_by_user_id: "u-1",
      created_at: "2026-12-10T03:29:00Z",
      source_type: "upload",
      source: null,
    };

    // 1. Explicit layout from updated backend: no fallback needed.
    expect(
      resolveVersionPreviewFlow({
        version: { ...baseVersion, layout: "file" },
        detailPending: true,
      }),
    ).toBe("file");
    expect(
      resolveVersionPreviewFlow({
        version: { ...baseVersion, layout: "package", resource_count: 2 },
        detailPending: true,
      }),
    ).toBe("package");
    // Even if detail fails for a known package, never fall back to ordinary CSV preview.
    expect(
      resolveVersionPreviewFlow({
        version: { ...baseVersion, layout: "package", resource_count: 2 },
        detailFailed: true,
      }),
    ).toBe("package");

    // 2. Absent layout (QA-03 older backend): wait in "resolving" while GET /versions/{id} is pending.
    expect(needsVersionLayoutFallback(baseVersion)).toBe(true);
    expect(
      resolveVersionPreviewFlow({
        version: baseVersion,
        detailPending: true,
        packageFeatureAvailable: true,
      }),
    ).toBe("resolving");

    // 3. Fallback resolves as package: merges layout, count, and resources; switches to package flow.
    const packageDetail = parsePackageVersionDetail({
      id: "ver-3",
      dataset_id: "ds-1",
      version_number: 3,
      layout: "package",
      package_sha256: "9".repeat(64),
      resources: [
        { name: "qa-main", path: "resources/qa-main.csv", format: "csv", bytes: 200, role: "primary", position: 0 },
        {
          name: "qa-lookup",
          path: "resources/qa-lookup.csv",
          format: "csv",
          bytes: 120,
          role: "lookup",
          key: "id",
          position: 1,
        },
      ],
    });
    expect(packageDetail).not.toBeNull();
    expect(
      resolveVersionPreviewFlow({
        version: baseVersion,
        detail: packageDetail,
        detailPending: false,
      }),
    ).toBe("package");

    const enrichedPackage = mergeVersionDetail(baseVersion, packageDetail);
    expect(isPackageVersion(enrichedPackage)).toBe(true);
    expect(getPackageFileCount(enrichedPackage)).toBe(2);
    expect(enrichedPackage ? formatVersionSourceLabel(enrichedPackage) : "").toBe("Data package · 2 files");
    expect(enrichedPackage?.resources?.map((item) => [item.name, item.role])).toEqual([
      ["qa-main", "primary"],
      ["qa-lookup", "lookup"],
    ]);

    // 4. Fallback resolves as file: merges layout "file" and switches to file preview flow.
    const fileDetail = parsePackageVersionDetail({
      id: "ver-3",
      dataset_id: "ds-1",
      version_number: 3,
      layout: "file",
    });
    expect(
      resolveVersionPreviewFlow({
        version: baseVersion,
        detail: fileDetail,
        detailPending: false,
      }),
    ).toBe("file");
    const enrichedFile = mergeVersionDetail(baseVersion, fileDetail);
    expect(isPackageVersion(enrichedFile)).toBe(false);
    expect(enrichedFile ? formatVersionSourceLabel(enrichedFile) : "").toBe("CSV upload");

    // 5. Fallback fails (e.g. 404/405 on legacy backend) or feature unavailable: falls back to file flow.
    expect(
      resolveVersionPreviewFlow({
        version: baseVersion,
        detailFailed: true,
        packageFeatureAvailable: true,
      }),
    ).toBe("file");
    expect(
      resolveVersionPreviewFlow({
        version: baseVersion,
        detailPending: true,
        packageFeatureAvailable: false,
      }),
    ).toBe("file");

    // 6. Null version and mismatched IDs.
    expect(resolveVersionPreviewFlow({ version: null })).toBe("empty");
    if (packageDetail) {
      expect(mergeVersionDetail(baseVersion, { ...packageDetail, id: "ver-other" })).toBe(baseVersion);
    }
  });

  it("generates unique resource slugs, package names, and detects zip files", () => {
    const taken = new Set<string>();
    expect(resourceSlugFor("Orders 2024.csv", taken)).toBe("orders-2024");
    expect(resourceSlugFor("Orders 2024.xlsx", taken)).toBe("orders-2024-2");

    const f1 = new File(["a"], "sales_2024.csv", { type: "text/csv" });
    const f2 = new File(["b"], "sales_2025.csv", { type: "text/csv" });
    const zip = new File(["pk"], "retail-bundle.zip", { type: "application/zip" });
    expect(packageNameFor([f1, f2])).toBe("sales");
    expect(packageNameFor([zip])).toBe("retail-bundle");
    expect(isZipFile(zip)).toBe(true);
    expect(isZipFile(f1)).toBe(false);
  });
});

describe("fetchDatasets BE-1 package endpoints", () => {
  const send = vi.fn();

  beforeEach(() => {
    send.mockReset();
    vi.spyOn(apiService, "request").mockImplementation(send);
  });

  it("calls all 5 exact BE-1 routes with encoded IDs", async () => {
    const config = {} as InternalAxiosRequestConfig;
    const versionPayload = {
      id: "v/1",
      dataset_id: "d/1",
      version_number: 2,
      layout: "package",
      package_sha256: "a".repeat(64),
      descriptor: { title: "Pkg" },
      resources: [],
    };
    send.mockResolvedValue(respond(config, success(versionPayload)));

    const fileA = new File(["a,b\n1,2\n"], "a.csv", { type: "text/csv" });
    const fileB = new File(["b,c\n2,3\n"], "b.csv", { type: "text/csv" });
    await fetchDatasets.createPackageVersion("p 1", "d/1", [fileA, fileB]);
    expect(send).toHaveBeenLastCalledWith(
      expect.objectContaining({
        method: "POST",
        url: "/projects/p%201/datasets/d%2F1/versions/package",
      }),
    );
    const uploadedForm = send.mock.calls.at(-1)?.[0]?.data as FormData;
    expect(uploadedForm.getAll("files")).toHaveLength(2);

    await fetchDatasets.getVersionDetail("p 1", "d/1", "v/1");
    expect(send).toHaveBeenLastCalledWith(
      expect.objectContaining({
        method: "GET",
        url: "/projects/p%201/datasets/d%2F1/versions/v%2F1",
      }),
    );

    await fetchDatasets.patchPackage("p 1", "d/1", "v/1", {
      resources: [{ name: "orders", role: "primary", key: null }],
      metadata: { title: "Updated" },
    });
    expect(send).toHaveBeenLastCalledWith(
      expect.objectContaining({
        method: "PATCH",
        url: "/projects/p%201/datasets/d%2F1/versions/v%2F1/package",
        data: { resources: [{ name: "orders", role: "primary", key: null }], metadata: { title: "Updated" } },
      }),
    );

    send.mockResolvedValueOnce(
      respond(
        config,
        success({
          resource: null,
          dataset_id: "d/1",
          version_id: "v/1",
          columns: ["code", "label"],
          rows: [
            ["a", "Alpha"],
            ["b", "Beta"],
          ],
          truncated: false,
          masking_applied: false,
          masked_cells: 0,
          masking_available: false,
          detection_status: "ready",
          classification_stored: false,
        }),
      ),
    );
    const previewRes = await fetchDatasets.previewResource("p 1", "d/1", "v/1", "stores/main");
    expect(previewRes.data.resource).toBeNull();
    expect(previewRes.data.columns).toEqual(["code", "label"]);
    expect(previewRes.data.rows).toEqual([
      ["a", "Alpha"],
      ["b", "Beta"],
    ]);
    expect(send).toHaveBeenLastCalledWith(
      expect.objectContaining({
        method: "GET",
        url: "/projects/p%201/datasets/d%2F1/versions/v%2F1/resources/stores%2Fmain/preview",
        params: { limit: 100, reveal: false },
      }),
    );

    const blobResponse = {
      data: new Blob(["zip"]),
      status: 200,
      statusText: "OK",
      headers: { "content-disposition": 'attachment; filename="pkg.zip"', "content-type": "application/zip" },
      config,
    };
    send.mockResolvedValueOnce(blobResponse);
    const exported = await fetchDatasets.exportVersion("p 1", "d/1", "v/1", "datapackage");
    expect(exported.filename).toBe("pkg.zip");
    expect(send).toHaveBeenLastCalledWith(
      expect.objectContaining({
        method: "GET",
        url: "/projects/p%201/datasets/d%2F1/versions/v%2F1/export?format=datapackage",
        responseType: "blob",
      }),
    );

    expect(fetchDatasets.getVersionExportUrl("p 1", "d/1", "v/1", "datapackage")).toContain(
      "/projects/p%201/datasets/d%2F1/versions/v%2F1/export?format=datapackage",
    );
  });
});
