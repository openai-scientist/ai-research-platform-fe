import type { InternalAxiosRequestConfig } from "axios";
import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  isZipFile,
  packageNameFor,
  resourceSlugFor,
} from "@/app/(main)/projects/[projectId]/_components/dataset-package-inspect";
import { ApiError } from "@/types/api";

import apiService from "../core";
import { respond, success } from "../test-utils";
import {
  buildLocalCombinePreview,
  formatCombineRefusal,
  getPackageFileCount,
  isPackageRouteUnavailable,
  isPackageVersion,
  metadataFormFromDescriptor,
  metadataPayloadFromForm,
  parsePackageVersionDetail,
  parseResourcePreviewData,
  sharedColumnsForLookup,
  validatePackageRoles,
} from "./dataset-package-schemas";
import { fetchDatasets } from "./fetch-datasets";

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

  it("rejects packages with no tabular resources at all", () => {
    const result = validatePackageRoles([{ name: "notes", role: "aside", format: "pdf", column_names: [] }]);
    expect(result.valid).toBe(false);
    expect(result.issues.some((issue) => issue.code === "PACKAGE_NO_TABLE")).toBe(true);
  });
});

describe("formatCombineRefusal", () => {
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

  it("falls back to backend message for unknown reasons", () => {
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

describe("schema parsing & defensive helpers", () => {
  it("parses canonical Data Package version details and normalizes alternative backend shapes", () => {
    const detail = parsePackageVersionDetail({
      id: "ver-1",
      dataset_id: "ds-1",
      version_number: 2,
      original_filename: "retail-package.zip",
      size_bytes: 20480,
      sha256: "a".repeat(64),
      package_sha256: "b".repeat(64),
      row_count: 1500,
      column_names: ["order_id", "store_id", "region"],
      created_by_user_id: "u-1",
      created_at: "2026-06-01T00:00:00Z",
      layout: "package",
      descriptor: {
        title: "Retail Panel",
        description: "Multi-year orders with store lookup.",
        license: "CC-BY-4.0",
        creators: ["Ada Lovelace", { title: "Grace Hopper", roles: ["author"] }],
        keywords: ["retail", "panel"],
        doi: "10.5281/zenodo.99999",
      },
      resources: [
        {
          name: "orders",
          path: "resources/orders.csv",
          format: "csv",
          size_bytes: 12000,
          sha256: "c".repeat(64),
          row_count: 1500,
          column_names: ["order_id", "store_id"],
          role: "primary",
          position: 0,
        },
        {
          name: "stores",
          path: "resources/stores.csv",
          bytes: 2048,
          sha256: "d".repeat(64),
          md5: "e".repeat(32),
          row_count: 42,
          schema: {
            fields: [
              { name: "store_id", type: "string" },
              { name: "region", type: "string" },
            ],
          },
          role: "lookup",
          key: "store_id",
          position: 1,
        },
      ],
      combine: {
        ok: false,
        combined_rows: 1500,
        combined_columns: 3,
        files: [
          { name: "orders", role: "primary", rows: 1500 },
          { name: "stores", role: "lookup", key: "store_id", matches: 1480, lookup_misses: 20 },
        ],
        errors: [{ code: "lookup_key_not_unique", file: "stores.csv", key: "store_id" }],
      },
    });

    expect(detail).not.toBeNull();
    expect(detail?.package_sha256).toBe("b".repeat(64));
    expect(detail?.resource_count).toBe(2);
    expect(detail?.resources[0]?.bytes).toBe(12000);
    expect(detail?.resources[1]?.format).toBe("csv");
    expect(detail?.resources[1]?.column_names).toEqual(["store_id", "region"]);
    expect(detail?.descriptor?.licenses).toEqual([{ name: "CC-BY-4.0", title: "CC-BY-4.0", path: null }]);
    expect(detail?.descriptor?.contributors.map((item) => item.title)).toEqual(["Ada Lovelace", "Grace Hopper"]);
    expect(detail?.combine?.status).toBe("refused");
    expect(detail?.combine?.contributions[1]?.missed_rows).toBe(20);
    const firstRefusal = detail?.combine?.refusals[0];
    expect(firstRefusal).toBeDefined();
    if (firstRefusal) {
      expect(formatCombineRefusal(firstRefusal)).toBe("store_id repeats in stores.csv, so the join would copy rows.");
    }

    const form = metadataFormFromDescriptor(detail?.descriptor);
    expect(form.license).toBe("CC-BY-4.0");
    expect(form.creators).toBe("Ada Lovelace, Grace Hopper");
    expect(form.keywords).toBe("retail, panel");
    expect(metadataPayloadFromForm(form)).toEqual({
      title: "Retail Panel",
      description: "Multi-year orders with store lookup.",
      licenses: [{ name: "CC-BY-4.0" }],
      contributors: [
        { title: "Ada Lovelace", roles: ["author"] },
        { title: "Grace Hopper", roles: ["author"] },
      ],
      keywords: ["retail", "panel"],
      doi: "10.5281/zenodo.99999",
    });
  });

  it("returns null on malformed version detail or preview payloads", () => {
    expect(parsePackageVersionDetail({ nope: true })).toBeNull();
    expect(parseResourcePreviewData("not-an-object")).toBeNull();
  });

  it("detects package versions, file counts, shared columns, and 404/405 feature availability", () => {
    expect(isPackageVersion({ layout: "package" })).toBe(true);
    expect(isPackageVersion({ layout: "file" })).toBe(false);
    expect(isPackageVersion(null)).toBe(false);

    expect(getPackageFileCount({ layout: "package", resource_count: 4 })).toBe(4);
    expect(getPackageFileCount({ layout: "package", resources: [{}, {}] })).toBe(2);
    expect(getPackageFileCount({ layout: "file", resource_count: 4 })).toBeNull();

    expect(sharedColumnsForLookup(["a", "b", "c"], ["c", "d", "a"])).toEqual(["a", "c"]);

    expect(isPackageRouteUnavailable(new ApiError(404, "NOT_FOUND", "Not found"))).toBe(true);
    expect(isPackageRouteUnavailable(new ApiError(405, "METHOD_NOT_ALLOWED", "Method not allowed"))).toBe(true);
    expect(isPackageRouteUnavailable(new ApiError(409, "PACKAGE_IN_USE", "In use"))).toBe(false);
    expect(isPackageRouteUnavailable(new Error("boom"))).toBe(false);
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

describe("fetchDatasets package endpoints", () => {
  const send = vi.fn();

  beforeEach(() => {
    send.mockReset();
    vi.spyOn(apiService, "request").mockImplementation(send);
  });

  it("calls the planned BE-1 package endpoints with encoded IDs", async () => {
    const config = {} as InternalAxiosRequestConfig;
    const versionPayload = {
      id: "v/1",
      dataset_id: "d/1",
      version_number: 1,
      layout: "package",
      resources: [],
    };
    send.mockResolvedValue(respond(config, success(versionPayload)));

    await fetchDatasets.getVersionDetail("p 1", "d/1", "v/1");
    expect(send).toHaveBeenLastCalledWith(
      expect.objectContaining({
        method: "GET",
        url: "/projects/p%201/datasets/d%2F1/versions/v%2F1",
      }),
    );

    await fetchDatasets.patchPackage("p 1", "d/1", "v/1", {
      resources: [{ name: "orders", role: "primary" }],
    });
    expect(send).toHaveBeenLastCalledWith(
      expect.objectContaining({
        method: "PATCH",
        url: "/projects/p%201/datasets/d%2F1/versions/v%2F1/package",
        data: { resources: [{ name: "orders", role: "primary" }] },
      }),
    );

    send.mockResolvedValueOnce(
      respond(
        config,
        success({ columns: ["id"], rows: [["1"]], truncated: false, masking_applied: false, masked_cells: 0 }),
      ),
    );
    await fetchDatasets.previewResource("p 1", "d/1", "v/1", "stores/main", undefined, true);
    expect(send).toHaveBeenLastCalledWith(
      expect.objectContaining({
        method: "GET",
        url: "/projects/p%201/datasets/d%2F1/versions/v%2F1/resources/stores%2Fmain/preview",
        params: { limit: 100, reveal: true },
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
