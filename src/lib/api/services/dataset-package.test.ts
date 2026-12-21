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

import apiService, { createNoResponseApiError } from "../core";
import { respond, success } from "../test-utils";
import {
  applyHighConfidenceSuggestions,
  applySinglePrimaryRole,
  assessResourceRoleOptions,
  buildLocalCombinePreview,
  buildRelationDiagramModel,
  formatAsideReason,
  formatCombinedTableSummary,
  formatCombineRefusal,
  formatCompactRelationEdgeLabel,
  formatPackageError,
  formatPackageVersionLabel,
  formatRelationEdgeLabel,
  formatRelationSummary,
  formatVersionSourceLabel,
  getPackageFileCount,
  getPackageSubmitBlockReason,
  hasExplicitVersionLayout,
  inferRowEntity,
  isDocumentationLikeResource,
  isPackageRouteUnavailable,
  isPackageVersion,
  MAX_PACKAGE_RESOURCES,
  mergeVersionDetail,
  metadataFormFromDescriptor,
  metadataPayloadFromForm,
  needsVersionLayoutFallback,
  PACKAGE_ERROR_MESSAGES,
  parsePackageRelationSuggestion,
  parsePackageVersionDetail,
  parseResourcePreviewData,
  partitionBulkDownloadItems,
  resolveVersionPreviewFlow,
  STACK_SOURCE_COLUMN,
  sharedColumnsForLookup,
  slugifyResourceName,
  suggestLocalRelations,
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
        column: STACK_SOURCE_COLUMN,
        columns: [STACK_SOURCE_COLUMN],
        message: null,
        details: null,
      }),
    ).toContain(`"${STACK_SOURCE_COLUMN}"`);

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

  it("refuses stacking when source_file column is taken and allows _source (REL-09)", () => {
    const withSourceFile = buildLocalCombinePreview([
      {
        name: "sales-2023",
        filename: "sales_2023.csv",
        format: "csv",
        role: "primary",
        key: null,
        row_count: 2,
        column_names: ["id", STACK_SOURCE_COLUMN, "amount"],
      },
      {
        name: "sales-2024",
        filename: "sales_2024.csv",
        format: "csv",
        role: "stack",
        key: null,
        row_count: 2,
        column_names: ["id", STACK_SOURCE_COLUMN, "amount"],
      },
    ]);
    expect(withSourceFile.status).toBe("refused");
    expect(withSourceFile.refusals).toEqual([
      expect.objectContaining({
        reason: "source_column_taken",
        column: "source_file",
        columns: ["source_file"],
      }),
    ]);

    const withUnderscoreSource = buildLocalCombinePreview([
      {
        name: "sales-2023",
        filename: "sales_2023.csv",
        format: "csv",
        role: "primary",
        key: null,
        row_count: 2,
        column_names: ["id", "_source", "amount"],
      },
      {
        name: "sales-2024",
        filename: "sales_2024.csv",
        format: "csv",
        role: "stack",
        key: null,
        row_count: 2,
        column_names: ["id", "_source", "amount"],
      },
    ]);
    expect(withUnderscoreSource.status).toBe("ok");
    expect(withUnderscoreSource.refusals).toEqual([]);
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

  it("retains server-owned naming on package versions", () => {
    const detail = parsePackageVersionDetail({
      id: "ver-new",
      dataset_id: "ds-1",
      version_number: 2,
      layout: "package",
      name_suggestion: { status: "pending", attempts: 0 },
    });
    expect(detail?.name_suggestion?.status).toBe("pending");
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
    expect(resourceSlugFor("sales_2024.csv", taken)).toBe("sales-2024");
    expect(slugifyResourceName("resources/olist_order_items_dataset.csv")).toBe("olist-order-items-dataset");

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

  it("attaches the progress token and reports server file phases for a collection", async () => {
    const config = {} as InternalAxiosRequestConfig;
    let finishUpload: ((value: ReturnType<typeof respond>) => void) | undefined;
    send.mockImplementation((request: { method: string; url: string }) => {
      if (request.url.endsWith("/progress") && request.method === "POST")
        return Promise.resolve(respond(config, success({ id: "token" })));
      if (request.url.endsWith("/progress/token"))
        return Promise.resolve(
          respond(
            config,
            success({
              status: "processing",
              files: [{ name: "a.csv", status: "stored_pending_commit" }],
              dataset_id: null,
              version_id: null,
            }),
          ),
        );
      return new Promise((resolve) => {
        finishUpload = resolve;
      });
    });
    const states = vi.fn();
    const upload = fetchDatasets.createPackage(
      "p",
      { name: "Data", files: [new File(["a"], "a.csv")] },
      undefined,
      undefined,
      states,
    );
    await vi.waitFor(() =>
      expect(states).toHaveBeenCalledWith(
        expect.objectContaining({ files: [expect.objectContaining({ status: "stored_pending_commit" })] }),
      ),
    );
    const request = send.mock.calls.find(([value]) => value.url.endsWith("/package"))?.[0];
    expect((request.data as FormData).get("progress_id")).toBe("token");
    finishUpload?.(respond(config, success({ id: "dataset" })));
    await upload;
  });

  it("keeps existing version uploads compatible with servers without progress", async () => {
    const config = {} as InternalAxiosRequestConfig;
    send.mockImplementation((request: { url: string }) => {
      if (request.url.endsWith("/progress")) return Promise.reject(new ApiError(404, "NOT_FOUND", "Unavailable"));
      return Promise.resolve(
        respond(
          config,
          success({ id: "version", dataset_id: "dataset", version_number: 1, layout: "package", resources: [] }),
        ),
      );
    });
    await fetchDatasets.createPackageVersion("p", "dataset", [new File(["a"], "a.csv")], undefined, undefined, vi.fn());
    const request = send.mock.calls.find(([value]) => value.url.endsWith("/versions/package"))?.[0];
    expect((request.data as FormData).has("progress_id")).toBe(false);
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
        timeout: 240_000,
      }),
    );
    const uploadedForm = send.mock.calls.at(-1)?.[0]?.data as FormData;
    expect(uploadedForm.getAll("files")).toHaveLength(2);

    await fetchDatasets.getVersionDetail("p 1", "d/1", "v/1");
    expect(send).toHaveBeenLastCalledWith(
      expect.objectContaining({
        method: "GET",
        url: "/projects/p%201/datasets/d%2F1/versions/v%2F1",
        timeout: 240_000,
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
        timeout: 240_000,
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

    send.mockResolvedValueOnce(
      respond(
        config,
        success({
          primary: "olist_order_items_dataset",
          resources: [
            {
              name: "olist_orders_dataset",
              role: "lookup",
              key: "order_id",
              via: "olist_order_items_dataset",
              cardinality: "many_to_one",
              coverage: 1.0,
              unique_on_lookup: true,
              confidence: "high",
              reason: null,
            },
          ],
          stacks: [],
          sampled: true,
        }),
      ),
    );
    const suggested = await fetchDatasets.suggestRelations("p 1", "d/1", "v/1");
    expect(send).toHaveBeenLastCalledWith(
      expect.objectContaining({
        method: "GET",
        url: "/projects/p%201/datasets/d%2F1/versions/v%2F1/relations/suggest",
        timeout: 240_000,
      }),
    );
    expect(suggested.data.primary).toBe("olist_order_items_dataset");
    expect(suggested.data.sampled).toBe(true);
    expect(suggested.data.resources[0]).toMatchObject({
      name: "olist_orders_dataset",
      key: "order_id",
      via: "olist_order_items_dataset",
      confidence: "high",
    });
  });
});

describe("single primary rule and submit blocking on refusal", () => {
  it("turns the previous primary into aside when choosing primary on a second file", () => {
    const initial = [
      { id: "1", name: "olist_sellers_dataset", role: "primary" as const, key: null, column_names: ["seller_id"] },
      {
        id: "2",
        name: "olist_order_items_dataset",
        role: "aside" as const,
        key: null,
        column_names: ["order_id", "seller_id", "product_id"],
      },
      {
        id: "3",
        name: "olist_products_dataset",
        role: "lookup" as const,
        key: "product_id",
        column_names: ["product_id", "category"],
      },
    ];

    const updated = applySinglePrimaryRole(initial, "2", "primary");
    expect(updated.filter((item) => item.role === "primary").map((item) => item.name)).toEqual([
      "olist_order_items_dataset",
    ]);
    expect(updated.find((item) => item.id === "1")?.role).toBe("aside");
    expect(updated.find((item) => item.id === "1")?.key).toBeNull();
    expect(updated.find((item) => item.id === "2")?.role).toBe("primary");
    expect(updated.find((item) => item.id === "3")?.key).toBe("product_id");

    // Switching primary to an existing lookup clears its own key and demotes the previous primary.
    const switchedAgain = applySinglePrimaryRole(updated, "3", "primary");
    expect(switchedAgain.filter((item) => item.role === "primary").map((item) => item.name)).toEqual([
      "olist_products_dataset",
    ]);
    expect(switchedAgain.find((item) => item.id === "2")?.role).toBe("aside");
    expect(switchedAgain.find((item) => item.id === "3")?.key).toBeNull();
  });

  it("blocks submit with the refusal reason while combination is refused or roles are invalid", () => {
    const validRoles = validatePackageRoles([
      { name: "orders", role: "primary", format: "csv", column_names: ["order_id", "store_id"] },
      { name: "stores", role: "lookup", key: "store_id", format: "csv", column_names: ["store_id", "region"] },
    ]);
    expect(validRoles.valid).toBe(true);

    const refusedReport = buildLocalCombinePreview([
      {
        name: "orders",
        filename: "orders.csv",
        format: "csv",
        role: "primary",
        key: null,
        row_count: 2,
        column_names: ["order_id", "store_id"],
        sample_rows: [
          ["1", "S1"],
          ["2", "S2"],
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

    expect(getPackageSubmitBlockReason(refusedReport, validRoles)).toBe(
      "store_id repeats in stores.csv, so the join would copy rows.",
    );

    const okReport = buildLocalCombinePreview([
      {
        name: "orders",
        filename: "orders.csv",
        format: "csv",
        role: "primary",
        key: null,
        row_count: 2,
        column_names: ["order_id", "store_id"],
        sample_rows: [
          ["1", "S1"],
          ["2", "S2"],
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
          ["S2", "South"],
        ],
      },
    ]);

    expect(getPackageSubmitBlockReason(okReport, validRoles)).toBeNull();

    const invalidRoles = validatePackageRoles([
      { name: "orders", role: "primary", format: "csv", column_names: ["order_id"] },
      { name: "stores", role: "lookup", key: null, format: "csv", column_names: ["store_id"] },
    ]);
    expect(getPackageSubmitBlockReason(null, invalidRoles)).toContain("Select a join key");
  });
});

describe("relation diagram model from suggest payload (chains, stacks, check suggestions, aside wording)", () => {
  it("builds primary, chained lookups, stacks, check suggestions, edge labels, summary, and topological lookupOrder", () => {
    const suggestion = parsePackageRelationSuggestion({
      primary: "olist_order_items_dataset",
      resources: [
        {
          name: "olist_order_items_dataset",
          role: "primary",
          key: null,
          via: null,
          cardinality: null,
          coverage: null,
          unique_on_lookup: null,
          confidence: "high",
          reason: null,
        },
        {
          name: "olist_order_items_2018",
          role: "stack",
          key: null,
          via: "olist_order_items_dataset",
          cardinality: null,
          coverage: 1,
          unique_on_lookup: null,
          confidence: "high",
          reason: null,
        },
        {
          name: "olist_orders_dataset",
          role: "lookup",
          key: "order_id",
          via: "olist_order_items_dataset",
          cardinality: "many_to_one",
          coverage: 1.0,
          unique_on_lookup: true,
          confidence: "high",
          reason: null,
        },
        {
          name: "olist_customers_dataset",
          role: "lookup",
          key: "customer_id",
          via: "olist_orders_dataset",
          cardinality: "many_to_one",
          coverage: 1.0,
          unique_on_lookup: true,
          confidence: "high",
          reason: null,
        },
        {
          name: "olist_products_dataset",
          role: "lookup",
          key: "product_id",
          via: "olist_order_items_dataset",
          cardinality: "many_to_one",
          coverage: 1.0,
          unique_on_lookup: true,
          confidence: "high",
          reason: null,
        },
        {
          name: "product_category_name_translation",
          role: "lookup",
          key: "product_category_name",
          via: "olist_products_dataset",
          cardinality: "many_to_one",
          coverage: 0.99,
          unique_on_lookup: true,
          confidence: "high",
          reason: null,
        },
        {
          name: "olist_sellers_dataset",
          role: "lookup",
          key: "seller_id",
          via: "olist_order_items_dataset",
          cardinality: "many_to_one",
          coverage: 1.0,
          unique_on_lookup: true,
          confidence: "high",
          reason: null,
        },
        {
          name: "olist_order_reviews_dataset",
          role: "lookup",
          key: "order_id",
          via: "olist_order_items_dataset",
          cardinality: "many_to_one",
          coverage: 0.68,
          unique_on_lookup: true,
          confidence: "check",
          reason: "low_coverage",
        },
        {
          name: "olist_order_payments_dataset",
          role: "aside",
          key: "order_id",
          via: "olist_order_items_dataset",
          cardinality: "one_to_many",
          coverage: 1.0,
          unique_on_lookup: false,
          confidence: "none",
          reason: "one order has many payments",
        },
        {
          name: "olist_geolocation_dataset",
          role: "aside",
          key: "zip_prefix",
          via: "olist_customers_dataset",
          cardinality: "many_to_many",
          coverage: 0.95,
          unique_on_lookup: false,
          confidence: "none",
          reason: "zip prefix repeats",
        },
      ],
      stacks: [
        {
          head: "olist_order_items_dataset",
          resources: ["olist_order_items_dataset", "olist_order_items_2018"],
        },
      ],
      sampled: false,
    });

    expect(suggestion).not.toBeNull();

    // Put chained lookups BEFORE their providers in the raw list to prove topological ordering & tree attachment.
    const resources = [
      {
        name: "olist_customers_dataset",
        format: "csv",
        role: "lookup" as const,
        key: "customer_id",
        row_count: 99441,
        column_names: ["customer_id", "customer_city"],
      },
      {
        name: "product_category_name_translation",
        format: "csv",
        role: "lookup" as const,
        key: "product_category_name",
        row_count: 71,
        column_names: ["product_category_name", "product_category_name_english"],
      },
      {
        name: "olist_order_items_dataset",
        format: "csv",
        role: "primary" as const,
        key: null,
        row_count: 100000,
        column_names: ["order_id", "product_id", "seller_id", "price"],
      },
      {
        name: "olist_order_items_2018",
        format: "csv",
        role: "stack" as const,
        key: null,
        row_count: 12650,
        column_names: ["order_id", "product_id", "seller_id", "price"],
      },
      {
        name: "olist_orders_dataset",
        format: "csv",
        role: "lookup" as const,
        key: "order_id",
        row_count: 99441,
        column_names: ["order_id", "customer_id", "order_status"],
      },
      {
        name: "olist_products_dataset",
        format: "csv",
        role: "lookup" as const,
        key: "product_id",
        row_count: 32951,
        column_names: ["product_id", "product_category_name"],
      },
      {
        name: "olist_sellers_dataset",
        format: "csv",
        role: "lookup" as const,
        key: "seller_id",
        row_count: 3095,
        column_names: ["seller_id", "seller_state"],
      },
      {
        name: "olist_order_reviews_dataset",
        format: "csv",
        role: "aside" as const,
        key: null,
        row_count: 99224,
        column_names: ["review_id", "order_id", "review_score"],
      },
      {
        name: "olist_order_payments_dataset",
        format: "csv",
        role: "aside" as const,
        key: null,
        row_count: 103886,
        column_names: ["order_id", "payment_type"],
      },
      {
        name: "olist_geolocation_dataset",
        format: "csv",
        role: "aside" as const,
        key: null,
        row_count: 1000163,
        column_names: ["zip_prefix", "lat", "lng"],
      },
    ];

    const model = buildRelationDiagramModel(resources, suggestion);

    expect(model.primary?.name).toBe("olist_order_items_dataset");
    expect(model.stacks.map((s) => s.node.name)).toEqual(["olist_order_items_2018"]);
    // Direct branches attached to primary: orders, products, sellers, plus dashed check suggestion reviews.
    expect(model.branches.map((b) => b.node.name)).toEqual([
      "olist_orders_dataset",
      "olist_products_dataset",
      "olist_sellers_dataset",
      "olist_order_reviews_dataset",
    ]);

    const ordersBranch = model.branches.find((b) => b.node.name === "olist_orders_dataset");
    expect(ordersBranch?.edgeLabel).toBe("order_id · many → 1 · 100% match");
    expect(ordersBranch?.children.map((c) => c.node.name)).toEqual(["olist_customers_dataset"]);
    expect(ordersBranch?.children[0]?.via).toBe("olist_orders_dataset");
    expect(ordersBranch?.children[0]?.edgeLabel).toBe("customer_id · many → 1 · 100% match");

    const productsBranch = model.branches.find((b) => b.node.name === "olist_products_dataset");
    expect(productsBranch?.children.map((c) => c.node.name)).toEqual(["product_category_name_translation"]);
    expect(productsBranch?.children[0]?.edgeLabel).toBe("product_category_name · many → 1 · 99% match");

    const reviewsBranch = model.branches.find((b) => b.node.name === "olist_order_reviews_dataset");
    expect(reviewsBranch?.suggested).toBe(true);
    expect(reviewsBranch?.confidence).toBe("check");
    expect(reviewsBranch?.edgeLabel).toBe("order_id · many → 1 · 68% match");

    // Topological lookup order puts providers BEFORE chained dependents and excludes unapplied check suggestions.
    expect(model.lookupOrder.indexOf("olist_orders_dataset")).toBeLessThan(
      model.lookupOrder.indexOf("olist_customers_dataset"),
    );
    expect(model.lookupOrder.indexOf("olist_products_dataset")).toBeLessThan(
      model.lookupOrder.indexOf("product_category_name_translation"),
    );
    expect(model.lookupOrder).not.toContain("olist_order_reviews_dataset");

    // Aside list keeps only non-check aside files with plain-word reasons.
    expect(model.asides).toEqual([
      expect.objectContaining({
        node: expect.objectContaining({ name: "olist_order_payments_dataset" }),
        reason: "one order has many payments",
      }),
      expect.objectContaining({
        node: expect.objectContaining({ name: "olist_geolocation_dataset" }),
        reason: "zip prefix repeats",
      }),
    ]);

    // Summary line matches expected format.
    const summary = formatRelationSummary(
      { relationshipCount: 5 },
      {
        status: "ok",
        total_rows: 112650,
        total_columns: 34,
        primary_resource: "olist_order_items_dataset",
        contributions: [],
        refusals: [],
        approximate: false,
      },
    );
    expect(summary).toBe("Detected 5 relationships · combined table: 112,650 rows × 34 columns");

    // Chained lookups are accepted by validatePackageRoles.
    expect(validatePackageRoles(resources).valid).toBe(true);
  });

  it("formats edge labels and plain-English aside reasons from both plain strings and machine codes", () => {
    expect(formatRelationEdgeLabel({ key: "order_id", cardinality: "many_to_one", coverage: 1 })).toBe(
      "order_id · many → 1 · 100% match",
    );
    expect(formatRelationEdgeLabel({ key: "customer_id", cardinality: "1:1", coverage: 98.4 })).toBe(
      "customer_id · 1 → 1 · 98% match",
    );
    expect(formatRelationEdgeLabel({ key: null })).toBe("key not selected");
    expect(formatCompactRelationEdgeLabel({ key: "order_id", cardinality: "many_to_one" })).toBe("order_id · N→1");
    expect(formatCompactRelationEdgeLabel({ key: "customer_id", cardinality: "1:1" })).toBe("customer_id · 1→1");
    expect(formatCompactRelationEdgeLabel({ key: null })).toBe("key not selected");

    // Plain-English strings from backend preserved directly.
    expect(
      formatAsideReason("one order has many payments", {
        resourceName: "olist_order_payments_dataset",
      }),
    ).toBe("one order has many payments");
    expect(
      formatAsideReason("zip prefix repeats", {
        resourceName: "olist_geolocation_dataset",
      }),
    ).toBe("zip prefix repeats");

    // Machine-readable codes translated into natural plain words.
    expect(
      formatAsideReason("one_to_many", {
        resourceName: "olist_order_payments_dataset",
        key: "order_id",
        cardinality: "one_to_many",
      }),
    ).toBe("one order has many payments");
    expect(
      formatAsideReason("lookup_key_not_unique", {
        resourceName: "olist_geolocation_dataset",
        key: "zip_prefix",
      }),
    ).toBe("zip prefix repeats");
    expect(formatAsideReason("no_shared_key", { resourceName: "extra_metrics" })).toBe("no shared key column");
    expect(formatAsideReason("no_shared_key", { resourceName: "notes" })).toContain("documentation or notes");
    expect(formatAsideReason("low_coverage", { resourceName: "extra", coverage: 0.14 })).toBe("only 14% of rows match");
    expect(formatAsideReason(null, { resourceName: "codebook", format: "pdf" })).toBe(
      "Not a data table — kept as a reference file.",
    );
  });

  it("auto-detects primary, stacks, chained lookups, and repeating-key asides locally before upload", () => {
    const localFiles = [
      {
        name: "olist_order_items_dataset",
        format: "csv",
        bytes: 1400,
        row_count: 4,
        column_names: ["order_id", "product_id", "price"],
        sample_rows: [
          ["o1", "p1", "10"],
          ["o1", "p2", "20"],
          ["o2", "p1", "15"],
          ["o3", "p2", "25"],
        ],
      },
      {
        name: "olist_orders_dataset",
        format: "csv",
        bytes: 900,
        row_count: 3,
        column_names: ["order_id", "customer_id"],
        sample_rows: [
          ["o1", "c1"],
          ["o2", "c2"],
          ["o3", "c3"],
        ],
      },
      {
        name: "olist_customers_dataset",
        format: "csv",
        bytes: 600,
        row_count: 3,
        column_names: ["customer_id", "customer_state"],
        sample_rows: [
          ["c1", "SP"],
          ["c2", "RJ"],
          ["c3", "MG"],
        ],
      },
      {
        name: "olist_order_payments_dataset",
        format: "csv",
        bytes: 1200,
        row_count: 4,
        column_names: ["order_id", "payment_type"],
        sample_rows: [
          ["o1", "credit"],
          ["o1", "voucher"],
          ["o2", "credit"],
          ["o3", "boleto"],
        ],
      },
      {
        name: "olist_order_items_2018",
        format: "csv",
        bytes: 800,
        row_count: 2,
        column_names: ["order_id", "product_id", "price"],
        sample_rows: [
          ["o4", "p1", "30"],
          ["o5", "p2", "40"],
        ],
      },
    ];

    const suggestion = suggestLocalRelations(localFiles);
    expect(suggestion?.primary).toBe("olist_order_items_dataset");
    expect(suggestion?.stacks).toEqual([
      {
        head: "olist_order_items_dataset",
        resources: ["olist_order_items_dataset", "olist_order_items_2018"],
      },
    ]);

    const ordersSug = suggestion?.resources.find((r) => r.name === "olist_orders_dataset");
    expect(ordersSug).toMatchObject({
      role: "lookup",
      key: "order_id",
      via: "olist_order_items_dataset",
      confidence: "high",
    });

    const customersSug = suggestion?.resources.find((r) => r.name === "olist_customers_dataset");
    expect(customersSug).toMatchObject({
      role: "lookup",
      key: "customer_id",
      via: "olist_orders_dataset",
      confidence: "high",
    });

    const paymentsSug = suggestion?.resources.find((r) => r.name === "olist_order_payments_dataset");
    expect(paymentsSug?.role).toBe("aside");
    expect(paymentsSug?.unique_on_lookup).toBe(false);

    const applied = applyHighConfidenceSuggestions(
      localFiles.map((f) => ({
        id: f.name,
        name: f.name,
        role: "aside" as const,
        key: null,
        column_names: f.column_names,
      })),
      suggestion,
    );
    expect(applied.find((r) => r.name === "olist_order_items_dataset")?.role).toBe("primary");
    expect(applied.find((r) => r.name === "olist_orders_dataset")).toMatchObject({ role: "lookup", key: "order_id" });
    expect(applied.find((r) => r.name === "olist_customers_dataset")).toMatchObject({
      role: "lookup",
      key: "customer_id",
    });
    expect(applied.find((r) => r.name === "olist_order_items_2018")?.role).toBe("stack");
    expect(applied.find((r) => r.name === "olist_order_payments_dataset")?.role).toBe("aside");
  });

  it("parses exact backend 844779e95 handoff payload on upload (data.relations) and suggest with {head, resources} stack groups", () => {
    const uploadResponse = parsePackageVersionDetail({
      id: "ver-upload-1",
      dataset_id: "ds-1",
      version_number: 1,
      original_filename: "bundle.zip",
      size_bytes: 16384,
      sha256: "a".repeat(64),
      package_sha256: "b".repeat(64),
      row_count: 112650,
      column_names: ["order_id", "product_id"],
      created_by_user_id: "u-1",
      created_at: "2026-12-10T12:00:00Z",
      layout: "package",
      descriptor: { title: "Commerce Bundle" },
      resources: [
        {
          name: "order-items",
          path: "resources/order-items.csv",
          format: "csv",
          bytes: 8000,
          sha256: "1".repeat(64),
          row_count: 112650,
          column_names: ["order_id", "product_id", "price"],
          role: "primary",
          key: null,
          position: 0,
        },
        {
          name: "orders",
          path: "resources/orders.csv",
          format: "csv",
          bytes: 4000,
          sha256: "2".repeat(64),
          row_count: 99441,
          column_names: ["order_id", "customer_id"],
          role: "lookup",
          key: "order_id",
          position: 1,
        },
        {
          name: "customers",
          path: "resources/customers.csv",
          format: "csv",
          bytes: 2000,
          sha256: "3".repeat(64),
          row_count: 99441,
          column_names: ["customer_id", "city"],
          role: "lookup",
          key: "customer_id",
          position: 2,
        },
        {
          name: "sales-january",
          path: "resources/sales-january.csv",
          format: "csv",
          bytes: 1000,
          sha256: "4".repeat(64),
          row_count: 500,
          column_names: ["sale_id", "total"],
          role: "aside",
          key: null,
          position: 3,
        },
        {
          name: "sales-february",
          path: "resources/sales-february.csv",
          format: "csv",
          bytes: 1000,
          sha256: "5".repeat(64),
          row_count: 520,
          column_names: ["sale_id", "total"],
          role: "aside",
          key: null,
          position: 4,
        },
        {
          name: "codebook",
          path: "resources/codebook.pdf",
          format: "pdf",
          bytes: 384,
          sha256: "6".repeat(64),
          row_count: null,
          column_names: null,
          role: "aside",
          key: null,
          position: 5,
        },
      ],
      relations: {
        primary: "order-items",
        resources: [
          {
            name: "order-items",
            role: "primary",
            key: null,
            via: null,
            cardinality: null,
            coverage: null,
            unique_on_lookup: null,
            confidence: "none",
            reason: null,
          },
          {
            name: "orders",
            role: "lookup",
            key: "order_id",
            via: "order-items",
            cardinality: "many-to-one",
            coverage: 1.0,
            unique_on_lookup: true,
            confidence: "high",
            reason: null,
          },
          {
            name: "customers",
            role: "lookup",
            key: "customer_id",
            via: "orders",
            cardinality: "many-to-one",
            coverage: 1.0,
            unique_on_lookup: true,
            confidence: "high",
            reason: null,
          },
          {
            name: "sales-january",
            role: "aside",
            key: null,
            via: null,
            cardinality: null,
            coverage: null,
            unique_on_lookup: null,
            confidence: "none",
            reason: null,
          },
          {
            name: "sales-february",
            role: "aside",
            key: null,
            via: null,
            cardinality: null,
            coverage: null,
            unique_on_lookup: null,
            confidence: "none",
            reason: null,
          },
          {
            name: "codebook",
            role: "aside",
            key: null,
            via: null,
            cardinality: null,
            coverage: null,
            unique_on_lookup: null,
            confidence: "none",
            reason: "not_tabular",
          },
        ],
        stacks: [{ head: "sales-january", resources: ["sales-january", "sales-february"] }],
        sampled: false,
      },
    });

    expect(uploadResponse).not.toBeNull();
    expect(uploadResponse?.relations?.primary).toBe("order-items");
    expect(uploadResponse?.relations?.stacks).toEqual([
      { head: "sales-january", resources: ["sales-january", "sales-february"] },
    ]);

    const model = buildRelationDiagramModel(uploadResponse?.resources ?? [], uploadResponse?.relations);
    expect(model.primary?.name).toBe("order-items");
    expect(model.stacks).toEqual([]);
    expect(model.branches.map((b) => b.node.name)).toEqual(["orders"]);
    expect(model.branches[0]?.edgeLabel).toBe("order_id · many → 1 · 100% match");
    expect(model.branches[0]?.children.map((c) => c.node.name)).toEqual(["customers"]);
    expect(model.branches[0]?.children[0]?.edgeLabel).toBe("customer_id · many → 1 · 100% match");
    expect(model.lookupOrder).toEqual(["orders", "customers"]);

    // Non-primary stack group is surfaced with `head` as its main file and sibling annotation in asides.
    expect(model.secondaryStackGroups).toHaveLength(1);
    expect(model.secondaryStackGroups[0]?.head.name).toBe("sales-january");
    expect(model.secondaryStackGroups[0]?.members.map((m) => m.name)).toEqual(["sales-february"]);
    expect(model.asides.find((a) => a.node.name === "sales-february")?.reason).toBe("same columns as sales-january");
    expect(model.asides.find((a) => a.node.name === "codebook")?.reason).toBe(
      "Not a data table — kept as a reference file.",
    );

    // Switching primary to the stack group's head (`sales-january`) surfaces `sales-february` under its primary stacks.
    const switchedResources = (uploadResponse?.resources ?? []).map((item) => ({
      ...item,
      role: item.name === "sales-january" ? ("primary" as const) : ("aside" as const),
      key: null,
    }));
    const switchedModel = buildRelationDiagramModel(switchedResources, uploadResponse?.relations);
    expect(switchedModel.primary?.name).toBe("sales-january");
    expect(switchedModel.stacks).toHaveLength(1);
    expect(switchedModel.stacks[0]?.node.name).toBe("sales-february");
    expect(switchedModel.stacks[0]?.head).toBe("sales-january");
    expect(switchedModel.stacks[0]?.suggested).toBe(true);
    expect(switchedModel.secondaryStackGroups).toEqual([]);
  });

  it("surfaces check-level candidates with role 'aside' in the suggest payload and summarizes pending suggestions (REL-03)", () => {
    const suggestion = parsePackageRelationSuggestion({
      primary: "olist-order-items-dataset",
      resources: [
        {
          name: "olist-order-items-dataset",
          role: "primary",
          key: null,
          via: null,
          cardinality: null,
          coverage: null,
          unique_on_lookup: null,
          confidence: "none",
          reason: null,
        },
        {
          name: "olist-sellers-dataset",
          role: "aside",
          key: "seller_id",
          via: "olist-order-items-dataset",
          cardinality: "many-to-one",
          coverage: 1.0,
          unique_on_lookup: true,
          confidence: "check",
          reason: null,
        },
        {
          name: "olist-order-payments-dataset",
          role: "aside",
          key: "order_id",
          via: "olist-order-items-dataset",
          cardinality: "one-to-many",
          coverage: 1.0,
          unique_on_lookup: false,
          confidence: "none",
          reason: "order_id repeats in olist-order-payments-dataset",
        },
        {
          name: "olist-geolocation-dataset",
          role: "aside",
          key: null,
          via: null,
          cardinality: null,
          coverage: null,
          unique_on_lookup: null,
          confidence: "none",
          reason: null,
        },
      ],
      stacks: [],
      sampled: false,
    });

    const resources = [
      {
        name: "olist-order-items-dataset",
        format: "csv",
        role: "primary" as const,
        key: null,
        row_count: 112650,
        column_names: ["order_id", "product_id", "seller_id", "price"],
      },
      {
        name: "olist-sellers-dataset",
        format: "csv",
        role: "aside" as const,
        key: null,
        row_count: 3095,
        column_names: ["seller_id", "seller_city", "seller_state"],
      },
      {
        name: "olist-order-payments-dataset",
        format: "csv",
        role: "aside" as const,
        key: null,
        row_count: 103886,
        column_names: ["order_id", "payment_type"],
      },
      {
        name: "olist-geolocation-dataset",
        format: "csv",
        role: "aside" as const,
        key: null,
        row_count: 1000163,
        column_names: ["geolocation_zip_code_prefix", "lat", "lng"],
      },
    ];

    const model = buildRelationDiagramModel(resources, suggestion);
    expect(model.relationshipCount).toBe(0);
    expect(model.checkSuggestionCount).toBe(1);
    expect(model.branches).toHaveLength(1);
    expect(model.branches[0]).toMatchObject({
      node: expect.objectContaining({ name: "olist-sellers-dataset" }),
      suggested: true,
      confidence: "check",
      key: "seller_id",
      via: "olist-order-items-dataset",
      edgeLabel: "seller_id · many → 1 · 100% match",
    });
    // Check-level candidate is not duplicated in "Kept, not joined".
    expect(model.asides.map((a) => a.node.name)).toEqual(["olist-order-payments-dataset", "olist-geolocation-dataset"]);
    // Aside reasons preserve backend wording and fall back to "kept as reference" when reason is null.
    expect(model.asides.find((a) => a.node.name === "olist-order-payments-dataset")?.reason).toBe(
      "order_id repeats in olist-order-payments-dataset",
    );
    expect(model.asides.find((a) => a.node.name === "olist-geolocation-dataset")?.reason).toBe("kept as reference");

    expect(formatRelationSummary(model)).toBe("No relationships applied · 1 suggestion to review");
    expect(
      formatRelationSummary(
        { relationshipCount: 0, checkSuggestionCount: 2 },
        {
          status: "ok",
          total_rows: 112650,
          total_columns: 7,
          primary_resource: "olist-order-items-dataset",
          contributions: [],
          refusals: [],
          approximate: false,
        },
      ),
    ).toBe("No relationships applied · 2 suggestions to review · combined table: 112,650 rows × 7 columns");
  });

  it("demotes previous primary and incompatible stack members to aside when setting a lookup as primary (REL-05)", () => {
    const stackChainRows = [
      {
        id: "r-sales-23",
        name: "sales-2023",
        role: "primary" as const,
        key: null,
        column_names: ["sale_id", "product_id", "amount"],
      },
      {
        id: "r-sales-24",
        name: "sales-2024",
        role: "stack" as const,
        key: null,
        column_names: ["sale_id", "product_id", "amount"],
      },
      {
        id: "r-products",
        name: "products",
        role: "lookup" as const,
        key: "product_id",
        column_names: ["product_id", "category_id"],
      },
      {
        id: "r-categories",
        name: "categories",
        role: "lookup" as const,
        key: "category_id",
        column_names: ["category_id", "category_name"],
      },
    ];

    const switched = applySinglePrimaryRole(stackChainRows, "r-products", "primary");
    expect(switched.map((item) => [item.name, item.role, item.key])).toEqual([
      ["sales-2023", "aside", null],
      ["sales-2024", "aside", null],
      ["products", "primary", null],
      ["categories", "lookup", "category_id"],
    ]);

    // Switching primary to a stack member with the same schema keeps other matching stacks attached.
    const threeStacks = [
      { id: "s1", name: "sales-2023", role: "primary" as const, key: null, column_names: ["sale_id", "amount"] },
      { id: "s2", name: "sales-2024", role: "stack" as const, key: null, column_names: ["sale_id", "amount"] },
      { id: "s3", name: "sales-2025", role: "stack" as const, key: null, column_names: ["sale_id", "amount"] },
    ];
    const promotedStack = applySinglePrimaryRole(threeStacks, "s2", "primary");
    expect(promotedStack.map((item) => [item.name, item.role])).toEqual([
      ["sales-2023", "aside"],
      ["sales-2024", "primary"],
      ["sales-2025", "stack"],
    ]);
  });

  it("preserves Olist aside reasons from both upload relations and suggest payloads and tolerates null confidence (REL-07)", () => {
    const rawRelations = {
      primary: "olist-order-items-dataset",
      resources: [
        {
          name: "olist-order-items-dataset",
          role: "primary",
          key: null,
          via: null,
          cardinality: null,
          coverage: null,
          unique_on_lookup: null,
          confidence: null,
          reason: null,
        },
        {
          name: "olist-geolocation-dataset",
          role: "aside",
          key: null,
          via: null,
          cardinality: null,
          coverage: null,
          unique_on_lookup: null,
          confidence: "none",
          reason: "No sufficiently matching shared key with the combined table was found",
        },
        {
          name: "olist-order-payments-dataset",
          role: "aside",
          key: "order_id",
          via: "olist-order-items-dataset",
          cardinality: "one-to-many",
          coverage: 1.0,
          unique_on_lookup: false,
          confidence: "none",
          reason: "order_id repeats in olist-order-payments-dataset",
        },
        {
          name: "olist-order-reviews-dataset",
          role: "aside",
          key: "order_id",
          via: "olist-order-items-dataset",
          cardinality: "one-to-many",
          coverage: 0.99,
          unique_on_lookup: false,
          confidence: "none",
          reason: "order_id repeats in olist-order-reviews-dataset",
        },
        {
          name: "notes-extra",
          role: "aside",
          key: null,
          via: null,
          cardinality: null,
          coverage: null,
          unique_on_lookup: null,
          confidence: "none",
          reason: null,
        },
      ],
      stacks: [],
      sampled: true,
    };

    const fromSuggest = parsePackageRelationSuggestion(rawRelations);
    expect(fromSuggest).not.toBeNull();

    const fromUpload = parsePackageVersionDetail({
      id: "ver-olist-rel07",
      dataset_id: "ds-1",
      version_number: 2,
      layout: "package",
      resources: [
        {
          name: "olist-order-items-dataset",
          format: "csv",
          role: "primary",
          row_count: 112650,
          column_names: ["order_id", "product_id", "seller_id", "price"],
        },
        {
          name: "olist-geolocation-dataset",
          format: "csv",
          role: "aside",
          row_count: 1000163,
          column_names: ["geolocation_zip_code_prefix", "lat", "lng"],
        },
        {
          name: "olist-order-payments-dataset",
          format: "csv",
          role: "aside",
          row_count: 103886,
          column_names: ["order_id", "payment_type"],
        },
        {
          name: "olist-order-reviews-dataset",
          format: "csv",
          role: "aside",
          row_count: 99224,
          column_names: ["order_id", "review_score"],
        },
        {
          name: "notes-extra",
          format: "csv",
          role: "aside",
          row_count: 5,
          column_names: ["note"],
        },
      ],
      relations: rawRelations,
    });
    expect(fromUpload?.relations).toEqual(fromSuggest);

    for (const suggestion of [fromSuggest, fromUpload?.relations]) {
      const model = buildRelationDiagramModel(fromUpload?.resources ?? [], suggestion);
      expect(model.sampled).toBe(true);
      expect(model.asides.map((a) => [a.node.name, a.reason])).toEqual([
        ["olist-geolocation-dataset", "No matching column shared with the main table"],
        ["olist-order-payments-dataset", "order_id repeats in olist-order-payments-dataset"],
        ["olist-order-reviews-dataset", "order_id repeats in olist-order-reviews-dataset"],
        ["notes-extra", "Looks like documentation or notes — usually kept as reference, not part of the table."],
      ]);
    }
  });

  it("recognizes documentation-like files, infers row units, and explains role effects in plain English", () => {
    expect(
      isDocumentationLikeResource({
        name: "data-dictionary",
        filename: "data_dictionary.csv",
        format: "csv",
        column_names: ["file", "column", "type", "description"],
      }),
    ).toMatchObject({
      isDoc: true,
      kind: "dictionary",
    });

    expect(
      isDocumentationLikeResource({
        name: "fields-overview",
        filename: "fields_overview.csv",
        format: "csv",
        column_names: ["variable", "definition", "units"],
      }),
    ).toMatchObject({
      isDoc: true,
      kind: "dictionary",
    });

    expect(
      isDocumentationLikeResource({
        name: "cohort-generation-assumptions",
        filename: "cohort_generation_assumptions.md",
        format: "md",
        column_names: [],
      }),
    ).toMatchObject({
      isDoc: true,
      kind: "non_tabular",
    });

    expect(
      isDocumentationLikeResource({
        name: "diabetes-clinic-cohort",
        filename: "diabetes_clinic_cohort.csv",
        format: "csv",
        column_names: ["patient_id", "age", "sex", "bmi"],
      }).isDoc,
    ).toBe(false);

    expect(inferRowEntity(["patient_id", "age", "sex"])).toEqual({
      singular: "patient",
      plural: "patients",
      idColumn: "patient_id",
    });
    expect(inferRowEntity(["age", "sex", "bmi"])).toBeNull();

    const cohortResources = [
      {
        name: "diabetes-clinic-cohort",
        filename: "diabetes_clinic_cohort.csv",
        format: "csv",
        role: "primary" as const,
        key: null,
        row_count: 5000,
        column_names: ["patient_id", "age", "sex", ...Array.from({ length: 24 }, (_, i) => `col_${i}`)],
      },
      {
        name: "data-dictionary",
        filename: "data_dictionary.csv",
        format: "csv",
        role: "aside" as const,
        key: null,
        row_count: 81,
        column_names: ["file", "column", "type", "description"],
      },
    ];

    expect(formatCombinedTableSummary(cohortResources)).toBe(
      "5,000 patients × 27 columns, from diabetes_clinic_cohort; data_dictionary kept as reference",
    );

    const assessment = assessResourceRoleOptions(cohortResources, "data-dictionary");
    expect(assessment.docHint.isDoc).toBe(true);
    expect(assessment.stack.available).toBe(false);
    expect(assessment.stack.unavailableReason).toContain("4 vs 27 columns");
    expect(assessment.lookup.available).toBe(false);
    expect(assessment.lookup.unavailableReason).toContain("No column name matches diabetes_clinic_cohort");
    expect(assessment.suggestion).toMatchObject({
      role: "aside",
      badgeLabel: "Suggested: Reference only",
      canApply: false,
    });
  });

  it("formats HTTP 413 payload-too-large and interrupted multipart upload errors with actionable size guidance", () => {
    const bodyTooLarge = new ApiError(413, "REQUEST_BODY_TOO_LARGE", "Request body exceeds the allowed size");
    expect(formatPackageError(bodyTooLarge)).toContain("Request body exceeds the allowed size");
    expect(formatPackageError(bodyTooLarge)).toContain("smaller uploads");

    const packageTooLarge = new ApiError(413, "DATASET_TOO_LARGE", "The package is too large");
    expect(formatPackageError(packageTooLarge)).toContain("The package is too large");
    expect(formatPackageError(packageTooLarge)).toContain("Remove large files");

    const plain413 = new ApiError(413, "HTTP_ERROR", "The server encountered an error. Please try again.");
    expect(formatPackageError(plain413)).toContain("upload size limit");

    const interruptedUpload = createNoResponseApiError({
      axiosCode: "ERR_NETWORK",
      isMultipartUpload: true,
      uploadBytes: 112 * 1024 * 1024,
    });
    expect(interruptedUpload.code).toBe("UPLOAD_INTERRUPTED");
    expect(interruptedUpload.message).toContain("112 MiB");
    expect(interruptedUpload.message).toContain("upload size limit");
    expect(interruptedUpload.message).not.toContain("Unable to connect");
    expect(formatPackageError(interruptedUpload)).toBe(interruptedUpload.message);

    const timeoutErr = createNoResponseApiError({ axiosCode: "ECONNABORTED", isMultipartUpload: true });
    expect(timeoutErr.code).toBe("TIMEOUT");
    expect(timeoutErr.message).toContain("timed out");

    const regularNetErr = createNoResponseApiError({ axiosCode: "ERR_NETWORK", isMultipartUpload: false });
    expect(regularNetErr.code).toBe("NETWORK_ERROR");
    expect(regularNetErr.message).toContain("Unable to connect");
  });
});
