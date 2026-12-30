import { createElement, type ReactNode } from "react";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import apiService from "@/lib/api/core";
import {
  ABORTED_COLLECTION_UPLOAD_WARNING_DESCRIPTION,
  ABORTED_COLLECTION_UPLOAD_WARNING_TITLE,
  AMBIGUOUS_UPLOAD_WARNING_DESCRIPTION,
  AMBIGUOUS_UPLOAD_WARNING_TITLE,
  isAmbiguousUploadResponseError,
  type PackageRelationSuggestion,
  type PackageVersionDetail,
} from "@/lib/api/services/dataset-package-schemas";
import { fetchDatasets } from "@/lib/api/services/fetch-datasets";
import { ApiError } from "@/types/api";

vi.mock("radix-ui", async (importOriginal) => {
  const actual = await importOriginal<typeof import("radix-ui")>();
  return {
    ...actual,
    Dialog: {
      ...actual.Dialog,
      Portal: ({ children }: { children?: ReactNode }) => children ?? null,
    },
    Popover: {
      ...actual.Popover,
      Portal: ({ children }: { children?: ReactNode }) => children ?? null,
    },
    Tooltip: {
      ...actual.Tooltip,
      Portal: ({ children }: { children?: ReactNode }) => children ?? null,
    },
  };
});

import {
  type BuilderResourceRow,
  DatasetPackageBuilderDialog,
  PackageDetailLoadRetry,
  PackageUploadProgress,
  resolvePatchResources,
} from "./dataset-package-builder";

function renderDialog(props: Parameters<typeof DatasetPackageBuilderDialog>[0]): string {
  const client = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
    },
  });
  return renderToStaticMarkup(
    createElement(QueryClientProvider, { client }, createElement(DatasetPackageBuilderDialog, props)),
  );
}

function classListForSlot(html: string, slot: string): string[] {
  const match: RegExpExecArray | null = new RegExp(`data-slot="${slot}"[^>]*class="([^"]*)"`).exec(html);
  return match ? match[1].split(/\s+/).filter(Boolean) : [];
}

function assertSharedScrollableDialogLayout(html: string) {
  const contentClasses = classListForSlot(html, "dialog-content");
  const headerClasses = classListForSlot(html, "dialog-header");
  const bodyClasses = classListForSlot(html, "package-builder-body");
  const footerClasses = classListForSlot(html, "dialog-footer");

  // DialogContent keeps shared p-4 padding (never p-0) so DialogFooter's -mx-4 -mb-4 sits inside the rounded border
  expect(contentClasses).toContain("p-4");
  expect(contentClasses).not.toContain("p-0");
  expect(contentClasses).toContain("flex");
  expect(contentClasses).toContain("flex-col");
  expect(contentClasses).toContain("overflow-hidden");
  expect(contentClasses).toContain("max-h-[min(90dvh,calc(100dvh-2rem))]");

  // Header stays pinned with clearance for the close button
  expect(headerClasses).toContain("shrink-0");
  expect(headerClasses).toContain("pr-8");

  // Body scrolls vertically when tall
  expect(bodyClasses).toContain("min-h-0");
  expect(bodyClasses).toContain("flex-1");
  expect(bodyClasses).toContain("overflow-y-auto");

  // Footer stays pinned and uses the shared DialogFooter styling (responsive stack on 390px, row on sm+)
  expect(footerClasses).toContain("shrink-0");
  expect(footerClasses).toContain("-mx-4");
  expect(footerClasses).toContain("-mb-4");
  expect(footerClasses).toContain("p-4");
  expect(footerClasses).toContain("rounded-b-xl");
  expect(footerClasses).toContain("border-t");
  expect(footerClasses).toContain("bg-muted/50");
  expect(footerClasses).toContain("flex-col-reverse");
  expect(footerClasses).toContain("sm:flex-row");
}

describe("DatasetPackageBuilderDialog layout", () => {
  it("keeps header, scrollable body, and shared footer inside the dialog on the zip archive step", () => {
    const zipFile = new File(["zip-bytes"], "bank+marketing.zip", { type: "application/zip" });
    const html = renderDialog({
      open: true,
      onOpenChange: () => undefined,
      projectId: "proj-1",
      initialFiles: [zipFile],
    });

    expect(html).toContain("Upload data package archive");
    expect(html).toContain("bank+marketing.zip");
    expect(html).toContain("Cancel");
    expect(html).toContain("Upload &amp; inspect zip");
    assertSharedScrollableDialogLayout(html);
  });

  it("uses the same shared dialog padding, scroll body, and pinned footer on the multi-file step", () => {
    const fileA = new File(["id,amount\n1,10\n"], "orders.csv", { type: "text/csv" });
    const fileB = new File(["id,region\n1,North\n"], "stores.csv", { type: "text/csv" });
    const html = renderDialog({
      open: true,
      onOpenChange: () => undefined,
      projectId: "proj-1",
      initialFiles: [fileA, fileB],
    });

    expect(html).toContain("Create a data package");
    expect(html).toContain("Files &amp; table setup");
    expect(html).toContain("Details");
    expect(html).toContain("Create package");
    assertSharedScrollableDialogLayout(html);
  });

  it("uses the same shared dialog padding, scroll body, and pinned footer on the edit resources/roles step", () => {
    const version: PackageVersionDetail = {
      id: "ver-1",
      dataset_id: "ds-1",
      version_number: 2,
      original_filename: "bank+marketing.zip",
      size_bytes: 1024,
      sha256: "abc123",
      package_sha256: "abc123",
      descriptor_key: null,
      row_count: 100,
      column_names: ["id", "y"],
      created_by_user_id: "u-1",
      created_at: "2026-12-10T10:00:00Z",
      layout: "package",
      resource_count: 2,
      descriptor: {
        name: "bank-marketing",
        title: "Bank Marketing",
        description: "Campaign archive",
        version: "1.0.0",
        licenses: [],
        contributors: [],
        sources: [],
        keywords: [],
        doi: null,
        homepage: null,
        resource_count: 2,
      },
      resources: [
        {
          id: "r-1",
          name: "bank_full",
          path: "bank-full.csv",
          original_filename: "bank-full.csv",
          format: "csv",
          mediatype: "text/csv",
          bytes: 800,
          row_count: 100,
          column_names: ["id", "y"],
          schema: null,
          role: "primary",
          key: null,
          position: 0,
          sha256: "aaa",
          md5: null,
        },
        {
          id: "r-2",
          name: "regions",
          path: "regions.csv",
          original_filename: "regions.csv",
          format: "csv",
          mediatype: "text/csv",
          bytes: 224,
          row_count: 10,
          column_names: ["id", "region"],
          schema: null,
          role: "lookup",
          key: "id",
          position: 1,
          sha256: "bbb",
          md5: null,
        },
      ],
      combine: null,
      relations: null,
    };

    const html = renderDialog({
      open: true,
      onOpenChange: () => undefined,
      projectId: "proj-1",
      datasetId: "ds-1",
      datasetName: "Bank Marketing",
      initialVersion: version,
    });

    expect(html).toContain("Edit data package");
    expect(html).toContain("Files &amp; table setup");
    expect(html).toContain("Save package");
    assertSharedScrollableDialogLayout(html);
  });

  it("renders guided file cards (no graph canvas) for a 2-file clinical cohort + data dictionary package", () => {
    const clinicalVersion: PackageVersionDetail = {
      id: "ver-clinical",
      dataset_id: "ds-clin",
      version_number: 1,
      original_filename: "clinical.zip",
      size_bytes: 462000,
      sha256: "abc",
      package_sha256: "abc",
      descriptor_key: null,
      row_count: 5000,
      column_names: ["patient_id", "age", "sex", ...Array.from({ length: 24 }, (_, i) => `c${i}`)],
      created_by_user_id: "u-1",
      created_at: "2026-12-10T10:00:00Z",
      layout: "package",
      resource_count: 2,
      descriptor: null,
      resources: [
        {
          id: "r-cohort",
          name: "diabetes-clinic-cohort",
          path: "diabetes_clinic_cohort.csv",
          original_filename: "diabetes_clinic_cohort.csv",
          format: "csv",
          mediatype: "text/csv",
          bytes: 455569,
          row_count: 5000,
          column_names: ["patient_id", "age", "sex", ...Array.from({ length: 24 }, (_, i) => `c${i}`)],
          schema: null,
          role: "primary",
          key: null,
          position: 0,
          sha256: "aaa",
          md5: null,
        },
        {
          id: "r-dict",
          name: "data-dictionary",
          path: "data_dictionary.csv",
          original_filename: "data_dictionary.csv",
          format: "csv",
          mediatype: "text/csv",
          bytes: 6863,
          row_count: 81,
          column_names: ["file", "column", "type", "description"],
          schema: null,
          role: "aside",
          key: null,
          position: 1,
          sha256: "bbb",
          md5: null,
        },
      ],
      combine: {
        status: "ok",
        total_rows: 5000,
        total_columns: 27,
        primary_resource: "diabetes-clinic-cohort",
        contributions: [],
        refusals: [],
        approximate: false,
      },
      relations: {
        primary: "diabetes-clinic-cohort",
        resources: [
          {
            name: "diabetes-clinic-cohort",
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
            name: "data-dictionary",
            role: "aside",
            key: null,
            via: null,
            cardinality: null,
            coverage: null,
            unique_on_lookup: null,
            confidence: "none",
            reason: "No sufficiently matching shared key with the combined table was found",
          },
        ],
        stacks: [],
        sampled: false,
      },
    };

    const html = renderDialog({
      open: true,
      onOpenChange: () => undefined,
      projectId: "proj-1",
      datasetId: "ds-clin",
      datasetName: "Diabetes Clinic Cohort",
      initialVersion: clinicalVersion,
    });

    expect(html).toContain('data-slot="package-guided-builder"');
    expect(html).not.toContain('data-slot="relations-flow-canvas"');
    expect(html).toContain(
      "5,000 patients × 27 columns, from diabetes_clinic_cohort; data_dictionary kept as reference",
    );
    expect(html).toContain("Which file is your main table?");
    expect(html).toContain("Suggested: Reference only");
    expect(html).toContain("Looks like a data dictionary");
    expect(html).toContain("More rows of the same table");
    expect(html).toContain("Extra details by a matching column");
    expect(html).toContain("Reference only — not part of the table");
    expect(html).not.toContain("No sufficiently matching shared key");
    expect(html).not.toContain("Kept, not joined");
  });

  it("disables submit and shows the refusal reason next to the button when combination is refused", () => {
    const refusedVersion: PackageVersionDetail = {
      id: "ver-refused",
      dataset_id: "ds-1",
      version_number: 1,
      original_filename: "olist.zip",
      size_bytes: 2048,
      sha256: "abc",
      package_sha256: "abc",
      descriptor_key: null,
      row_count: 100,
      column_names: ["order_id"],
      created_by_user_id: "u-1",
      created_at: "2026-12-10T10:00:00Z",
      layout: "package",
      resource_count: 2,
      descriptor: null,
      resources: [
        {
          id: "r-1",
          name: "olist_orders_dataset",
          path: "olist_orders_dataset.csv",
          original_filename: "olist_orders_dataset.csv",
          format: "csv",
          mediatype: "text/csv",
          bytes: 800,
          row_count: 100,
          column_names: ["order_id"],
          schema: null,
          role: "primary",
          key: null,
          position: 0,
          sha256: "aaa",
          md5: null,
        },
        {
          id: "r-2",
          name: "olist_order_payments_dataset",
          path: "olist_order_payments_dataset.csv",
          original_filename: "olist_order_payments_dataset.csv",
          format: "csv",
          mediatype: "text/csv",
          bytes: 500,
          row_count: 120,
          column_names: ["order_id", "payment_type"],
          schema: null,
          role: "lookup",
          key: "order_id",
          position: 1,
          sha256: "bbb",
          md5: null,
        },
      ],
      combine: {
        status: "refused",
        total_rows: null,
        total_columns: null,
        primary_resource: "olist_orders_dataset",
        contributions: [],
        refusals: [
          {
            reason: "lookup_key_not_unique",
            resource: "olist_order_payments_dataset.csv",
            column: "order_id",
            columns: ["order_id"],
            message: null,
            details: null,
          },
        ],
        approximate: false,
      },
      relations: null,
    };

    const html = renderDialog({
      open: true,
      onOpenChange: () => undefined,
      projectId: "proj-1",
      datasetId: "ds-1",
      datasetName: "Olist",
      initialVersion: refusedVersion,
    });

    expect(html).toContain('data-slot="package-submit-refusal"');
    expect(html).toContain("order_id repeats in olist_order_payments_dataset.csv, so the join would copy rows.");
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*>Save package<\/button>/);
  });

  it("renders the Auto diagram with summary, full non-truncated names, chains, check Apply button, and aside reasons", () => {
    const olistVersion: PackageVersionDetail = {
      id: "ver-olist",
      dataset_id: "ds-1",
      version_number: 1,
      original_filename: "olist.zip",
      size_bytes: 4096,
      sha256: "abc",
      package_sha256: "abc",
      descriptor_key: null,
      row_count: 112650,
      column_names: ["order_id", "product_id", "customer_id"],
      created_by_user_id: "u-1",
      created_at: "2026-12-10T10:00:00Z",
      layout: "package",
      resource_count: 5,
      descriptor: null,
      resources: [
        {
          id: "r-items",
          name: "olist_order_items_dataset",
          path: "olist_order_items_dataset.csv",
          original_filename: "olist_order_items_dataset.csv",
          format: "csv",
          mediatype: "text/csv",
          bytes: 1000,
          row_count: 112650,
          column_names: ["order_id", "product_id", "price"],
          schema: null,
          role: "primary",
          key: null,
          position: 0,
          sha256: "a",
          md5: null,
        },
        {
          id: "r-orders",
          name: "olist_orders_dataset",
          path: "olist_orders_dataset.csv",
          original_filename: "olist_orders_dataset.csv",
          format: "csv",
          mediatype: "text/csv",
          bytes: 900,
          row_count: 99441,
          column_names: ["order_id", "customer_id"],
          schema: null,
          role: "lookup",
          key: "order_id",
          position: 1,
          sha256: "b",
          md5: null,
        },
        {
          id: "r-customers",
          name: "olist_customers_dataset",
          path: "olist_customers_dataset.csv",
          original_filename: "olist_customers_dataset.csv",
          format: "csv",
          mediatype: "text/csv",
          bytes: 700,
          row_count: 99441,
          column_names: ["customer_id", "customer_city"],
          schema: null,
          role: "lookup",
          key: "customer_id",
          position: 2,
          sha256: "c",
          md5: null,
        },
        {
          id: "r-reviews",
          name: "olist_order_reviews_dataset",
          path: "olist_order_reviews_dataset.csv",
          original_filename: "olist_order_reviews_dataset.csv",
          format: "csv",
          mediatype: "text/csv",
          bytes: 600,
          row_count: 99224,
          column_names: ["order_id", "review_score"],
          schema: null,
          role: "aside",
          key: null,
          position: 3,
          sha256: "d",
          md5: null,
        },
        {
          id: "r-payments",
          name: "olist_order_payments_dataset",
          path: "olist_order_payments_dataset.csv",
          original_filename: "olist_order_payments_dataset.csv",
          format: "csv",
          mediatype: "text/csv",
          bytes: 500,
          row_count: 103886,
          column_names: ["order_id", "payment_type"],
          schema: null,
          role: "aside",
          key: null,
          position: 4,
          sha256: "e",
          md5: null,
        },
      ],
      combine: {
        status: "ok",
        total_rows: 112650,
        total_columns: 34,
        primary_resource: "olist_order_items_dataset",
        contributions: [],
        refusals: [],
        approximate: false,
      },
      relations: null,
    };

    const suggestion: PackageRelationSuggestion = {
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
          name: "olist_orders_dataset",
          role: "lookup",
          key: "order_id",
          via: "olist_order_items_dataset",
          cardinality: "many_to_one",
          coverage: 1,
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
          coverage: 1,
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
          coverage: 0.72,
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
          coverage: 1,
          unique_on_lookup: false,
          confidence: "none",
          reason: "one order has many payments",
        },
      ],
      stacks: [],
      sampled: false,
    };

    const html = renderDialog({
      open: true,
      onOpenChange: () => undefined,
      projectId: "proj-1",
      datasetId: "ds-1",
      datasetName: "Olist",
      initialVersion: olistVersion,
      initialSuggestion: suggestion,
    });

    expect(html).toContain('data-slot="package-guided-builder"');
    expect(html).toContain("112,650 orders × 34 columns");
    expect(html).toContain("order_id");
    expect(html).toContain("customer_id");
    expect(html).toContain("Suggested: Extra details via order_id");
    expect(html).toContain("Apply");
    expect(html).toContain("one order has many payments");
    expect(html).toContain("Map");
    expect(html).toContain("Table");
    // Full filenames wrap cleanly instead of truncating to "oli…".
    expect(html).toContain("olist_order_items_dataset");
    expect(html).not.toContain('data-slot="package-submit-refusal"');

    // Relationship map view remains available for large multi-file packages.
    const diagramHtml = renderDialog({
      open: true,
      onOpenChange: () => undefined,
      projectId: "proj-1",
      datasetId: "ds-1",
      datasetName: "Olist",
      initialVersion: olistVersion,
      initialSuggestion: suggestion,
      initialViewMode: "diagram",
    });
    expect(diagramHtml).toContain("Detected 2 relationships · combined table: 112,650 rows × 34 columns");
    expect(diagramHtml).toContain("order_id · many → 1 · 100% match");
    expect(diagramHtml).toContain("customer_id · many → 1 · 100% match");
    expect(diagramHtml).toContain("order_id · many → 1 · 72% match");
    expect(diagramHtml).toContain("Reference only (not combined)");
    expect(diagramHtml).toContain("one order has many payments");
  });

  it("orders lookup positions topologically in PATCH payloads so chained lookups follow their providers", () => {
    const draftRows: BuilderResourceRow[] = [
      {
        id: "cust",
        name: "olist_customers_dataset",
        filename: "olist_customers_dataset.csv",
        format: "csv",
        bytes: 100,
        row_count: 10,
        column_names: ["customer_id", "city"],
        isTabular: true,
        approximate: false,
        role: "lookup",
        key: "customer_id",
      },
      {
        id: "items",
        name: "olist_order_items_dataset",
        filename: "olist_order_items_dataset.csv",
        format: "csv",
        bytes: 300,
        row_count: 30,
        column_names: ["order_id", "price"],
        isTabular: true,
        approximate: false,
        role: "primary",
        key: null,
      },
      {
        id: "orders",
        name: "olist_orders_dataset",
        filename: "olist_orders_dataset.csv",
        format: "csv",
        bytes: 200,
        row_count: 20,
        column_names: ["order_id", "customer_id"],
        isTabular: true,
        approximate: false,
        role: "lookup",
        key: "order_id",
      },
      {
        id: "payments",
        name: "olist_order_payments_dataset",
        filename: "olist_order_payments_dataset.csv",
        format: "csv",
        bytes: 150,
        row_count: 25,
        column_names: ["order_id", "payment_type"],
        isTabular: true,
        approximate: false,
        role: "aside",
        key: null,
      },
    ];

    const patched = resolvePatchResources(draftRows, null);
    expect(patched).toEqual([
      { name: "olist-order-items-dataset", role: "primary", key: null, position: 0 },
      { name: "olist-orders-dataset", role: "lookup", key: "order_id", position: 1 },
      { name: "olist-customers-dataset", role: "lookup", key: "customer_id", position: 2 },
      { name: "olist-order-payments-dataset", role: "aside", key: null, position: 3 },
    ]);
  });

  it("renders diagram directly from upload response data.relations including {head, resources} stack groups", () => {
    const versionWithEmbeddedRelations: PackageVersionDetail = {
      id: "ver-embedded",
      dataset_id: "ds-1",
      version_number: 1,
      original_filename: "bundle.zip",
      size_bytes: 4096,
      sha256: "abc",
      package_sha256: "abc",
      descriptor_key: null,
      row_count: 1000,
      column_names: ["order_id", "customer_id"],
      created_by_user_id: "u-1",
      created_at: "2026-12-10T12:00:00Z",
      layout: "package",
      resource_count: 4,
      descriptor: null,
      resources: [
        {
          id: "r-items",
          name: "order-items",
          path: "order-items.csv",
          original_filename: "order-items.csv",
          format: "csv",
          mediatype: "text/csv",
          bytes: 1000,
          row_count: 1000,
          column_names: ["order_id", "price"],
          schema: null,
          role: "primary",
          key: null,
          position: 0,
          sha256: "a",
          md5: null,
        },
        {
          id: "r-orders",
          name: "orders",
          path: "orders.csv",
          original_filename: "orders.csv",
          format: "csv",
          mediatype: "text/csv",
          bytes: 800,
          row_count: 500,
          column_names: ["order_id", "customer_id"],
          schema: null,
          role: "lookup",
          key: "order_id",
          position: 1,
          sha256: "b",
          md5: null,
        },
        {
          id: "r-jan",
          name: "sales-january",
          path: "sales-january.csv",
          original_filename: "sales-january.csv",
          format: "csv",
          mediatype: "text/csv",
          bytes: 400,
          row_count: 200,
          column_names: ["sale_id", "total"],
          schema: null,
          role: "aside",
          key: null,
          position: 2,
          sha256: "c",
          md5: null,
        },
        {
          id: "r-feb",
          name: "sales-february",
          path: "sales-february.csv",
          original_filename: "sales-february.csv",
          format: "csv",
          mediatype: "text/csv",
          bytes: 400,
          row_count: 210,
          column_names: ["sale_id", "total"],
          schema: null,
          role: "aside",
          key: null,
          position: 3,
          sha256: "d",
          md5: null,
        },
      ],
      combine: {
        status: "ok",
        total_rows: 1000,
        total_columns: 3,
        primary_resource: "order-items",
        contributions: [],
        refusals: [],
        approximate: false,
      },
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
        ],
        stacks: [{ head: "sales-january", resources: ["sales-january", "sales-february"] }],
        sampled: false,
      },
    };

    const html = renderDialog({
      open: true,
      onOpenChange: () => undefined,
      projectId: "proj-1",
      datasetId: "ds-1",
      datasetName: "Commerce",
      initialVersion: versionWithEmbeddedRelations,
    });

    expect(html).toContain("1,000 orders × 3 columns, from order-items + orders (by order_id)");
    expect(html).toContain("order_id");
    expect(html).toContain("Same columns as");
    expect(html).toContain("sales-february");
    expect(html).toContain("Use as main table");

    const diagramHtml = renderDialog({
      open: true,
      onOpenChange: () => undefined,
      projectId: "proj-1",
      datasetId: "ds-1",
      datasetName: "Commerce",
      initialVersion: versionWithEmbeddedRelations,
      initialViewMode: "diagram",
    });
    expect(diagramHtml).toContain("Detected 1 relationship · combined table: 1,000 rows × 3 columns");
    expect(diagramHtml).toContain("Stackable file groups");
    expect(diagramHtml).toContain("Stack head");
  });

  it("renders backend role-aside check candidates as dashed suggestions with Apply, review summary, and aside reasons (REL-03)", () => {
    const versionWithCheckCandidate: PackageVersionDetail = {
      id: "ver-olist-check",
      dataset_id: "ds-1",
      version_number: 1,
      original_filename: "olist.zip",
      size_bytes: 4096,
      sha256: "abc",
      package_sha256: "abc",
      descriptor_key: null,
      row_count: 112650,
      column_names: ["order_id", "product_id", "seller_id", "price"],
      created_by_user_id: "u-1",
      created_at: "2026-12-10T12:00:00Z",
      layout: "package",
      resource_count: 4,
      descriptor: null,
      resources: [
        {
          id: "r-items",
          name: "olist-order-items-dataset",
          path: "olist-order-items-dataset.csv",
          original_filename: "olist-order-items-dataset.csv",
          format: "csv",
          mediatype: "text/csv",
          bytes: 1000,
          row_count: 112650,
          column_names: ["order_id", "product_id", "seller_id", "price"],
          schema: null,
          role: "primary",
          key: null,
          position: 0,
          sha256: "a",
          md5: null,
        },
        {
          id: "r-sellers",
          name: "olist-sellers-dataset",
          path: "olist-sellers-dataset.csv",
          original_filename: "olist-sellers-dataset.csv",
          format: "csv",
          mediatype: "text/csv",
          bytes: 400,
          row_count: 3095,
          column_names: ["seller_id", "seller_city", "seller_state"],
          schema: null,
          role: "aside",
          key: null,
          position: 1,
          sha256: "b",
          md5: null,
        },
        {
          id: "r-payments",
          name: "olist-order-payments-dataset",
          path: "olist-order-payments-dataset.csv",
          original_filename: "olist-order-payments-dataset.csv",
          format: "csv",
          mediatype: "text/csv",
          bytes: 500,
          row_count: 103886,
          column_names: ["order_id", "payment_type"],
          schema: null,
          role: "aside",
          key: null,
          position: 2,
          sha256: "c",
          md5: null,
        },
        {
          id: "r-geo",
          name: "olist-geolocation-dataset",
          path: "olist-geolocation-dataset.csv",
          original_filename: "olist-geolocation-dataset.csv",
          format: "csv",
          mediatype: "text/csv",
          bytes: 900,
          row_count: 1000163,
          column_names: ["geolocation_zip_code_prefix", "lat", "lng"],
          schema: null,
          role: "aside",
          key: null,
          position: 3,
          sha256: "d",
          md5: null,
        },
      ],
      combine: {
        status: "ok",
        total_rows: 112650,
        total_columns: 7,
        primary_resource: "olist-order-items-dataset",
        contributions: [],
        refusals: [],
        approximate: false,
      },
      relations: {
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
      },
    };

    const html = renderDialog({
      open: true,
      onOpenChange: () => undefined,
      projectId: "proj-1",
      datasetId: "ds-1",
      datasetName: "Olist",
      initialVersion: versionWithCheckCandidate,
    });

    expect(html).toContain("Suggested: Extra details via seller_id");
    expect(html).toContain("seller_id · many → 1 · 100% match");
    expect(html).toContain("Apply");
    expect(html).toContain("order_id repeats in olist-order-payments-dataset");

    const diagramHtml = renderDialog({
      open: true,
      onOpenChange: () => undefined,
      projectId: "proj-1",
      datasetId: "ds-1",
      datasetName: "Olist",
      initialVersion: versionWithCheckCandidate,
      initialViewMode: "diagram",
    });

    expect(diagramHtml).toContain(
      "No relationships applied · 1 suggestion to review · combined table: 112,650 rows × 7 columns",
    );
    expect(diagramHtml).not.toContain("No relationships detected");
    expect(diagramHtml).toContain('data-slot="relation-branch" data-suggested="true"');
    expect(diagramHtml).toContain("border-dashed");
    expect(diagramHtml).toContain("Reference only (not combined)");
    expect(diagramHtml).toContain("kept as reference");
    // Seller check candidate is rendered on the diagram, not duplicated inside the aside list.
    const asideSection = diagramHtml.split('data-slot="relations-aside-list"')[1] ?? "";
    expect(asideSection).not.toContain("olist-sellers-dataset");
    expect(asideSection).toContain("olist-order-payments-dataset");
    expect(asideSection).toContain("olist-geolocation-dataset");
  });

  it("renders the Customize role table with sticky header and pressed toggle state (REL-04)", () => {
    const version: PackageVersionDetail = {
      id: "ver-custom",
      dataset_id: "ds-1",
      version_number: 1,
      original_filename: "stack-chain.zip",
      size_bytes: 1024,
      sha256: "abc",
      package_sha256: "abc",
      descriptor_key: null,
      row_count: 8,
      column_names: ["sale_id", "product_id", "amount", "category_id", "category_name"],
      created_by_user_id: "u-1",
      created_at: "2026-12-10T12:00:00Z",
      layout: "package",
      resource_count: 2,
      descriptor: null,
      resources: [
        {
          id: "r-1",
          name: "sales-2023",
          path: "sales-2023.csv",
          original_filename: "sales-2023.csv",
          format: "csv",
          mediatype: "text/csv",
          bytes: 200,
          row_count: 4,
          column_names: ["sale_id", "product_id", "amount"],
          schema: null,
          role: "primary",
          key: null,
          position: 0,
          sha256: "a",
          md5: null,
        },
        {
          id: "r-2",
          name: "products",
          path: "products.csv",
          original_filename: "products.csv",
          format: "csv",
          mediatype: "text/csv",
          bytes: 150,
          row_count: 2,
          column_names: ["product_id", "category_id"],
          schema: null,
          role: "lookup",
          key: "product_id",
          position: 1,
          sha256: "b",
          md5: null,
        },
      ],
      combine: null,
      relations: null,
    };

    const html = renderDialog({
      open: true,
      onOpenChange: () => undefined,
      projectId: "proj-1",
      datasetId: "ds-1",
      datasetName: "Sales",
      initialVersion: version,
      initialViewMode: "customize",
    });

    expect(html).toContain('data-slot="customize-role-table"');
    expect(html).toContain("sticky top-0 z-10 bg-muted");
  });

  it("renders payload aside reasons from both upload relations and suggest route, falling back only when reason is null (REL-07)", () => {
    const olistRelations: PackageRelationSuggestion = {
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

    const baseOlistVersion: PackageVersionDetail = {
      id: "ver-olist-reasons",
      dataset_id: "ds-1",
      version_number: 2,
      original_filename: "archive.zip",
      size_bytes: 4096,
      sha256: "abc",
      package_sha256: "abc",
      descriptor_key: null,
      row_count: 112650,
      column_names: ["order_id", "product_id", "seller_id", "price"],
      created_by_user_id: "u-1",
      created_at: "2026-12-10T12:00:00Z",
      layout: "package",
      resource_count: 5,
      descriptor: null,
      resources: [
        {
          id: "r-items",
          name: "olist-order-items-dataset",
          path: "olist-order-items-dataset.csv",
          original_filename: "olist-order-items-dataset.csv",
          format: "csv",
          mediatype: "text/csv",
          bytes: 1000,
          row_count: 112650,
          column_names: ["order_id", "product_id", "seller_id", "price"],
          schema: null,
          role: "primary",
          key: null,
          position: 0,
          sha256: "a",
          md5: null,
        },
        {
          id: "r-geo",
          name: "olist-geolocation-dataset",
          path: "olist-geolocation-dataset.csv",
          original_filename: "olist-geolocation-dataset.csv",
          format: "csv",
          mediatype: "text/csv",
          bytes: 900,
          row_count: 1000163,
          column_names: ["geolocation_zip_code_prefix", "lat", "lng"],
          schema: null,
          role: "aside",
          key: null,
          position: 1,
          sha256: "b",
          md5: null,
        },
        {
          id: "r-pay",
          name: "olist-order-payments-dataset",
          path: "olist-order-payments-dataset.csv",
          original_filename: "olist-order-payments-dataset.csv",
          format: "csv",
          mediatype: "text/csv",
          bytes: 500,
          row_count: 103886,
          column_names: ["order_id", "payment_type"],
          schema: null,
          role: "aside",
          key: null,
          position: 2,
          sha256: "c",
          md5: null,
        },
        {
          id: "r-rev",
          name: "olist-order-reviews-dataset",
          path: "olist-order-reviews-dataset.csv",
          original_filename: "olist-order-reviews-dataset.csv",
          format: "csv",
          mediatype: "text/csv",
          bytes: 600,
          row_count: 99224,
          column_names: ["order_id", "review_score"],
          schema: null,
          role: "aside",
          key: null,
          position: 3,
          sha256: "d",
          md5: null,
        },
        {
          id: "r-notes",
          name: "notes-extra",
          path: "notes-extra.csv",
          original_filename: "notes-extra.csv",
          format: "csv",
          mediatype: "text/csv",
          bytes: 50,
          row_count: 5,
          column_names: ["note"],
          schema: null,
          role: "aside",
          key: null,
          position: 4,
          sha256: "e",
          md5: null,
        },
      ],
      combine: {
        status: "ok",
        total_rows: 112650,
        total_columns: 7,
        primary_resource: "olist-order-items-dataset",
        contributions: [],
        refusals: [],
        approximate: false,
      },
      relations: null,
    };

    // 1. Upload response with embedded `data.relations`
    const htmlFromUpload = renderDialog({
      open: true,
      onOpenChange: () => undefined,
      projectId: "proj-1",
      datasetId: "ds-1",
      datasetName: "Olist",
      initialVersion: { ...baseOlistVersion, relations: olistRelations },
      initialViewMode: "diagram",
    });

    // 2. Suggest endpoint passed via `initialSuggestion` (when version detail has no embedded relations)
    const htmlFromSuggest = renderDialog({
      open: true,
      onOpenChange: () => undefined,
      projectId: "proj-1",
      datasetId: "ds-1",
      datasetName: "Olist",
      initialVersion: baseOlistVersion,
      initialSuggestion: olistRelations,
      initialViewMode: "diagram",
    });

    for (const html of [htmlFromUpload, htmlFromSuggest]) {
      const asideSection = html.split('data-slot="relations-aside-list"')[1] ?? "";
      expect(asideSection).toContain("No matching column shared with the main table");
      expect(asideSection).toContain("order_id repeats in olist-order-payments-dataset");
      expect(asideSection).toContain("order_id repeats in olist-order-reviews-dataset");
      expect(asideSection).toContain("Looks like documentation or notes");
    }
  });

  it("shows determinate upload percent while sending bytes and switches to indeterminate Processing… once sent", () => {
    const uploadingHtml = renderToStaticMarkup(createElement(PackageUploadProgress, { progress: 14, uploading: true }));
    expect(uploadingHtml).toContain("Uploading package files…");
    expect(uploadingHtml).toContain("14%");
    expect(uploadingHtml).not.toContain("Processing…");

    const processingHtml = renderToStaticMarkup(
      createElement(PackageUploadProgress, { progress: 100, uploading: true }),
    );
    expect(processingHtml).toContain("Processing…");
    expect(processingHtml).not.toContain("100%");
    expect(processingHtml).toContain('role="progressbar"');
    expect(processingHtml).not.toContain("aria-valuenow");
  });

  it("renders a real error and Retry button instead of an empty package when version detail loading fails (REL-08)", () => {
    const html = renderToStaticMarkup(
      createElement(PackageDetailLoadRetry, {
        message: "Unable to connect to the server. Please try again.",
        onRetry: () => undefined,
      }),
    );
    expect(html).toContain('data-slot="package-detail-retry"');
    expect(html).toContain("Could not load package resources");
    expect(html).toContain("Unable to connect to the server. Please try again.");
    expect(html).toContain("Retry");
  });

  it("matches underscored filenames to backend slugified resource names in resolvePatchResources (REL-10)", () => {
    const draftRows: BuilderResourceRow[] = [
      {
        id: "d-1",
        name: "sales_2023",
        filename: "sales_2023.csv",
        format: "csv",
        bytes: 200,
        row_count: 4,
        column_names: ["sale_id", "product_id", "amount"],
        isTabular: true,
        approximate: false,
        role: "primary",
        key: null,
      },
      {
        id: "d-2",
        name: "sales_2024",
        filename: "sales_2024.csv",
        format: "csv",
        bytes: 200,
        row_count: 4,
        column_names: ["sale_id", "product_id", "amount"],
        isTabular: true,
        approximate: false,
        role: "stack",
        key: null,
      },
      {
        id: "d-3",
        name: "lookup_ab",
        filename: "lookup_ab.csv",
        format: "csv",
        bytes: 100,
        row_count: 2,
        column_names: ["product_id", "label"],
        isTabular: true,
        approximate: false,
        role: "lookup",
        key: "product_id",
      },
    ];

    const serverDetail: PackageVersionDetail = {
      id: "ver-slug",
      dataset_id: "ds-1",
      version_number: 1,
      original_filename: "datapackage.json",
      size_bytes: 500,
      sha256: "abc",
      package_sha256: "abc",
      descriptor_key: null,
      row_count: 4,
      column_names: ["sale_id", "product_id", "amount"],
      created_by_user_id: "u-1",
      created_at: "2026-12-10T12:00:00Z",
      layout: "package",
      resource_count: 3,
      descriptor: null,
      resources: [
        {
          id: "s-1",
          name: "sales-2023",
          path: "resources/sales-2023.csv",
          original_filename: null,
          format: "csv",
          mediatype: "text/csv",
          bytes: 200,
          row_count: 4,
          column_names: ["sale_id", "product_id", "amount"],
          schema: null,
          role: "primary",
          key: null,
          position: 0,
          sha256: "1",
          md5: null,
        },
        {
          id: "s-2",
          name: "sales-2024",
          path: "resources/sales-2024.csv",
          original_filename: null,
          format: "csv",
          mediatype: "text/csv",
          bytes: 200,
          row_count: 4,
          column_names: ["sale_id", "product_id", "amount"],
          schema: null,
          role: "aside",
          key: null,
          position: 1,
          sha256: "2",
          md5: null,
        },
        {
          id: "s-3",
          name: "lookup-ab",
          path: "resources/lookup-ab.csv",
          original_filename: null,
          format: "csv",
          mediatype: "text/csv",
          bytes: 100,
          row_count: 2,
          column_names: ["product_id", "label"],
          schema: null,
          role: "aside",
          key: null,
          position: 2,
          sha256: "3",
          md5: null,
        },
      ],
      combine: null,
      relations: null,
    };

    const patched = resolvePatchResources(draftRows, serverDetail);
    expect(patched).toEqual([
      { name: "sales-2023", role: "primary", key: null, position: 0 },
      { name: "sales-2024", role: "stack", key: null, position: 1 },
      { name: "lookup-ab", role: "lookup", key: "product_id", position: 2 },
    ]);
  });

  it("wires atomic POST /datasets/package for ZIP/multi-file creation and distinguishes ambiguous lost responses", async () => {
    // Ambiguous lost-response classification: network drops / timeouts / 502-504 -> true; 4xx / cancel -> false
    expect(isAmbiguousUploadResponseError(new ApiError(0, "NETWORK_ERROR", "Network Error"))).toBe(true);
    expect(isAmbiguousUploadResponseError(new ApiError(504, "GATEWAY_TIMEOUT", "Gateway Timeout"))).toBe(true);
    expect(isAmbiguousUploadResponseError(new ApiError(502, "BAD_GATEWAY", "Bad Gateway"))).toBe(true);
    expect(isAmbiguousUploadResponseError({ code: "ECONNABORTED" })).toBe(true);
    expect(isAmbiguousUploadResponseError({ code: "ERR_NETWORK" })).toBe(true);

    expect(isAmbiguousUploadResponseError(new ApiError(413, "PAYLOAD_TOO_LARGE", "Too large"))).toBe(false);
    expect(isAmbiguousUploadResponseError(new ApiError(422, "PACKAGE_NO_TABLE", "No table"))).toBe(false);
    expect(isAmbiguousUploadResponseError({ name: "CanceledError", code: "ERR_CANCELED" })).toBe(false);

    // Truthful warning copy never claims rollback on browser abort or definitive failure on lost response
    expect(AMBIGUOUS_UPLOAD_WARNING_TITLE).toBe("Upload status uncertain");
    expect(AMBIGUOUS_UPLOAD_WARNING_DESCRIPTION).toContain("check it before uploading again");
    expect(ABORTED_COLLECTION_UPLOAD_WARNING_TITLE).toBe("Upload stopped in browser");
    expect(ABORTED_COLLECTION_UPLOAD_WARNING_DESCRIPTION).toContain("does not roll back");

    // Atomic createPackage sends name, optional description, and repeated files to POST /projects/{p}/datasets/package
    const uploadSpy = vi.spyOn(apiService, "upload").mockResolvedValueOnce({
      data: {
        success: true,
        message: "Created",
        data: {
          id: "ds-atomic-1",
          project_id: "proj-1",
          name: "Retail Archive",
          description: "Q4 tables",
          latest_version: {
            id: "ver-pkg-1",
            version_number: 1,
            layout: "package",
            resource_count: 2,
          },
        },
        meta: {
          upload: {
            outcome: "created_dataset",
            dataset_id: "ds-atomic-1",
            version_id: "ver-pkg-1",
          },
        },
      },
    } as never);

    try {
      const zipFile = new File(["PK"], "retail.zip", { type: "application/zip" });
      const res = await fetchDatasets.createPackage("proj-1", {
        name: "Retail Archive",
        description: "Q4 tables",
        files: [zipFile],
      });
      expect(res.data.id).toBe("ds-atomic-1");
      expect(res.data.latest_version?.id).toBe("ver-pkg-1");
      expect(res.meta.upload.outcome).toBe("created_dataset");

      expect(uploadSpy).toHaveBeenCalledTimes(1);
      const [calledUrl, calledForm] = uploadSpy.mock.calls[0];
      expect(calledUrl).toBe("/projects/proj-1/datasets/package");
      expect(calledForm).toBeInstanceOf(FormData);
      const form = calledForm as FormData;
      expect(form.get("name")).toBe("Retail Archive");
      expect(form.get("description")).toBe("Q4 tables");
      expect(form.getAll("files")).toHaveLength(1);
    } finally {
      uploadSpy.mockRestore();
    }

    // Single ZIP in builder dialog now supports creating a new dataset directly without forcing an existing dataset
    const zipHtml = renderDialog({
      open: true,
      onOpenChange: () => undefined,
      projectId: "proj-1",
      initialFiles: [new File(["PK"], "retail-bundle.zip", { type: "application/zip" })],
    });
    expect(zipHtml).toContain("Dataset name");
    expect(zipHtml).toContain("Upload &amp; inspect zip");
    expect(zipHtml).toContain("retail-bundle.zip");
  });
});
